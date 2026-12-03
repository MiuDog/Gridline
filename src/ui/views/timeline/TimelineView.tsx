import React, { useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import {
	pickDeterministicColor,
	type NotePreviewBridge,
	type PropertyPatch,
	type PropertySchema,
	type RecordItem,
	type TimelineViewConfig,
} from '@core/index';
import { RichWikilinkText } from '@ui/components/RichWikilinkText';

export interface TimelineViewProps {
	records: RecordItem[];
	schemas: PropertySchema[];
	view: TimelineViewConfig;
	previewBridge?: NotePreviewBridge;
	onOpenSidePeek(recordId: string): void;
	onPatchRecord(recordId: string, patch: PropertyPatch, label?: string): void;
	onDeleteRecords?(recordIds: string[]): void;
	onCreateRecord(
		extraProps?: Record<string, string | number | boolean | null>,
		title?: string,
	): void;
	onUpdateView(updater: (view: TimelineViewConfig) => TimelineViewConfig): void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function parseIsoDay(iso: string): Date | null {
	const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
	if (!m) return null;
	return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function toIsoDay(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDays(d: Date, delta: number): Date {
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta);
}

function diffDays(a: Date, b: Date): number {
	return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}

export const TimelineView: React.FC<TimelineViewProps> = ({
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
	const containerRef = useRef<HTMLDivElement>(null);
	const today = useMemo(() => {
		const n = new Date();
		return new Date(n.getFullYear(), n.getMonth(), n.getDate());
	}, []);
	const todayIso = useMemo(() => toIsoDay(today), [today]);

	const [originDate, setOriginDate] = useState<Date>(() => addDays(today, -3));
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [dragPreview, setDragPreview] = useState<{
		recordId: string;
		start: Date;
		end: Date;
	} | null>(null);

	const statusSchema = useMemo(() => schemas.find((s) => s.id === 'status'), [schemas]);
	const dayCount = view.scale === 'week' ? 42 : 21;
	const dayWidth = view.scale === 'week' ? 24 : 38;

	const days = useMemo(() => {
		return Array.from({ length: dayCount }, (_, i) => addDays(originDate, i));
	}, [originDate, dayCount]);

	const todayOffsetPx = diffDays(originDate, today) * dayWidth + dayWidth / 2;

	const rows = useMemo(() => {
		return records.map((rec) => {
			const rawStart = typeof rec.properties[view.startPropertyId] === 'string'
				? parseIsoDay(String(rec.properties[view.startPropertyId]))
				: null;
			const rawEnd = typeof rec.properties[view.endPropertyId] === 'string'
				? parseIsoDay(String(rec.properties[view.endPropertyId]))
				: null;

			let start = rawStart ?? (rawEnd ? addDays(rawEnd, -2) : today);
			let end = rawEnd ?? (rawStart ? addDays(rawStart, 2) : addDays(today, 2));
			if (end < start) end = start;

			if (dragPreview?.recordId === rec.id) {
				start = dragPreview.start;
				end = dragPreview.end;
			}

			return { rec, start, end };
		});
	}, [records, view.startPropertyId, view.endPropertyId, today, dragPreview]);

	const startBarDrag = (
		rec: RecordItem,
		initStart: Date,
		initEnd: Date,
		mode: 'move' | 'resize-start' | 'resize-end',
		e: React.PointerEvent,
	) => {
		if (e.button !== 0) return;
		e.stopPropagation();
		setSelectedId(rec.id);
		containerRef.current?.focus();

		const startX = e.clientX;
		let latestStart = initStart;
		let latestEnd = initEnd;
		let moved = false;

		const onMove = (ev: PointerEvent) => {
			const dx = ev.clientX - startX;
			if (!moved && Math.abs(dx) < 4) return;
			moved = true;
			const deltaDays = Math.round(dx / dayWidth);
			if (mode === 'move') {
				latestStart = addDays(initStart, deltaDays);
				latestEnd = addDays(initEnd, deltaDays);
			} else if (mode === 'resize-start') {
				const candidate = addDays(initStart, deltaDays);
				latestStart = candidate <= initEnd ? candidate : initEnd;
				latestEnd = initEnd;
			} else {
				const candidate = addDays(initEnd, deltaDays);
				latestStart = initStart;
				latestEnd = candidate >= initStart ? candidate : initStart;
			}
			setDragPreview({ recordId: rec.id, start: latestStart, end: latestEnd });
		};

		const onUp = () => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			setDragPreview(null);
			if (!moved) return;
			const nextStartIso = toIsoDay(latestStart);
			const nextEndIso = toIsoDay(latestEnd);
			onPatchRecord(
				rec.id,
				{ [view.startPropertyId]: nextStartIso, [view.endPropertyId]: nextEndIso },
				`Rescheduled ${rec.name} (${nextStartIso} → ${nextEndIso})`,
			);
		};

		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
	};

	const handleKeyDown = (e: React.KeyboardEvent) => {
		if (!selectedId) return;
		const row = rows.find((r) => r.rec.id === selectedId);
		if (!row) return;
		if (e.key === 'Enter') {
			e.preventDefault();
			onOpenSidePeek(row.rec.id);
		} else if (e.key === ' ') {
			e.preventDefault();
			const next = row.rec.properties.status === 'done' ? 'todo' : 'done';
			onPatchRecord(row.rec.id, { status: next }, `Mark ${next}`);
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && onDeleteRecords) {
			e.preventDefault();
			onDeleteRecords([row.rec.id]);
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
			className="flex flex-col outline-none"
		>
			{/* Timeline Controls */}
			<div className="flex items-center justify-between px-2.5 py-1.5 text-xs">
				<div className="flex items-center gap-1">
					<div
						role="button"
						tabIndex={0}
						onClick={() => setOriginDate((d) => addDays(d, -7))}
						className="gl-flat-icon"
						title="Previous week"
					>
						<ChevronLeft className="h-4 w-4" />
					</div>
					<div
						role="button"
						tabIndex={0}
						onClick={() => setOriginDate(addDays(today, -3))}
						className="gl-flat"
					>
						Today
					</div>
					<div
						role="button"
						tabIndex={0}
						onClick={() => setOriginDate((d) => addDays(d, 7))}
						className="gl-flat-icon"
						title="Next week"
					>
						<ChevronRight className="h-4 w-4" />
					</div>
					<span className="ml-2 text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
						{toIsoDay(days[0])} — {toIsoDay(days[days.length - 1])}
					</span>
				</div>

				<div className="flex items-center gap-1">
					<div
						role="button"
						tabIndex={0}
						data-active={view.scale === 'day' ? 'true' : undefined}
						onClick={() => onUpdateView((v) => ({ ...v, scale: 'day' }))}
						className="gl-flat text-[11px]"
					>
						Day
					</div>
					<div
						role="button"
						tabIndex={0}
						data-active={view.scale === 'week' ? 'true' : undefined}
						onClick={() => onUpdateView((v) => ({ ...v, scale: 'week' }))}
						className="gl-flat text-[11px]"
					>
						Week
					</div>
				</div>
			</div>

			{/* Gantt Grid */}
			<div className="w-full overflow-x-auto border-t" style={{ borderColor: 'var(--gl-border)' }}>
				<div style={{ minWidth: 200 + dayCount * dayWidth }}>
					{/* Date Header Row */}
					<div
						className="flex border-b text-[10.5px]"
						style={{ borderColor: 'var(--gl-border)', color: 'var(--gl-text-muted)' }}
					>
						<div
							className="gl-sticky-col-header shrink-0 border-r px-2.5 py-1.5 font-medium"
							style={{ width: 200, borderColor: 'var(--gl-border)' }}
						>
							Task
						</div>
						<div className="flex">
							{days.map((d) => {
								const iso = toIsoDay(d);
								const isToday = iso === todayIso;
								const isWeekend = d.getDay() === 0 || d.getDay() === 6;
								return (
									<div
										key={iso}
										className="shrink-0 border-r py-1 text-center tabular-nums"
										style={{
											width: dayWidth,
											borderColor: 'var(--gl-border)',
											backgroundColor: isWeekend ? 'var(--gl-surface)' : undefined,
											color: isToday ? 'var(--gl-accent)' : undefined,
											fontWeight: isToday ? 700 : 400,
										}}
									>
										{d.getDate()}
									</div>
								);
							})}
						</div>
					</div>

					{/* Task Rows */}
					{rows.length === 0 ? (
						<div className="py-8 text-center text-xs" style={{ color: 'var(--gl-text-faint)' }}>
							Empty Gantt timeline. Click <strong>+ New</strong> to create or reference a task.
						</div>
					) : (
						<div className="relative">
							{/* Today vertical line (below sticky left Task column z-25) */}
							{todayOffsetPx >= 0 && todayOffsetPx <= dayCount * dayWidth && (
								<div
									className="pointer-events-none absolute bottom-0 top-0 z-[5] w-px"
									style={{
										left: 200 + todayOffsetPx,
										backgroundColor: 'var(--gl-tag-red-fg)',
										opacity: 0.7,
									}}
								/>
							)}

							{rows.map(({ rec, start, end }) => {
								const startCol = diffDays(originDate, start);
								const spanDays = Math.max(1, diffDays(start, end) + 1);
								const leftPx = startCol * dayWidth;
								const widthPx = spanDays * dayWidth;

								const statusVal = typeof rec.properties.status === 'string' ? rec.properties.status : '';
								const statusOpt = statusSchema?.options?.find((o) => o.value === statusVal);
								const barColor = statusOpt?.color ?? (statusVal ? pickDeterministicColor(statusVal) : 'blue');
								const isSelected = selectedId === rec.id;

								return (
									<div
										key={rec.id}
										className="flex items-center border-b hover:bg-[var(--gl-surface-hover)]"
										style={{ borderColor: 'var(--gl-border)', height: 36 }}
									>
										<div
											onClick={(e) => {
												e.stopPropagation();
												setSelectedId(rec.id);
												containerRef.current?.focus();
											}}
											onDoubleClick={(e) => {
												e.stopPropagation();
												onOpenSidePeek(rec.id);
											}}
											className="gl-sticky-col flex h-full shrink-0 cursor-pointer items-center border-r px-2.5 text-xs"
											style={{
												width: 200,
												borderColor: 'var(--gl-border)',
												fontWeight: isSelected ? 600 : 400,
											}}
										>
											<span className="truncate">
												<RichWikilinkText text={rec.name} previewBridge={previewBridge} />
											</span>
										</div>

										<div className="relative flex h-full flex-1 items-center overflow-hidden">
											{/* Background day columns */}
											<div className="pointer-events-none absolute inset-0 flex">
												{days.map((d) => {
													const isWeekend = d.getDay() === 0 || d.getDay() === 6;
													return (
														<div
															key={toIsoDay(d)}
															className="h-full shrink-0 border-r"
															style={{
																width: dayWidth,
																borderColor: 'var(--gl-border)',
																backgroundColor: isWeekend ? 'var(--gl-surface)' : undefined,
																opacity: 0.45,
															}}
														/>
													);
												})}
											</div>

											{/* Draggable & Resizable Gantt Bar (z-10, cleanly under sticky Task column z-25) */}
											<div
												onPointerDown={(e) => startBarDrag(rec, start, end, 'move', e)}
												onDoubleClick={(e) => {
													e.stopPropagation();
													onOpenSidePeek(rec.id);
												}}
												className="group absolute z-10 flex h-6 cursor-grab items-center rounded px-2 text-[11px] font-medium active:cursor-grabbing"
												style={{
													left: leftPx,
													width: Math.max(widthPx - 2, 24),
													backgroundColor: `var(--gl-tag-${barColor}-bg)`,
													color: `var(--gl-tag-${barColor}-fg)`,
													border: `1px solid ${isSelected ? 'var(--gl-accent)' : `var(--gl-tag-${barColor}-fg)`}`,
												}}
											>
												{/* Left resize handle */}
												<div
													onPointerDown={(e) => startBarDrag(rec, start, end, 'resize-start', e)}
													className="absolute bottom-0 left-0 top-0 w-2 cursor-ew-resize"
												/>
												<span className="truncate">{rec.name}</span>
												{/* Right resize handle */}
												<div
													onPointerDown={(e) => startBarDrag(rec, start, end, 'resize-end', e)}
													className="absolute bottom-0 right-0 top-0 w-2 cursor-ew-resize"
												/>
											</div>
										</div>
									</div>
								);
							})}
						</div>
					)}

					<div className="px-2 py-1">
						<div
							role="button"
							tabIndex={0}
							onClick={() =>
								onCreateRecord({
									[view.startPropertyId]: todayIso,
									[view.endPropertyId]: toIsoDay(addDays(today, 3)),
								})
							}
							className="gl-flat"
						>
							<Plus className="h-3.5 w-3.5" />
							<span>New timeline item</span>
						</div>
					</div>
				</div>
			</div>
		</div>
	);
};
