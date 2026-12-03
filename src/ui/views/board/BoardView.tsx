import React, { useId, useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
	ArrowLeft,
	ArrowRight,
	Calendar as CalendarIcon,
	MoreHorizontal,
	Plus,
	Trash2,
} from 'lucide-react';
import {
	SEMANTIC_COLORS,
	pickDeterministicColor,
	type BoardViewConfig,
	type NotePreviewBridge,
	type PropertyPatch,
	type PropertySchema,
	type RecordItem,
	type SelectOption,
	type SemanticColor,
} from '@core/index';
import { RichWikilinkText } from '@ui/components/RichWikilinkText';
import { SemanticBadge } from '@ui/editors/InlinePropertyEditors';
import { NodeCreateOrReferencePopover } from '@ui/components/NodeCreateOrReferencePopover';
import { getGridlinePortalContainer } from '@ui/components/portal';

export interface BoardViewProps {
	records: RecordItem[];
	referenceableNodes?: RecordItem[];
	schemas: PropertySchema[];
	view: BoardViewConfig;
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
	onUpdateSchema(updater: (schemas: PropertySchema[]) => PropertySchema[]): void;
}

export const BoardView: React.FC<BoardViewProps> = ({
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
	onUpdateSchema,
}) => {
	const instanceId = useId();
	const containerRef = useRef<HTMLDivElement>(null);
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	const [dragOverCol, setDragOverCol] = useState<string | null>(null);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [addColOpen, setAddColOpen] = useState(false);
	const [newColLabel, setNewColLabel] = useState('');
	const [newColColor, setNewColColor] = useState<SemanticColor>('blue');

	const groupSchema = useMemo(
		() => schemas.find((s) => s.id === view.groupByPropertyId) ?? schemas.find((s) => s.id === 'status'),
		[schemas, view.groupByPropertyId],
	);
	const prioritySchema = useMemo(() => schemas.find((s) => s.id === 'priority'), [schemas]);
	const groupKey = groupSchema?.key ?? view.groupByPropertyId;

	const columns: SelectOption[] = useMemo(() => {
		if (groupSchema?.options && groupSchema.options.length > 0) {
			return groupSchema.options;
		}
		return [
			{ value: 'todo', label: 'Todo', color: 'gray' },
			{ value: 'doing', label: 'Doing', color: 'blue' },
			{ value: 'done', label: 'Done', color: 'green' },
		];
	}, [groupSchema]);

	const cardsByCol = useMemo(() => {
		const map = new Map<string, RecordItem[]>();
		for (const col of columns) map.set(col.value, []);
		const fallbackKey = columns[0]?.value ?? 'todo';

		for (const rec of records) {
			const val = typeof rec.properties[groupKey] === 'string' ? String(rec.properties[groupKey]) : '';
			if (map.has(val)) {
				map.get(val)!.push(rec);
			} else {
				map.get(fallbackKey)?.push(rec);
			}
		}
		return map;
	}, [records, columns, groupKey]);

	const mutateColumns = (updater: (opts: SelectOption[]) => SelectOption[]) => {
		const targetId = groupSchema?.id ?? view.groupByPropertyId;
		onUpdateSchema((prev) =>
			prev.map((s) => (s.id === targetId ? { ...s, options: updater(s.options ?? columns) } : s)),
		);
	};

	const handleAddColumn = () => {
		const label = newColLabel.trim();
		if (!label) return;
		const value = label.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '_') || `col_${Date.now()}`;
		mutateColumns((opts) =>
			opts.some((o) => o.value === value)
				? opts
				: [...opts, { value, label, color: newColColor }],
		);
		setNewColLabel('');
		setAddColOpen(false);
	};

	const handleDragStart = (recordId: string, e: React.DragEvent) => {
		e.dataTransfer.setData('application/x-gridline-board', JSON.stringify({ instanceId, recordId }));
		e.dataTransfer.effectAllowed = 'move';
	};

	const handleDropOnColumn = (colValue: string, colLabel: string, e: React.DragEvent) => {
		e.preventDefault();
		setDragOverCol(null);
		const raw = e.dataTransfer.getData('application/x-gridline-board');
		if (!raw) return;
		try {
			const parsed = JSON.parse(raw) as { instanceId: string; recordId: string };
			if (parsed.instanceId !== instanceId) return;
			onPatchRecord(parsed.recordId, { [groupKey]: colValue }, `Moved to ${colLabel}`);
		} catch {
			// Ignore
		}
	};

	const handleKeyDown = (e: React.KeyboardEvent) => {
		if (!selectedId) return;
		const rec = records.find((r) => r.id === selectedId);
		if (!rec) return;
		if (e.key === 'Enter') {
			e.preventDefault();
			onOpenSidePeek(rec.id);
		} else if (e.key === ' ') {
			e.preventDefault();
			const next = rec.properties.status === 'done' ? 'todo' : 'done';
			onPatchRecord(rec.id, { status: next }, `Mark ${next}`);
		} else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey && !e.altKey) {
			e.preventDefault();
			const next = rec.properties.collapsed !== true;
			onPatchRecord(rec.id, { collapsed: next }, next ? 'Collapse card' : 'Expand card');
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && onDeleteRecords) {
			e.preventDefault();
			onDeleteRecords([rec.id]);
			setSelectedId(null);
		} else if (e.key === 'Escape') {
			setSelectedId(null);
		}
	};

	return (
		<div
			ref={containerRef}
			tabIndex={0}
			onClick={() => setSelectedId(null)}
			onKeyDown={handleKeyDown}
			className="flex w-full items-start gap-3 overflow-x-auto p-2.5 outline-none"
		>
			{columns.map((col, colIdx) => {
				const cards = cardsByCol.get(col.value) ?? [];
				const isOver = dragOverCol === col.value;

				return (
					<div
						key={col.value}
						onDragOver={(e) => {
							e.preventDefault();
							if (dragOverCol !== col.value) setDragOverCol(col.value);
						}}
						onDragLeave={() => {
							if (dragOverCol === col.value) setDragOverCol(null);
						}}
						onDrop={(e) => handleDropOnColumn(col.value, col.label ?? col.value, e)}
						className={`flex w-64 shrink-0 flex-col rounded-md border p-2 transition-colors ${
							isOver ? 'gl-cal-drop-active' : ''
						}`}
						style={{
							borderColor: 'var(--gl-border)',
							backgroundColor: 'var(--gl-surface)',
						}}
					>
						{/* Column Header */}
						<div className="mb-2 flex items-center justify-between gap-1">
							<div className="flex min-w-0 items-center gap-1.5">
								<SemanticBadge label={col.label ?? col.value} color={col.color} />
								<span className="text-[11px] tabular-nums" style={{ color: 'var(--gl-text-faint)' }}>
									{cards.length}
								</span>
							</div>

							<Popover.Root>
								<Popover.Trigger asChild>
									<div
										role="button"
										tabIndex={0}
										onClick={(e) => e.stopPropagation()}
										className="gl-flat-icon"
										title="Column settings"
									>
										<MoreHorizontal className="h-3.5 w-3.5" />
									</div>
								</Popover.Trigger>
								<Popover.Portal container={portalContainer}>
									<Popover.Content
										className="gl-popover w-56 space-y-2 p-2.5 text-xs"
										align="end"
										onClick={(e) => e.stopPropagation()}
									>
										<label className="block">
											<span className="text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
												Column Name
											</span>
											<input
												type="text"
												value={col.label ?? col.value}
												onChange={(e) => {
													const nextLabel = e.target.value;
													mutateColumns((opts) =>
														opts.map((o) =>
															o.value === col.value ? { ...o, label: nextLabel } : o,
														),
													);
												}}
												className="mt-0.5 w-full rounded border px-2 py-1 text-xs outline-none"
												style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
											/>
										</label>

										<div className="flex items-center gap-1">
											{SEMANTIC_COLORS.map((c) => (
												<div
													key={c}
													role="button"
													tabIndex={0}
													onClick={() =>
														mutateColumns((opts) =>
															opts.map((o) => (o.value === col.value ? { ...o, color: c } : o)),
														)
													}
													className="h-4 w-4 cursor-pointer rounded-full"
													style={{
														backgroundColor: `var(--gl-tag-${c}-fg)`,
														outline: col.color === c ? '2px solid var(--gl-text)' : 'none',
														outlineOffset: 1,
													}}
												/>
											))}
										</div>

										<div className="flex items-center justify-between border-t pt-1.5" style={{ borderColor: 'var(--gl-border)' }}>
											<div className="flex items-center gap-1">
												<div
													role="button"
													tabIndex={0}
													aria-disabled={colIdx === 0}
													onClick={() => {
														if (colIdx === 0) return;
														mutateColumns((opts) => {
															const copy = [...opts];
															[copy[colIdx - 1], copy[colIdx]] = [copy[colIdx], copy[colIdx - 1]];
															return copy;
														});
													}}
													className="gl-flat-icon"
													title="Move left"
												>
													<ArrowLeft className="h-3.5 w-3.5" />
												</div>
												<div
													role="button"
													tabIndex={0}
													aria-disabled={colIdx === columns.length - 1}
													onClick={() => {
														if (colIdx === columns.length - 1) return;
														mutateColumns((opts) => {
															const copy = [...opts];
															[copy[colIdx], copy[colIdx + 1]] = [copy[colIdx + 1], copy[colIdx]];
															return copy;
														});
													}}
													className="gl-flat-icon"
													title="Move right"
												>
													<ArrowRight className="h-3.5 w-3.5" />
												</div>
											</div>
											{columns.length > 1 && (
												<div
													role="button"
													tabIndex={0}
													onClick={() =>
														mutateColumns((opts) => opts.filter((o) => o.value !== col.value))
													}
													className="gl-flat"
													style={{ color: 'var(--gl-tag-red-fg)' }}
												>
													<Trash2 className="h-3 w-3" />
													<span>Delete</span>
												</div>
											)}
										</div>
									</Popover.Content>
								</Popover.Portal>
							</Popover.Root>
						</div>

						{/* Cards */}
						<div className="min-h-[80px] space-y-2">
							{cards.map((rec) => {
								const isSelected = selectedId === rec.id;
								const isCollapsed = rec.properties.collapsed === true;
								const priorityVal = typeof rec.properties.priority === 'string' ? rec.properties.priority : '';
								const priorityOpt = prioritySchema?.options?.find((o) => o.value === priorityVal);
								const dueStr = typeof rec.properties.due === 'string' ? rec.properties.due.slice(0, 10) : '';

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
										className="group cursor-grab rounded-md border p-2.5 text-xs active:cursor-grabbing"
										style={{
											backgroundColor: 'var(--gl-surface-elevated)',
											borderColor: isSelected ? 'var(--gl-accent)' : 'var(--gl-border)',
											boxShadow: 'var(--gl-shadow-sm)',
										}}
									>
										<div className="font-medium leading-snug">
											{isCollapsed ? (
												<>
													<span className="tracking-widest group-hover:hidden" style={{ color: 'var(--gl-text-faint)' }}>
														•••
													</span>
													<span className="hidden group-hover:inline">
														<RichWikilinkText text={rec.name} previewBridge={previewBridge} />
													</span>
												</>
											) : (
												<RichWikilinkText text={rec.name} previewBridge={previewBridge} />
											)}
										</div>

										{!isCollapsed && (priorityVal || dueStr) && (
											<div className="mt-2 flex flex-wrap items-center gap-1.5">
												{priorityVal && (
													<SemanticBadge
														label={priorityOpt?.label ?? priorityVal}
														color={priorityOpt?.color ?? pickDeterministicColor(priorityVal)}
													/>
												)}
												{dueStr && (
													<span
														className="inline-flex items-center gap-1 text-[11px] tabular-nums"
														style={{ color: 'var(--gl-text-muted)' }}
													>
														<CalendarIcon className="h-3 w-3 opacity-60" />
														{dueStr}
													</span>
												)}
											</div>
										)}
									</div>
								);
							})}
						</div>

						{/* Per-Column Add or Reference Card */}
						<div className="mt-2" onClick={(e) => e.stopPropagation()}>
							{onReferenceExisting ? (
								<NodeCreateOrReferencePopover
									referenceableNodes={referenceableNodes}
									placeholder={`Add or reference in ${col.label ?? col.value}…`}
									align="start"
									onCreateNew={(title) => onCreateRecord({ [groupKey]: col.value }, title)}
									onReferenceExisting={(nodeId) =>
										onReferenceExisting(nodeId, { [groupKey]: col.value })
									}
									trigger={
										<div role="button" tabIndex={0} className="gl-flat w-full">
											<Plus className="h-3.5 w-3.5" />
											<span>Add card</span>
										</div>
									}
								/>
							) : (
								<div
									role="button"
									tabIndex={0}
									onClick={() => onCreateRecord({ [groupKey]: col.value })}
									className="gl-flat w-full"
								>
									<Plus className="h-3.5 w-3.5" />
									<span>Add card</span>
								</div>
							)}
						</div>
					</div>
				);
			})}

			{/* + Add Column */}
			<Popover.Root open={addColOpen} onOpenChange={setAddColOpen}>
				<Popover.Trigger asChild>
					<div
						role="button"
						tabIndex={0}
						onClick={(e) => e.stopPropagation()}
						className="gl-flat shrink-0 border border-dashed px-3 py-2"
						style={{ borderColor: 'var(--gl-border)' }}
					>
						<Plus className="h-3.5 w-3.5" />
						<span>Add column</span>
					</div>
				</Popover.Trigger>
				<Popover.Portal container={portalContainer}>
					<Popover.Content
						className="gl-popover w-60 space-y-2 p-3 text-xs"
						align="start"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="font-semibold">New Board Column</div>
						<input
							type="text"
							value={newColLabel}
							onChange={(e) => setNewColLabel(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === 'Enter') {
									e.preventDefault();
									handleAddColumn();
								}
							}}
							placeholder="Column name (e.g. Review)"
							className="w-full rounded border px-2 py-1 text-xs outline-none"
							style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
							autoFocus
						/>
						<div className="flex items-center gap-1">
							{SEMANTIC_COLORS.map((c) => (
								<div
									key={c}
									role="button"
									tabIndex={0}
									onClick={() => setNewColColor(c)}
									className="h-4 w-4 cursor-pointer rounded-full"
									style={{
										backgroundColor: `var(--gl-tag-${c}-fg)`,
										outline: newColColor === c ? '2px solid var(--gl-text)' : 'none',
										outlineOffset: 1,
									}}
								/>
							))}
						</div>
						<div
							role="button"
							tabIndex={0}
							onClick={handleAddColumn}
							className="gl-flat-accent w-full justify-center"
						>
							Create Column
						</div>
					</Popover.Content>
				</Popover.Portal>
			</Popover.Root>
		</div>
	);
};
