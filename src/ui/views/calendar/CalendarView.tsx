import React, { useId, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import {
	getPropertyValue,
	pickDeterministicColor,
	type CalendarViewConfig,
	type NotePreviewBridge,
	type PropertyPatch,
	type PropertySchema,
	type RecordItem,
} from '@core/index';
import { RichWikilinkText } from '@ui/components/RichWikilinkText';

export interface CalendarViewProps {
	records: RecordItem[];
	schemas: PropertySchema[];
	view: CalendarViewConfig;
	previewBridge?: NotePreviewBridge;
	onOpenSidePeek(recordId: string): void;
	onPatchRecord(recordId: string, patch: PropertyPatch, label?: string): void;
	onCreateRecord(extraProps?: Record<string, string | number | boolean | null>): void;
	onUpdateView(updater: (view: CalendarViewConfig) => CalendarViewConfig): void;
}

const WEEKDAYS_SUN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS_MON = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toIsoDate(d: Date): string {
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

function buildMonthGrid(year: number, month: number, weekStartsOn: 0 | 1): Date[] {
	const firstDay = new Date(year, month, 1);
	const firstDow = firstDay.getDay();
	const offset = (firstDow - weekStartsOn + 7) % 7;
	const gridStart = new Date(year, month, 1 - offset);

	const days: Date[] = [];
	for (let i = 0; i < 42; i++) {
		days.push(new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i));
	}
	// Trim last week if completely outside the current month
	if (days[35].getMonth() !== month) {
		return days.slice(0, 35);
	}
	return days;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
	records,
	schemas,
	view,
	previewBridge,
	onOpenSidePeek,
	onPatchRecord,
	onCreateRecord,
	onUpdateView,
}) => {
	const instanceId = useId();
	const today = useMemo(() => new Date(), []);
	const todayIso = useMemo(() => toIsoDate(today), [today]);

	const [cursor, setCursor] = useState(() => ({
		year: today.getFullYear(),
		month: today.getMonth(),
	}));
	const [dragOverIso, setDragOverIso] = useState<string | null>(null);

	const schemaMap = useMemo(() => new Map(schemas.map((s) => [s.id, s])), [schemas]);
	const dateSchema = schemaMap.get(view.datePropertyId);
	const statusSchema = schemaMap.get('status');
	const dateKey = dateSchema?.key ?? view.datePropertyId;

	const days = useMemo(
		() => buildMonthGrid(cursor.year, cursor.month, view.weekStartsOn),
		[cursor.year, cursor.month, view.weekStartsOn],
	);

	const { byDate, unscheduled } = useMemo(() => {
		const map = new Map<string, RecordItem[]>();
		const none: RecordItem[] = [];
		for (const rec of records) {
			const raw = dateSchema
				? getPropertyValue(rec, dateSchema)
				: (rec.properties[dateKey] ?? null);
			const iso = typeof raw === 'string' && raw.length >= 10 ? raw.slice(0, 10) : null;
			if (!iso) {
				none.push(rec);
				continue;
			}
			let list = map.get(iso);
			if (!list) {
				list = [];
				map.set(iso, list);
			}
			list.push(rec);
		}
		return { byDate: map, unscheduled: none };
	}, [records, dateSchema, dateKey]);

	const monthLabel = useMemo(() => {
		return new Date(cursor.year, cursor.month, 1).toLocaleDateString(undefined, {
			year: 'numeric',
			month: 'long',
		});
	}, [cursor.year, cursor.month]);

	const shiftMonth = (delta: number) => {
		const d = new Date(cursor.year, cursor.month + delta, 1);
		setCursor({ year: d.getFullYear(), month: d.getMonth() });
	};

	const handleDragStart = (recordId: string, e: React.DragEvent) => {
		e.dataTransfer.setData('application/x-gridline-cal', JSON.stringify({ instanceId, recordId }));
		e.dataTransfer.effectAllowed = 'move';
	};

	const handleDropOnDay = (iso: string, e: React.DragEvent) => {
		e.preventDefault();
		setDragOverIso(null);
		const raw = e.dataTransfer.getData('application/x-gridline-cal');
		if (!raw) return;
		try {
			const parsed = JSON.parse(raw) as { instanceId: string; recordId: string };
			if (parsed.instanceId !== instanceId) return;
			onPatchRecord(parsed.recordId, { [dateKey]: iso }, `Rescheduled to ${iso}`);
		} catch {
			// Ignore malformed drag payload
		}
	};

	const weekdays = view.weekStartsOn === 1 ? WEEKDAYS_MON : WEEKDAYS_SUN;

	return (
		<div className="flex flex-col">
			{/* Month Navigation Header */}
			<div className="flex items-center justify-between px-2.5 py-1.5">
				<div className="flex items-center gap-1">
					<div
						role="button"
						tabIndex={0}
						onClick={() => shiftMonth(-1)}
						className="gl-flat-icon"
						title="Previous month"
					>
						<ChevronLeft className="h-4 w-4" />
					</div>
					<div
						role="button"
						tabIndex={0}
						onClick={() => setCursor({ year: today.getFullYear(), month: today.getMonth() })}
						className="gl-flat"
					>
						Today
					</div>
					<div
						role="button"
						tabIndex={0}
						onClick={() => shiftMonth(1)}
						className="gl-flat-icon"
						title="Next month"
					>
						<ChevronRight className="h-4 w-4" />
					</div>
					<span className="ml-2 text-xs font-semibold">{monthLabel}</span>
				</div>

				<div
					role="button"
					tabIndex={0}
					onClick={() =>
						onUpdateView((v) => ({ ...v, weekStartsOn: v.weekStartsOn === 1 ? 0 : 1 }))
					}
					className="gl-flat text-[11px]"
				>
					Week: {view.weekStartsOn === 1 ? 'Mon' : 'Sun'}
				</div>
			</div>

			{/* 7-Column Weekday Header */}
			<div
				className="grid grid-cols-7 border-y text-center text-[11px] font-medium"
				style={{ borderColor: 'var(--gl-border)', color: 'var(--gl-text-muted)' }}
			>
				{weekdays.map((dayName) => (
					<div key={dayName} className="py-1">
						{dayName}
					</div>
				))}
			</div>

			{/* Calendar Days Grid */}
			<div className="grid grid-cols-7">
				{days.map((dateObj, idx) => {
					const iso = toIsoDate(dateObj);
					const isCurrentMonth = dateObj.getMonth() === cursor.month;
					const isToday = iso === todayIso;
					const dayRecords = byDate.get(iso) ?? [];
					const isDropOver = dragOverIso === iso;

					return (
						<div
							key={iso}
							onDragOver={(e) => {
								e.preventDefault();
								if (dragOverIso !== iso) setDragOverIso(iso);
							}}
							onDragLeave={() => {
								if (dragOverIso === iso) setDragOverIso(null);
							}}
							onDrop={(e) => handleDropOnDay(iso, e)}
							className={`group flex min-h-[88px] flex-col border-b p-1 transition-colors ${
								idx % 7 !== 0 ? 'border-l' : ''
							} ${isDropOver ? 'gl-cal-drop-active' : ''}`}
							style={{
								borderColor: 'var(--gl-border)',
								opacity: isCurrentMonth ? 1 : 0.45,
							}}
						>
							<div className="mb-1 flex items-center justify-between">
								<span
									className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] tabular-nums"
									style={
										isToday
											? {
													backgroundColor: 'var(--gl-accent-soft)',
													color: 'var(--gl-accent)',
													fontWeight: 700,
												}
											: { color: 'var(--gl-text-muted)' }
									}
								>
									{dateObj.getDate()}
								</span>
								<div
									role="button"
									tabIndex={0}
									onClick={() => onCreateRecord({ [dateKey]: iso })}
									title={`Add item on ${iso}`}
									className="gl-flat-icon opacity-0 group-hover:opacity-100"
								>
									<Plus className="h-3 w-3" />
								</div>
							</div>

							<div className="space-y-1">
								{dayRecords.map((rec) => {
									const statusVal = typeof rec.properties.status === 'string' ? rec.properties.status : '';
									const statusOpt = statusSchema?.options?.find((o) => o.value === statusVal);
									const dotColor = statusOpt?.color ?? (statusVal ? pickDeterministicColor(statusVal) : 'blue');

									return (
										<div
											key={rec.id}
											draggable
											onDragStart={(e) => handleDragStart(rec.id, e)}
											onClick={() => onOpenSidePeek(rec.id)}
											className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] leading-tight hover:bg-[var(--gl-surface-hover)]"
											style={{
												backgroundColor: `var(--gl-tag-${dotColor}-bg)`,
												color: `var(--gl-tag-${dotColor}-fg)`,
											}}
										>
											<span className="truncate font-medium">
												<RichWikilinkText text={rec.name} previewBridge={previewBridge} />
											</span>
										</div>
									);
								})}
							</div>
						</div>
					);
				})}
			</div>

			{/* Unscheduled Items Tray (Drag onto any calendar day to schedule) */}
			{unscheduled.length > 0 && (
				<div
					className="flex flex-wrap items-center gap-1.5 border-t px-2.5 py-2 text-xs"
					style={{ borderColor: 'var(--gl-border)' }}
				>
					<span className="text-[11px] font-medium" style={{ color: 'var(--gl-text-muted)' }}>
						Unscheduled ({unscheduled.length}):
					</span>
					{unscheduled.map((rec) => (
						<div
							key={rec.id}
							draggable
							onDragStart={(e) => handleDragStart(rec.id, e)}
							onClick={() => onOpenSidePeek(rec.id)}
							className="cursor-grab rounded border px-2 py-0.5 text-[11.5px] hover:bg-[var(--gl-surface-hover)]"
							style={{ borderColor: 'var(--gl-border)' }}
						>
							<RichWikilinkText text={rec.name} previewBridge={previewBridge} />
						</div>
					))}
				</div>
			)}
		</div>
	);
};
