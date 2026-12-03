import React, { useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
	ArrowDown,
	ArrowUp,
	ArrowUpDown,
	Calendar as CalendarIcon,
	CheckSquare,
	Columns3,
	Filter,
	GanttChart,
	Kanban,
	Layers,
	LayoutGrid,
	MoreHorizontal,
	Plus,
	Redo2,
	Repeat,
	Search,
	Table2,
	Trash2,
	Undo2,
	X,
} from 'lucide-react';
import {
	type FilterCondition,
	type FilterGroup,
	type FilterOperator,
	type PropertySchema,
	type RecordItem,
	type SortRule,
	type TableViewConfig,
	type ViewConfig,
} from '@core/index';
import { getGridlinePortalContainer } from '@ui/components/portal';
import { NodeCreateOrReferencePopover } from '@ui/components/NodeCreateOrReferencePopover';

export interface ViewControlBarProps {
	views: ViewConfig[];
	activeView: ViewConfig;
	schemas: PropertySchema[];
	referenceableNodes?: RecordItem[];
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
	onCreateRecord(title?: string): void;
	onReferenceExisting?(nodeId: string): void;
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
	if (view.type === 'calendar') return <CalendarIcon className="h-3.5 w-3.5" />;
	if (view.type === 'today') return <CheckSquare className="h-3.5 w-3.5" />;
	if (view.type === 'timeline') return <GanttChart className="h-3.5 w-3.5" />;
	if (view.type === 'board') return <Kanban className="h-3.5 w-3.5" />;
	if (view.type === 'hobbylist') return <Repeat className="h-3.5 w-3.5" />;
	return <LayoutGrid className="h-3.5 w-3.5" />;
}

