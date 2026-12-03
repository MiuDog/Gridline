import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
	draggable,
	dropTargetForElements,
	monitorForElements,
} from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import * as Popover from '@radix-ui/react-popover';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
	AlertTriangle,
	Calendar as CalendarIcon,
	GripVertical,
	Inbox,
	MoreHorizontal,
	Plus,
	Settings2,
} from 'lucide-react';
import {
	classifyMatrixRecords,
	computeQuadrantWritePatch,
	createEisenhowerMatrixView,
	createImpactEffortMatrixView,
	extractWikilinkLabel,
	getPropertyValue,
	pickDeterministicColor,
	type MatrixAxisConfig,
	type MatrixViewConfig,
	type PropertyPatch,
	type PropertySchema,
	type QuadrantKey,
	type RecordItem,
} from '@core/index';
import { SemanticBadge } from '@ui/editors/InlinePropertyEditors';
import { getGridlinePortalContainer } from '@ui/components/portal';

export interface MatrixViewProps {
	records: RecordItem[];
	schemas: PropertySchema[];
	view: MatrixViewConfig;
	onOpenSidePeek(recordId: string): void;
	onPatchRecord(recordId: string, patch: PropertyPatch, label?: string): void;
	onCreateRecord(extraProps?: Record<string, string | number | boolean | null>): void;
	onUpdateView(updater: (view: MatrixViewConfig) => MatrixViewConfig): void;
}

const QUADRANT_KEYS: QuadrantKey[] = [
	'q2_lowX_highY',
	'q1_highX_highY',
	'q4_lowX_lowY',
	'q3_highX_lowY',
];

interface MatrixCardProps {
	instanceId: string;
	record: RecordItem;
	cardSchemas: PropertySchema[];
	view: MatrixViewConfig;
	onOpenSidePeek(recordId: string): void;
	onQuickMove(recordId: string, target: QuadrantKey): void;
}

