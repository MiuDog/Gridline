import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
	CalendarClock,
	CalendarSync,
	Check,
	ExternalLink,
	Flag,
	Plus,
	RefreshCw,
	Repeat,
	X,
} from 'lucide-react';
import {
	pickDeterministicColor,
	type ExternalCalendarEvent,
	type ExternalCalendarSource,
	type NotePreviewBridge,
	type PropertyPatch,
	type PropertySchema,
	type RecordItem,
	type SubscribedCalendarMeta,
	type TodayViewConfig,
} from '@core/index';
import type { ExternalCalendarFetcher } from '@adapters/ExternalCalendarService';
import { RichWikilinkText } from '@ui/components/RichWikilinkText';
import { SemanticBadge } from '@ui/editors/InlinePropertyEditors';
import { NodeCreateOrReferencePopover } from '@ui/components/NodeCreateOrReferencePopover';
import { getGridlinePortalContainer } from '@ui/components/portal';
import { getCompletedDates } from '@ui/views/hobby/HobbyListView';

export interface TodayTodoViewProps {
	widgetId?: string;
	records: RecordItem[];
	referenceableNodes?: RecordItem[];
	schemas: PropertySchema[];
	view: TodayViewConfig;
	/** Number of days ahead to show upcoming deadline tasks (0 = all upcoming). */
	deadlineRangeDays?: number;
	calendarFetcher?: ExternalCalendarFetcher;
	globalExternalCalendars?: ExternalCalendarSource[];
	resolveSubscribedCalendars?: (calendarIds: string[]) => Promise<SubscribedCalendarMeta[]>;
	previewBridge?: NotePreviewBridge;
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
	onUpdateView(updater: (view: TodayViewConfig) => TodayViewConfig): void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function getTodayIso(): string {
	const d = new Date();
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

function daysUntil(todayIso: string, targetIso: string): number {
	const a = new Date(`${todayIso}T00:00:00`).getTime();
	const b = new Date(`${targetIso}T00:00:00`).getTime();
	return Math.round((b - a) / DAY_MS);
}

function isHobbyActiveToday(rec: RecordItem, todayDate: Date): boolean {
	const recurrence = typeof rec.properties.recurrence === 'string' ? rec.properties.recurrence : 'daily';
	const dow = todayDate.getDay(); // 0=Sun..6=Sat
	if (recurrence === 'weekdays') return dow >= 1 && dow <= 5;
	if (recurrence === 'weekly') {
		const due = typeof rec.properties.due === 'string' ? rec.properties.due.slice(0, 10) : '';
		if (due) {
			const dueDow = new Date(`${due}T00:00:00`).getDay();
			return dow === dueDow;
		}
		return dow === 1;
	}
	if (recurrence === 'monthly') {
		const due = typeof rec.properties.due === 'string' ? rec.properties.due.slice(0, 10) : '';
		if (due) {
			const dueDay = Number(due.slice(8, 10));
			return todayDate.getDate() === dueDay;
		}
		return todayDate.getDate() === 1;
	}
	return true;
}

export const TodayTodoView: React.FC<TodayTodoViewProps> = ({
	widgetId,
	records,
	referenceableNodes = [],
	schemas,
	view,
	deadlineRangeDays = 7,
	calendarFetcher,
	globalExternalCalendars = [],
	resolveSubscribedCalendars,
	previewBridge,
	onOpenSidePeek,
	onPatchRecord,
	onDeleteRecords,
	onCreateRecord,
	onReferenceExisting,
	onUpdateView,
}) => {
	const containerRef = useRef<HTMLDivElement>(null);
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;
	const todayDate = useMemo(() => new Date(), []);
	const todayIso = useMemo(() => getTodayIso(), []);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [pasteCalId, setPasteCalId] = useState('');
	const [resolvedCalendars, setResolvedCalendars] = useState<SubscribedCalendarMeta[]>([]);
	const [externalEvents, setExternalEvents] = useState<ExternalCalendarEvent[]>([]);
	const [syncingExt, setSyncingExt] = useState(false);

	const subscribedIds = useMemo(
		() => (view.subscribedCalendarIds ?? []).map((id) => id.trim()).filter(Boolean),
		[view.subscribedCalendarIds],
	);
	const subscribedSet = useMemo(() => new Set(subscribedIds), [subscribedIds]);

	const loadSubscribedExternalEvents = useCallback(
		async (forceRefresh = false) => {
			if (subscribedIds.length === 0) {
				setResolvedCalendars([]);
				setExternalEvents([]);
				return;
			}
			if (!resolveSubscribedCalendars) {
				setResolvedCalendars(
					subscribedIds.map((id) => ({ id, name: id, found: true, externalSources: [] })),
				);
				setExternalEvents([]);
				return;
			}
			setSyncingExt(true);
			try {
				const metas = await resolveSubscribedCalendars(subscribedIds);
				setResolvedCalendars(metas);

				if (!calendarFetcher) {
					setExternalEvents([]);
					return;
				}
				const seenSources = new Map<string, ExternalCalendarSource>();
				for (const meta of metas) {
					for (const src of meta.externalSources) {
						if (!seenSources.has(src.id)) {
							seenSources.set(src.id, src);
						}
					}
				}
				const uniqueSources = Array.from(seenSources.values());
				if (uniqueSources.length === 0) {
					setExternalEvents([]);
					return;
				}
				const results = await Promise.allSettled(
					uniqueSources.map((src) => calendarFetcher.fetchCalendar(src, forceRefresh)),
				);
				const merged: ExternalCalendarEvent[] = [];
				const seenEventKeys = new Set<string>();
				for (const r of results) {
					if (r.status === 'fulfilled') {
						for (const ev of r.value) {
							const key = `${ev.calendarId}::${ev.uid}::${ev.date}`;
							if (seenEventKeys.has(key)) continue;
							seenEventKeys.add(key);
							merged.push(ev);
						}
					}
				}
				setExternalEvents(merged);
			} finally {
				setSyncingExt(false);
			}
		},
		[subscribedIds, resolveSubscribedCalendars, calendarFetcher],
	);

	useEffect(() => {
		void loadSubscribedExternalEvents(false);
	}, [loadSubscribedExternalEvents, globalExternalCalendars]);

	const subscribedExternalSourceIds = useMemo(() => {
		const set = new Set<string>();
		for (const meta of resolvedCalendars) {
			for (const src of meta.externalSources) {
				set.add(src.id);
			}
		}
		return set;
	}, [resolvedCalendars]);

	const handleSubscribeCalendar = () => {
		const clean = pasteCalId.trim();
		if (!clean) return;
		if (!subscribedIds.includes(clean)) {
			onUpdateView((v) => ({
				...v,
				subscribedCalendarIds: [...(v.subscribedCalendarIds ?? []), clean],
			}));
		}
		setPasteCalId('');
	};

	const handleUnsubscribeCalendar = (calId: string) => {
		onUpdateView((v) => ({
			...v,
			subscribedCalendarIds: (v.subscribedCalendarIds ?? []).filter((id) => id !== calId),
		}));
	};

	const prioritySchema = useMemo(() => schemas.find((s) => s.id === 'priority'), [schemas]);

	const {
		todayItems,
		overdueItems,
		upcomingDeadlines,
		todayExternalEvents,
		upcomingExternalDeadlines,
	} = useMemo(() => {
		const todayList: RecordItem[] = [];
		const overdueList: RecordItem[] = [];
		const deadlineList: RecordItem[] = [];
		const syncedExternalUids = new Set<string>();

		for (const rec of records) {
			// Only include tasks owned/referenced by a subscribed Calendar, this Today widget,
			// or auto-synced from a subscribed Calendar's external feed.
			const recWidgets = rec.widgetIds ?? [];
			const inThisWidget = Boolean(widgetId && recWidgets.includes(widgetId));
			const inSubscribedCalendar = recWidgets.some((wid) => subscribedSet.has(wid));
			const extSourceId =
				typeof rec.properties.externalSourceId === 'string'
					? rec.properties.externalSourceId
					: '';
			const fromSubscribedExternal =
				extSourceId.length > 0 && subscribedExternalSourceIds.has(extSourceId);

			if (!inThisWidget && !inSubscribedCalendar && !fromSubscribedExternal) {
				continue;
			}

			if (typeof rec.properties.externalUid === 'string' && rec.properties.externalUid) {
				syncedExternalUids.add(rec.properties.externalUid);
			}

			const mode = typeof rec.properties.taskMode === 'string' ? rec.properties.taskMode : 'todo';
			const due = typeof rec.properties.due === 'string' ? rec.properties.due.slice(0, 10) : '';
			const start = typeof rec.properties.start === 'string' ? rec.properties.start.slice(0, 10) : '';

			if (mode === 'hobby') {
				if (isHobbyActiveToday(rec, todayDate)) {
					todayList.push(rec);
				}
				continue;
			}

			const isDone = rec.properties.status === 'done';

			if (mode === 'deadline') {
				if (due === todayIso) {
					todayList.push(rec);
				} else if (due && due > todayIso && !isDone) {
					const diff = daysUntil(todayIso, due);
					if (deadlineRangeDays <= 0 || diff <= deadlineRangeDays) {
						deadlineList.push(rec);
					}
				} else if (view.includeOverdue && due && due < todayIso && !isDone) {
					overdueList.push(rec);
				}
				continue;
			}

			// Default: todo mode
			const spansToday =
				due === todayIso ||
				start === todayIso ||
				(start && due && start <= todayIso && due >= todayIso);

			if (spansToday) {
				todayList.push(rec);
			} else if (view.includeOverdue && due && due < todayIso && !isDone) {
				overdueList.push(rec);
			}
		}

		// External events imported by subscribed Calendars (skip already-synced deadline tasks to avoid duplicates)
		const extToday: ExternalCalendarEvent[] = [];
		const extUpcomingDeadlines: ExternalCalendarEvent[] = [];
		for (const ev of externalEvents) {
			if (syncedExternalUids.has(ev.uid)) continue;
			if (ev.date === todayIso) {
				extToday.push(ev);
			} else if (ev.isDeadline && ev.date > todayIso) {
				const diff = daysUntil(todayIso, ev.date);
				if (deadlineRangeDays <= 0 || diff <= deadlineRangeDays) {
					extUpcomingDeadlines.push(ev);
				}
			}
		}

		extToday.sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? ''));
		extUpcomingDeadlines.sort((a, b) => a.date.localeCompare(b.date));

		const isRecDone = (r: RecordItem) =>
			r.properties.taskMode === 'hobby'
				? getCompletedDates(r).includes(todayIso)
				: r.properties.status === 'done';

		todayList.sort((a, b) => Number(isRecDone(a)) - Number(isRecDone(b)));
		deadlineList.sort((a, b) =>
			String(a.properties.due ?? '').localeCompare(String(b.properties.due ?? '')),
		);

		return {
			todayItems: todayList,
			overdueItems: overdueList,
			upcomingDeadlines: deadlineList,
			todayExternalEvents: extToday,
			upcomingExternalDeadlines: extUpcomingDeadlines,
		};
	}, [
		records,
		widgetId,
		subscribedSet,
		subscribedExternalSourceIds,
		externalEvents,
		todayDate,
		todayIso,
		view.includeOverdue,
		deadlineRangeDays,
	]);

