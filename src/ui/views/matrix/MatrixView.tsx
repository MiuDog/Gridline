import React, { useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Maximize2, Minimize2, Settings2 } from 'lucide-react';
import {
	computeQuadrantWritePatch,
	createEisenhowerMatrixView,
	createImpactEffortMatrixView,
	evaluateMatrixAxis,
	type MatrixViewConfig,
	type NotePreviewBridge,
	type PropertyPatch,
	type PropertySchema,
	type QuadrantKey,
	type RecordItem,
} from '@core/index';
import { RichWikilinkText } from '@ui/components/RichWikilinkText';
import { getGridlinePortalContainer } from '@ui/components/portal';

export interface MatrixViewProps {
	records: RecordItem[];
	schemas: PropertySchema[];
	view: MatrixViewConfig;
	previewBridge?: NotePreviewBridge;
	onOpenSidePeek(recordId: string): void;
	onPatchRecord(recordId: string, patch: PropertyPatch, label?: string): void;
	onDeleteRecords?(recordIds: string[]): void;
	onCreateRecord(extraProps?: Record<string, string | number | boolean | null>): void;
	onUpdateView(updater: (view: MatrixViewConfig) => MatrixViewConfig): void;
}

function clamp(n: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, n));
}

function quadrantFromCoords(x: number, y: number): QuadrantKey {
	if (x >= 0 && y >= 0) return 'q1_highX_highY';
	if (x < 0 && y >= 0) return 'q2_lowX_highY';
	if (x >= 0 && y < 0) return 'q3_highX_lowY';
	return 'q4_lowX_lowY';
}

function resolveRecordCoords(
	record: RecordItem,
	index: number,
	view: MatrixViewConfig,
	schemaMap: Map<string, PropertySchema>,
): { x: number; y: number } {
	const rawX = record.properties.x;
	const rawY = record.properties.y;
	if (typeof rawX === 'number' && typeof rawY === 'number') {
		return { x: clamp(rawX, -92, 92), y: clamp(rawY, -88, 88) };
	}

	const xSide = evaluateMatrixAxis(record, view.xAxis, schemaMap);
	const ySide = evaluateMatrixAxis(record, view.yAxis, schemaMap);

	const col = index % 3;
	const row = Math.floor(index / 3) % 3;
	const offsetX = 24 + col * 24;
	const offsetY = 22 + row * 24;

	const x = xSide === 'high' ? offsetX : xSide === 'low' ? -offsetX : ((index % 5) - 2) * 14;
	const y = ySide === 'high' ? offsetY : ySide === 'low' ? -offsetY : 0;
	return { x: clamp(x, -88, 88), y: clamp(y, -84, 84) };
}

