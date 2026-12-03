import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
	CalendarSync,
	Check,
	ChevronLeft,
	ChevronRight,
	Copy,
	ExternalLink,
	MapPin,
	Maximize2,
	Minimize2,
	Plus,
	RefreshCw,
	Trash2,
} from 'lucide-react';
import {
	EXTERNAL_CALENDAR_SYNC_INTERVALS,
	SEMANTIC_COLORS,
	getPropertyValue,
	isMoodleDeadlineEvent,
	pickDeterministicColor,
	type CalendarViewConfig,
	type ExternalCalendarEvent,
	type ExternalCalendarProvider,
	type ExternalCalendarSource,
	type NotePreviewBridge,
	type PropertyPatch,
	type PropertySchema,
	type RecordItem,
	type SemanticColor,
} from '@core/index';
import type { ExternalCalendarFetcher } from '@adapters/ExternalCalendarService';
import { RichWikilinkText } from '@ui/components/RichWikilinkText';
import { getGridlinePortalContainer } from '@ui/components/portal';
import { NodeCreateOrReferencePopover } from '@ui/components/NodeCreateOrReferencePopover';

export interface CalendarViewProps {
	widgetId?: string;
	records: RecordItem[];
	referenceableNodes?: RecordItem[];
	schemas: PropertySchema[];
	view: CalendarViewConfig;
	previewBridge?: NotePreviewBridge;
	calendarFetcher?: ExternalCalendarFetcher;
	globalExternalCalendars?: ExternalCalendarSource[];
	onSyncExternalDeadlines?: (
		source: ExternalCalendarSource,
		events: ExternalCalendarEvent[],
	) => void;
	onOpenSidePeek(recordId: string): void;
	onPatchRecord(recordId: string, patch: PropertyPatch, label?: string): void;
	onDeleteRecords?(recordIds: string[]): void;
	onCreateRecord(
		extraProps?: Record<string, string | number | boolean | null>,
		title?: string,
	): void;
	onReferenceExisting?(
		nodeId: string,
		extraProps?: Record<string, string | number | boolean | null>,
	): void;
	onUpdateView(updater: (view: CalendarViewConfig) => CalendarViewConfig): void;
}

const WEEKDAYS_SUN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_MON = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toIsoDate(d: Date): string {
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

function shiftIsoDate(iso: string, deltaDays: number): string {
	const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
	if (!m) return iso;
	const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays);
	return toIsoDate(d);
}

