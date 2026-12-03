import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
	CalendarSync,
	ChevronLeft,
	ChevronRight,
	ExternalLink,
	MapPin,
	Plus,
	RefreshCw,
	Trash2,
} from 'lucide-react';
import {
	SEMANTIC_COLORS,
	getPropertyValue,
	pickDeterministicColor,
	type CalendarViewConfig,
	type ExternalCalendarEvent,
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

export interface CalendarViewProps {
	records: RecordItem[];
	schemas: PropertySchema[];
	view: CalendarViewConfig;
	previewBridge?: NotePreviewBridge;
	calendarFetcher?: ExternalCalendarFetcher;
	onOpenSidePeek(recordId: string): void;
	onPatchRecord(recordId: string, patch: PropertyPatch, label?: string): void;
	onCreateRecord(extraProps?: Record<string, string | number | boolean | null>): void;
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
	records,
	schemas,
	view,
	previewBridge,
	calendarFetcher,
	onOpenSidePeek,
	onPatchRecord,
	onCreateRecord,
	onUpdateView,
}) => {
	const instanceId = useId();
	const today = useMemo(() => new Date(), []);
	const todayIso = useMemo(() => toIsoDate(today), [today]);
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	const [cursor, setCursor] = useState(() => ({
		year: today.getFullYear(),
		month: today.getMonth(),
	}));
	const [dragOverIso, setDragOverIso] = useState<string | null>(null);

	// External calendar state
	const externalSources = view.externalCalendars ?? [];
	const [extEvents, setExtEvents] = useState<ExternalCalendarEvent[]>([]);
	const [extErrors, setExtErrors] = useState<Record<string, string>>({});
	const [syncing, setSyncing] = useState(false);
	const [newCalName, setNewCalName] = useState('');
	const [newCalUrl, setNewCalUrl] = useState('');
	const [newCalColor, setNewCalColor] = useState<SemanticColor>('purple');

	const syncExternalCalendars = useCallback(
		async (forceRefresh = false) => {
			if (!calendarFetcher || externalSources.length === 0) {
				setExtEvents([]);
				setExtErrors({});
				return;
			}
			setSyncing(true);
			try {
				const res = await calendarFetcher.fetchAll(externalSources, forceRefresh);
				setExtEvents(res.events);
				setExtErrors(res.errors);
			} finally {
				setSyncing(false);
			}
		},
		[calendarFetcher, externalSources],
	);

	useEffect(() => {
		void syncExternalCalendars(false);
	}, [syncExternalCalendars]);

	const schemaMap = useMemo(() => new Map(schemas.map((s) => [s.id, s])), [schemas]);
	const dateSchema = schemaMap.get(view.datePropertyId);
	const statusSchema = schemaMap.get('status');
	const dateKey = dateSchema?.key ?? view.datePropertyId;

	const days = useMemo(
		() => buildMonthGrid(cursor.year, cursor.month, view.weekStartsOn),
		[cursor.year, cursor.month, view.weekStartsOn],
	);

	const { byDate, unscheduled } = useMemo(() => {
		const map = new Map<string, RecordItem[]>();
		const none: RecordItem[] = [];
		for (const rec of records) {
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

	const extByDate = useMemo(() => {
		const map = new Map<string, ExternalCalendarEvent[]>();
		for (const ev of extEvents) {
			let list = map.get(ev.date);
			if (!list) {
				list = [];
				map.set(ev.date, list);
			}
			list.push(ev);
		}
		return map;
	}, [extEvents]);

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
			// Ignore malformed drag payload
		}
	};

	const handleAddExternalCalendar = () => {
		const url = newCalUrl.trim();
		if (!url) return;
		const name = newCalName.trim() || 'External Calendar';
		const next: ExternalCalendarSource = {
			id: `ext-${Date.now().toString(36)}`,
			name,
			url,
			color: newCalColor,
			enabled: true,
		};
		onUpdateView((v) => ({
			...v,
			externalCalendars: [...(v.externalCalendars ?? []), next],
		}));
		setNewCalName('');
		setNewCalUrl('');
	};

	const weekdays = view.weekStartsOn === 1 ? WEEKDAYS_MON : WEEKDAYS_SUN;
	const enabledExtCount = externalSources.filter((s) => s.enabled).length;

	return (
		<div className="flex flex-col">
			{/* Month Navigation & External Calendar Sync Header */}
			<div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
				<div className="flex items-center gap-1">
					<div
						role="button"
						tabIndex={0}
						onClick={() => shiftMonth(-1)}
						className="gl-flat-icon"
						title="Previous month"
					>
						<ChevronLeft className="h-4 w-4" />
					</div>
					<div
						role="button"
						tabIndex={0}
						onClick={() => setCursor({ year: today.getFullYear(), month: today.getMonth() })}
						className="gl-flat"
					>
						Today
					</div>
					<div
						role="button"
						tabIndex={0}
						onClick={() => shiftMonth(1)}
						className="gl-flat-icon"
						title="Next month"
					>
						<ChevronRight className="h-4 w-4" />
					</div>
					<span className="ml-2 text-xs font-semibold">{monthLabel}</span>
				</div>

				<div className="flex items-center gap-1">
					{/* External Calendar (.ics / webcal) Manager */}
					<Popover.Root>
						<Popover.Trigger asChild>
							<div
								role="button"
								tabIndex={0}
								data-active={enabledExtCount > 0 ? 'true' : undefined}
								className="gl-flat text-[11px]"
								title="Connect external calendars (Google / iCloud / Outlook .ics)"
							>
								<CalendarSync className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
								<span>ICS{enabledExtCount > 0 ? ` (${enabledExtCount})` : ''}</span>
							</div>
						</Popover.Trigger>
						<Popover.Portal container={portalContainer}>
							<Popover.Content className="gl-popover w-80 space-y-3 p-3" align="end" sideOffset={6}>
								<div className="flex items-center justify-between">
									<span className="text-xs font-semibold">External Calendars (.ics / webcal)</span>
									{externalSources.length > 0 && (
										<div
											role="button"
											tabIndex={0}
											onClick={() => void syncExternalCalendars(true)}
											className="gl-flat-icon"
											title="Refresh feeds now"
										>
											<RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
										</div>
									)}
								</div>

								{externalSources.length > 0 && (
									<div className="space-y-1.5">
										{externalSources.map((src) => (
											<div
												key={src.id}
												className="rounded border px-2 py-1.5 text-xs"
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
													</label>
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
										Add Google / iCloud / Outlook iCal (.ics) URL:
									</div>
									<input
										type="text"
										value={newCalName}
										onChange={(e) => setNewCalName(e.target.value)}
										placeholder="Calendar name (e.g. Google Work)"
										className="w-full rounded border px-2 py-1 text-xs outline-none"
										style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
									/>
									<input
										type="url"
										value={newCalUrl}
										onChange={(e) => setNewCalUrl(e.target.value)}
										placeholder="https://...basic.ics or webcal://..."
										className="w-full rounded border px-2 py-1 text-xs outline-none"
										style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
									/>
									<div className="flex items-center justify-between gap-2 pt-0.5">
										<div className="flex items-center gap-1">
											{SEMANTIC_COLORS.slice(2, 8).map((c) => (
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
										<div
											role="button"
											tabIndex={0}
											onClick={handleAddExternalCalendar}
											className="gl-flat-accent"
										>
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
								<div
									role="button"
									tabIndex={0}
									onClick={() => onCreateRecord({ [dateKey]: iso })}
									title={`Add item on ${iso}`}
									className="gl-flat-icon opacity-0 group-hover:opacity-100"
								>
									<Plus className="h-3 w-3" />
								</div>
							</div>

							<div className="space-y-1">
								{/* Local Gridline editable items */}
								{dayRecords.map((rec) => {
									const statusVal = typeof rec.properties.status === 'string' ? rec.properties.status : '';
									const statusOpt = statusSchema?.options?.find((o) => o.value === statusVal);
									const dotColor = statusOpt?.color ?? (statusVal ? pickDeterministicColor(statusVal) : 'blue');

									return (
										<div
											key={rec.id}
											draggable
											onDragStart={(e) => handleDragStart(rec.id, e)}
											onClick={() => onOpenSidePeek(rec.id)}
											className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] leading-tight"
											style={{
												backgroundColor: `var(--gl-tag-${dotColor}-bg)`,
												color: `var(--gl-tag-${dotColor}-fg)`,
											}}
										>
											<span className="truncate font-medium">
												<RichWikilinkText text={rec.name} previewBridge={previewBridge} />
											</span>
										</div>
									);
								})}

								{/* Synced External Calendar events (read-only detail popover) */}
								{dayExternal.map((ev) => (
									<Popover.Root key={`${ev.calendarId}-${ev.uid}`}>
										<Popover.Trigger asChild>
											<div
												role="button"
												tabIndex={0}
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
					{unscheduled.map((rec) => (
						<div
							key={rec.id}
							draggable
							onDragStart={(e) => handleDragStart(rec.id, e)}
							onClick={() => onOpenSidePeek(rec.id)}
							className="cursor-grab rounded border px-2 py-0.5 text-[11.5px] hover:bg-[var(--gl-surface-hover)]"
							style={{ borderColor: 'var(--gl-border)' }}
						>
							<RichWikilinkText text={rec.name} previewBridge={previewBridge} />
						</div>
					))}
				</div>
			)}
		</div>
	);
};
