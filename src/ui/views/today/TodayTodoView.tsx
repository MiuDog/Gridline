import React, { useMemo, useRef, useState } from 'react';
import { CalendarClock, Check, Flag, Plus, Repeat } from 'lucide-react';
import {
	pickDeterministicColor,
	type NotePreviewBridge,
	type PropertyPatch,
	type PropertySchema,
	type RecordItem,
	type TodayViewConfig,
} from '@core/index';
import { RichWikilinkText } from '@ui/components/RichWikilinkText';
import { SemanticBadge } from '@ui/editors/InlinePropertyEditors';
import { NodeCreateOrReferencePopover } from '@ui/components/NodeCreateOrReferencePopover';
import { getCompletedDates } from '@ui/views/hobby/HobbyListView';

export interface TodayTodoViewProps {
	records: RecordItem[];
	referenceableNodes?: RecordItem[];
	schemas: PropertySchema[];
	view: TodayViewConfig;
	/** Number of days ahead to show upcoming deadline tasks (0 = all upcoming). */
	deadlineRangeDays?: number;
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
	records,
	referenceableNodes = [],
	schemas,
	view,
	deadlineRangeDays = 7,
	previewBridge,
	onOpenSidePeek,
	onPatchRecord,
	onDeleteRecords,
	onCreateRecord,
	onReferenceExisting,
	onUpdateView,
}) => {
	const containerRef = useRef<HTMLDivElement>(null);
	const todayDate = useMemo(() => new Date(), []);
	const todayIso = useMemo(() => getTodayIso(), []);
	const [selectedId, setSelectedId] = useState<string | null>(null);

	const prioritySchema = useMemo(() => schemas.find((s) => s.id === 'priority'), [schemas]);

	const { todayItems, overdueItems, upcomingDeadlines } = useMemo(() => {
		const todayList: RecordItem[] = [];
		const overdueList: RecordItem[] = [];
		const deadlineList: RecordItem[] = [];

		for (const rec of records) {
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
		};
	}, [records, todayDate, todayIso, view.includeOverdue, deadlineRangeDays]);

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

	const hasTodaySection = overdueItems.length > 0 || todayItems.length > 0;
	const hasDeadlineSection = upcomingDeadlines.length > 0;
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

			{/* Today & Overdue Tasks */}
			{!hasTodaySection && !hasDeadlineSection ? (
				<div className="py-6 text-center text-xs" style={{ color: 'var(--gl-text-faint)' }}>
					No tasks for today ({todayIso}) and no upcoming deadlines.
				</div>
			) : (
				<>
					{hasTodaySection && (
						<div className="space-y-0.5">
							{overdueItems.map((rec) => renderRow(rec, 'overdue'))}
							{todayItems.map((rec) => renderRow(rec, 'today'))}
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
						</div>
					)}
				</>
			)}
		</div>
	);
};
