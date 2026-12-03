import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
	flexRender,
	getCoreRowModel,
	useReactTable,
	type ColumnDef,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import * as Popover from '@radix-ui/react-popover';
import {
	ChevronDown,
	ChevronRight,
	FileText,
	PanelRightOpen,
	Plus,
	Trash2,
} from 'lucide-react';
import {
	computeAggregation,
	groupRecords,
	type AggregationType,
	type PropertyPatch,
	type PropertySchema,
	type RecordItem,
	type SelectOption,
	type TableViewConfig,
} from '@core/index';
import { InlinePropertyEditor } from '@ui/editors/InlinePropertyEditors';
import { getGridlinePortalContainer } from '@ui/components/portal';

export interface TableViewProps {
	records: RecordItem[];
	allRecords: RecordItem[];
	schemas: PropertySchema[];
	view: TableViewConfig;
	selectedIds: string[];
	autoHeight?: boolean;
	maxHeight?: number;
	onToggleSelect(recordId: string): void;
	onSetSelectedIds(ids: string[]): void;
	onOpenSidePeek(recordId: string): void;
	onPatchRecord(recordId: string, patch: PropertyPatch, label?: string): void;
	onBatchPatch(items: Array<{ recordId: string; patch: PropertyPatch }>, label?: string): void;
	onDeleteRecords(recordIds: string[]): void;
	onCreateRecord(extraProps?: Record<string, string | number | boolean | null>): void;
	onUpdateView(updater: (view: TableViewConfig) => TableViewConfig): void;
	onAddSelectOption(schemaId: string, option: SelectOption): void;
}

const AGGREGATION_OPTIONS: Array<{ value: AggregationType; label: string }> = [
	{ value: 'none', label: 'None' },
	{ value: 'count', label: 'Count all' },
	{ value: 'count_not_empty', label: 'Count filled' },
	{ value: 'count_empty', label: 'Count empty' },
	{ value: 'sum', label: 'Sum' },
	{ value: 'avg', label: 'Average' },
	{ value: 'min', label: 'Min' },
	{ value: 'max', label: 'Max' },
	{ value: 'percent_checked', label: '% Checked' },
];

