import React, { useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
	ArrowDown,
	ArrowUp,
	ArrowUpDown,
	Columns3,
	Filter,
	Layers,
	LayoutGrid,
	Plus,
	Redo2,
	Search,
	SlidersHorizontal,
	Table2,
	Target,
	Trash2,
	Undo2,
	X,
} from 'lucide-react';
import {
	createDefaultTableView,
	createEisenhowerMatrixView,
	createImpactEffortMatrixView,
	type FilterCondition,
	type FilterGroup,
	type FilterOperator,
	type PropertySchema,
	type SortRule,
	type TableViewConfig,
	type ViewConfig,
} from '@core/index';
import { getGridlinePortalContainer } from '@ui/components/portal';

export interface ViewControlBarProps {
	views: ViewConfig[];
	activeView: ViewConfig;
	schemas: PropertySchema[];
	searchQuery: string;
	totalCount: number;
	filteredCount: number;
	canUndo: boolean;
	canRedo: boolean;
	undoLabel?: string;
	redoLabel?: string;
	compact?: boolean;
	searchInputRef?: React.RefObject<HTMLInputElement | null>;
	onSelectView(viewId: string): void;
	onAddView(view: ViewConfig): void;
	onDeleteView(viewId: string): void;
	onUpdateView(updater: (view: ViewConfig) => ViewConfig): void;
	onSearchChange(q: string): void;
	onCreateRecord(): void;
	onUndo(): void;
	onRedo(): void;
}

const OPERATORS_BY_TYPE: Record<string, Array<{ value: FilterOperator; label: string }>> = {
	checkbox: [
		{ value: 'eq', label: 'is' },
		{ value: 'is_empty', label: 'is empty' },
		{ value: 'is_not_empty', label: 'is not empty' },
	],
	number: [
		{ value: 'eq', label: '=' },
		{ value: 'neq', label: '≠' },
		{ value: 'gte', label: '≥' },
		{ value: 'gt', label: '>' },
		{ value: 'lte', label: '≤' },
		{ value: 'lt', label: '<' },
		{ value: 'is_empty', label: 'is empty' },
		{ value: 'is_not_empty', label: 'is not empty' },
	],
	date: [
		{ value: 'date_within', label: 'within' },
		{ value: 'date_before', label: 'before' },
		{ value: 'date_after', label: 'after' },
		{ value: 'is_empty', label: 'is empty' },
		{ value: 'is_not_empty', label: 'is not empty' },
	],
	select: [
		{ value: 'eq', label: 'is' },
		{ value: 'neq', label: 'is not' },
		{ value: 'is_empty', label: 'is empty' },
		{ value: 'is_not_empty', label: 'is not empty' },
	],
	default: [
		{ value: 'contains', label: 'contains' },
		{ value: 'not_contains', label: 'does not contain' },
		{ value: 'eq', label: 'is' },
		{ value: 'neq', label: 'is not' },
		{ value: 'is_empty', label: 'is empty' },
		{ value: 'is_not_empty', label: 'is not empty' },
	],
};

function getOperators(schema: PropertySchema | undefined) {
	if (!schema) return OPERATORS_BY_TYPE.default;
	if (schema.type === 'date_range') return OPERATORS_BY_TYPE.date;
	return OPERATORS_BY_TYPE[schema.type] ?? OPERATORS_BY_TYPE.default;
}

function getViewIcon(view: ViewConfig) {
	if (view.type === 'table') return <Table2 className="h-3.5 w-3.5" />;
	if (view.icon === 'target') return <Target className="h-3.5 w-3.5" />;
	return <LayoutGrid className="h-3.5 w-3.5" />;
}

