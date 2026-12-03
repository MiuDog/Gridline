import React, { useMemo, useRef, useState } from 'react';
import { CalendarClock, Check, Plus } from 'lucide-react';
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

export interface TodayTodoViewProps {
	records: RecordItem[];
	referenceableNodes?: RecordItem[];
	schemas: PropertySchema[];
	view: TodayViewConfig;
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

function getTodayIso(): string {
	const d = new Date();
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

export const TodayTodoView: React.FC<TodayTodoViewProps> = ({
	records,
	referenceableNodes = [],
	schemas,
	view,
	previewBridge,
	onOpenSidePeek,
	onPatchRecord,
	onDeleteRecords,
	onCreateRecord,
	onReferenceExisting,
	onUpdateView,
}) => {
	const containerRef = useRef<HTMLDivElement>(null);
	const todayIso = useMemo(() => getTodayIso(), []);
	const [selectedId, setSelectedId] = useState<string | null>(null);

	const prioritySchema = useMemo(() => schemas.find((s) => s.id === 'priority'), [schemas]);

	const { todayItems, overdueItems } = useMemo(() => {
		const todayList: RecordItem[] = [];
		const overdueList: RecordItem[] = [];

		for (const rec of records) {
			const due = typeof rec.properties.due === 'string' ? rec.properties.due.slice(0, 10) : '';
			const start = typeof rec.properties.start === 'string' ? rec.properties.start.slice(0, 10) : '';
			const isDone = rec.properties.status === 'done';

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

		// Undone first, done last
		todayList.sort((a, b) => Number(a.properties.status === 'done') - Number(b.properties.status === 'done'));
		return { todayItems: todayList, overdueItems: overdueList };
	}, [records, todayIso, view.includeOverdue]);

	const allVisible = useMemo(() => [...overdueItems, ...todayItems], [overdueItems, todayItems]);
	const doneCount = todayItems.filter((r) => r.properties.status === 'done').length;
	const pct = todayItems.length === 0 ? 0 : Math.round((doneCount / todayItems.length) * 100);

	const toggleDone = (rec: RecordItem) => {
		const next = rec.properties.status === 'done' ? 'todo' : 'done';
		onPatchRecord(rec.id, { status: next }, next === 'done' ? `Completed "${rec.name}"` : `Reopened "${rec.name}"`);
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

	const renderRow = (rec: RecordItem, isOverdue = false) => {
		const isDone = rec.properties.status === 'done';
		const isSelected = selectedId === rec.id;
		const priorityVal = typeof rec.properties.priority === 'string' ? rec.properties.priority : '';
		const priorityOpt = prioritySchema?.options?.find((o) => o.value === priorityVal);
		const dueStr = typeof rec.properties.due === 'string' ? rec.properties.due.slice(0, 10) : '';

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

				<div className={`min-w-0 flex-1 truncate text-[13px] ${isDone ? 'line-through opacity-55' : ''}`}>
					<RichWikilinkText text={rec.name} previewBridge={previewBridge} />
				</div>

				{isOverdue && dueStr && (
					<span
						className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] tabular-nums"
						style={{ backgroundColor: 'var(--gl-tag-red-bg)', color: 'var(--gl-tag-red-fg)' }}
					>
						{dueStr}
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
							onCreateNew={(title) => onCreateRecord({ due: todayIso }, title)}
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
							onClick={() => onCreateRecord({ due: todayIso })}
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

			{/* Items */}
			{allVisible.length === 0 ? (
				<div className="py-6 text-center text-xs" style={{ color: 'var(--gl-text-faint)' }}>
					No tasks scheduled for today ({todayIso}). Tasks added on any Calendar for today appear here automatically.
				</div>
			) : (
				<div className="space-y-0.5">
					{overdueItems.map((rec) => renderRow(rec, true))}
					{todayItems.map((rec) => renderRow(rec, false))}
				</div>
			)}
		</div>
	);
};
