import React, { useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Settings2 } from 'lucide-react';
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

	// Deterministic gentle spread inside the derived quadrant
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
	onCreateRecord,
	onUpdateView,
}) => {
	const planeRef = useRef<HTMLDivElement>(null);
	const schemaMap = useMemo(() => new Map(schemas.map((s) => [s.id, s])), [schemas]);
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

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
			return { record, x, y, quadrant, isDragging };
		});
	}, [records, view, schemaMap, dragState]);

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

			if (!hasMoved) {
				onOpenSidePeek(record.id);
				return;
			}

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

	const handleDoubleClickPlane = (e: React.MouseEvent) => {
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
			<div className="flex items-center justify-between px-2.5 py-1 text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
				<span>
					Double-click plane to plot · Drag points freely
					{dragState?.moved && (
						<span className="ml-2 font-mono font-semibold" style={{ color: 'var(--gl-accent)' }}>
							({dragState.x}, {dragState.y})
						</span>
					)}
				</span>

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
									<span className="text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>X Axis (+Right / −Left)</span>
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
									<span className="text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>Y Axis (+Top / −Bottom)</span>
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

			{/* Mathematical Cartesian Coordinate Plane */}
			<div
				ref={planeRef}
				onDoubleClick={handleDoubleClickPlane}
				className="gl-coord-plane relative mx-2 mb-2 select-none overflow-hidden rounded-md border"
				style={{
					height: 430,
					borderColor: 'var(--gl-border)',
				}}
			>
				{/* SVG Axes, Ticks & Arrowheads */}
				<svg
					className="pointer-events-none absolute inset-0 h-full w-full"
					preserveAspectRatio="none"
					aria-hidden="true"
				>
					{/* X Axis */}
					<line
						x1="2%"
						y1="50%"
						x2="98%"
						y2="50%"
						stroke="var(--gl-border-strong)"
						strokeWidth="1.5"
					/>
					{/* Y Axis */}
					<line
						x1="50%"
						y1="98%"
						x2="50%"
						y2="2%"
						stroke="var(--gl-border-strong)"
						strokeWidth="1.5"
					/>
					{/* Subtle quarter ticks on X */}
					<line x1="25%" y1="48.5%" x2="25%" y2="51.5%" stroke="var(--gl-border-strong)" strokeWidth="1.2" />
					<line x1="75%" y1="48.5%" x2="75%" y2="51.5%" stroke="var(--gl-border-strong)" strokeWidth="1.2" />
					{/* Subtle quarter ticks on Y */}
					<line x1="49.2%" y1="25%" x2="50.8%" y2="25%" stroke="var(--gl-border-strong)" strokeWidth="1.2" />
					<line x1="49.2%" y1="75%" x2="50.8%" y2="75%" stroke="var(--gl-border-strong)" strokeWidth="1.2" />
					{/* Origin Dot */}
					<circle cx="50%" cy="50%" r="3" fill="var(--gl-text-muted)" />
				</svg>

				{/* Axis End Labels */}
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

				{/* Corner Quadrant Watermarks */}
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

				{/* Empty Plane Hint */}
				{plottedPoints.length === 0 && (
					<div
						className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs"
						style={{ color: 'var(--gl-text-faint)' }}
					>
						Double-click anywhere on the grid or click + New to plot an item
					</div>
				)}

				{/* Plotted Draggable Coordinate Nodes */}
				{plottedPoints.map(({ record, x, y, quadrant, isDragging }) => {
					const leftPct = (x + 100) / 2;
					const topPct = (100 - y) / 2;
					const color = view.quadrants[quadrant].color;
					return (
						<div
							key={record.id}
							onPointerDown={(e) => handlePointerDownPoint(record, x, y, e)}
							className="absolute flex max-w-[200px] -translate-x-1/2 -translate-y-1/2 cursor-grab items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs active:cursor-grabbing"
							style={{
								left: `${leftPct}%`,
								top: `${topPct}%`,
								zIndex: isDragging ? 30 : 10,
								backgroundColor: 'var(--gl-surface-elevated)',
								borderColor: isDragging
									? 'var(--gl-accent)'
									: `var(--gl-tag-${color}-fg)`,
								boxShadow: isDragging ? 'var(--gl-shadow-md)' : 'var(--gl-shadow-sm)',
								transition: isDragging ? 'none' : 'left 120ms ease, top 120ms ease',
							}}
						>
							<span
								className="h-2 w-2 shrink-0 rounded-full"
								style={{ backgroundColor: `var(--gl-tag-${color}-fg)` }}
							/>
							<span className="truncate font-medium">
								<RichWikilinkText text={record.name} previewBridge={previewBridge} />
							</span>
						</div>
					);
				})}
			</div>
		</div>
	);
};
