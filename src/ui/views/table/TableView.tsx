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
	ArrowLeft,
	ArrowRight,
	ChevronDown,
	ChevronRight,
	EyeOff,
	PanelRightOpen,
	Plus,
	Trash2,
} from 'lucide-react';
import {
	computeAggregation,
	groupRecords,
	type AggregationType,
	type NotePreviewBridge,
	type PropertyPatch,
	type PropertySchema,
	type PropertyType,
	type RecordItem,
	type SelectOption,
	type TableViewConfig,
} from '@core/index';
import { InlinePropertyEditor } from '@ui/editors/InlinePropertyEditors';
import { RichWikilinkText } from '@ui/components/RichWikilinkText';
import { getGridlinePortalContainer } from '@ui/components/portal';

export interface TableViewProps {
	records: RecordItem[];
	allRecords: RecordItem[];
	schemas: PropertySchema[];
	view: TableViewConfig;
	selectedIds: string[];
	autoHeight?: boolean;
	maxHeight?: number;
	previewBridge?: NotePreviewBridge;
	onToggleSelect(recordId: string): void;
	onSetSelectedIds(ids: string[]): void;
	onOpenSidePeek(recordId: string): void;
	onRenameRecord(recordId: string, newTitle: string): void;
	onPatchRecord(recordId: string, patch: PropertyPatch, label?: string): void;
	onBatchPatch(items: Array<{ recordId: string; patch: PropertyPatch }>, label?: string): void;
	onDeleteRecords(recordIds: string[]): void;
	onCreateRecord(extraProps?: Record<string, string | number | boolean | null>): void;
	onUpdateView(updater: (view: TableViewConfig) => TableViewConfig): void;
	onAddSelectOption(schemaId: string, option: SelectOption): void;
	onAddColumn?(schema: PropertySchema): void;
	onUpdateSchema?(updater: (schemas: PropertySchema[]) => PropertySchema[]): void;
	onDeleteColumn?(propertyId: string): void;
}