function buildMonthGrid(year: number, month: number, weekStartsOn: 0 | 1): Date[] {
	const firstDay = new Date(year, month, 1);
	const firstDow = firstDay.getDay();
	const offset = (firstDow - weekStartsOn + 7) % 7;
	const gridStart = new Date(year, month, 1 - offset);

	const days: Date[] = [];
	for (let i = 0; i < 42; i++) {
		days.push(new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i));
	}
	if (days[35].getMonth() !== month) {
		return days.slice(0, 35);
	}
	return days;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
	widgetId,
	records,
	referenceableNodes = [],
	schemas,
	view,
	previewBridge,
	calendarFetcher,
	globalExternalCalendars = [],
	onSyncExternalDeadlines,
	onOpenSidePeek,
	onPatchRecord,
	onDeleteRecords,
	onCreateRecord,
	onReferenceExisting,
	onUpdateView,
}) => {
	const instanceId = useId();
	const containerRef = useRef<HTMLDivElement>(null);
	const today = useMemo(() => new Date(), []);
	const todayIso = useMemo(() => toIsoDate(today), [today]);
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	const [cursor, setCursor] = useState(() => ({
		year: today.getFullYear(),
		month: today.getMonth(),
	}));
	const [dragOverIso, setDragOverIso] = useState<string | null>(null);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [collapseAll, setCollapseAll] = useState(false);
	const [copiedId, setCopiedId] = useState(false);

	const handleCopyCalendarId = () => {
		if (!widgetId) return;
		if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
			void navigator.clipboard.writeText(widgetId);
		}
		setCopiedId(true);
		setTimeout(() => setCopiedId(false), 1600);
	};

	// External calendar state: combines Settings-configured global accounts (per-widget selectable) + legacy per-widget feeds
	const localSources = view.externalCalendars ?? [];
	const enabledGlobalSources = useMemo(
		() => globalExternalCalendars.filter((c) => c.enabled),
		[globalExternalCalendars],
	);
	const selectedGlobalIds = useMemo(() => {
		if (view.selectedExternalCalendarIds !== undefined) {
			return new Set(view.selectedExternalCalendarIds);
		}
		return new Set(enabledGlobalSources.map((c) => c.id));
	}, [view.selectedExternalCalendarIds, enabledGlobalSources]);

	const activeExternalSources = useMemo(() => {
		const pickedGlobal = enabledGlobalSources.filter((c) => selectedGlobalIds.has(c.id));
		const pickedLocal = localSources.filter((c) => c.enabled);
		return [...pickedGlobal, ...pickedLocal];
	}, [enabledGlobalSources, selectedGlobalIds, localSources]);

	const [extEvents, setExtEvents] = useState<ExternalCalendarEvent[]>([]);
	const [extErrors, setExtErrors] = useState<Record<string, string>>({});
	const [syncing, setSyncing] = useState(false);
	const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
	const [newCalProvider, setNewCalProvider] = useState<ExternalCalendarProvider>('generic');
	const [newCalName, setNewCalName] = useState('');
	const [newCalUrl, setNewCalUrl] = useState('');
	const [newCalColor, setNewCalColor] = useState<SemanticColor>('purple');
	const [newCalInterval, setNewCalInterval] = useState<number>(60);
	const [newCalImportDeadlines, setNewCalImportDeadlines] = useState<boolean>(false);

	const activeSourcesRef = useRef(activeExternalSources);
	activeSourcesRef.current = activeExternalSources;

	// Stable fingerprint excluding `lastSyncedAt` so timestamp updates don't re-trigger fetch loops
	const activeSourcesKey = useMemo(
		() =>
			activeExternalSources
				.map(
					(s) =>
						`${s.id}|${s.url}|${s.enabled}|${s.provider ?? 'generic'}|${s.syncIntervalMinutes ?? ''}|${s.importDeadlinesAsTasks ?? ''}`,
				)
				.join(';;'),
		[activeExternalSources],
	);

	const syncExternalCalendars = useCallback(
		async (forceRefresh = false) => {
			const sources = activeSourcesRef.current;
			if (!calendarFetcher || sources.length === 0) {
				setExtEvents([]);
				setExtErrors({});
				return;
			}
			setSyncing(true);
			try {
				const res = await calendarFetcher.fetchAll(sources, forceRefresh);
				setExtEvents(res.events);
				setExtErrors(res.errors);
				setLastSyncedAt(Date.now());

				if (onSyncExternalDeadlines) {
					for (const src of sources) {
						const shouldImport =
							typeof src.importDeadlinesAsTasks === 'boolean'
								? src.importDeadlinesAsTasks
								: src.provider === 'moodle';
						if (!shouldImport) continue;
						const srcEvents = res.events.filter((ev) => ev.calendarId === src.id);
						if (srcEvents.length > 0) {
							onSyncExternalDeadlines(src, srcEvents);
						}
					}
				}
			} finally {
				setSyncing(false);
			}
		},
		[calendarFetcher, onSyncExternalDeadlines],
	);

	useEffect(() => {
		void syncExternalCalendars(false);
	}, [syncExternalCalendars, activeSourcesKey]);

	// Periodic auto-fetch for active sources with a configured sync interval (> 0 min)
	useEffect(() => {
		const intervals = activeSourcesRef.current
			.map((s) =>
				typeof s.syncIntervalMinutes === 'number'
					? s.syncIntervalMinutes
					: s.provider === 'moodle'
						? 60
						: 0,
			)
			.filter((m) => m > 0);
		if (intervals.length === 0) return;

		const minIntervalMs = Math.min(...intervals) * 60_000;
		const timer = setInterval(() => {
			void syncExternalCalendars(true);
		}, minIntervalMs);
		return () => clearInterval(timer);
	}, [syncExternalCalendars, activeSourcesKey]);

	const schemaMap = useMemo(() => new Map(schemas.map((s) => [s.id, s])), [schemas]);
	const dateSchema = schemaMap.get(view.datePropertyId);
	const statusSchema = schemaMap.get('status');
	const dateKey = dateSchema?.key ?? view.datePropertyId;

	const selectedRecord = useMemo(
		() => (selectedId ? records.find((r) => r.id === selectedId) ?? null : null),
		[selectedId, records],
	);

	const days = useMemo(
		() => buildMonthGrid(cursor.year, cursor.month, view.weekStartsOn),
		[cursor.year, cursor.month, view.weekStartsOn],
	);

	const { byDate, unscheduled } = useMemo(() => {
		const map = new Map<string, RecordItem[]>();
		const none: RecordItem[] = [];
		for (const rec of records) {
			// Respect hobby `hideInCalendar` flag
			if (rec.properties.taskMode === 'hobby' && rec.properties.hideInCalendar === true) {
				continue;
			}
			const raw = dateSchema
				? getPropertyValue(rec, dateSchema)
				: (rec.properties[dateKey] ?? null);
			const iso = typeof raw === 'string' && raw.length >= 10 ? raw.slice(0, 10) : null;
			if (!iso) {
				none.push(rec);
				continue;
			}
			let list = map.get(iso);
			if (!list) {
				list = [];
				map.set(iso, list);
			}
			list.push(rec);
		}
		return { byDate: map, unscheduled: none };
	}, [records, dateSchema, dateKey]);

	const deadlineImportedSourceIds = useMemo(() => {
		const ids = new Set<string>();
		if (!onSyncExternalDeadlines) return ids;
		for (const src of activeExternalSources) {
			const shouldImport =
				typeof src.importDeadlinesAsTasks === 'boolean'
					? src.importDeadlinesAsTasks
					: src.provider === 'moodle';
			if (shouldImport) ids.add(src.id);
		}
		return ids;
	}, [activeExternalSources, onSyncExternalDeadlines]);

	const extByDate = useMemo(() => {
		const map = new Map<string, ExternalCalendarEvent[]>();
		for (const ev of extEvents) {
			// Skip raw overlay pill if this event was already imported as a Gridline Deadline task
			if (
				deadlineImportedSourceIds.has(ev.calendarId) &&
				(ev.isDeadline ?? isMoodleDeadlineEvent(ev))
			) {
				continue;
			}
			let list = map.get(ev.date);
			if (!list) {
				list = [];
				map.set(ev.date, list);
			}
			list.push(ev);
		}
		return map;
	}, [extEvents, deadlineImportedSourceIds]);

	const monthLabel = useMemo(() => {
		return new Date(cursor.year, cursor.month, 1).toLocaleDateString(undefined, {
			year: 'numeric',
			month: 'long',
		});
	}, [cursor.year, cursor.month]);

	const shiftMonth = (delta: number) => {
		const d = new Date(cursor.year, cursor.month + delta, 1);
		setCursor({ year: d.getFullYear(), month: d.getMonth() });
	};

	const handleDragStart = (recordId: string, e: React.DragEvent) => {
		e.dataTransfer.setData('application/x-gridline-cal', JSON.stringify({ instanceId, recordId }));
		e.dataTransfer.effectAllowed = 'move';
	};

	const handleDropOnDay = (iso: string, e: React.DragEvent) => {
		e.preventDefault();
		setDragOverIso(null);
		const raw = e.dataTransfer.getData('application/x-gridline-cal');
		if (!raw) return;
		try {
			const parsed = JSON.parse(raw) as { instanceId: string; recordId: string };
			if (parsed.instanceId !== instanceId) return;
			onPatchRecord(parsed.recordId, { [dateKey]: iso }, `Rescheduled to ${iso}`);
		} catch {
			// Ignore
		}
	};

	const handleKeyDown = (e: React.KeyboardEvent) => {
		if (!selectedRecord) return;
		if (e.key === 'Enter') {
			e.preventDefault();
			onOpenSidePeek(selectedRecord.id);
			return;
		}
		if (e.key === 'Escape') {
			e.preventDefault();
			setSelectedId(null);
			return;
		}
		if ((e.key === 'Delete' || e.key === 'Backspace') && onDeleteRecords) {
			e.preventDefault();
			onDeleteRecords([selectedRecord.id]);
			setSelectedId(null);
			return;
		}
		if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey && !e.altKey) {
			e.preventDefault();
			const nextCollapsed = selectedRecord.properties.collapsed !== true;
			onPatchRecord(
				selectedRecord.id,
				{ collapsed: nextCollapsed },
				nextCollapsed ? 'Collapse node' : 'Expand node',
			);
			return;
		}
		if (e.key === ' ') {
			e.preventDefault();
			const nextStatus = selectedRecord.properties.status === 'done' ? 'todo' : 'done';
			onPatchRecord(selectedRecord.id, { status: nextStatus }, `Mark ${nextStatus}`);
			return;
		}
		if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
			const currentIso =
				typeof selectedRecord.properties[dateKey] === 'string'
					? String(selectedRecord.properties[dateKey]).slice(0, 10)
					: todayIso;
			const delta =
				e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? 7 : -7;
			const nextIso = shiftIsoDate(currentIso, delta);
			e.preventDefault();
			onPatchRecord(selectedRecord.id, { [dateKey]: nextIso }, `Rescheduled to ${nextIso}`);
		}
	};

	const handleAddExternalCalendar = () => {
		const url = newCalUrl.trim();
		if (!url) return;
		const isMoodle = newCalProvider === 'moodle';
		const name = newCalName.trim() || (isMoodle ? 'Moodle Deadlines' : 'External Calendar');
		const next: ExternalCalendarSource = {
			id: `${isMoodle ? 'moodle' : 'ext'}-${Date.now().toString(36)}`,
			provider: newCalProvider,
			name,
			url,
			color: newCalColor,
			enabled: true,
			syncIntervalMinutes: newCalInterval,
			importDeadlinesAsTasks: newCalImportDeadlines,
		};
		onUpdateView((v) => ({
			...v,
			externalCalendars: [...(v.externalCalendars ?? []), next],
		}));
		setNewCalProvider('generic');
		setNewCalName('');
		setNewCalUrl('');
		setNewCalColor('purple');
		setNewCalInterval(60);
		setNewCalImportDeadlines(false);
	};

	const toggleGlobalCalendar = (calId: string) => {
		onUpdateView((v) => {
			const current = new Set(
				v.selectedExternalCalendarIds ?? enabledGlobalSources.map((c) => c.id),
			);
			if (current.has(calId)) current.delete(calId);
			else current.add(calId);
			return { ...v, selectedExternalCalendarIds: Array.from(current) };
		});
	};

	const weekdays = view.weekStartsOn === 1 ? WEEKDAYS_MON : WEEKDAYS_SUN;
	const enabledExtCount = activeExternalSources.length;

	return (
		<div
			ref={containerRef}
			tabIndex={0}
			onClick={() => setSelectedId(null)}
			onKeyDown={handleKeyDown}
			className="flex flex-col outline-none"
		>
			{/* Month Navigation & External Calendar Sync Header */}
			<div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
				<div className="flex items-center gap-1">
					<div
						role="button"
						tabIndex={0}
						onClick={(e) => {
							e.stopPropagation();
							shiftMonth(-1);
						}}
						className="gl-flat-icon"
						title="Previous month"
					>
						<ChevronLeft className="h-4 w-4" />
					</div>
					<div
						role="button"
						tabIndex={0}
						onClick={(e) => {
							e.stopPropagation();
							setCursor({ year: today.getFullYear(), month: today.getMonth() });
						}}
						className="gl-flat"
					>
						Today
					</div>
					<div
						role="button"
						tabIndex={0}
						onClick={(e) => {
							e.stopPropagation();
							shiftMonth(1);
						}}
						className="gl-flat-icon"
						title="Next month"
					>
						<ChevronRight className="h-4 w-4" />
					</div>
					<span className="ml-2 text-xs font-semibold">{monthLabel}</span>
					{selectedRecord && (
						<span className="ml-2 hidden text-[11px] sm:inline" style={{ color: 'var(--gl-text-muted)' }}>
							· Enter: Inspect · C: Collapse · Arrows: Shift date · Del: Delete
						</span>
					)}
				</div>

				<div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
					{widgetId && (
						<div
							role="button"
							tabIndex={0}
							data-active={copiedId ? 'true' : undefined}
							onClick={handleCopyCalendarId}
							className="gl-flat text-[11px]"
							title={`Copy Calendar ID (${widgetId}) to subscribe in Today's TODOs`}
						>
							{copiedId ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
							<span>{copiedId ? 'Copied' : 'ID'}</span>
						</div>
					)}
					<div
						role="button"
						tabIndex={0}
						data-active={collapseAll ? 'true' : undefined}
						onClick={() => setCollapseAll((v) => !v)}
						className="gl-flat text-[11px]"
						title={collapseAll ? 'Expand all labels' : 'Collapse labels (hover to reveal)'}
					>
						{collapseAll ? <Maximize2 className="h-3 w-3" /> : <Minimize2 className="h-3 w-3" />}
					</div>

					<Popover.Root>
						<Popover.Trigger asChild>
							<div
								role="button"
								tabIndex={0}
								data-active={enabledExtCount > 0 ? 'true' : undefined}
								className="gl-flat text-[11px]"
								title="Connect external calendars (Google / iCloud / Outlook / Moodle .ics)"
							>
								<CalendarSync className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
								<span>ICS{enabledExtCount > 0 ? ` (${enabledExtCount})` : ''}</span>
							</div>
						</Popover.Trigger>
						<Popover.Portal container={portalContainer}>
							<Popover.Content className="gl-popover w-80 space-y-3 p-3" align="end" sideOffset={6}>
								<div className="flex items-center justify-between gap-2">
									<div>
										<div className="text-xs font-semibold">External Calendars</div>
										{lastSyncedAt && (
											<div className="text-[10px]" style={{ color: 'var(--gl-text-faint)' }}>
												Synced {new Date(lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
											</div>
										)}
									</div>
									{activeExternalSources.length > 0 && (
										<div
											role="button"
											tabIndex={0}
											onClick={() => void syncExternalCalendars(true)}
											className="gl-flat text-[11px]"
											title="Refresh feeds and sync deadlines now"
										>
											<RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
											<span>{syncing ? 'Syncing…' : 'Sync now'}</span>
										</div>
									)}
								</div>

								{/* Per-widget selection of Global External Calendar Accounts from Settings */}
								{enabledGlobalSources.length > 0 ? (
									<div className="space-y-1.5">
										<div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--gl-text-faint)' }}>
											Connected Accounts (Settings)
										</div>
										{enabledGlobalSources.map((src) => {
											const intervalMin =
												typeof src.syncIntervalMinutes === 'number'
													? src.syncIntervalMinutes
													: src.provider === 'moodle'
														? 60
														: 0;
											const intervalLabel =
												intervalMin > 0
													? intervalMin >= 60
														? `${intervalMin / 60}h`
														: `${intervalMin}m`
													: 'Manual';
											return (
												<div
													key={src.id}
													className="rounded border px-2 py-1.5 text-xs"
													style={{ borderColor: 'var(--gl-border)' }}
												>
													<label className="flex cursor-pointer items-center gap-1.5">
														<input
															type="checkbox"
															checked={selectedGlobalIds.has(src.id)}
															onChange={() => toggleGlobalCalendar(src.id)}
															className="accent-[var(--gl-accent)]"
														/>
														<span
															className="h-2 w-2 shrink-0 rounded-full"
															style={{ backgroundColor: `var(--gl-tag-${src.color}-fg)` }}
														/>
														<span className="truncate font-medium">{src.name}</span>
														{src.provider === 'moodle' && (
															<span
																className="shrink-0 rounded px-1 text-[10px] font-medium"
																style={{
																	backgroundColor: 'var(--gl-tag-red-bg)',
																	color: 'var(--gl-tag-red-fg)',
																}}
															>
																Moodle
															</span>
														)}
														<span
															className="ml-auto shrink-0 rounded px-1 text-[10px]"
															style={{
																backgroundColor: 'var(--gl-surface)',
																color: 'var(--gl-text-muted)',
															}}
														>
															{intervalLabel}
														</span>
													</label>
													{extErrors[src.id] && (
														<div className="mt-1 text-[10.5px]" style={{ color: 'var(--gl-tag-red-fg)' }}>
															{extErrors[src.id]}
														</div>
													)}
												</div>
											);
										})}
									</div>
								) : (
									<div className="rounded px-2 py-1.5 text-[11px]" style={{ backgroundColor: 'var(--gl-surface)', color: 'var(--gl-text-muted)' }}>
										Connect Google, iCloud, Outlook, or Moodle accounts in <strong>Gridline Settings → External calendar accounts</strong>, or add one below.
									</div>
								)}

								{localSources.length > 0 && (
									<div className="space-y-1.5 border-t pt-2" style={{ borderColor: 'var(--gl-border)' }}>
										<div className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: 'var(--gl-text-faint)' }}>
											Widget-only Feeds
										</div>
										{localSources.map((src) => (
											<div
												key={src.id}
												className="space-y-1 rounded border px-2 py-1.5 text-xs"
												style={{ borderColor: 'var(--gl-border)' }}
											>
												<div className="flex items-center justify-between gap-2">
													<label className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5">
														<input
															type="checkbox"
															checked={src.enabled}
															onChange={() =>
																onUpdateView((v) => ({
																	...v,
																	externalCalendars: (v.externalCalendars ?? []).map((c) =>
																		c.id === src.id ? { ...c, enabled: !c.enabled } : c,
																	),
																}))
															}
															className="accent-[var(--gl-accent)]"
														/>
														<span
															className="h-2 w-2 shrink-0 rounded-full"
															style={{ backgroundColor: `var(--gl-tag-${src.color}-fg)` }}
														/>
														<span className="truncate font-medium">{src.name}</span>
														{src.provider === 'moodle' && (
															<span
																className="shrink-0 rounded px-1 text-[10px] font-medium"
																style={{
																	backgroundColor: 'var(--gl-tag-red-bg)',
																	color: 'var(--gl-tag-red-fg)',
																}}
															>
																Moodle
															</span>
														)}
													</label>
													<select
														value={String(
															typeof src.syncIntervalMinutes === 'number'
																? src.syncIntervalMinutes
																: src.provider === 'moodle'
																	? 60
																	: 0,
														)}
														onChange={(e) => {
															const mins = Number(e.target.value);
															onUpdateView((v) => ({
																...v,
																externalCalendars: (v.externalCalendars ?? []).map((c) =>
																	c.id === src.id ? { ...c, syncIntervalMinutes: mins } : c,
																),
															}));
														}}
														className="rounded border px-1 py-0.5 text-[10px] outline-none"
														style={{
															borderColor: 'var(--gl-border)',
															backgroundColor: 'var(--gl-surface)',
															color: 'var(--gl-text-muted)',
														}}
														title="Auto-sync interval"
													>
														{EXTERNAL_CALENDAR_SYNC_INTERVALS.map((opt) => (
															<option key={opt.value} value={String(opt.value)}>
																{opt.label}
															</option>
														))}
													</select>
													<div
														role="button"
														tabIndex={0}
														onClick={() =>
															onUpdateView((v) => ({
																...v,
																externalCalendars: (v.externalCalendars ?? []).filter(
																	(c) => c.id !== src.id,
																),
															}))
														}
														className="gl-flat-icon"
													>
														<Trash2 className="h-3 w-3" />
													</div>
												</div>
												{extErrors[src.id] && (
													<div className="mt-1 text-[10.5px]" style={{ color: 'var(--gl-tag-red-fg)' }}>
														{extErrors[src.id]}
													</div>
												)}
											</div>
										))}
									</div>
								)}

								<div className="space-y-1.5 border-t pt-2" style={{ borderColor: 'var(--gl-border)' }}>
									<div className="text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
										Add Google / iCloud / Outlook / Moodle (.ics) URL:
									</div>
									<div className="flex items-center gap-1.5">
										<select
											value={newCalProvider}
											onChange={(e) => {
												const next = e.target.value as ExternalCalendarProvider;
												setNewCalProvider(next);
												if (next === 'moodle') {
													setNewCalImportDeadlines(true);
													if (newCalColor === 'purple') setNewCalColor('red');
													if (!newCalName) setNewCalName('Moodle Deadlines');
													if (newCalInterval === 0) setNewCalInterval(60);
												} else {
													setNewCalImportDeadlines(false);
												}
											}}
											className="flex-1 rounded border px-2 py-1 text-xs outline-none"
											style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
										>
											<option value="generic">Generic ICS</option>
											<option value="moodle">Moodle (Deadlines)</option>
										</select>
										<select
											value={String(newCalInterval)}
											onChange={(e) => setNewCalInterval(Number(e.target.value))}
											className="rounded border px-1.5 py-1 text-xs outline-none"
											style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
											title="Periodic auto-fetch interval"
										>
											{EXTERNAL_CALENDAR_SYNC_INTERVALS.map((opt) => (
												<option key={opt.value} value={String(opt.value)}>
													{opt.label}
												</option>
											))}
										</select>
									</div>
									<input
										type="text"
										value={newCalName}
										onChange={(e) => setNewCalName(e.target.value)}
										placeholder={
											newCalProvider === 'moodle'
												? 'Calendar name (e.g. Moodle Deadlines)'
												: 'Calendar name (e.g. Google Work)'
										}
										className="w-full rounded border px-2 py-1 text-xs outline-none"
										style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
									/>
									<input
										type="url"
										value={newCalUrl}
										onChange={(e) => setNewCalUrl(e.target.value)}
										placeholder={
											newCalProvider === 'moodle'
												? 'https://moodle.../calendar/export_execute.php?...'
												: 'https://...basic.ics or webcal://...'
										}
										className="w-full rounded border px-2 py-1 text-xs outline-none"
										style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
									/>
									<label className="flex cursor-pointer items-center gap-1.5 text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
										<input
											type="checkbox"
											checked={newCalImportDeadlines}
											onChange={(e) => setNewCalImportDeadlines(e.target.checked)}
											className="accent-[var(--gl-accent)]"
										/>
										<span>Import deadlines as Deadline tasks</span>
									</label>
									<div className="flex items-center justify-between gap-2 pt-0.5">
										<div className="flex items-center gap-1">
											{SEMANTIC_COLORS.slice(2, 9).map((c) => (
												<div
													key={c}
													role="button"
													tabIndex={0}
													onClick={() => setNewCalColor(c)}
													className="h-4 w-4 cursor-pointer rounded-full"
													style={{
														backgroundColor: `var(--gl-tag-${c}-fg)`,
														outline: newCalColor === c ? '2px solid var(--gl-text)' : 'none',
														outlineOffset: 1,
													}}
												/>
											))}
										</div>
										<div role="button" tabIndex={0} onClick={handleAddExternalCalendar} className="gl-flat-accent">
											<Plus className="h-3 w-3" />
											<span>Connect</span>
										</div>
									</div>
								</div>
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>

					<div
						role="button"
						tabIndex={0}
						onClick={() =>
							onUpdateView((v) => ({ ...v, weekStartsOn: v.weekStartsOn === 1 ? 0 : 1 }))
						}
						className="gl-flat text-[11px]"
					>
						Week: {view.weekStartsOn === 1 ? 'Mon' : 'Sun'}
					</div>
				</div>
			</div>

			{/* 7-Column Weekday Header */}
			<div
				className="grid grid-cols-7 border-y text-center text-[11px] font-medium"
				style={{ borderColor: 'var(--gl-border)', color: 'var(--gl-text-muted)' }}
			>
				{weekdays.map((dayName) => (
					<div key={dayName} className="py-1">
						{dayName}
					</div>
				))}
			</div>

			{/* Calendar Days Grid */}
			<div className="grid grid-cols-7">
				{days.map((dateObj, idx) => {
					const iso = toIsoDate(dateObj);
					const isCurrentMonth = dateObj.getMonth() === cursor.month;
					const isToday = iso === todayIso;
					const dayRecords = byDate.get(iso) ?? [];
					const dayExternal = extByDate.get(iso) ?? [];
					const isDropOver = dragOverIso === iso;

					return (
						<div
							key={iso}
							onDragOver={(e) => {
								e.preventDefault();
								if (dragOverIso !== iso) setDragOverIso(iso);
							}}
							onDragLeave={() => {
								if (dragOverIso === iso) setDragOverIso(null);
							}}
							onDrop={(e) => handleDropOnDay(iso, e)}
							className={`group flex min-h-[88px] flex-col border-b p-1 transition-colors ${
								idx % 7 !== 0 ? 'border-l' : ''
							} ${isDropOver ? 'gl-cal-drop-active' : ''}`}
							style={{
								borderColor: 'var(--gl-border)',
								opacity: isCurrentMonth ? 1 : 0.45,
							}}
						>
							<div className="mb-1 flex items-center justify-between">
								<span
									className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] tabular-nums"
									style={
										isToday
											? {
													backgroundColor: 'var(--gl-accent-soft)',
													color: 'var(--gl-accent)',
													fontWeight: 700,
												}
											: { color: 'var(--gl-text-muted)' }
									}
								>
									{dateObj.getDate()}
								</span>
								{onReferenceExisting ? (
									<NodeCreateOrReferencePopover
										referenceableNodes={referenceableNodes}
										placeholder={`Add or reference on ${iso}…`}
										align="end"
										onCreateNew={(title) => onCreateRecord({ [dateKey]: iso }, title)}
										onReferenceExisting={(nodeId) =>
											onReferenceExisting(nodeId, { [dateKey]: iso })
										}
										trigger={
											<div
												role="button"
												tabIndex={0}
												onClick={(e) => e.stopPropagation()}
												title={`Add or reference node on ${iso}`}
												className="gl-flat-icon opacity-0 group-hover:opacity-100"
											>
												<Plus className="h-3 w-3" />
											</div>
										}
									/>
								) : (
									<div
										role="button"
										tabIndex={0}
										onClick={(e) => {
											e.stopPropagation();
											onCreateRecord({ [dateKey]: iso });
										}}
										title={`Add item on ${iso}`}
										className="gl-flat-icon opacity-0 group-hover:opacity-100"
									>
										<Plus className="h-3 w-3" />
									</div>
								)}
							</div>

							<div className="space-y-1">
								{dayRecords.map((rec) => {
									const statusVal = typeof rec.properties.status === 'string' ? rec.properties.status : '';
									const statusOpt = statusSchema?.options?.find((o) => o.value === statusVal);
									const dotColor = statusOpt?.color ?? (statusVal ? pickDeterministicColor(statusVal) : 'blue');
									const isSelected = selectedId === rec.id;
									const isCollapsed = collapseAll || rec.properties.collapsed === true;
									const isDone = statusVal === 'done';

									if (isCollapsed) {
										return (
											<div
												key={rec.id}
												draggable
												onDragStart={(e) => handleDragStart(rec.id, e)}
												onClick={(e) => {
													e.stopPropagation();
													setSelectedId(rec.id);
													containerRef.current?.focus();
												}}
												onDoubleClick={(e) => {
													e.stopPropagation();
													onOpenSidePeek(rec.id);
												}}
												className="gl-cal-collapsed relative h-2.5 w-full cursor-pointer rounded-full"
												style={{
													backgroundColor: `var(--gl-tag-${dotColor}-fg)`,
													outline: isSelected ? '2px solid var(--gl-accent)' : 'none',
													outlineOffset: 1,
													opacity: isDone ? 0.45 : 0.85,
												}}
											>
												<div
													className="gl-cal-hover-label gl-popover pointer-events-none absolute bottom-full left-0 z-40 mb-1 whitespace-nowrap px-2 py-0.5 text-[11px] font-medium opacity-0 transition-opacity"
												>
													{rec.name}
												</div>
											</div>
										);
									}

									return (
										<div
											key={rec.id}
											draggable
											onDragStart={(e) => handleDragStart(rec.id, e)}
											onClick={(e) => {
												e.stopPropagation();
												setSelectedId(rec.id);
												containerRef.current?.focus();
											}}
											onDoubleClick={(e) => {
												e.stopPropagation();
												onOpenSidePeek(rec.id);
											}}
											className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] leading-tight"
											style={{
												backgroundColor: `var(--gl-tag-${dotColor}-bg)`,
												color: `var(--gl-tag-${dotColor}-fg)`,
												outline: isSelected ? '1.5px solid var(--gl-accent)' : 'none',
												opacity: isDone ? 0.6 : 1,
											}}
										>
											<span className={`truncate font-medium ${isDone ? 'line-through' : ''}`}>
												<RichWikilinkText text={rec.name} previewBridge={previewBridge} />
											</span>
										</div>
									);
								})}

								{dayExternal.map((ev) => (
									<Popover.Root key={`${ev.calendarId}-${ev.uid}`}>
										<Popover.Trigger asChild>
											<div
												role="button"
												tabIndex={0}
												onClick={(e) => e.stopPropagation()}
												className="flex cursor-pointer items-center gap-1 rounded border-l-2 px-1.5 py-0.5 text-[11px] leading-tight hover:bg-[var(--gl-surface-hover)]"
												style={{
													borderColor: `var(--gl-tag-${ev.color}-fg)`,
													backgroundColor: 'var(--gl-surface)',
													color: 'var(--gl-text)',
												}}
											>
												{ev.startTime && (
													<span className="shrink-0 tabular-nums opacity-65">{ev.startTime}</span>
												)}
												<span className="truncate">{ev.title}</span>
											</div>
										</Popover.Trigger>
										<Popover.Portal container={portalContainer}>
											<Popover.Content className="gl-popover w-64 space-y-1.5 p-3 text-xs" sideOffset={4}>
												<div className="flex items-center gap-1.5">
													<span
														className="h-2 w-2 rounded-full"
														style={{ backgroundColor: `var(--gl-tag-${ev.color}-fg)` }}
													/>
													<span className="text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
														{ev.calendarName}
													</span>
												</div>
												<div className="font-semibold">{ev.title}</div>
												<div className="text-[11px] tabular-nums" style={{ color: 'var(--gl-text-muted)' }}>
													{ev.date}
													{ev.startTime ? ` · ${ev.startTime}${ev.endTime ? `–${ev.endTime}` : ''}` : ' · All day'}
												</div>
												{ev.location && (
													<div className="flex items-start gap-1 text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
														<MapPin className="mt-0.5 h-3 w-3 shrink-0" />
														<span>{ev.location}</span>
													</div>
												)}
												{ev.description && (
													<p className="line-clamp-4 whitespace-pre-wrap text-[11px] opacity-80">
														{ev.description}
													</p>
												)}
												{ev.url && (
													<a
														href={ev.url}
														target="_blank"
														rel="noreferrer"
														className="inline-flex items-center gap-1 text-[11px] underline"
														style={{ color: 'var(--gl-accent)' }}
													>
														<ExternalLink className="h-3 w-3" />
														Open event link
													</a>
												)}
											</Popover.Content>
										</Popover.Portal>
									</Popover.Root>
								))}
							</div>
						</div>
					);
				})}
			</div>

			{/* Unscheduled Items Tray */}
			{unscheduled.length > 0 && (
				<div
					className="flex flex-wrap items-center gap-1.5 border-t px-2.5 py-2 text-xs"
					style={{ borderColor: 'var(--gl-border)' }}
				>
					<span className="text-[11px] font-medium" style={{ color: 'var(--gl-text-muted)' }}>
						Unscheduled ({unscheduled.length}):
					</span>
					{unscheduled.map((rec) => {
						const isSelected = selectedId === rec.id;
						return (
							<div
								key={rec.id}
								draggable
								onDragStart={(e) => handleDragStart(rec.id, e)}
								onClick={(e) => {
									e.stopPropagation();
									setSelectedId(rec.id);
									containerRef.current?.focus();
								}}
								onDoubleClick={(e) => {
									e.stopPropagation();
									onOpenSidePeek(rec.id);
								}}
								className="cursor-grab rounded border px-2 py-0.5 text-[11.5px] hover:bg-[var(--gl-surface-hover)]"
								style={{
									borderColor: isSelected ? 'var(--gl-accent)' : 'var(--gl-border)',
								}}
							>
								<RichWikilinkText text={rec.name} previewBridge={previewBridge} />
							</div>
						);
					})}
				</div>
			)}
		</div>
	);
};