export const MatrixView: React.FC<MatrixViewProps> = ({
	records,
	schemas,
	view,
	previewBridge,
	onOpenSidePeek,
	onPatchRecord,
	onDeleteRecords,
	onCreateRecord,
	onUpdateView,
}) => {
	const planeRef = useRef<HTMLDivElement>(null);
	const schemaMap = useMemo(() => new Map(schemas.map((s) => [s.id, s])), [schemas]);
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [collapseAll, setCollapseAll] = useState(false);
	const [dragState, setDragState] = useState<{
		recordId: string;
		x: number;
		y: number;
		moved: boolean;
	} | null>(null);

	const plottedPoints = useMemo(() => {
		return records.map((record, idx) => {
			const base = resolveRecordCoords(record, idx, view, schemaMap);
			const isDragging = dragState?.recordId === record.id;
			const x = isDragging ? dragState.x : base.x;
			const y = isDragging ? dragState.y : base.y;
			const quadrant = quadrantFromCoords(x, y);
			const isCollapsed = collapseAll || record.properties.collapsed === true;
			return { record, x, y, quadrant, isDragging, isCollapsed };
		});
	}, [records, view, schemaMap, dragState, collapseAll]);

	const selectedPoint = useMemo(
		() => (selectedId ? plottedPoints.find((p) => p.record.id === selectedId) ?? null : null),
		[selectedId, plottedPoints],
	);

	const clientToCoords = (clientX: number, clientY: number): { x: number; y: number } => {
		const rect = planeRef.current?.getBoundingClientRect();
		if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
		const normX = ((clientX - rect.left) / rect.width) * 200 - 100;
		const normY = 100 - ((clientY - rect.top) / rect.height) * 200;
		return {
			x: Math.round(clamp(normX, -92, 92)),
			y: Math.round(clamp(normY, -88, 88)),
		};
	};

	const handlePointerDownPoint = (
		record: RecordItem,
		initialX: number,
		initialY: number,
		e: React.PointerEvent,
	) => {
		if (e.button !== 0) return;
		if ((e.target as HTMLElement).closest('a.gl-wikilink')) return;
		e.stopPropagation();

		// Single-click selects the node and focuses the plane for keyboard shortcuts
		setSelectedId(record.id);
		planeRef.current?.focus();

		const startClientX = e.clientX;
		const startClientY = e.clientY;
		let latestX = initialX;
		let latestY = initialY;
		let hasMoved = false;

		setDragState({ recordId: record.id, x: initialX, y: initialY, moved: false });

		const onMove = (ev: PointerEvent) => {
			if (!hasMoved && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) < 4) {
				return;
			}
			hasMoved = true;
			const coords = clientToCoords(ev.clientX, ev.clientY);
			latestX = coords.x;
			latestY = coords.y;
			setDragState({ recordId: record.id, x: latestX, y: latestY, moved: true });
		};

		const onUp = () => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			setDragState(null);

			if (!hasMoved) return;

			const qKey = quadrantFromCoords(latestX, latestY);
			const axisPatch = computeQuadrantWritePatch(qKey, view, schemaMap);
			onPatchRecord(
				record.id,
				{ ...axisPatch, x: latestX, y: latestY },
				`Moved to ${view.quadrants[qKey].title} (${latestX}, ${latestY})`,
			);
		};

		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
	};

	const handlePlaneKeyDown = (e: React.KeyboardEvent) => {
		if (!selectedPoint) return;
		const { record, x, y } = selectedPoint;

		if (e.key === 'Enter') {
			e.preventDefault();
			onOpenSidePeek(record.id);
			return;
		}
		if (e.key === 'Escape') {
			e.preventDefault();
			setSelectedId(null);
			return;
		}
		if ((e.key === 'Delete' || e.key === 'Backspace') && onDeleteRecords) {
			e.preventDefault();
			onDeleteRecords([record.id]);
			setSelectedId(null);
			return;
		}
		if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey && !e.altKey) {
			e.preventDefault();
			const nextCollapsed = record.properties.collapsed !== true;
			onPatchRecord(
				record.id,
				{ collapsed: nextCollapsed },
				nextCollapsed ? 'Collapse node' : 'Expand node',
			);
			return;
		}
		if (e.key === ' ') {
			e.preventDefault();
			const nextStatus = record.properties.status === 'done' ? 'todo' : 'done';
			onPatchRecord(record.id, { status: nextStatus }, `Mark ${nextStatus}`);
			return;
		}
		if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
			e.preventDefault();
			const step = e.shiftKey ? 12 : 4;
			const nextX = clamp(
				x + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0),
				-92,
				92,
			);
			const nextY = clamp(
				y + (e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0),
				-88,
				88,
			);
			const qKey = quadrantFromCoords(nextX, nextY);
			const axisPatch = computeQuadrantWritePatch(qKey, view, schemaMap);
			onPatchRecord(record.id, { ...axisPatch, x: nextX, y: nextY }, `Nudge (${nextX}, ${nextY})`);
		}
	};

	const handleDoubleClickPlane = (e: React.MouseEvent) => {
		if ((e.target as HTMLElement).closest('[data-gl-node="true"]')) return;
		const { x, y } = clientToCoords(e.clientX, e.clientY);
		const qKey = quadrantFromCoords(x, y);
		const axisPatch = computeQuadrantWritePatch(qKey, view, schemaMap);
		const clean: Record<string, string | number | boolean | null> = { x, y };
		for (const [k, v] of Object.entries(axisPatch)) {
			if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v === null) {
				clean[k] = v;
			}
		}
		onCreateRecord(clean);
	};

	return (
		<div className="flex flex-col">
			{/* Subtle Coordinate Header */}
			<div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1 text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
				<span className="truncate">
					{dragState?.moved ? (
						<span className="font-mono font-semibold" style={{ color: 'var(--gl-accent)' }}>
							({dragState.x}, {dragState.y})
						</span>
					) : selectedPoint ? (
						<span>
							<strong style={{ color: 'var(--gl-text)' }}>{selectedPoint.record.name}</strong>
							{' · '}Enter: Inspect · C: Collapse · Space: Done · Arrows: Move · Del: Delete
						</span>
					) : (
						'Click: Select · Double-click node: Inspect · Double-click grid: Plot'
					)}
				</span>

				<div className="flex items-center gap-1">
					<div
						role="button"
						tabIndex={0}
						data-active={collapseAll ? 'true' : undefined}
						onClick={() => setCollapseAll((v) => !v)}
						className="gl-flat"
						title={collapseAll ? 'Expand all node labels' : 'Collapse all nodes to dots (hover to reveal)'}
					>
						{collapseAll ? <Maximize2 className="h-3 w-3" /> : <Minimize2 className="h-3 w-3" />}
						<span>{collapseAll ? 'Expand' : 'Dots'}</span>
					</div>

					<Popover.Root>
						<Popover.Trigger asChild>
							<div role="button" tabIndex={0} className="gl-flat">
								<Settings2 className="h-3 w-3" />
								<span>Axes</span>
							</div>
						</Popover.Trigger>
						<Popover.Portal container={portalContainer}>
							<Popover.Content className="gl-popover w-64 space-y-2.5 p-3" align="end" sideOffset={4}>
								<div className="text-xs font-semibold">Coordinate Presets</div>
								<div className="grid grid-cols-2 gap-1.5">
									<div
										role="button"
										tabIndex={0}
										onClick={() =>
											onUpdateView((v) => ({
												...createEisenhowerMatrixView(v.id, v.name),
												filter: v.filter,
												sorts: v.sorts,
											}))
										}
										className="gl-flat justify-center border"
										style={{ borderColor: 'var(--gl-border)' }}
									>
										Urgent × Important
									</div>
									<div
										role="button"
										tabIndex={0}
										onClick={() =>
											onUpdateView((v) => ({
												...createImpactEffortMatrixView(v.id, v.name),
												filter: v.filter,
												sorts: v.sorts,
											}))
										}
										className="gl-flat justify-center border"
										style={{ borderColor: 'var(--gl-border)' }}
									>
										Impact × Effort
									</div>
								</div>
								<div className="space-y-1.5 border-t pt-2 text-xs" style={{ borderColor: 'var(--gl-border)' }}>
									<label className="block">
										<span className="text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>X Axis (+Right)</span>
										<input
											type="text"
											value={view.xAxis.highLabel}
											onChange={(e) =>
												onUpdateView((v) => ({
													...v,
													xAxis: { ...v.xAxis, highLabel: e.target.value },
												}))
											}
											className="mt-0.5 w-full rounded border px-2 py-1 text-xs"
											style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
										/>
									</label>
									<label className="block">
										<span className="text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>Y Axis (+Top)</span>
										<input
											type="text"
											value={view.yAxis.highLabel}
											onChange={(e) =>
												onUpdateView((v) => ({
													...v,
													yAxis: { ...v.yAxis, highLabel: e.target.value },
												}))
											}
											className="mt-0.5 w-full rounded border px-2 py-1 text-xs"
											style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
										/>
									</label>
								</div>
							</Popover.Content>
						</Popover.Portal>
					</Popover.Root>
				</div>
			</div>

			{/* Mathematical Cartesian Coordinate Plane */}
			<div
				ref={planeRef}
				tabIndex={0}
				onClick={() => setSelectedId(null)}
				onKeyDown={handlePlaneKeyDown}
				onDoubleClick={handleDoubleClickPlane}
				className="gl-coord-plane relative mx-2 mb-2 select-none overflow-hidden rounded-md border outline-none"
				style={{
					height: 430,
					borderColor: 'var(--gl-border)',
				}}
			>
				<svg
					className="pointer-events-none absolute inset-0 h-full w-full"
					preserveAspectRatio="none"
					aria-hidden="true"
				>
					<line x1="2%" y1="50%" x2="98%" y2="50%" stroke="var(--gl-border-strong)" strokeWidth="1.5" />
					<line x1="50%" y1="98%" x2="50%" y2="2%" stroke="var(--gl-border-strong)" strokeWidth="1.5" />
					<line x1="25%" y1="48.5%" x2="25%" y2="51.5%" stroke="var(--gl-border-strong)" strokeWidth="1.2" />
					<line x1="75%" y1="48.5%" x2="75%" y2="51.5%" stroke="var(--gl-border-strong)" strokeWidth="1.2" />
					<line x1="49.2%" y1="25%" x2="50.8%" y2="25%" stroke="var(--gl-border-strong)" strokeWidth="1.2" />
					<line x1="49.2%" y1="75%" x2="50.8%" y2="75%" stroke="var(--gl-border-strong)" strokeWidth="1.2" />
					<circle cx="50%" cy="50%" r="3" fill="var(--gl-text-muted)" />
				</svg>

				<div
					className="pointer-events-none absolute left-1/2 top-1.5 -translate-x-1/2 rounded px-1.5 py-0.5 text-[10.5px] font-semibold tracking-wide"
					style={{ backgroundColor: 'var(--gl-bg)', color: 'var(--gl-text-muted)' }}
				>
					↑ {view.yAxis.highLabel} (+Y)
				</div>
				<div
					className="pointer-events-none absolute bottom-1.5 left-1/2 -translate-x-1/2 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
					style={{ backgroundColor: 'var(--gl-bg)', color: 'var(--gl-text-faint)' }}
				>
					↓ {view.yAxis.lowLabel} (−Y)
				</div>
				<div
					className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[10.5px] font-semibold tracking-wide"
					style={{ backgroundColor: 'var(--gl-bg)', color: 'var(--gl-text-muted)' }}
				>
					{view.xAxis.highLabel} (+X) →
				</div>
				<div
					className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
					style={{ backgroundColor: 'var(--gl-bg)', color: 'var(--gl-text-faint)' }}
				>
					← {view.xAxis.lowLabel} (−X)
				</div>

				<div className="pointer-events-none absolute right-3 top-2.5 text-right">
					<span className={`gl-badge gl-badge-${view.quadrants.q1_highX_highY.color} opacity-80`}>
						I · {view.quadrants.q1_highX_highY.title}
					</span>
				</div>
				<div className="pointer-events-none absolute left-3 top-2.5">
					<span className={`gl-badge gl-badge-${view.quadrants.q2_lowX_highY.color} opacity-80`}>
						II · {view.quadrants.q2_lowX_highY.title}
					</span>
				</div>
				<div className="pointer-events-none absolute bottom-2.5 left-3">
					<span className={`gl-badge gl-badge-${view.quadrants.q4_lowX_lowY.color} opacity-75`}>
						III · {view.quadrants.q4_lowX_lowY.title}
					</span>
				</div>
				<div className="pointer-events-none absolute bottom-2.5 right-3 text-right">
					<span className={`gl-badge gl-badge-${view.quadrants.q3_highX_lowY.color} opacity-80`}>
						IV · {view.quadrants.q3_highX_lowY.title}
					</span>
				</div>

				{plottedPoints.length === 0 && (
					<div
						className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs"
						style={{ color: 'var(--gl-text-faint)' }}
					>
						Double-click anywhere on the grid or click + New to plot a node
					</div>
				)}

				{plottedPoints.map(({ record, x, y, quadrant, isDragging, isCollapsed }) => {
					const leftPct = (x + 100) / 2;
					const topPct = (100 - y) / 2;
					const color = view.quadrants[quadrant].color;
					const isSelected = selectedId === record.id;
					const isDone = record.properties.status === 'done';

					if (isCollapsed) {
						return (
							<div
								key={record.id}
								data-gl-node="true"
								data-selected={isSelected ? 'true' : undefined}
								onClick={(e) => e.stopPropagation()}
								onPointerDown={(e) => handlePointerDownPoint(record, x, y, e)}
								onDoubleClick={(e) => {
									e.stopPropagation();
									onOpenSidePeek(record.id);
								}}
								className="gl-node-collapsed absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing"
								style={{
									left: `${leftPct}%`,
									top: `${topPct}%`,
									zIndex: isDragging ? 35 : isSelected ? 25 : 12,
									transition: isDragging ? 'none' : 'left 120ms ease, top 120ms ease',
								}}
							>
								<div
									className="h-3.5 w-3.5 rounded-full border-2"
									style={{
										backgroundColor: `var(--gl-tag-${color}-fg)`,
										borderColor: isSelected ? 'var(--gl-accent)' : 'var(--gl-bg)',
										boxShadow: isSelected
											? '0 0 0 2px var(--gl-accent-soft)'
											: 'var(--gl-shadow-sm)',
										opacity: isDone ? 0.5 : 1,
									}}
								/>
								{/* Hover-only floating label */}
								<div
									className="gl-node-hover-label gl-popover absolute bottom-full left-1/2 mb-1.5 whitespace-nowrap px-2 py-0.5 text-[11.5px] font-medium"
								>
									{record.name}
								</div>
							</div>
						);
					}

					return (
						<div
							key={record.id}
							data-gl-node="true"
							onClick={(e) => e.stopPropagation()}
							onPointerDown={(e) => handlePointerDownPoint(record, x, y, e)}
							onDoubleClick={(e) => {
								e.stopPropagation();
								onOpenSidePeek(record.id);
							}}
							className="absolute flex max-w-[200px] -translate-x-1/2 -translate-y-1/2 cursor-grab items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs active:cursor-grabbing"
							style={{
								left: `${leftPct}%`,
								top: `${topPct}%`,
								zIndex: isDragging ? 30 : isSelected ? 20 : 10,
								backgroundColor: 'var(--gl-surface-elevated)',
								borderColor:
									isDragging || isSelected
										? 'var(--gl-accent)'
										: `var(--gl-tag-${color}-fg)`,
								boxShadow: isSelected
									? '0 0 0 2px var(--gl-accent-soft)'
									: isDragging
										? 'var(--gl-shadow-md)'
										: 'var(--gl-shadow-sm)',
								opacity: isDone ? 0.6 : 1,
								transition: isDragging ? 'none' : 'left 120ms ease, top 120ms ease',
							}}
						>
							<span
								className="h-2 w-2 shrink-0 rounded-full"
								style={{ backgroundColor: `var(--gl-tag-${color}-fg)` }}
							/>
							<span className={`truncate font-medium ${isDone ? 'line-through' : ''}`}>
								<RichWikilinkText text={record.name} previewBridge={previewBridge} />
							</span>
						</div>
					);
				})}
			</div>
		</div>
	);
};