const AGGREGATION_OPTIONS: Array<{ value: AggregationType; label: string }> = [
	{ value: 'none', label: 'None' },
	{ value: 'count', label: 'Count' },
	{ value: 'count_not_empty', label: 'Filled' },
	{ value: 'count_empty', label: 'Empty' },
	{ value: 'sum', label: 'Sum' },
	{ value: 'avg', label: 'Avg' },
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
	previewBridge,
	onToggleSelect,
	onSetSelectedIds,
	onOpenSidePeek,
	onRenameRecord,
	onPatchRecord,
	onBatchPatch,
	onDeleteRecords,
	onCreateRecord,
	onUpdateView,
	onAddSelectOption,
	onAddColumn,
	onUpdateSchema,
	onDeleteColumn,
}) => {
	const schemaMap = useMemo(() => new Map(schemas.map((s) => [s.id, s])), [schemas]);
	const [focusCoord, setFocusCoord] = useState<{ row: number; col: number } | null>(null);
	const [editingCoord, setEditingCoord] = useState<{ row: number; col: number } | null>(null);
	const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
	const [titleDraft, setTitleDraft] = useState('');
	const [addColOpen, setAddColOpen] = useState(false);
	const [newColName, setNewColName] = useState('');
	const [newColType, setNewColType] = useState<PropertyType>('text');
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
		return schemas.slice(0, 4).map((s) => ({
			config: {
				propertyId: s.id,
				width: s.id === 'title' ? 280 : 120,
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
		estimateSize: (index) => (flatRows[index]?.kind === 'group' ? 32 : 34),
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
		if (!focusCoord || editingTitleId) return;
		if (editingCoord) {
			if (e.key === 'Escape') setEditingCoord(null);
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
		} else if (e.key === 'F2') {
			e.preventDefault();
			const rec = flatRecordsOnly[focusCoord.row];
			if (rec) {
				setEditingTitleId(rec.id);
				setTitleDraft(rec.name);
			}
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const colSchema = visibleColumns[focusCoord.col]?.schema;
			const rec = flatRecordsOnly[focusCoord.row];
			if (colSchema?.type === 'title' && rec) {
				onOpenSidePeek(rec.id);
			} else {
				setEditingCoord(focusCoord);
			}
		} else if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey && !e.altKey) {
			const rec = flatRecordsOnly[focusCoord.row];
			if (rec) {
				e.preventDefault();
				const nextCollapsed = rec.properties.collapsed !== true;
				onPatchRecord(
					rec.id,
					{ collapsed: nextCollapsed },
					nextCollapsed ? 'Collapse node' : 'Expand node',
				);
			}
		} else if (e.key === ' ' && visibleColumns[focusCoord.col]?.schema.type === 'title') {
			e.preventDefault();
			const rec = flatRecordsOnly[focusCoord.row];
			if (rec) {
				const nextStatus = rec.properties.status === 'done' ? 'todo' : 'done';
				onPatchRecord(rec.id, { status: nextStatus }, `Mark ${nextStatus}`);
			}
		} else if (
			(e.key === 'Delete' || e.key === 'Backspace') &&
			visibleColumns[focusCoord.col]?.schema.type === 'title'
		) {
			const rec = flatRecordsOnly[focusCoord.row];
			if (rec) {
				e.preventDefault();
				onDeleteRecords([rec.id]);
			}
		} else if (e.key === 'Escape') {
			setFocusCoord(null);
		}
	};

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
				className="min-h-0 w-full flex-1 overflow-x-auto overflow-y-auto"
				style={shouldVirtualize && autoHeight ? { maxHeight: maxHeight ?? 480 } : undefined}
			>
				<table className="w-full border-collapse text-left" style={{ tableLayout: 'fixed' }}>
					<thead>
						{table.getHeaderGroups().map((hg) => (
							<tr
								key={hg.id}
								className="sticky top-0 z-10 border-b text-[11.5px] font-medium"
								style={{
									backgroundColor: 'var(--gl-bg)',
									borderColor: 'var(--gl-border)',
									color: 'var(--gl-text-muted)',
								}}
							>
								<th className="px-2 py-1.5 text-center" style={{ width: 32 }}>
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
											className={`relative select-none border-l px-2 py-1.5 font-medium ${
												isSticky ? 'gl-sticky-col-header' : ''
											}`}
											style={{
												width: colIdx === 0 ? undefined : colMeta.config.width,
												minWidth: colMeta.config.width,
												borderColor: 'var(--gl-border)',
											}}
										>
											{colMeta.schema.id === 'title' || !onUpdateSchema ? (
												<span className="block truncate px-0.5">
													{flexRender(header.column.columnDef.header, header.getContext())}
												</span>
											) : (
												<Popover.Root>
													<Popover.Trigger asChild>
														<div
															role="button"
															tabIndex={0}
															className="gl-flat w-full justify-between px-1 py-0 text-[11.5px]"
														>
															<span className="truncate">
																{flexRender(header.column.columnDef.header, header.getContext())}
															</span>
														</div>
													</Popover.Trigger>
													<Popover.Portal container={portalContainer}>
														<Popover.Content className="gl-popover w-56 space-y-2 p-2.5 text-xs" align="start">
															<label className="block">
																<span className="text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
																	Column Name
																</span>
																<input
																	type="text"
																	value={colMeta.schema.label}
																	onChange={(e) => {
																		const nextLabel = e.target.value;
																		onUpdateSchema((prev) =>
																			prev.map((s) =>
																				s.id === colMeta.schema.id
																					? { ...s, label: nextLabel }
																					: s,
																			),
																		);
																	}}
																	className="mt-0.5 w-full rounded border px-2 py-1 text-xs outline-none"
																	style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
																/>
															</label>
															<label className="block">
																<span className="text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
																	Type
																</span>
																<select
																	value={colMeta.schema.type}
																	onChange={(e) => {
																		const nextType = e.target.value as PropertyType;
																		onUpdateSchema((prev) =>
																			prev.map((s) =>
																				s.id === colMeta.schema.id
																					? {
																							...s,
																							type: nextType,
																							options:
																								nextType === 'select' || nextType === 'multi_select'
																									? s.options ?? []
																									: s.options,
																						}
																					: s,
																			),
																		);
																	}}
																	className="mt-0.5 w-full rounded border px-2 py-1 text-xs"
																	style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
																>
																	<option value="text">Text</option>
																	<option value="number">Number</option>
																	<option value="select">Select</option>
																	<option value="multi_select">Multi-Select</option>
																	<option value="checkbox">Checkbox</option>
																	<option value="date">Date</option>
																	<option value="progress">Progress</option>
																	<option value="url">URL</option>
																</select>
															</label>
															<div
																className="flex items-center justify-between border-t pt-1.5"
																style={{ borderColor: 'var(--gl-border)' }}
															>
																<div className="flex items-center gap-0.5">
																	<div
																		role="button"
																		tabIndex={0}
																		onClick={() =>
																			onUpdateView((v) => {
																				const idx = v.columns.findIndex(
																					(c) => c.propertyId === colMeta.schema.id,
																				);
																				if (idx <= 1) return v;
																				const next = [...v.columns];
																				[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
																				return { ...v, columns: next };
																			})
																		}
																		className="gl-flat-icon"
																		title="Move left"
																	>
																		<ArrowLeft className="h-3.5 w-3.5" />
																	</div>
																	<div
																		role="button"
																		tabIndex={0}
																		onClick={() =>
																			onUpdateView((v) => {
																				const idx = v.columns.findIndex(
																					(c) => c.propertyId === colMeta.schema.id,
																				);
																				if (idx < 0 || idx >= v.columns.length - 1) return v;
																				const next = [...v.columns];
																				[next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
																				return { ...v, columns: next };
																			})
																		}
																		className="gl-flat-icon"
																		title="Move right"
																	>
																		<ArrowRight className="h-3.5 w-3.5" />
																	</div>
																	<div
																		role="button"
																		tabIndex={0}
																		onClick={() =>
																			onUpdateView((v) => ({
																				...v,
																				columns: v.columns.map((c) =>
																					c.propertyId === colMeta.schema.id
																						? { ...c, visible: false }
																						: c,
																				),
																			}))
																		}
																		className="gl-flat-icon"
																		title="Hide column"
																	>
																		<EyeOff className="h-3.5 w-3.5" />
																	</div>
																</div>
																{onDeleteColumn && (
																	<div
																		role="button"
																		tabIndex={0}
																		onClick={() => onDeleteColumn(colMeta.schema.id)}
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
											)}
											<div
												onMouseDown={(e) =>
													handleStartResize(colMeta.schema.id, colMeta.config.width, e)
												}
												className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize hover:bg-[var(--gl-accent)]"
											/>
										</th>
									);
								})}

								{/* Rightmost + Add Column header */}
								{onAddColumn && (
									<th className="border-l px-1 py-1 text-center" style={{ width: 34, borderColor: 'var(--gl-border)' }}>
										<Popover.Root open={addColOpen} onOpenChange={setAddColOpen}>
											<Popover.Trigger asChild>
												<div role="button" tabIndex={0} className="gl-flat-icon" title="Add column">
													<Plus className="h-3.5 w-3.5" />
												</div>
											</Popover.Trigger>
											<Popover.Portal container={portalContainer}>
												<Popover.Content className="gl-popover w-56 space-y-2 p-3 text-xs" align="end">
													<div className="font-semibold">New Column</div>
													<input
														type="text"
														value={newColName}
														onChange={(e) => setNewColName(e.target.value)}
														onKeyDown={(e) => {
															if (e.key === 'Enter' && newColName.trim()) {
																e.preventDefault();
																const label = newColName.trim();
																const id =
																	label.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '_') ||
																	`col_${Date.now()}`;
																onAddColumn({
																	id,
																	key: id,
																	label,
																	type: newColType,
																	options:
																		newColType === 'select' || newColType === 'multi_select'
																			? []
																			: undefined,
																	progressSource: newColType === 'progress' ? 'property' : undefined,
																});
																setNewColName('');
																setAddColOpen(false);
															}
														}}
														placeholder="Column name…"
														className="w-full rounded border px-2 py-1 text-xs outline-none"
														style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
														autoFocus
													/>
													<select
														value={newColType}
														onChange={(e) => setNewColType(e.target.value as PropertyType)}
														className="w-full rounded border px-2 py-1 text-xs"
														style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
													>
														<option value="text">Text</option>
														<option value="number">Number</option>
														<option value="select">Select</option>
														<option value="multi_select">Multi-Select</option>
														<option value="checkbox">Checkbox</option>
														<option value="date">Date</option>
														<option value="progress">Progress</option>
														<option value="url">URL</option>
													</select>
													<div
														role="button"
														tabIndex={0}
														onClick={() => {
															const label = newColName.trim();
															if (!label) return;
															const id =
																label.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '_') ||
																`col_${Date.now()}`;
															onAddColumn({
																id,
																key: id,
																label,
																type: newColType,
																options:
																	newColType === 'select' || newColType === 'multi_select'
																		? []
																		: undefined,
																progressSource: newColType === 'progress' ? 'property' : undefined,
															});
															setNewColName('');
															setAddColOpen(false);
														}}
														className="gl-flat-accent w-full justify-center"
													>
														Add Column
													</div>
												</Popover.Content>
											</Popover.Portal>
										</Popover.Root>
									</th>
								)}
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
									className="py-8 text-center text-xs"
									style={{ color: 'var(--gl-text-muted)' }}
								>
									Empty table. Click <strong>+ New</strong> to add a plain-text item (use{' '}
									<code>[[Note]]</code> to reference Obsidian notes).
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
											<td colSpan={visibleColumns.length + 1} className="px-2.5 py-1">
												<div
													role="button"
													tabIndex={0}
													onClick={() => {
														setCollapsedGroups((prev) => {
															const next = new Set(prev);
															if (next.has(row.key)) next.delete(row.key);
															else next.add(row.key);
															return next;
														});
													}}
													className="gl-flat font-semibold"
													style={{ color: 'var(--gl-text)' }}
												>
													{isCollapsed ? (
														<ChevronRight className="h-3.5 w-3.5" />
													) : (
														<ChevronDown className="h-3.5 w-3.5" />
													)}
													<span>{row.label}</span>
													<span className="text-[11px] opacity-60">{row.count}</span>
												</div>
											</td>
										</tr>
									);
								}

								const { record, flatIndex } = row;
								const isSelected = selectedIds.includes(record.id);
								const isEditingTitle = editingTitleId === record.id;

								return (
									<tr
										key={record.id}
										className="group border-b transition-colors hover:bg-[var(--gl-surface-hover)]"
										style={{
											borderColor: 'var(--gl-border)',
											backgroundColor: isSelected ? 'var(--gl-accent-soft)' : undefined,
										}}
									>
										<td className="px-2 py-1 text-center">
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
													className={`border-l px-1.5 py-1 align-middle ${
														isSticky ? 'gl-sticky-col' : ''
													} ${isFocused ? 'gl-table-cell-focus' : ''}`}
													style={{
														width: colIdx === 0 ? undefined : config.width,
														borderColor: 'var(--gl-border)',
														backgroundColor:
															isSticky && isSelected ? 'var(--gl-accent-soft)' : undefined,
													}}
												>
													{schema.type === 'title' ? (
														isEditingTitle ? (
															<input
																type="text"
																value={titleDraft}
																onChange={(e) => setTitleDraft(e.target.value)}
																onBlur={() => {
																	setEditingTitleId(null);
																	if (titleDraft.trim() && titleDraft.trim() !== record.name) {
																		onRenameRecord(record.id, titleDraft.trim());
																	}
																}}
																onKeyDown={(e) => {
																	if (e.key === 'Enter') {
																		e.preventDefault();
																		setEditingTitleId(null);
																		if (titleDraft.trim() && titleDraft.trim() !== record.name) {
																			onRenameRecord(record.id, titleDraft.trim());
																		}
																	} else if (e.key === 'Escape') {
																		setEditingTitleId(null);
																	}
																}}
																className="w-full rounded border px-1.5 py-0.5 text-[13px] outline-none"
																style={{
																	borderColor: 'var(--gl-accent)',
																	backgroundColor: 'var(--gl-bg)',
																}}
																autoFocus
															/>
														) : (
															<div
																onDoubleClick={(e) => {
																	e.stopPropagation();
																	onOpenSidePeek(record.id);
																}}
																className="flex items-center justify-between gap-1.5 px-1"
															>
																<div className="min-w-0 flex-1 truncate text-[13px]">
																	{record.properties.collapsed === true ? (
																		<>
																			<span
																				className="text-xs tracking-widest group-hover:hidden"
																				style={{ color: 'var(--gl-text-faint)' }}
																			>
																				•••
																			</span>
																			<span className="hidden group-hover:inline">
																				<RichWikilinkText
																					text={record.name}
																					previewBridge={previewBridge}
																				/>
																			</span>
																		</>
																	) : (
																		<RichWikilinkText
																			text={record.name}
																			previewBridge={previewBridge}
																		/>
																	)}
																</div>
																<div
																	role="button"
																	tabIndex={0}
																	onClick={(e) => {
																		e.stopPropagation();
																		onOpenSidePeek(record.id);
																	}}
																	title="Inspect in right sidebar (or double-click)"
																	className="gl-flat shrink-0 text-[10px] opacity-0 group-hover:opacity-100"
																>
																	<PanelRightOpen className="h-3 w-3" />
																	<span>OPEN</span>
																</div>
															</div>
														)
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

					<tfoot>
						<tr>
							<td colSpan={visibleColumns.length + 1} className="px-2 py-1">
								<div
									role="button"
									tabIndex={0}
									onClick={() => onCreateRecord()}
									className="gl-flat"
								>
									<Plus className="h-3.5 w-3.5" />
									<span>New item</span>
								</div>
							</td>
						</tr>
						{records.length > 0 && (
							<tr
								className="border-t text-[11px]"
								style={{
									borderColor: 'var(--gl-border)',
									color: 'var(--gl-text-muted)',
								}}
							>
								<td className="px-2 py-1" />
								{visibleColumns.map(({ config, schema }) => {
									const agg = computeAggregation(records, schema, config.aggregation);
									return (
										<td
											key={schema.id}
											className="border-l px-1.5 py-1"
											style={{ borderColor: 'var(--gl-border)' }}
										>
											<Popover.Root>
												<Popover.Trigger asChild>
													<div
														role="button"
														tabIndex={0}
														className="gl-cell-trigger justify-end text-[11px]"
													>
														{agg.type === 'none' ? (
															<span className="opacity-0 transition-opacity hover:opacity-100">
																Calc
															</span>
														) : (
															<>
																<span className="uppercase opacity-60">
																	{agg.type.replace('_', ' ')}
																</span>
																<span className="font-semibold tabular-nums" style={{ color: 'var(--gl-text)' }}>
																	{agg.formatted}
																</span>
															</>
														)}
													</div>
												</Popover.Trigger>
												<Popover.Portal container={portalContainer}>
													<Popover.Content className="gl-popover w-36 p-1" side="top" align="end">
														{AGGREGATION_OPTIONS.map((opt) => (
															<div
																key={opt.value}
																role="button"
																tabIndex={0}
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
																className="gl-menu-item"
																style={{
																	color:
																		(config.aggregation ?? 'none') === opt.value
																			? 'var(--gl-accent)'
																			: 'var(--gl-text)',
																}}
															>
																{opt.label}
															</div>
														))}
													</Popover.Content>
												</Popover.Portal>
											</Popover.Root>
										</td>
									);
								})}
							</tr>
						)}
					</tfoot>
				</table>
			</div>

			{/* Floating Batch Action Bar */}
			{selectedIds.length > 0 && (
				<div className="gl-popover absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 px-2.5 py-1.5 text-xs">
					<span className="font-semibold tabular-nums">{selectedIds.length} selected</span>
					<div className="h-3.5 w-px" style={{ backgroundColor: 'var(--gl-border)' }} />
					{statusSchema?.options?.map((opt) => (
						<div
							key={opt.value}
							role="button"
							tabIndex={0}
							onClick={() =>
								onBatchPatch(
									selectedIds.map((id) => ({ recordId: id, patch: { status: opt.value } })),
									`Set status to ${opt.label ?? opt.value}`,
								)
							}
							className="gl-flat"
						>
							{opt.label ?? opt.value}
						</div>
					))}
					<div className="h-3.5 w-px" style={{ backgroundColor: 'var(--gl-border)' }} />
					<div
						role="button"
						tabIndex={0}
						onClick={() => onDeleteRecords(selectedIds)}
						className="gl-flat"
						style={{ color: 'var(--gl-tag-red-fg)' }}
					>
						<Trash2 className="h-3.5 w-3.5" />
						<span>Delete</span>
					</div>
				</div>
			)}
		</div>
	);
};