export const TableView: React.FC<TableViewProps> = ({
	records,
	allRecords,
	schemas,
	view,
	selectedIds,
	autoHeight = true,
	maxHeight,
	onToggleSelect,
	onSetSelectedIds,
	onOpenSidePeek,
	onPatchRecord,
	onBatchPatch,
	onDeleteRecords,
	onCreateRecord,
	onUpdateView,
	onAddSelectOption,
}) => {
	const schemaMap = useMemo(() => new Map(schemas.map((s) => [s.id, s])), [schemas]);
	const [focusCoord, setFocusCoord] = useState<{ row: number; col: number } | null>(null);
	const [editingCoord, setEditingCoord] = useState<{ row: number; col: number } | null>(null);
	const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
		() => new Set(view.groupBy?.collapsedKeys ?? []),
	);
	const scrollContainerRef = useRef<HTMLDivElement>(null);
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	const visibleColumns = useMemo(() => {
		const configured = view.columns
			.filter((c) => c.visible && schemaMap.has(c.propertyId))
			.map((c) => ({ config: c, schema: schemaMap.get(c.propertyId)! }));
		if (configured.length > 0) return configured;
		return schemas.map((s) => ({
			config: {
				propertyId: s.id,
				width: s.id === 'title' ? 260 : 132,
				visible: true,
				aggregation: 'none' as AggregationType,
			},
			schema: s,
		}));
	}, [view.columns, schemaMap, schemas]);

	const groups = useMemo(
		() => groupRecords(records, view.groupBy, schemaMap),
		[records, view.groupBy, schemaMap],
	);

	// Flatten visible rows for keyboard navigation & virtualization
	type FlatRow =
		| { kind: 'group'; key: string; label: string; count: number }
		| { kind: 'record'; record: RecordItem; flatIndex: number };

	const flatRows = useMemo<FlatRow[]>(() => {
		if (!view.groupBy) {
			return records.map((record, idx) => ({ kind: 'record', record, flatIndex: idx }));
		}
		const out: FlatRow[] = [];
		let recIdx = 0;
		for (const g of groups) {
			out.push({ kind: 'group', key: g.key, label: g.label, count: g.records.length });
			if (!collapsedGroups.has(g.key)) {
				for (const r of g.records) {
					out.push({ kind: 'record', record: r, flatIndex: recIdx++ });
				}
			}
		}
		return out;
	}, [records, view.groupBy, groups, collapsedGroups]);

	const flatRecordsOnly = useMemo(
		() =>
			flatRows
				.filter((r): r is Extract<FlatRow, { kind: 'record' }> => r.kind === 'record')
				.map((r) => r.record),
		[flatRows],
	);

	const shouldVirtualize = !autoHeight || flatRows.length > 60 || maxHeight !== undefined;

	const rowVirtualizer = useVirtualizer({
		count: flatRows.length,
		getScrollElement: () => scrollContainerRef.current,
		estimateSize: (index) => (flatRows[index]?.kind === 'group' ? 34 : 38),
		overscan: 12,
		enabled: shouldVirtualize,
	});

	const handleStartResize = useCallback(
		(propertyId: string, startWidth: number, e: React.MouseEvent) => {
			e.preventDefault();
			e.stopPropagation();
			const startX = e.clientX;
			const onMove = (moveEv: MouseEvent) => {
				const nextWidth = Math.max(72, Math.min(540, startWidth + (moveEv.clientX - startX)));
				onUpdateView((v) => ({
					...v,
					columns: v.columns.map((c) =>
						c.propertyId === propertyId ? { ...c, width: Math.round(nextWidth) } : c,
					),
				}));
			};
			const onUp = () => {
				window.removeEventListener('mousemove', onMove);
				window.removeEventListener('mouseup', onUp);
			};
			window.addEventListener('mousemove', onMove);
			window.addEventListener('mouseup', onUp);
		},
		[onUpdateView],
	);

	// TanStack Table column model
	const tableColumns = useMemo<ColumnDef<RecordItem>[]>(() => {
		return visibleColumns.map(({ config, schema }) => ({
			id: schema.id,
			header: () => schema.label,
			size: config.width,
			accessorFn: (row) => row.properties[schema.key ?? schema.id],
		}));
	}, [visibleColumns]);

	const table = useReactTable({
		data: flatRecordsOnly,
		columns: tableColumns,
		getCoreRowModel: getCoreRowModel(),
	});

	const allSelected =
		flatRecordsOnly.length > 0 && flatRecordsOnly.every((r) => selectedIds.includes(r.id));

	const handleGridKeyDown = (e: React.KeyboardEvent) => {
		if (!focusCoord) return;
		if (editingCoord) {
			if (e.key === 'Escape') {
				setEditingCoord(null);
			}
			return;
		}
		const maxRow = flatRecordsOnly.length - 1;
		const maxCol = visibleColumns.length - 1;
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			setFocusCoord({ row: Math.min(maxRow, focusCoord.row + 1), col: focusCoord.col });
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			setFocusCoord({ row: Math.max(0, focusCoord.row - 1), col: focusCoord.col });
		} else if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
			e.preventDefault();
			setFocusCoord({ row: focusCoord.row, col: Math.min(maxCol, focusCoord.col + 1) });
		} else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
			e.preventDefault();
			setFocusCoord({ row: focusCoord.row, col: Math.max(0, focusCoord.col - 1) });
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const colSchema = visibleColumns[focusCoord.col]?.schema;
			const rec = flatRecordsOnly[focusCoord.row];
			if (colSchema?.type === 'title' && rec) {
				onOpenSidePeek(rec.id);
			} else {
				setEditingCoord(focusCoord);
			}
		} else if (e.key === ' ' && visibleColumns[focusCoord.col]?.schema.type === 'title') {
			e.preventDefault();
			const rec = flatRecordsOnly[focusCoord.row];
			if (rec) onOpenSidePeek(rec.id);
		} else if (e.key === 'Escape') {
			setFocusCoord(null);
		}
	};

	const totalTableWidth =
		40 + visibleColumns.reduce((sum, c) => sum + c.config.width, 0);

	const virtualItems = shouldVirtualize
		? rowVirtualizer.getVirtualItems()
		: flatRows.map((_, index) => ({ index, start: 0, end: 0 }));
	const paddingTop = shouldVirtualize && virtualItems.length > 0 ? virtualItems[0].start : 0;
	const paddingBottom =
		shouldVirtualize && virtualItems.length > 0
			? rowVirtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end
			: 0;

	const statusSchema = schemaMap.get('status');

	return (
		<div
			className="relative flex min-h-0 flex-1 flex-col outline-none"
			tabIndex={0}
			onKeyDown={handleGridKeyDown}
		>
			<div
				ref={scrollContainerRef}
				className="min-h-0 flex-1 overflow-auto"
				style={
					shouldVirtualize && autoHeight
						? { maxHeight: maxHeight ?? 520 }
						: undefined
				}
			>
				<table
					className="border-collapse text-left"
					style={{ width: Math.max(totalTableWidth, 640), tableLayout: 'fixed' }}
				>
					<thead>
						{table.getHeaderGroups().map((hg) => (
							<tr
								key={hg.id}
								className="sticky top-0 z-10 border-b text-[11.5px] font-medium"
								style={{
									backgroundColor: 'var(--gl-surface)',
									borderColor: 'var(--gl-border)',
									color: 'var(--gl-text-muted)',
								}}
							>
								{/* Checkbox header */}
								<th
									className="border-r px-2 py-2 text-center"
									style={{ width: 40, borderColor: 'var(--gl-border)' }}
								>
									<input
										type="checkbox"
										checked={allSelected}
										onChange={() =>
											onSetSelectedIds(allSelected ? [] : flatRecordsOnly.map((r) => r.id))
										}
										className="accent-[var(--gl-accent)]"
										aria-label="Select all rows"
									/>
								</th>

								{hg.headers.map((header, colIdx) => {
									const colMeta = visibleColumns[colIdx];
									const isSticky = view.freezeFirstColumn && colIdx === 0;
									return (
										<th
											key={header.id}
											className={`relative select-none border-r px-2.5 py-2 font-medium ${
												isSticky ? 'gl-sticky-col-header' : ''
											}`}
											style={{
												width: colMeta.config.width,
												borderColor: 'var(--gl-border)',
											}}
										>
											<div className="flex items-center justify-between gap-1 truncate">
												<span className="truncate">
													{flexRender(header.column.columnDef.header, header.getContext())}
												</span>
											</div>
											{/* Column Resize Handle */}
											<div
												onMouseDown={(e) =>
													handleStartResize(colMeta.schema.id, colMeta.config.width, e)
												}
												className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-[var(--gl-accent)]"
											/>
										</th>
									);
								})}
							</tr>
						))}
					</thead>

					<tbody>
						{paddingTop > 0 && (
							<tr>
								<td style={{ height: paddingTop }} colSpan={visibleColumns.length + 1} />
							</tr>
						)}

						{flatRows.length === 0 ? (
							<tr>
								<td
									colSpan={visibleColumns.length + 1}
									className="py-12 text-center text-xs"
									style={{ color: 'var(--gl-text-muted)' }}
								>
									No matching records. Adjust filters or click <strong>+ New</strong> to create one.
								</td>
							</tr>
						) : (
							virtualItems.map((vItem) => {
								const row = flatRows[vItem.index];
								if (row.kind === 'group') {
									const isCollapsed = collapsedGroups.has(row.key);
									return (
										<tr
											key={`group-${row.key}`}
											className="border-b"
											style={{
												backgroundColor: 'var(--gl-surface)',
												borderColor: 'var(--gl-border)',
											}}
										>
											<td colSpan={visibleColumns.length + 1} className="px-2.5 py-1.5">
												<button
													type="button"
													onClick={() => {
														setCollapsedGroups((prev) => {
															const next = new Set(prev);
															if (next.has(row.key)) next.delete(row.key);
															else next.add(row.key);
															return next;
														});
													}}
													className="inline-flex items-center gap-1.5 text-xs font-semibold"
												>
													{isCollapsed ? (
														<ChevronRight className="h-3.5 w-3.5" />
													) : (
														<ChevronDown className="h-3.5 w-3.5" />
													)}
													<span>{row.label}</span>
													<span
														className="rounded-full px-1.5 py-0.5 text-[10px] tabular-nums"
														style={{
															backgroundColor: 'var(--gl-surface-hover)',
															color: 'var(--gl-text-muted)',
														}}
													>
														{row.count}
													</span>
												</button>
											</td>
										</tr>
									);
								}

								const { record, flatIndex } = row;
								const isSelected = selectedIds.includes(record.id);
								return (
									<tr
										key={record.id}
										className="group border-b transition-colors hover:bg-[var(--gl-surface-hover)]"
										style={{
											borderColor: 'var(--gl-border)',
											backgroundColor: isSelected ? 'var(--gl-accent-soft)' : undefined,
										}}
									>
										<td
											className="border-r px-2 py-1.5 text-center"
											style={{ borderColor: 'var(--gl-border)' }}
										>
											<input
												type="checkbox"
												checked={isSelected}
												onChange={() => onToggleSelect(record.id)}
												className="accent-[var(--gl-accent)]"
												aria-label={`Select ${record.name}`}
											/>
										</td>

										{visibleColumns.map(({ config, schema }, colIdx) => {
											const isSticky = view.freezeFirstColumn && colIdx === 0;
											const isFocused =
												focusCoord?.row === flatIndex && focusCoord?.col === colIdx;
											const isEditing =
												editingCoord?.row === flatIndex && editingCoord?.col === colIdx;

											return (
												<td
													key={schema.id}
													onClick={() => setFocusCoord({ row: flatIndex, col: colIdx })}
													className={`border-r px-2 py-1 align-middle ${
														isSticky ? 'gl-sticky-col group-hover:bg-[var(--gl-surface-hover)]' : ''
													} ${isFocused ? 'gl-table-cell-focus' : ''}`}
													style={{
														width: config.width,
														borderColor: 'var(--gl-border)',
														backgroundColor:
															isSticky && isSelected ? 'var(--gl-accent-soft)' : undefined,
													}}
												>
													{schema.type === 'title' ? (
														<div className="flex items-center justify-between gap-1.5">
															<button
																type="button"
																onClick={(e) => {
																	e.stopPropagation();
																	onOpenSidePeek(record.id);
																}}
																className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-medium hover:underline"
															>
																<FileText
																	className="h-3.5 w-3.5 shrink-0"
																	style={{ color: 'var(--gl-text-faint)' }}
																/>
																<span className="truncate text-[13px]">{record.name}</span>
															</button>
															<button
																type="button"
																onClick={(e) => {
																	e.stopPropagation();
																	onOpenSidePeek(record.id);
																}}
																className="inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide opacity-0 transition-opacity hover:bg-[var(--gl-surface-active)] group-hover:opacity-100"
																style={{
																	borderColor: 'var(--gl-border)',
																	backgroundColor: 'var(--gl-surface-elevated)',
																	color: 'var(--gl-text-muted)',
																}}
															>
																<PanelRightOpen className="h-2.5 w-2.5" />
																OPEN
															</button>
														</div>
													) : (
														<InlinePropertyEditor
															record={record}
															schema={schema}
															allRecords={allRecords}
															compact
															autoEdit={isEditing}
															onCommit={(patch, label) =>
																onPatchRecord(record.id, patch, label)
															}
															onAddOption={onAddSelectOption}
															onEditComplete={() => setEditingCoord(null)}
														/>
													)}
												</td>
											);
										})}
									</tr>
								);
							})
						)}

						{paddingBottom > 0 && (
							<tr>
								<td style={{ height: paddingBottom }} colSpan={visibleColumns.length + 1} />
							</tr>
						)}
					</tbody>

					{/* Quick Add Row + Aggregation Footer */}
					<tfoot>
						<tr className="border-b" style={{ borderColor: 'var(--gl-border)' }}>
							<td colSpan={visibleColumns.length + 1} className="px-3 py-1.5">
								<button
									type="button"
									onClick={() => onCreateRecord()}
									className="inline-flex items-center gap-1.5 text-xs hover:opacity-80"
									style={{ color: 'var(--gl-text-muted)' }}
								>
									<Plus className="h-3.5 w-3.5" />
									<span>New task</span>
								</button>
							</td>
						</tr>
						<tr
							className="sticky bottom-0 z-10 border-t text-[11px]"
							style={{
								backgroundColor: 'var(--gl-surface)',
								borderColor: 'var(--gl-border)',
								color: 'var(--gl-text-muted)',
							}}
						>
							<td className="border-r px-2 py-1.5" style={{ borderColor: 'var(--gl-border)' }} />
							{visibleColumns.map(({ config, schema }, colIdx) => {
								const agg = computeAggregation(records, schema, config.aggregation);
								const isSticky = view.freezeFirstColumn && colIdx === 0;
								return (
									<td
										key={schema.id}
										className={`border-r px-2 py-1.5 ${
											isSticky ? 'gl-sticky-col-header' : ''
										}`}
										style={{ borderColor: 'var(--gl-border)' }}
									>
										<Popover.Root>
											<Popover.Trigger asChild>
												<button
													type="button"
													className="flex w-full items-center justify-end gap-1 rounded px-1 py-0.5 hover:bg-[var(--gl-surface-hover)]"
												>
													{agg.type === 'none' ? (
														<span className="opacity-0 transition-opacity hover:opacity-100">
															Calculate
														</span>
													) : (
														<>
															<span className="uppercase opacity-65">{agg.type.replace('_', ' ')}</span>
															<span className="font-semibold tabular-nums" style={{ color: 'var(--gl-text)' }}>
																{agg.formatted}
															</span>
														</>
													)}
												</button>
											</Popover.Trigger>
											<Popover.Portal container={portalContainer}>
												<Popover.Content className="gl-popover w-40 p-1" side="top" align="end">
													{AGGREGATION_OPTIONS.map((opt) => (
														<button
															key={opt.value}
															type="button"
															onClick={() =>
																onUpdateView((v) => ({
																	...v,
																	columns: v.columns.map((c) =>
																		c.propertyId === schema.id
																			? { ...c, aggregation: opt.value }
																			: c,
																	),
																}))
															}
															className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs hover:bg-[var(--gl-surface-hover)]"
															style={{
																color:
																	(config.aggregation ?? 'none') === opt.value
																		? 'var(--gl-accent)'
																		: 'var(--gl-text)',
															}}
														>
															<span>{opt.label}</span>
														</button>
													))}
												</Popover.Content>
											</Popover.Portal>
										</Popover.Root>
									</td>
								);
							})}
						</tr>
					</tfoot>
				</table>
			</div>

			{/* Floating Batch Action Bar */}
			{selectedIds.length > 0 && (
				<div
					className="gl-popover absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 px-3 py-2 text-xs"
				>
					<span className="font-semibold tabular-nums">{selectedIds.length} selected</span>
					<div className="h-4 w-px" style={{ backgroundColor: 'var(--gl-border)' }} />
					{statusSchema?.options?.map((opt) => (
						<button
							key={opt.value}
							type="button"
							onClick={() =>
								onBatchPatch(
									selectedIds.map((id) => ({
										recordId: id,
										patch: { status: opt.value },
									})),
									`Set status to ${opt.label ?? opt.value}`,
								)
							}
							className="rounded px-2 py-1 hover:bg-[var(--gl-surface-hover)]"
						>
							{opt.label ?? opt.value}
						</button>
					))}
					<div className="h-4 w-px" style={{ backgroundColor: 'var(--gl-border)' }} />
					<button
						type="button"
						onClick={() => onDeleteRecords(selectedIds)}
						className="inline-flex items-center gap-1 rounded px-2 py-1 font-medium hover:bg-[var(--gl-surface-hover)]"
						style={{ color: 'var(--gl-tag-red-fg)' }}
					>
						<Trash2 className="h-3.5 w-3.5" />
						<span>Delete</span>
					</button>
				</div>
			)}
		</div>
	);
};