	const allVisible = useMemo(
		() => [...overdueItems, ...todayItems, ...upcomingDeadlines],
		[overdueItems, todayItems, upcomingDeadlines],
	);

	const isRecordDoneToday = (rec: RecordItem): boolean => {
		if (rec.properties.taskMode === 'hobby') {
			return getCompletedDates(rec).includes(todayIso);
		}
		return rec.properties.status === 'done';
	};

	const doneCount = todayItems.filter(isRecordDoneToday).length;
	const pct = todayItems.length === 0 ? 0 : Math.round((doneCount / todayItems.length) * 100);

	const toggleDone = (rec: RecordItem) => {
		if (rec.properties.taskMode === 'hobby') {
			const dates = getCompletedDates(rec);
			const exists = dates.includes(todayIso);
			const next = exists ? dates.filter((d) => d !== todayIso) : [...dates, todayIso];
			onPatchRecord(
				rec.id,
				{ completedDates: next },
				exists ? `Uncheck hobby "${rec.name}"` : `Checked in hobby "${rec.name}"`,
			);
			return;
		}
		const next = rec.properties.status === 'done' ? 'todo' : 'done';
		onPatchRecord(
			rec.id,
			{ status: next },
			next === 'done' ? `Completed "${rec.name}"` : `Reopened "${rec.name}"`,
		);
	};