const MatrixCard: React.FC<MatrixCardProps> = ({
	instanceId,
	record,
	cardSchemas,
	view,
	onOpenSidePeek,
	onQuickMove,
}) => {
	const ref = useRef<HTMLDivElement>(null);
	const [dragging, setDragging] = useState(false);
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		return draggable({
			element: el,
			getInitialData: () => ({
				kind: 'gridline-matrix-card',
				instanceId,
				recordId: record.id,
				recordName: record.name,
			}),
			onDragStart: () => setDragging(true),
			onDrop: () => setDragging(false),
		});
	}, [instanceId, record.id, record.name]);

	return (
		<div
			ref={ref}
			onClick={() => onOpenSidePeek(record.id)}
			className={`group cursor-pointer rounded-md border p-2.5 transition-all hover:border-[var(--gl-border-strong)] ${
				dragging ? 'gl-card-dragging' : ''
			}`}
			style={{
				backgroundColor: 'var(--gl-surface-elevated)',
				borderColor: 'var(--gl-border)',
				boxShadow: 'var(--gl-shadow-sm)',
			}}
		>
			<div className="flex items-start gap-1.5">
				<GripVertical
					className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-grab opacity-35 transition-opacity group-hover:opacity-80"
					style={{ color: 'var(--gl-text-muted)' }}
				/>
				<div className="min-w-0 flex-1">
					<div className="line-clamp-2 text-[13px] font-medium leading-snug">
						{record.name}
					</div>
				</div>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger asChild>
						<button
							type="button"
							onClick={(e) => e.stopPropagation()}
							className="rounded p-0.5 opacity-0 transition-opacity hover:bg-[var(--gl-surface-hover)] group-hover:opacity-100"
							style={{ color: 'var(--gl-text-muted)' }}
							aria-label="Card actions"
						>
							<MoreHorizontal className="h-3.5 w-3.5" />
						</button>
					</DropdownMenu.Trigger>
					<DropdownMenu.Portal container={portalContainer}>
						<DropdownMenu.Content
							className="gl-popover w-48 p-1"
							align="end"
							onClick={(e) => e.stopPropagation()}
						>
							<div className="px-2 py-1 text-[11px] font-medium" style={{ color: 'var(--gl-text-muted)' }}>
								Move to quadrant
							</div>
							{QUADRANT_KEYS.map((qKey) => (
								<DropdownMenu.Item
									key={qKey}
									onSelect={() => onQuickMove(record.id, qKey)}
									className="flex cursor-pointer items-center justify-between rounded px-2 py-1.5 text-xs outline-none hover:bg-[var(--gl-surface-hover)]"
								>
									<span>{view.quadrants[qKey].title}</span>
								</DropdownMenu.Item>
							))}
						</DropdownMenu.Content>
					</DropdownMenu.Portal>
				</DropdownMenu.Root>
			</div>

			{/* Property Chips */}
			{cardSchemas.length > 0 && (
				<div className="mt-2 flex flex-wrap items-center gap-1.5 pl-5">
					{cardSchemas.map((schema) => {
						const val = getPropertyValue(record, schema);
						if (val === null || val === undefined || val === '') return null;
						if (Array.isArray(val) && val.length === 0) return null;

						if (schema.type === 'select' && typeof val === 'string') {
							const opt = schema.options?.find((o) => o.value === val);
							return (
								<SemanticBadge
									key={schema.id}
									label={opt?.label ?? val}
									color={opt?.color ?? pickDeterministicColor(val)}
								/>
							);
						}
						if (schema.type === 'date' && typeof val === 'string') {
							return (
								<span
									key={schema.id}
									className="inline-flex items-center gap-1 text-[11px] tabular-nums"
									style={{ color: 'var(--gl-text-muted)' }}
								>
									<CalendarIcon className="h-3 w-3 opacity-60" />
									{val}
								</span>
							);
						}
						if (schema.type === 'progress' && typeof val === 'object' && 'total' in val) {
							if (val.total === 0) return null;
							return (
								<span
									key={schema.id}
									className="inline-flex items-center gap-1 text-[11px] tabular-nums"
									style={{ color: 'var(--gl-text-muted)' }}
								>
									<span
										className="inline-block h-1.5 w-10 overflow-hidden rounded-full"
										style={{ backgroundColor: 'var(--gl-border)' }}
									>
										<span
											className="block h-full rounded-full"
											style={{
												width: `${val.percent}%`,
												backgroundColor:
													val.percent === 100
														? 'var(--gl-tag-green-fg)'
														: 'var(--gl-accent)',
											}}
										/>
									</span>
									{val.done}/{val.total}
								</span>
							);
						}
						if (schema.type === 'number' && typeof val === 'number') {
							return (
								<span
									key={schema.id}
									className="rounded px-1.5 py-0.5 text-[11px] tabular-nums"
									style={{
										backgroundColor: 'var(--gl-surface)',
										color: 'var(--gl-text-muted)',
									}}
								>
									{schema.label}: {val}
								</span>
							);
						}
						if (schema.type === 'relation' && Array.isArray(val)) {
							return (
								<span
									key={schema.id}
									className="truncate rounded border px-1.5 py-0.5 text-[11px]"
									style={{
										borderColor: 'var(--gl-border)',
										color: 'var(--gl-text-muted)',
									}}
								>
									{extractWikilinkLabel(val[0])}
								</span>
							);
						}
						return null;
					})}
				</div>
			)}
		</div>
	);
};

interface QuadrantPanelProps {
	instanceId: string;
	quadrantKey: QuadrantKey;
	view: MatrixViewConfig;
	records: RecordItem[];
	cardSchemas: PropertySchema[];
	onOpenSidePeek(recordId: string): void;
	onQuickMove(recordId: string, target: QuadrantKey): void;
	onQuickAdd(quadrantKey: QuadrantKey): void;
}