export const ViewControlBar: React.FC<ViewControlBarProps> = ({
	views,
	activeView,
	schemas,
	searchQuery,
	totalCount,
	filteredCount,
	canUndo,
	canRedo,
	undoLabel,
	redoLabel,
	compact = false,
	searchInputRef,
	onSelectView,
	onAddView,
	onDeleteView,
	onUpdateView,
	onSearchChange,
	onCreateRecord,
	onUndo,
	onRedo,
}) => {
	const [searchExpanded, setSearchExpanded] = useState(Boolean(searchQuery));
	const internalSearchRef = useRef<HTMLInputElement>(null);
	const inputRef = searchInputRef ?? internalSearchRef;
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	const schemaMap = useMemo(() => new Map(schemas.map((s) => [s.id, s])), [schemas]);
	const filterRules = activeView.filter?.rules.filter(
		(r): r is FilterCondition => r.kind === 'condition',
	) ?? [];
	const filterCount = filterRules.length;
	const sortCount = activeView.sorts.length;
	const hasGroup = activeView.type === 'table' && Boolean(activeView.groupBy);

	const updateFilter = (next: FilterGroup | undefined) => {
		onUpdateView((view) => ({ ...view, filter: next }));
	};

	const addFilterRule = () => {
		const defaultSchema = schemas.find((s) => s.id === 'status') ?? schemas[0];
		const newCond: FilterCondition = {
			kind: 'condition',
			id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
			propertyId: defaultSchema.id,
			operator: defaultSchema.type === 'select' ? 'eq' : 'contains',
			value: defaultSchema.type === 'select' ? (defaultSchema.options?.[0]?.value ?? '') : '',
		};
		const current = activeView.filter ?? {
			kind: 'group',
			id: 'root',
			combinator: 'and',
			rules: [],
		};
		updateFilter({
			...current,
			rules: [...current.rules, newCond],
		});
	};

	const updateFilterRule = (id: string, patch: Partial<FilterCondition>) => {
		if (!activeView.filter) return;
		updateFilter({
			...activeView.filter,
			rules: activeView.filter.rules.map((r) =>
				r.kind === 'condition' && r.id === id ? { ...r, ...patch } : r,
			),
		});
	};

	const removeFilterRule = (id: string) => {
		if (!activeView.filter) return;
		const nextRules = activeView.filter.rules.filter((r) => r.id !== id);
		updateFilter(nextRules.length > 0 ? { ...activeView.filter, rules: nextRules } : undefined);
	};

	const addSortRule = () => {
		const used = new Set(activeView.sorts.map((s) => s.propertyId));
		const nextProp = schemas.find((s) => !used.has(s.id)) ?? schemas[0];
		const rule: SortRule = { propertyId: nextProp.id, direction: 'asc', nulls: 'last' };
		onUpdateView((v) => ({ ...v, sorts: [...v.sorts, rule] }));
	};

	const togglePropertyVisibility = (propertyId: string) => {
		onUpdateView((view) => {
			if (view.type === 'table') {
				const exists = view.columns.some((c) => c.propertyId === propertyId);
				const nextCols = exists
					? view.columns.map((c) =>
							c.propertyId === propertyId ? { ...c, visible: !c.visible } : c,
						)
					: [...view.columns, { propertyId, width: 132, visible: true, aggregation: 'none' as const }];
				return {
					...view,
					columns: nextCols,
					visibleProperties: nextCols.filter((c) => c.visible).map((c) => c.propertyId),
				};
			}
			const exists = view.cardProperties.includes(propertyId);
			const nextCards = exists
				? view.cardProperties.filter((id) => id !== propertyId)
				: [...view.cardProperties, propertyId];
			return { ...view, cardProperties: nextCards, visibleProperties: nextCards };
		});
	};

	const moveProperty = (propertyId: string, dir: -1 | 1) => {
		onUpdateView((view) => {
			if (view.type === 'table') {
				const idx = view.columns.findIndex((c) => c.propertyId === propertyId);
				const target = idx + dir;
				if (idx < 0 || target < 0 || target >= view.columns.length) return view;
				const next = [...view.columns];
				[next[idx], next[target]] = [next[target], next[idx]];
				return {
					...view,
					columns: next,
					visibleProperties: next.filter((c) => c.visible).map((c) => c.propertyId),
				};
			}
			const idx = view.cardProperties.indexOf(propertyId);
			const target = idx + dir;
			if (idx < 0 || target < 0 || target >= view.cardProperties.length) return view;
			const next = [...view.cardProperties];
			[next[idx], next[target]] = [next[target], next[idx]];
			return { ...view, cardProperties: next };
		});
	};

	return (
		<div
			className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5"
			style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-bg)' }}
		>
			{/* Left: View Tabs */}
			<div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
				{views.map((view) => {
					const isActive = view.id === activeView.id;
					return (
						<div key={view.id} className="group flex items-center">
							<button
								type="button"
								onClick={() => onSelectView(view.id)}
								className="gl-touch-target inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors"
								style={{
									backgroundColor: isActive ? 'var(--gl-surface-hover)' : 'transparent',
									color: isActive ? 'var(--gl-text)' : 'var(--gl-text-muted)',
								}}
							>
								{getViewIcon(view)}
								<span className="whitespace-nowrap">{view.name}</span>
							</button>
							{views.length > 1 && isActive && !compact && (
								<button
									type="button"
									onClick={() => onDeleteView(view.id)}
									title="Remove view"
									className="ml-0.5 rounded p-0.5 opacity-0 transition-opacity hover:bg-[var(--gl-surface-hover)] group-hover:opacity-70"
								>
									<X className="h-3 w-3" />
								</button>
							)}
						</div>
					);
				})}

				{!compact && (
					<DropdownMenu.Root>
						<DropdownMenu.Trigger asChild>
							<button
								type="button"
								title="Add view"
								className="ml-0.5 inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--gl-surface-hover)]"
								style={{ color: 'var(--gl-text-muted)' }}
							>
								<Plus className="h-3.5 w-3.5" />
							</button>
						</DropdownMenu.Trigger>
						<DropdownMenu.Portal container={portalContainer}>
							<DropdownMenu.Content className="gl-popover w-48 p-1" align="start" sideOffset={4}>
								<div className="px-2 py-1 text-[11px] font-medium" style={{ color: 'var(--gl-text-muted)' }}>
									Add View
								</div>
								<DropdownMenu.Item
									onSelect={() =>
										onAddView(
											createDefaultTableView(
												`view-table-${Date.now()}`,
												`Table ${views.length + 1}`,
												schemas,
											),
										)
									}
									className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs outline-none hover:bg-[var(--gl-surface-hover)]"
								>
									<Table2 className="h-3.5 w-3.5" />
									<span>Table View</span>
								</DropdownMenu.Item>
								<DropdownMenu.Item
									onSelect={() =>
										onAddView(
											createEisenhowerMatrixView(
												`view-matrix-${Date.now()}`,
												'Eisenhower 2×2',
											),
										)
									}
									className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs outline-none hover:bg-[var(--gl-surface-hover)]"
								>
									<LayoutGrid className="h-3.5 w-3.5" />
									<span>Eisenhower Matrix</span>
								</DropdownMenu.Item>
								<DropdownMenu.Item
									onSelect={() =>
										onAddView(
											createImpactEffortMatrixView(
												`view-impact-${Date.now()}`,
												'Impact × Effort',
											),
										)
									}
									className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs outline-none hover:bg-[var(--gl-surface-hover)]"
								>
									<Target className="h-3.5 w-3.5" />
									<span>Impact × Effort Matrix</span>
								</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Portal>
					</DropdownMenu.Root>
				)}
			</div>

			{/* Right: Control Bar Actions */}
			<div className="flex flex-wrap items-center gap-1">
				<span
					className="mr-1 hidden text-[11px] tabular-nums sm:inline"
					style={{ color: 'var(--gl-text-faint)' }}
				>
					{filteredCount === totalCount ? `${totalCount} items` : `${filteredCount} / ${totalCount}`}
				</span>

				{/* Filter Builder Popover */}
				<Popover.Root>
					<Popover.Trigger asChild>
						<button
							type="button"
							className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors hover:bg-[var(--gl-surface-hover)]"
							style={{
								color: filterCount > 0 ? 'var(--gl-accent)' : 'var(--gl-text-muted)',
								backgroundColor: filterCount > 0 ? 'var(--gl-accent-soft)' : 'transparent',
							}}
						>
							<Filter className="h-3.5 w-3.5" />
							<span>Filter</span>
							{filterCount > 0 && <span className="tabular-nums">({filterCount})</span>}
						</button>
					</Popover.Trigger>
					<Popover.Portal container={portalContainer}>
						<Popover.Content className="gl-popover w-[460px] max-w-[92vw] p-3" align="end" sideOffset={6}>
							<div className="mb-2 flex items-center justify-between">
								<span className="text-xs font-semibold">Filters</span>
								{filterCount > 1 && activeView.filter && (
									<div className="flex items-center gap-1 text-[11px]">
										<span style={{ color: 'var(--gl-text-muted)' }}>Match:</span>
										<button
											type="button"
											onClick={() =>
												updateFilter({
													...activeView.filter!,
													combinator: activeView.filter!.combinator === 'and' ? 'or' : 'and',
												})
											}
											className="rounded border px-1.5 py-0.5 font-semibold uppercase"
											style={{
												borderColor: 'var(--gl-border)',
												color: 'var(--gl-accent)',
											}}
										>
											{activeView.filter.combinator}
										</button>
									</div>
								)}
							</div>

							{filterRules.length === 0 ? (
								<div className="py-3 text-center text-xs" style={{ color: 'var(--gl-text-muted)' }}>
									No active filters. Add a rule to narrow this view.
								</div>
							) : (
								<div className="mb-2 space-y-1.5">
									{filterRules.map((rule) => {
										const propSchema = schemaMap.get(rule.propertyId);
										const ops = getOperators(propSchema);
										const hideValue =
											rule.operator === 'is_empty' || rule.operator === 'is_not_empty';
										return (
											<div key={rule.id} className="flex items-center gap-1.5">
												<select
													value={rule.propertyId}
													onChange={(e) => {
														const nextSchema = schemaMap.get(e.target.value);
														const nextOps = getOperators(nextSchema);
														updateFilterRule(rule.id, {
															propertyId: e.target.value,
															operator: nextOps[0].value,
															value:
																nextSchema?.type === 'checkbox'
																	? true
																	: nextSchema?.type === 'date' || nextSchema?.type === 'date_range'
																		? { relative: 'this_week' }
																		: '',
														});
													}}
													className="w-28 rounded border px-1.5 py-1 text-xs"
													style={{
														borderColor: 'var(--gl-border)',
														backgroundColor: 'var(--gl-surface)',
													}}
												>
													{schemas.map((s) => (
														<option key={s.id} value={s.id}>
															{s.label}
														</option>
													))}
												</select>

												<select
													value={rule.operator}
													onChange={(e) =>
														updateFilterRule(rule.id, {
															operator: e.target.value as FilterOperator,
														})
													}
													className="w-28 rounded border px-1.5 py-1 text-xs"
													style={{
														borderColor: 'var(--gl-border)',
														backgroundColor: 'var(--gl-surface)',
													}}
												>
													{ops.map((op) => (
														<option key={op.value} value={op.value}>
															{op.label}
														</option>
													))}
												</select>

												{!hideValue && (
													<div className="min-w-0 flex-1">
														{propSchema?.type === 'checkbox' ? (
															<select
																value={String(rule.value === true)}
																onChange={(e) =>
																	updateFilterRule(rule.id, { value: e.target.value === 'true' })
																}
																className="w-full rounded border px-1.5 py-1 text-xs"
																style={{
																	borderColor: 'var(--gl-border)',
																	backgroundColor: 'var(--gl-surface)',
																}}
															>
																<option value="true">Checked</option>
																<option value="false">Unchecked</option>
															</select>
														) : propSchema?.type === 'select' && propSchema.options?.length ? (
															<select
																value={typeof rule.value === 'string' ? rule.value : ''}
																onChange={(e) =>
																	updateFilterRule(rule.id, { value: e.target.value })
																}
																className="w-full rounded border px-1.5 py-1 text-xs"
																style={{
																	borderColor: 'var(--gl-border)',
																	backgroundColor: 'var(--gl-surface)',
																}}
															>
																<option value="">Select…</option>
																{propSchema.options.map((opt) => (
																	<option key={opt.value} value={opt.value}>
																		{opt.label ?? opt.value}
																	</option>
																))}
															</select>
														) : propSchema?.type === 'date' || propSchema?.type === 'date_range' ? (
															<select
																value={
																	typeof rule.value === 'object' &&
																	rule.value !== null &&
																	'relative' in rule.value
																		? rule.value.relative
																		: 'this_week'
																}
																onChange={(e) =>
																	updateFilterRule(rule.id, {
																		value: {
																			relative: e.target.value as
																				| 'today'
																				| 'this_week'
																				| 'next_7_days'
																				| 'past_7_days',
																		},
																	})
																}
																className="w-full rounded border px-1.5 py-1 text-xs"
																style={{
																	borderColor: 'var(--gl-border)',
																	backgroundColor: 'var(--gl-surface)',
																}}
															>
																<option value="today">Today</option>
																<option value="this_week">This Week</option>
																<option value="next_7_days">Next 7 Days</option>
																<option value="past_7_days">Past 7 Days</option>
															</select>
														) : (
															<input
																type={propSchema?.type === 'number' ? 'number' : 'text'}
																value={
																	typeof rule.value === 'string' || typeof rule.value === 'number'
																		? String(rule.value)
																		: ''
																}
																onChange={(e) =>
																	updateFilterRule(rule.id, {
																		value:
																			propSchema?.type === 'number'
																				? Number(e.target.value)
																				: e.target.value,
																	})
																}
																placeholder="Value…"
																className="w-full rounded border px-2 py-1 text-xs outline-none"
																style={{
																	borderColor: 'var(--gl-border)',
																	backgroundColor: 'var(--gl-surface)',
																}}
															/>
														)}
													</div>
												)}

												<button
													type="button"
													onClick={() => removeFilterRule(rule.id)}
													className="rounded p-1 hover:bg-[var(--gl-surface-hover)]"
													style={{ color: 'var(--gl-text-muted)' }}
												>
													<Trash2 className="h-3.5 w-3.5" />
												</button>
											</div>
										);
									})}
								</div>
							)}

							<div className="flex items-center justify-between border-t pt-2" style={{ borderColor: 'var(--gl-border)' }}>
								<button
									type="button"
									onClick={addFilterRule}
									className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium hover:bg-[var(--gl-surface-hover)]"
									style={{ color: 'var(--gl-accent)' }}
								>
									<Plus className="h-3.5 w-3.5" />
									<span>Add filter rule</span>
								</button>
								{filterCount > 0 && (
									<button
										type="button"
										onClick={() => updateFilter(undefined)}
										className="rounded px-2 py-1 text-xs hover:bg-[var(--gl-surface-hover)]"
										style={{ color: 'var(--gl-text-muted)' }}
									>
										Clear all
									</button>
								)}
							</div>
						</Popover.Content>
					</Popover.Portal>
				</Popover.Root>

				{/* Sort Popover */}
				<Popover.Root>
					<Popover.Trigger asChild>
						<button
							type="button"
							className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors hover:bg-[var(--gl-surface-hover)]"
							style={{
								color: sortCount > 0 ? 'var(--gl-accent)' : 'var(--gl-text-muted)',
								backgroundColor: sortCount > 0 ? 'var(--gl-accent-soft)' : 'transparent',
							}}
						>
							<ArrowUpDown className="h-3.5 w-3.5" />
							<span>Sort</span>
							{sortCount > 0 && <span className="tabular-nums">({sortCount})</span>}
						</button>
					</Popover.Trigger>
					<Popover.Portal container={portalContainer}>
						<Popover.Content className="gl-popover w-80 p-3" align="end" sideOffset={6}>
							<div className="mb-2 text-xs font-semibold">Sort Rules</div>
							{activeView.sorts.length === 0 ? (
								<div className="py-2 text-xs" style={{ color: 'var(--gl-text-muted)' }}>
									No sorting applied.
								</div>
							) : (
								<div className="mb-2 space-y-1.5">
									{activeView.sorts.map((rule, idx) => (
										<div key={`${rule.propertyId}-${idx}`} className="flex items-center gap-1.5">
											<select
												value={rule.propertyId}
												onChange={(e) =>
													onUpdateView((v) => ({
														...v,
														sorts: v.sorts.map((s, i) =>
															i === idx ? { ...s, propertyId: e.target.value } : s,
														),
													}))
												}
												className="flex-1 rounded border px-1.5 py-1 text-xs"
												style={{
													borderColor: 'var(--gl-border)',
													backgroundColor: 'var(--gl-surface)',
												}}
											>
												{schemas.map((s) => (
													<option key={s.id} value={s.id}>
														{s.label}
													</option>
												))}
											</select>
											<button
												type="button"
												onClick={() =>
													onUpdateView((v) => ({
														...v,
														sorts: v.sorts.map((s, i) =>
															i === idx
																? { ...s, direction: s.direction === 'asc' ? 'desc' : 'asc' }
																: s,
														),
													}))
												}
												className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs"
												style={{ borderColor: 'var(--gl-border)' }}
											>
												{rule.direction === 'asc' ? (
													<>
														<ArrowUp className="h-3 w-3" /> Asc
													</>
												) : (
													<>
														<ArrowDown className="h-3 w-3" /> Desc
													</>
												)}
											</button>
											<button
												type="button"
												onClick={() =>
													onUpdateView((v) => ({
														...v,
														sorts: v.sorts.filter((_, i) => i !== idx),
													}))
												}
												className="rounded p-1 hover:bg-[var(--gl-surface-hover)]"
												style={{ color: 'var(--gl-text-muted)' }}
											>
												<X className="h-3.5 w-3.5" />
											</button>
										</div>
									))}
								</div>
							)}
							<button
								type="button"
								onClick={addSortRule}
								className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium hover:bg-[var(--gl-surface-hover)]"
								style={{ color: 'var(--gl-accent)' }}
							>
								<Plus className="h-3.5 w-3.5" />
								<span>Add sort</span>
							</button>
						</Popover.Content>
					</Popover.Portal>
				</Popover.Root>

				{/* Group By (Table only) */}
				{activeView.type === 'table' && (
					<Popover.Root>
						<Popover.Trigger asChild>
							<button
								type="button"
								className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors hover:bg-[var(--gl-surface-hover)]"
								style={{
									color: hasGroup ? 'var(--gl-accent)' : 'var(--gl-text-muted)',
									backgroundColor: hasGroup ? 'var(--gl-accent-soft)' : 'transparent',
								}}
							>
								<Layers className="h-3.5 w-3.5" />
								<span>Group</span>
							</button>
						</Popover.Trigger>
						<Popover.Portal container={portalContainer}>
							<Popover.Content className="gl-popover w-60 p-2" align="end" sideOffset={6}>
								<div className="mb-1.5 px-1.5 text-xs font-semibold">Group Rows By</div>
								<div className="space-y-0.5">
									<button
										type="button"
										onClick={() =>
											onUpdateView((v) =>
												v.type === 'table' ? { ...v, groupBy: undefined } : v,
											)
										}
										className="flex w-full items-center justify-between rounded px-2 py-1.5 text-xs hover:bg-[var(--gl-surface-hover)]"
										style={{
											color: !hasGroup ? 'var(--gl-accent)' : 'var(--gl-text)',
										}}
									>
										<span>None</span>
									</button>
									{schemas
										.filter((s) => ['select', 'checkbox', 'relation', 'file_meta'].includes(s.type))
										.map((s) => {
											const active =
												(activeView as TableViewConfig).groupBy?.propertyId === s.id;
											return (
												<button
													key={s.id}
													type="button"
													onClick={() =>
														onUpdateView((v) =>
															v.type === 'table'
																? {
																		...v,
																		groupBy: {
																			propertyId: s.id,
																			sortDirection: 'asc',
																		},
																	}
																: v,
														)
													}
													className="flex w-full items-center justify-between rounded px-2 py-1.5 text-xs hover:bg-[var(--gl-surface-hover)]"
													style={{
														color: active ? 'var(--gl-accent)' : 'var(--gl-text)',
														fontWeight: active ? 600 : 400,
													}}
												>
													<span>{s.label}</span>
												</button>
											);
										})}
								</div>
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>
				)}

				{/* Properties Visibility & Order */}
				<Popover.Root>
					<Popover.Trigger asChild>
						<button
							type="button"
							className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors hover:bg-[var(--gl-surface-hover)]"
							style={{ color: 'var(--gl-text-muted)' }}
						>
							{activeView.type === 'table' ? (
								<Columns3 className="h-3.5 w-3.5" />
							) : (
								<SlidersHorizontal className="h-3.5 w-3.5" />
							)}
							<span className="hidden sm:inline">Properties</span>
						</button>
					</Popover.Trigger>
					<Popover.Portal container={portalContainer}>
						<Popover.Content className="gl-popover w-64 p-2.5" align="end" sideOffset={6}>
							<div className="mb-2 text-xs font-semibold">
								{activeView.type === 'table' ? 'Visible Columns' : 'Card Properties'}
							</div>
							<div className="max-h-64 space-y-1 overflow-y-auto">
								{schemas
									.filter((s) => activeView.type === 'table' || s.id !== 'title')
									.map((s) => {
										const isVisible =
											activeView.type === 'table'
												? (activeView.columns.find((c) => c.propertyId === s.id)?.visible ?? false)
												: activeView.cardProperties.includes(s.id);
										const disabled = activeView.type === 'table' && s.id === 'title';
										return (
											<div
												key={s.id}
												className="flex items-center justify-between rounded px-1.5 py-1 hover:bg-[var(--gl-surface-hover)]"
											>
												<label className="flex flex-1 cursor-pointer items-center gap-2 text-xs">
													<input
														type="checkbox"
														checked={isVisible}
														disabled={disabled}
														onChange={() => togglePropertyVisibility(s.id)}
														className="accent-[var(--gl-accent)]"
													/>
													<span className="truncate">{s.label}</span>
												</label>
												<div className="flex items-center gap-0.5">
													<button
														type="button"
														onClick={() => moveProperty(s.id, -1)}
														className="rounded p-0.5 hover:bg-[var(--gl-surface-active)]"
														title="Move up"
													>
														<ArrowUp className="h-3 w-3" />
													</button>
													<button
														type="button"
														onClick={() => moveProperty(s.id, 1)}
														className="rounded p-0.5 hover:bg-[var(--gl-surface-active)]"
														title="Move down"
													>
														<ArrowDown className="h-3 w-3" />
													</button>
												</div>
											</div>
										);
									})}
							</div>
						</Popover.Content>
					</Popover.Portal>
				</Popover.Root>

				{/* Search */}
				{searchExpanded || searchQuery ? (
					<div
						className="flex items-center gap-1 rounded-md border px-2 py-0.5"
						style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
					>
						<Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--gl-text-faint)' }} />
						<input
							ref={inputRef}
							type="text"
							value={searchQuery}
							onChange={(e) => onSearchChange(e.target.value)}
							onBlur={() => {
								if (!searchQuery) setSearchExpanded(false);
							}}
							placeholder="Search…"
							className="w-32 bg-transparent text-xs outline-none sm:w-40"
							autoFocus
						/>
						{searchQuery && (
							<button
								type="button"
								onClick={() => {
									onSearchChange('');
									setSearchExpanded(false);
								}}
								className="rounded p-0.5 hover:bg-[var(--gl-surface-hover)]"
							>
								<X className="h-3 w-3" />
							</button>
						)}
					</div>
				) : (
					<button
						type="button"
						onClick={() => {
							setSearchExpanded(true);
							setTimeout(() => inputRef.current?.focus(), 0);
						}}
						title="Search (/)"
						className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--gl-surface-hover)]"
						style={{ color: 'var(--gl-text-muted)' }}
					>
						<Search className="h-3.5 w-3.5" />
					</button>
				)}

				{/* Undo / Redo */}
				<div className="mx-0.5 flex items-center border-l pl-1" style={{ borderColor: 'var(--gl-border)' }}>
					<button
						type="button"
						disabled={!canUndo}
						onClick={onUndo}
						title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Undo (Ctrl+Z)'}
						className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--gl-surface-hover)]"
						style={{ color: 'var(--gl-text-muted)' }}
					>
						<Undo2 className="h-3.5 w-3.5" />
					</button>
					<button
						type="button"
						disabled={!canRedo}
						onClick={onRedo}
						title={redoLabel ? `Redo: ${redoLabel} (Ctrl+Shift+Z)` : 'Redo (Ctrl+Shift+Z)'}
						className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--gl-surface-hover)]"
						style={{ color: 'var(--gl-text-muted)' }}
					>
						<Redo2 className="h-3.5 w-3.5" />
					</button>
				</div>

				{/* Primary + New Button */}
				<button
					type="button"
					onClick={onCreateRecord}
					className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-white transition-opacity hover:opacity-90"
					style={{ backgroundColor: 'var(--gl-accent)' }}
				>
					<Plus className="h-3.5 w-3.5" />
					<span>New</span>
				</button>
			</div>
		</div>
	);
};