	const handleKeyDown = (e: React.KeyboardEvent) => {
		if (!selectedId) return;
		const rec = allVisible.find((r) => r.id === selectedId);
		if (!rec) return;

		if (e.key === 'Enter') {
			e.preventDefault();
			onOpenSidePeek(rec.id);
		} else if (e.key === ' ') {
			e.preventDefault();
			toggleDone(rec);
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && onDeleteRecords) {
			e.preventDefault();
			onDeleteRecords([rec.id]);
			setSelectedId(null);
		} else if (e.key === 'Escape') {
			setSelectedId(null);
		}
	};

	const renderRow = (rec: RecordItem, variant: 'today' | 'overdue' | 'deadline') => {
		const isDone = isRecordDoneToday(rec);
		const isSelected = selectedId === rec.id;
		const isHobby = rec.properties.taskMode === 'hobby';
		const priorityVal = typeof rec.properties.priority === 'string' ? rec.properties.priority : '';
		const priorityOpt = prioritySchema?.options?.find((o) => o.value === priorityVal);
		const dueStr = typeof rec.properties.due === 'string' ? rec.properties.due.slice(0, 10) : '';
		const dLeft = dueStr ? daysUntil(todayIso, dueStr) : null;

		return (
			<div
				key={rec.id}
				onClick={(e) => {
					e.stopPropagation();
					setSelectedId(rec.id);
					containerRef.current?.focus();
				}}
				onDoubleClick={(e) => {
					e.stopPropagation();
					onOpenSidePeek(rec.id);
				}}
				className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 transition-colors hover:bg-[var(--gl-surface-hover)]"
				style={{
					outline: isSelected ? '1.5px solid var(--gl-accent)' : 'none',
					backgroundColor: isSelected ? 'var(--gl-accent-soft)' : undefined,
				}}
			>
				<div
					role="checkbox"
					aria-checked={isDone}
					tabIndex={0}
					onClick={(e) => {
						e.stopPropagation();
						toggleDone(rec);
					}}
					className="inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border transition-colors"
					style={{
						borderColor: isDone ? 'var(--gl-accent)' : 'var(--gl-border-strong)',
						backgroundColor: isDone ? 'var(--gl-accent)' : 'transparent',
						color: '#ffffff',
					}}
				>
					{isDone && <Check className="h-3 w-3 stroke-[2.5]" />}
				</div>

				{isHobby && (
					<Repeat className="h-3 w-3 shrink-0" style={{ color: 'var(--gl-tag-green-fg)' }} />
				)}
				{variant === 'deadline' && (
					<Flag className="h-3 w-3 shrink-0" style={{ color: 'var(--gl-tag-red-fg)' }} />
				)}

				<div className={`min-w-0 flex-1 truncate text-[13px] ${isDone ? 'line-through opacity-55' : ''}`}>
					<RichWikilinkText text={rec.name} previewBridge={previewBridge} />
				</div>

				{variant === 'overdue' && dueStr && (
					<span
						className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] tabular-nums"
						style={{ backgroundColor: 'var(--gl-tag-red-bg)', color: 'var(--gl-tag-red-fg)' }}
					>
						{dueStr}
					</span>
				)}

				{variant === 'deadline' && dueStr && dLeft !== null && (
					<span
						className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums"
						style={{
							backgroundColor: dLeft <= 3 ? 'var(--gl-tag-red-bg)' : 'var(--gl-tag-orange-bg)',
							color: dLeft <= 3 ? 'var(--gl-tag-red-fg)' : 'var(--gl-tag-orange-fg)',
						}}
					>
						{dLeft === 1 ? 'Tomorrow' : `D-${dLeft}`} · {dueStr}
					</span>
				)}

				{priorityVal && (
					<SemanticBadge
						label={priorityOpt?.label ?? priorityVal}
						color={priorityOpt?.color ?? pickDeterministicColor(priorityVal)}
					/>
				)}
			</div>
		);
	};

	const renderExternalRow = (ev: ExternalCalendarEvent, isUpcomingDeadline: boolean) => {
		const dLeft = isUpcomingDeadline ? daysUntil(todayIso, ev.date) : null;
		return (
			<div
				key={`ext-${ev.calendarId}-${ev.uid}-${ev.date}`}
				className="flex items-center gap-2.5 rounded-md px-2.5 py-1.5 transition-colors hover:bg-[var(--gl-surface-hover)]"
			>
				<span
					className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
					style={{ backgroundColor: `var(--gl-tag-${ev.color}-fg)` }}
					title={ev.calendarName}
				/>
				{isUpcomingDeadline && (
					<Flag className="h-3 w-3 shrink-0" style={{ color: 'var(--gl-tag-red-fg)' }} />
				)}
				<div className="min-w-0 flex-1 truncate text-[13px]">
					{ev.startTime && (
						<span className="mr-1.5 text-[11px] tabular-nums" style={{ color: 'var(--gl-text-muted)' }}>
							{ev.startTime}
						</span>
					)}
					<span>{ev.title}</span>
				</div>
				{isUpcomingDeadline && dLeft !== null && (
					<span
						className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums"
						style={{
							backgroundColor: dLeft <= 3 ? 'var(--gl-tag-red-bg)' : 'var(--gl-tag-orange-bg)',
							color: dLeft <= 3 ? 'var(--gl-tag-red-fg)' : 'var(--gl-tag-orange-fg)',
						}}
					>
						{dLeft === 1 ? 'Tomorrow' : `D-${dLeft}`} · {ev.date}
					</span>
				)}
				<SemanticBadge label={ev.calendarName} color={ev.color} />
				{ev.url && (
					<a
						href={ev.url}
						target="_blank"
						rel="noopener noreferrer"
						className="gl-flat-icon"
						title="Open external event link"
						onClick={(e) => e.stopPropagation()}
					>
						<ExternalLink className="h-3 w-3" />
					</a>
				)}
			</div>
		);
	};

	const hasTodaySection =
		overdueItems.length > 0 || todayItems.length > 0 || todayExternalEvents.length > 0;
	const hasDeadlineSection =
		upcomingDeadlines.length > 0 || upcomingExternalDeadlines.length > 0;
	const deadlineSectionLabel =
		deadlineRangeDays > 0
			? `Upcoming Deadlines (Next ${deadlineRangeDays}d)`
			: 'Upcoming Deadlines';

	return (
		<div
			ref={containerRef}
			tabIndex={0}
			onClick={() => setSelectedId(null)}
			onKeyDown={handleKeyDown}
			className="flex flex-col px-2.5 py-2 outline-none"
		>
			{/* Header progress strip */}
			<div className="mb-2 flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-2 text-xs">
					<span className="font-semibold tabular-nums">{todayIso}</span>
					<span style={{ color: 'var(--gl-text-muted)' }}>
						{doneCount}/{todayItems.length} done ({pct}%)
					</span>
				</div>

				<div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
					{/* Subscribe to specific Calendars by pasting Calendar IDs */}
					<Popover.Root>
						<Popover.Trigger asChild>
							<div
								role="button"
								tabIndex={0}
								data-active={subscribedIds.length > 0 ? 'true' : undefined}
								className="gl-flat text-[11px]"
								title="Subscribe to specific Gridline Calendars (paste Calendar IDs)"
							>
								<CalendarSync className={`h-3 w-3 ${syncingExt ? 'animate-spin' : ''}`} />
								<span>Calendars ({subscribedIds.length})</span>
							</div>
						</Popover.Trigger>
						<Popover.Portal container={portalContainer}>
							<Popover.Content className="gl-popover w-80 space-y-2.5 p-3" align="end" sideOffset={6}>
								<div className="flex items-center justify-between">
									<span className="text-xs font-semibold">Subscribed Calendars</span>
									{subscribedIds.length > 0 && (
										<div
											role="button"
											tabIndex={0}
											onClick={() => void loadSubscribedExternalEvents(true)}
											className="gl-flat text-[11px]"
											title="Refresh external events from subscribed calendars"
										>
											<RefreshCw className={`h-3 w-3 ${syncingExt ? 'animate-spin' : ''}`} />
											<span>Refresh</span>
										</div>
									)}
								</div>

								<div className="flex items-center gap-1.5">
									<input
										type="text"
										value={pasteCalId}
										onChange={(e) => setPasteCalId(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === 'Enter') {
												e.preventDefault();
												handleSubscribeCalendar();
											}
										}}
										placeholder="Paste Calendar ID (e.g. calendar-abc123)…"
										className="min-w-0 flex-1 rounded border outline-none"
										style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
									/>
									<div
										role="button"
										tabIndex={0}
										onClick={handleSubscribeCalendar}
										className="gl-flat gl-control-btn border"
										data-active="true"
										style={{ borderColor: 'var(--gl-accent-border)' }}
									>
										<Plus className="h-3.5 w-3.5" />
										<span>Add</span>
									</div>
								</div>

								{subscribedIds.length === 0 ? (
									<div className="py-2 text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
										點擊任一 Calendar 右上角的 <strong>ID</strong> 按鈕複製 ID，再貼上到這裡即可訂閱該月曆的任務與外來事件。
									</div>
								) : (
									<div className="space-y-1">
										{subscribedIds.map((calId) => {
											const meta = resolvedCalendars.find((m) => m.id === calId);
											return (
												<div
													key={calId}
													className="flex items-center justify-between gap-2 rounded px-2 py-1 text-xs"
													style={{ backgroundColor: 'var(--gl-surface)' }}
												>
													<div className="min-w-0 flex-1">
														<div className="truncate font-medium">
															{meta?.name ?? calId}
															{meta && !meta.found && (
																<span
																	className="ml-1.5 text-[10px]"
																	style={{ color: 'var(--gl-tag-red-fg)' }}
																>
																	(Not found)
																</span>
															)}
														</div>
														<div
															className="truncate text-[10.5px]"
															style={{ color: 'var(--gl-text-faint)' }}
														>
															{calId}
															{meta && meta.externalSources.length > 0
																? ` · ${meta.externalSources.length} external feed(s)`
																: ''}
														</div>
													</div>
													<div
														role="button"
														tabIndex={0}
														onClick={() => handleUnsubscribeCalendar(calId)}
														className="gl-flat-icon"
														title="Unsubscribe calendar"
													>
														<X className="h-3.5 w-3.5" />
													</div>
												</div>
											);
										})}
									</div>
								)}
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>

					<div
						role="button"
						tabIndex={0}
						data-active={view.includeOverdue ? 'true' : undefined}
						onClick={() =>
							onUpdateView((v) => ({ ...v, includeOverdue: !v.includeOverdue }))
						}
						className="gl-flat text-[11px]"
					>
						<CalendarClock className="h-3 w-3" />
						<span>Overdue ({overdueItems.length})</span>
					</div>

					{onReferenceExisting ? (
						<NodeCreateOrReferencePopover
							referenceableNodes={referenceableNodes}
							placeholder="Add or reference today's task…"
							onCreateNew={(title) =>
								onCreateRecord({ due: todayIso, taskMode: 'todo' }, title)
							}
							onReferenceExisting={(nodeId) => onReferenceExisting(nodeId, { due: todayIso })}
							trigger={
								<div role="button" tabIndex={0} className="gl-flat text-[11px]">
									<Plus className="h-3 w-3" />
									<span>Today</span>
								</div>
							}
						/>
					) : (
						<div
							role="button"
							tabIndex={0}
							onClick={() => onCreateRecord({ due: todayIso, taskMode: 'todo' })}
							className="gl-flat text-[11px]"
						>
							<Plus className="h-3 w-3" />
							<span>Today</span>
						</div>
					)}
				</div>
			</div>

			{/* Progress bar */}
			<div
				className="mb-2.5 h-1.5 w-full overflow-hidden rounded-full"
				style={{ backgroundColor: 'var(--gl-border)' }}
			>
				<div
					className="h-full rounded-full transition-all"
					style={{
						width: `${pct}%`,
						backgroundColor: pct === 100 ? 'var(--gl-tag-green-fg)' : 'var(--gl-accent)',
					}}
				/>
			</div>

			{/* Today & Overdue Tasks + Subscribed External Events */}
			{!hasTodaySection && !hasDeadlineSection ? (
				<div className="py-6 text-center text-xs" style={{ color: 'var(--gl-text-faint)' }}>
					{subscribedIds.length === 0
						? '尚未訂閱任何 Calendar。請從目標 Calendar 右上角點擊「ID」複製後，點上方「Calendars」貼上訂閱。'
						: `No tasks or external events for today (${todayIso}) and no upcoming deadlines.`}
				</div>
			) : (
				<>
					{hasTodaySection && (
						<div className="space-y-0.5">
							{overdueItems.map((rec) => renderRow(rec, 'overdue'))}
							{todayItems.map((rec) => renderRow(rec, 'today'))}
							{todayExternalEvents.map((ev) => renderExternalRow(ev, false))}
						</div>
					)}

					{/* Clean divider separating Today's TODOs and Upcoming Deadlines */}
					{hasTodaySection && hasDeadlineSection && (
						<div
							className="my-2.5 flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-wider"
							style={{ color: 'var(--gl-text-faint)' }}
						>
							<div className="h-px flex-1" style={{ backgroundColor: 'var(--gl-border)' }} />
							<span>{deadlineSectionLabel}</span>
							<div className="h-px flex-1" style={{ backgroundColor: 'var(--gl-border)' }} />
						</div>
					)}

					{hasDeadlineSection && (
						<div className="space-y-0.5">
							{!hasTodaySection && (
								<div
									className="mb-1 px-2 text-[10.5px] font-semibold uppercase tracking-wider"
									style={{ color: 'var(--gl-text-faint)' }}
								>
									{deadlineSectionLabel}
								</div>
							)}
							{upcomingDeadlines.map((rec) => renderRow(rec, 'deadline'))}
							{upcomingExternalDeadlines.map((ev) => renderExternalRow(ev, true))}
						</div>
					)}
				</>
			)}
		</div>
	);
};