const QuadrantPanel: React.FC<QuadrantPanelProps> = ({
	instanceId,
	quadrantKey,
	view,
	records,
	cardSchemas,
	onOpenSidePeek,
	onQuickMove,
	onQuickAdd,
}) => {
	const dropRef = useRef<HTMLDivElement>(null);
	const [isOver, setIsOver] = useState(false);
	const meta = view.quadrants[quadrantKey];
	const wipExceeded = meta.wipLimit !== undefined && records.length > meta.wipLimit;

	useEffect(() => {
		const el = dropRef.current;
		if (!el) return;
		return dropTargetForElements({
			element: el,
			getData: () => ({ kind: 'gridline-matrix-quadrant', instanceId, quadrantKey }),
			canDrop: ({ source }) =>
				source.data.kind === 'gridline-matrix-card' && source.data.instanceId === instanceId,
			onDragEnter: () => setIsOver(true),
			onDragLeave: () => setIsOver(false),
			onDrop: () => setIsOver(false),
		});
	}, [instanceId, quadrantKey]);

	return (
		<div
			ref={dropRef}
			className={`flex min-h-[210px] flex-col rounded-lg border transition-colors ${
				isOver ? 'gl-quadrant-drop-active' : ''
			}`}
			style={{
				borderColor: 'var(--gl-border)',
				backgroundColor: 'var(--gl-surface)',
			}}
		>
			{/* Quadrant Header */}
			<div
				className="flex items-center justify-between gap-2 border-b px-3 py-2"
				style={{ borderColor: 'var(--gl-border)' }}
			>
				<div className="flex min-w-0 items-center gap-2">
					<SemanticBadge label={meta.title} color={meta.color} />
					{meta.subtitle && (
						<span className="truncate text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
							{meta.subtitle}
						</span>
					)}
				</div>
				<div className="flex shrink-0 items-center gap-1.5">
					<span
						className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
						style={{
							backgroundColor: wipExceeded ? 'var(--gl-tag-red-bg)' : 'var(--gl-surface-hover)',
							color: wipExceeded ? 'var(--gl-tag-red-fg)' : 'var(--gl-text-muted)',
						}}
						title={wipExceeded ? `WIP limit (${meta.wipLimit}) exceeded` : undefined}
					>
						{wipExceeded && <AlertTriangle className="h-3 w-3" />}
						{records.length}
						{meta.wipLimit ? `/${meta.wipLimit}` : ''}
					</span>
					<button
						type="button"
						onClick={() => onQuickAdd(quadrantKey)}
						title={`Add note directly to ${meta.title}`}
						className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--gl-surface-hover)]"
						style={{ color: 'var(--gl-text-muted)' }}
					>
						<Plus className="h-3.5 w-3.5" />
					</button>
				</div>
			</div>

			{/* Cards List */}
			<div className="flex-1 space-y-2 overflow-y-auto p-2.5">
				{records.length === 0 ? (
					<div
						className="flex h-full min-h-[120px] items-center justify-center rounded-md border border-dashed text-xs"
						style={{ borderColor: 'var(--gl-border)', color: 'var(--gl-text-faint)' }}
					>
						Drop cards here
					</div>
				) : (
					records.map((rec) => (
						<MatrixCard
							key={rec.id}
							instanceId={instanceId}
							record={rec}
							cardSchemas={cardSchemas}
							view={view}
							onOpenSidePeek={onOpenSidePeek}
							onQuickMove={onQuickMove}
						/>
					))
				)}
			</div>
		</div>
	);
};