export const ViewControlBar: React.FC<ViewControlBarProps> = ({
	views,
	activeView,
	schemas,
	referenceableNodes = [],
	searchQuery,
	totalCount,
	filteredCount,
	canUndo,
	canRedo,
	undoLabel,
	redoLabel,
	searchInputRef,
	onSelectView,
	onUpdateView,
	onSearchChange,
	onCreateRecord,
	onReferenceExisting,
	onUndo,
	onRedo,
}) => {
	const [searchExpanded, setSearchExpanded] = useState(Boolean(searchQuery));
	const [propsOpen, setPropsOpen] = useState(false);
	const [groupOpen, setGroupOpen] = useState(false);
	const internalSearchRef = useRef<HTMLInputElement>(null);
	const inputRef = searchInputRef ?? internalSearchRef;
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	const schemaMap = useMemo(() => new Map(schemas.map((s) => [s.id, s])), [schemas]);
	const filterRules =
		activeView.filter?.rules.filter((r): r is FilterCondition => r.kind === 'condition') ?? [];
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
		updateFilter({ ...current, rules: [...current.rules, newCond] });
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
					: [...view.columns, { propertyId, width: 120, visible: true, aggregation: 'none' as const }];
				return {
					...view,
					columns: nextCols,
					visibleProperties: nextCols.filter((c) => c.visible).map((c) => c.propertyId),
				};
			}
			if (view.type === 'matrix') {
				const exists = view.cardProperties.includes(propertyId);
				const nextCards = exists
					? view.cardProperties.filter((id) => id !== propertyId)
					: [...view.cardProperties, propertyId];
				return { ...view, cardProperties: nextCards, visibleProperties: nextCards };
			}
			return view;
		});
	};

	return (
		<div
			className="gl-toolbar flex flex-wrap items-center justify-between gap-2 px-2 py-1.5"
			style={{ borderBottom: '1px solid var(--gl-border)' }}
		>
			{/* Left: Quiet Title or Flat View Switcher */}
			<div className="flex min-w-0 items-center gap-1">
				{views.length === 1 ? (
					<div className="inline-flex items-center gap-1.5 px-1 text-xs font-semibold" style={{ color: 'var(--gl-text)' }}>
						<span style={{ color: 'var(--gl-text-muted)' }}>{getViewIcon(activeView)}</span>
						<span className="truncate">{activeView.name}</span>
						<span className="ml-1 text-[11px] font-normal tabular-nums" style={{ color: 'var(--gl-text-faint)' }}>
							{filteredCount === totalCount ? totalCount : `${filteredCount}/${totalCount}`}
						</span>
					</div>
				) : (
					views.map((view) => {
						const isActive = view.id === activeView.id;
						return (
							<div
								key={view.id}
								role="button"
								tabIndex={0}
								data-active={isActive ? 'true' : undefined}
								onClick={() => onSelectView(view.id)}
								className="gl-flat"
							>
								{getViewIcon(view)}
								<span>{view.name}</span>
							</div>
						);
					})
				)}
			</div>

			{/* Right: Minimal Flat Controls (consolidates secondary options under `...`) */}
			<div className="flex items-center gap-0.5">
				{/* Filter */}
				<Popover.Root>
					<Popover.Trigger asChild>
						<div
							role="button"
							tabIndex={0}
							data-active={filterCount > 0 ? 'true' : undefined}
							className="gl-flat"
							title="Filter"
						>
							<Filter className="h-3.5 w-3.5" />
							{filterCount > 0 && <span className="tabular-nums">{filterCount}</span>}
						</div>
					</Popover.Trigger>
					<Popover.Portal container={portalContainer}>
						<Popover.Content className="gl-popover w-[440px] max-w-[92vw] p-3" align="end" sideOffset={6}>
							<div className="mb-2 flex items-center justify-between">
								<span className="text-xs font-semibold">Filters</span>
								{filterCount > 1 && activeView.filter && (
									<div
										role="button"
										tabIndex={0}
										onClick={() =>
											updateFilter({
												...activeView.filter!,
												combinator: activeView.filter!.combinator === 'and' ? 'or' : 'and',
											})
										}
										className="gl-flat uppercase"
										data-active="true"
									>
										{activeView.filter.combinator}
									</div>
								)}
							</div>

							{filterRules.length === 0 ? (
								<div className="py-3 text-center text-xs" style={{ color: 'var(--gl-text-muted)' }}>
									No active filters.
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
															value: nextSchema?.type === 'checkbox' ? true : '',
														});
													}}
													className="w-28 rounded border px-1.5 py-1 text-xs"
													style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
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
														updateFilterRule(rule.id, { operator: e.target.value as FilterOperator })
													}
													className="w-24 rounded border px-1.5 py-1 text-xs"
													style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
												>
													{ops.map((op) => (
														<option key={op.value} value={op.value}>
															{op.label}
														</option>
													))}
												</select>
												{!hideValue && (
													<input
														type="text"
														value={
															typeof rule.value === 'string' || typeof rule.value === 'number'
																? String(rule.value)
																: ''
														}
														onChange={(e) => updateFilterRule(rule.id, { value: e.target.value })}
														placeholder="Value…"
														className="min-w-0 flex-1 rounded border px-2 py-1 text-xs outline-none"
														style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
													/>
												)}
												<div
													role="button"
													tabIndex={0}
													onClick={() => removeFilterRule(rule.id)}
													className="gl-flat-icon"
												>
													<Trash2 className="h-3.5 w-3.5" />
												</div>
											</div>
										);
									})}
								</div>
							)}

							<div className="flex items-center justify-between border-t pt-2" style={{ borderColor: 'var(--gl-border)' }}>
								<div role="button" tabIndex={0} onClick={addFilterRule} className="gl-flat" data-active="true">
									<Plus className="h-3.5 w-3.5" />
									<span>Add rule</span>
								</div>
								{filterCount > 0 && (
									<div role="button" tabIndex={0} onClick={() => updateFilter(undefined)} className="gl-flat">
										Clear all
									</div>
								)}
							</div>
						</Popover.Content>
					</Popover.Portal>
				</Popover.Root>

				{/* Sort */}
				<Popover.Root>
					<Popover.Trigger asChild>
						<div
							role="button"
							tabIndex={0}
							data-active={sortCount > 0 ? 'true' : undefined}
							className="gl-flat"
							title="Sort"
						>
							<ArrowUpDown className="h-3.5 w-3.5" />
							{sortCount > 0 && <span className="tabular-nums">{sortCount}</span>}
						</div>
					</Popover.Trigger>
					<Popover.Portal container={portalContainer}>
						<Popover.Content className="gl-popover w-72 p-3" align="end" sideOffset={6}>
							<div className="mb-2 text-xs font-semibold">Sort</div>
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
											style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
										>
											{schemas.map((s) => (
												<option key={s.id} value={s.id}>
													{s.label}
												</option>
											))}
										</select>
										<div
											role="button"
											tabIndex={0}
											onClick={() =>
												onUpdateView((v) => ({
													...v,
													sorts: v.sorts.map((s, i) =>
														i === idx ? { ...s, direction: s.direction === 'asc' ? 'desc' : 'asc' } : s,
													),
												}))
											}
											className="gl-flat gl-control-btn border"
											style={{ borderColor: 'var(--gl-border)' }}
										>
											{rule.direction === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
										</div>
										<div
											role="button"
											tabIndex={0}
											onClick={() =>
												onUpdateView((v) => ({
													...v,
													sorts: v.sorts.filter((_, i) => i !== idx),
												}))
											}
											className="gl-flat-icon"
										>
											<X className="h-3.5 w-3.5" />
										</div>
									</div>
								))}
							</div>
							<div role="button" tabIndex={0} onClick={addSortRule} className="gl-flat" data-active="true">
								<Plus className="h-3.5 w-3.5" />
								<span>Add sort</span>
							</div>
						</Popover.Content>
					</Popover.Portal>
				</Popover.Root>

				{/* Search */}
				{searchExpanded || searchQuery ? (
					<div
						className="flex items-center gap-1 rounded border px-1.5 py-0.5"
						style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
					>
						<Search className="h-3 w-3 shrink-0" style={{ color: 'var(--gl-text-faint)' }} />
						<input
							ref={inputRef}
							type="text"
							value={searchQuery}
							onChange={(e) => onSearchChange(e.target.value)}
							onBlur={() => {
								if (!searchQuery) setSearchExpanded(false);
							}}
							placeholder="Search…"
							className="w-28 bg-transparent text-xs outline-none"
							autoFocus
						/>
						{searchQuery && (
							<div
								role="button"
								tabIndex={0}
								onClick={() => {
									onSearchChange('');
									setSearchExpanded(false);
								}}
								className="gl-flat-icon"
							>
								<X className="h-3 w-3" />
							</div>
						)}
					</div>
				) : (
					<div
						role="button"
						tabIndex={0}
						onClick={() => {
							setSearchExpanded(true);
							setTimeout(() => inputRef.current?.focus(), 0);
						}}
						title="Search (/)"
						className="gl-flat-icon"
					>
						<Search className="h-3.5 w-3.5" />
					</div>
				)}

				{/* Overflow Menu (Properties / Group / Undo / Redo) — keeps bar flat & uncluttered */}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger asChild>
						<div role="button" tabIndex={0} className="gl-flat-icon" title="View options">
							<MoreHorizontal className="h-3.5 w-3.5" />
						</div>
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal container={portalContainer}>
						<DropdownMenu.Content className="gl-popover w-48 p-1" align="end" sideOffset={4}>
							{activeView.type === 'table' && (
								<>
									<DropdownMenu.Item
										onSelect={() => setPropsOpen(true)}
										className="gl-menu-item outline-none"
									>
										<span className="inline-flex items-center gap-2">
											<Columns3 className="h-3.5 w-3.5 opacity-70" />
											Columns
										</span>
									</DropdownMenu.Item>
									<DropdownMenu.Item
										onSelect={() => setGroupOpen(true)}
										className="gl-menu-item outline-none"
									>
										<span className="inline-flex items-center gap-2">
											<Layers className="h-3.5 w-3.5 opacity-70" />
											Group by {hasGroup ? '●' : ''}
										</span>
									</DropdownMenu.Item>
								</>
							)}
							<DropdownMenu.Item
								disabled={!canUndo}
								onSelect={onUndo}
								className="gl-menu-item outline-none"
							>
								<span className="inline-flex items-center gap-2">
									<Undo2 className="h-3.5 w-3.5 opacity-70" />
									{undoLabel ? `Undo: ${undoLabel}` : 'Undo'}
								</span>
							</DropdownMenu.Item>
							<DropdownMenu.Item
								disabled={!canRedo}
								onSelect={onRedo}
								className="gl-menu-item outline-none"
							>
								<span className="inline-flex items-center gap-2">
									<Redo2 className="h-3.5 w-3.5 opacity-70" />
									{redoLabel ? `Redo: ${redoLabel}` : 'Redo'}
								</span>
							</DropdownMenu.Item>
						</DropdownMenu.Content>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>

				{/* Controlled Columns Popover */}
				{activeView.type === 'table' && (
					<Popover.Root open={propsOpen} onOpenChange={setPropsOpen}>
						<Popover.Anchor className="h-0 w-0" />
						<Popover.Portal container={portalContainer}>
							<Popover.Content className="gl-popover w-56 p-2.5" align="end" sideOffset={6}>
								<div className="mb-1.5 text-xs font-semibold">Visible Columns</div>
								<div className="max-h-60 space-y-1 overflow-y-auto">
									{schemas.map((s) => {
										const visible =
											(activeView as TableViewConfig).columns.find((c) => c.propertyId === s.id)
												?.visible ?? false;
										return (
											<label
												key={s.id}
												className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-[var(--gl-surface-hover)]"
											>
												<input
													type="checkbox"
													checked={visible}
													disabled={s.id === 'title'}
													onChange={() => togglePropertyVisibility(s.id)}
													className="accent-[var(--gl-accent)]"
												/>
												<span className="truncate">{s.label}</span>
											</label>
										);
									})}
								</div>
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>
				)}

				{/* Controlled Group Popover */}
				{activeView.type === 'table' && (
					<Popover.Root open={groupOpen} onOpenChange={setGroupOpen}>
						<Popover.Anchor className="h-0 w-0" />
						<Popover.Portal container={portalContainer}>
							<Popover.Content className="gl-popover w-52 p-2" align="end" sideOffset={6}>
								<div className="mb-1.5 px-1.5 text-xs font-semibold">Group By</div>
								<div
									role="button"
									tabIndex={0}
									onClick={() => {
										onUpdateView((v) => (v.type === 'table' ? { ...v, groupBy: undefined } : v));
										setGroupOpen(false);
									}}
									className="gl-menu-item"
								>
									None
								</div>
								{schemas
									.filter((s) => ['select', 'checkbox'].includes(s.type))
									.map((s) => (
										<div
											key={s.id}
											role="button"
											tabIndex={0}
											onClick={() => {
												onUpdateView((v) =>
													v.type === 'table'
														? { ...v, groupBy: { propertyId: s.id, sortDirection: 'asc' } }
														: v,
												);
												setGroupOpen(false);
											}}
											className="gl-menu-item"
										>
											{s.label}
										</div>
									))}
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>
				)}

				{/* Flat high-contrast "+ New" control with Create or Reference Existing Node */}
				{onReferenceExisting ? (
					<NodeCreateOrReferencePopover
						referenceableNodes={referenceableNodes}
						onCreateNew={(title) => onCreateRecord(title)}
						onReferenceExisting={onReferenceExisting}
						trigger={
							<div role="button" tabIndex={0} className="gl-flat-accent ml-1">
								<Plus className="h-3.5 w-3.5" />
								<span>New</span>
							</div>
						}
					/>
				) : (
					<div
						role="button"
						tabIndex={0}
						onClick={() => onCreateRecord()}
						className="gl-flat-accent ml-1"
					>
						<Plus className="h-3.5 w-3.5" />
						<span>New</span>
					</div>
				)}
			</div>
		</div>
	);
};