export const MatrixView: React.FC<MatrixViewProps> = ({
	records,
	schemas,
	view,
	onOpenSidePeek,
	onPatchRecord,
	onCreateRecord,
	onUpdateView,
}) => {
	const instanceId = useId();
	const schemaMap = useMemo(() => new Map(schemas.map((s) => [s.id, s])), [schemas]);
	const [trayOpen, setTrayOpen] = useState(view.showUnassignedTray);
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	const cardSchemas = useMemo(
		() =>
			view.cardProperties
				.map((id) => schemaMap.get(id))
				.filter((s): s is PropertySchema => Boolean(s)),
		[view.cardProperties, schemaMap],
	);

	const { quadrants, unassigned } = useMemo(
		() => classifyMatrixRecords(records, view, schemaMap),
		[records, view, schemaMap],
	);

	const moveRecordToQuadrant = (recordId: string, quadrantKey: QuadrantKey) => {
		const patch = computeQuadrantWritePatch(quadrantKey, view, schemaMap);
		const targetTitle = view.quadrants[quadrantKey].title;
		onPatchRecord(recordId, patch, `Moved to ${targetTitle}`);
	};

	useEffect(() => {
		return monitorForElements({
			onDrop({ source, location }) {
				if (
					source.data.kind !== 'gridline-matrix-card' ||
					source.data.instanceId !== instanceId
				) {
					return;
				}
				const target = location.current.dropTargets[0];
				if (
					!target ||
					target.data.kind !== 'gridline-matrix-quadrant' ||
					target.data.instanceId !== instanceId
				) {
					return;
				}
				const recordId = String(source.data.recordId);
				const quadrantKey = target.data.quadrantKey as QuadrantKey;
				moveRecordToQuadrant(recordId, quadrantKey);
			},
		});
	});

	const handleQuickAdd = (quadrantKey: QuadrantKey) => {
		const patch = computeQuadrantWritePatch(quadrantKey, view, schemaMap);
		const clean: Record<string, string | number | boolean | null> = {};
		for (const [k, v] of Object.entries(patch)) {
			if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v === null) {
				clean[k] = v;
			}
		}
		onCreateRecord(clean);
	};

	const updateAxis = (which: 'xAxis' | 'yAxis', nextAxis: MatrixAxisConfig) => {
		onUpdateView((v) => ({ ...v, [which]: nextAxis }));
	};

	const axisCandidateSchemas = schemas.filter((s) =>
		['checkbox', 'number', 'select'].includes(s.type),
	);

	return (
		<div className="flex min-h-0 flex-1 flex-col overflow-hidden">
			{/* Matrix Sub-Header: Axis Info + Preset / Axis Settings */}
			<div
				className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 text-xs"
				style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
			>
				<div className="flex flex-wrap items-center gap-2">
					<span style={{ color: 'var(--gl-text-muted)' }}>
						X: <strong style={{ color: 'var(--gl-text)' }}>{view.xAxis.label}</strong>
					</span>
					<span style={{ color: 'var(--gl-text-faint)' }}>×</span>
					<span style={{ color: 'var(--gl-text-muted)' }}>
						Y: <strong style={{ color: 'var(--gl-text)' }}>{view.yAxis.label}</strong>
					</span>
				</div>

				<div className="flex items-center gap-1.5">
					{/* Axis Settings Popover */}
					<Popover.Root>
						<Popover.Trigger asChild>
							<button
								type="button"
								className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-[var(--gl-surface-hover)]"
								style={{ color: 'var(--gl-text-muted)' }}
							>
								<Settings2 className="h-3.5 w-3.5" />
								<span>Configure Axes</span>
							</button>
						</Popover.Trigger>
						<Popover.Portal container={portalContainer}>
							<Popover.Content className="gl-popover w-80 space-y-3 p-3" align="end" sideOffset={6}>
								<div className="text-xs font-semibold">Matrix Presets</div>
								<div className="grid grid-cols-2 gap-1.5">
									<button
										type="button"
										onClick={() =>
											onUpdateView((v) => {
												const preset = createEisenhowerMatrixView(v.id, v.name);
												return { ...preset, filter: v.filter, sorts: v.sorts };
											})
										}
										className="rounded border px-2 py-1.5 text-xs font-medium hover:bg-[var(--gl-surface-hover)]"
										style={{ borderColor: 'var(--gl-border)' }}
									>
										Urgent × Important
									</button>
									<button
										type="button"
										onClick={() =>
											onUpdateView((v) => {
												const preset = createImpactEffortMatrixView(v.id, v.name);
												return { ...preset, filter: v.filter, sorts: v.sorts };
											})
										}
										className="rounded border px-2 py-1.5 text-xs font-medium hover:bg-[var(--gl-surface-hover)]"
										style={{ borderColor: 'var(--gl-border)' }}
									>
										Impact × Effort
									</button>
								</div>

								{(['xAxis', 'yAxis'] as const).map((which) => {
									const axis = view[which];
									return (
										<div
											key={which}
											className="space-y-1.5 border-t pt-2"
											style={{ borderColor: 'var(--gl-border)' }}
										>
											<div className="text-[11px] font-semibold uppercase" style={{ color: 'var(--gl-text-muted)' }}>
												{which === 'xAxis' ? 'X Axis (Horizontal)' : 'Y Axis (Vertical)'}
											</div>
											<select
												value={axis.propertyId}
												onChange={(e) => {
													const s = schemaMap.get(e.target.value);
													if (!s) return;
													if (s.type === 'checkbox') {
														updateAxis(which, {
															propertyId: s.id,
															label: s.label,
															mode: 'boolean',
															highLabel: s.label,
															lowLabel: `Not ${s.label}`,
														});
													} else if (s.type === 'number') {
														updateAxis(which, {
															propertyId: s.id,
															label: s.label,
															mode: 'threshold',
															threshold: {
																operator: '>=',
																cutoff: 3,
																highWriteValue: 5,
																lowWriteValue: 1,
															},
															highLabel: `High ${s.label} (≥3)`,
															lowLabel: `Low ${s.label} (<3)`,
														});
													} else if (s.type === 'select') {
														const opts = s.options?.map((o) => o.value) ?? [];
														const highVals = opts.slice(0, Math.max(1, Math.ceil(opts.length / 2)));
														const lowVals = opts.slice(highVals.length);
														updateAxis(which, {
															propertyId: s.id,
															label: s.label,
															mode: 'option_bucket',
															buckets: {
																highValues: highVals,
																lowValues: lowVals,
																highWriteValue: highVals[0] ?? '',
																lowWriteValue: lowVals[0] ?? highVals[0] ?? '',
															},
															highLabel: highVals.join(', ') || 'High',
															lowLabel: lowVals.join(', ') || 'Low',
														});
													}
												}}
												className="w-full rounded border px-2 py-1 text-xs"
												style={{
													borderColor: 'var(--gl-border)',
													backgroundColor: 'var(--gl-surface)',
												}}
											>
												{axisCandidateSchemas.map((s) => (
													<option key={s.id} value={s.id}>
														{s.label} ({s.type})
													</option>
												))}
											</select>

											{axis.mode === 'threshold' && axis.threshold && (
												<div className="flex items-center gap-2 text-xs">
													<span style={{ color: 'var(--gl-text-muted)' }}>Cutoff:</span>
													<input
														type="number"
														value={axis.threshold.cutoff}
														onChange={(e) => {
															const cutoff = Number(e.target.value);
															updateAxis(which, {
																...axis,
																threshold: { ...axis.threshold!, cutoff },
																highLabel: `High ${axis.label} (${axis.threshold!.operator}${cutoff})`,
																lowLabel: `Low ${axis.label}`,
															});
														}}
														className="w-20 rounded border px-2 py-0.5 text-xs"
														style={{
															borderColor: 'var(--gl-border)',
															backgroundColor: 'var(--gl-surface)',
														}}
													/>
												</div>
											)}
										</div>
									);
								})}
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>

					<button
						type="button"
						onClick={() => setTrayOpen((v) => !v)}
						className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-[var(--gl-surface-hover)]"
						style={{
							color: unassigned.length > 0 ? 'var(--gl-accent)' : 'var(--gl-text-muted)',
							backgroundColor: trayOpen ? 'var(--gl-surface-hover)' : 'transparent',
						}}
					>
						<Inbox className="h-3.5 w-3.5" />
						<span>Unassigned ({unassigned.length})</span>
					</button>
				</div>
			</div>

			{/* Main Matrix Grid + Optional Unassigned Tray */}
			<div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3 lg:flex-row">
				<div className="flex min-w-0 flex-1 flex-col gap-2">
					{/* Column Axis Headers (X Axis: Low left / High right OR Eisenhower Urgent left?)
					    Standard Cartesian: Left = Low X, Right = High X; Top = High Y, Bottom = Low Y */}
					<div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:pl-7">
						<div className="text-center text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--gl-text-muted)' }}>
							← {view.xAxis.lowLabel}
						</div>
						<div className="text-center text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--gl-text-muted)' }}>
							{view.xAxis.highLabel} →
						</div>
					</div>

					{/* Top Row: High Y */}
					<div className="flex min-h-0 flex-1 gap-2">
						<div className="hidden w-5 shrink-0 items-center justify-center md:flex">
							<span
								className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider"
								style={{
									color: 'var(--gl-text-muted)',
									writingMode: 'vertical-rl',
									transform: 'rotate(180deg)',
								}}
							>
								{view.yAxis.highLabel} ↑
							</span>
						</div>
						<div className="grid flex-1 grid-cols-1 gap-3 md:grid-cols-2">
							<QuadrantPanel
								instanceId={instanceId}
								quadrantKey="q2_lowX_highY"
								view={view}
								records={quadrants.q2_lowX_highY}
								cardSchemas={cardSchemas}
								onOpenSidePeek={onOpenSidePeek}
								onQuickMove={moveRecordToQuadrant}
								onQuickAdd={handleQuickAdd}
							/>
							<QuadrantPanel
								instanceId={instanceId}
								quadrantKey="q1_highX_highY"
								view={view}
								records={quadrants.q1_highX_highY}
								cardSchemas={cardSchemas}
								onOpenSidePeek={onOpenSidePeek}
								onQuickMove={moveRecordToQuadrant}
								onQuickAdd={handleQuickAdd}
							/>
						</div>
					</div>

					{/* Bottom Row: Low Y */}
					<div className="flex min-h-0 flex-1 gap-2">
						<div className="hidden w-5 shrink-0 items-center justify-center md:flex">
							<span
								className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider"
								style={{
									color: 'var(--gl-text-muted)',
									writingMode: 'vertical-rl',
									transform: 'rotate(180deg)',
								}}
							>
								↓ {view.yAxis.lowLabel}
							</span>
						</div>
						<div className="grid flex-1 grid-cols-1 gap-3 md:grid-cols-2">
							<QuadrantPanel
								instanceId={instanceId}
								quadrantKey="q4_lowX_lowY"
								view={view}
								records={quadrants.q4_lowX_lowY}
								cardSchemas={cardSchemas}
								onOpenSidePeek={onOpenSidePeek}
								onQuickMove={moveRecordToQuadrant}
								onQuickAdd={handleQuickAdd}
							/>
							<QuadrantPanel
								instanceId={instanceId}
								quadrantKey="q3_highX_lowY"
								view={view}
								records={quadrants.q3_highX_lowY}
								cardSchemas={cardSchemas}
								onOpenSidePeek={onOpenSidePeek}
								onQuickMove={moveRecordToQuadrant}
								onQuickAdd={handleQuickAdd}
							/>
						</div>
					</div>
				</div>

				{/* Unassigned Tray */}
				{trayOpen && (
					<div
						className="flex w-full shrink-0 flex-col rounded-lg border lg:w-72"
						style={{
							borderColor: 'var(--gl-border)',
							backgroundColor: 'var(--gl-surface)',
						}}
					>
						<div
							className="flex items-center justify-between border-b px-3 py-2"
							style={{ borderColor: 'var(--gl-border)' }}
						>
							<div className="flex items-center gap-1.5 text-xs font-semibold">
								<Inbox className="h-3.5 w-3.5" style={{ color: 'var(--gl-accent)' }} />
								<span>Unassigned</span>
								<span className="text-[11px] tabular-nums" style={{ color: 'var(--gl-text-muted)' }}>
									({unassigned.length})
								</span>
							</div>
						</div>
						<div className="px-3 pt-2 text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
							Drag any card into a quadrant to set both <strong>{view.xAxis.label}</strong> and{' '}
							<strong>{view.yAxis.label}</strong> at once.
						</div>
						<div className="flex-1 space-y-2 overflow-y-auto p-2.5">
							{unassigned.length === 0 ? (
								<div
									className="py-8 text-center text-xs"
									style={{ color: 'var(--gl-text-faint)' }}
								>
									All notes are classified!
								</div>
							) : (
								unassigned.map((rec) => (
									<MatrixCard
										key={rec.id}
										instanceId={instanceId}
										record={rec}
										cardSchemas={cardSchemas}
										view={view}
										onOpenSidePeek={onOpenSidePeek}
										onQuickMove={moveRecordToQuadrant}
									/>
								))
							)}
						</div>
					</div>
				)}
			</div>
		</div>
	);
};
