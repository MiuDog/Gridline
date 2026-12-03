import React, { useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Check, Eye, EyeOff, Flame, Plus, Repeat } from 'lucide-react';
import type {
	HobbyListViewConfig,
	NotePreviewBridge,
	PropertyPatch,
	RecordItem,
} from '@core/index';
import { RichWikilinkText } from '@ui/components/RichWikilinkText';
import { SemanticBadge } from '@ui/editors/InlinePropertyEditors';
import { getGridlinePortalContainer } from '@ui/components/portal';

export interface HobbyListViewProps {
	records: RecordItem[];
	view: HobbyListViewConfig;
	previewBridge?: NotePreviewBridge;
	onOpenSidePeek(recordId: string): void;
	onPatchRecord(recordId: string, patch: PropertyPatch, label?: string): void;
	onDeleteRecords?(recordIds: string[]): void;
	onCreateRecord(
		extraProps?: Record<string, string | number | boolean | null>,
		title?: string,
	): void;
}

const RECURRENCE_OPTIONS = [
	{ value: 'daily', label: 'Daily', color: 'green' as const },
	{ value: 'weekdays', label: 'Weekdays', color: 'blue' as const },
	{ value: 'weekly', label: 'Weekly', color: 'purple' as const },
	{ value: 'monthly', label: 'Monthly', color: 'orange' as const },
];

function toIsoDate(d: Date): string {
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getCompletedDates(rec: RecordItem): string[] {
	const raw = rec.properties.completedDates;
	return Array.isArray(raw) ? raw.map(String) : [];
}

export function computeStreak(completedDates: string[], todayIso: string): number {
	const set = new Set(completedDates);
	let streak = 0;
	const now = new Date();
	for (let i = 0; i < 365; i++) {
		const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
		const iso = toIsoDate(d);
		if (set.has(iso)) {
			streak++;
		} else if (i === 0 && iso === todayIso) {
			// Today not checked yet doesn't break yesterday's streak
			continue;
		} else {
			break;
		}
	}
	return streak;
}

export const HobbyListView: React.FC<HobbyListViewProps> = ({
	records,
	previewBridge,
	onOpenSidePeek,
	onPatchRecord,
	onDeleteRecords,
	onCreateRecord,
}) => {
	const containerRef = useRef<HTMLDivElement>(null);
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [addOpen, setAddOpen] = useState(false);
	const [newTitle, setNewTitle] = useState('');
	const [newRecurrence, setNewRecurrence] = useState('daily');
	const [newHideInCal, setNewHideInCal] = useState(true);

	const last7Days = useMemo(() => {
		const now = new Date();
		return Array.from({ length: 7 }, (_, i) => {
			const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (6 - i));
			return toIsoDate(d);
		});
	}, []);
	const todayIso = last7Days[6];

	const toggleDate = (rec: RecordItem, iso: string) => {
		const current = getCompletedDates(rec);
		const exists = current.includes(iso);
		const next = exists ? current.filter((d) => d !== iso) : [...current, iso];
		onPatchRecord(
			rec.id,
			{ completedDates: next },
			exists ? `Uncheck ${rec.name} (${iso})` : `Check in ${rec.name} (${iso})`,
		);
	};

	const handleCreateHobby = () => {
		const title = newTitle.trim();
		if (!title) return;
		onCreateRecord(
			{
				taskMode: 'hobby',
				recurrence: newRecurrence,
				hideInCalendar: newHideInCal,
				status: 'todo',
			},
			title,
		);
		setNewTitle('');
		setAddOpen(false);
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
			toggleDate(rec, todayIso);
		} else if ((e.key === 'Delete' || e.key === 'Backspace') && onDeleteRecords) {
			e.preventDefault();
			onDeleteRecords([rec.id]);
			setSelectedId(null);
		} else if (e.key === 'Escape') {
			setSelectedId(null);
		}
	};

	const doneToday = records.filter((r) => getCompletedDates(r).includes(todayIso)).length;

	return (
		<div
			ref={containerRef}
			tabIndex={0}
			onClick={() => setSelectedId(null)}
			onKeyDown={handleKeyDown}
			className="flex flex-col px-2.5 py-2 outline-none"
		>
			{/* Header */}
			<div className="mb-2 flex items-center justify-between gap-2 text-xs">
				<div className="flex items-center gap-2">
					<span className="font-semibold">Hobbies</span>
					<span className="tabular-nums" style={{ color: 'var(--gl-text-muted)' }}>
						{doneToday}/{records.length} today
					</span>
				</div>

				<Popover.Root open={addOpen} onOpenChange={setAddOpen}>
					<Popover.Trigger asChild>
						<div
							role="button"
							tabIndex={0}
							onClick={(e) => e.stopPropagation()}
							className="gl-flat-accent"
						>
							<Plus className="h-3.5 w-3.5" />
							<span>Add Hobby</span>
						</div>
					</Popover.Trigger>
					<Popover.Portal container={portalContainer}>
						<Popover.Content
							className="gl-popover w-64 space-y-2 p-3 text-xs"
							align="end"
							onClick={(e) => e.stopPropagation()}
						>
							<div className="font-semibold">New Recurring Hobby</div>
							<input
								type="text"
								value={newTitle}
								onChange={(e) => setNewTitle(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === 'Enter') {
										e.preventDefault();
										handleCreateHobby();
									}
								}}
								placeholder="Hobby name (e.g. 閱讀 30 分鐘)"
								className="w-full rounded border px-2 py-1 text-xs outline-none"
								style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
								autoFocus
							/>
							<select
								value={newRecurrence}
								onChange={(e) => setNewRecurrence(e.target.value)}
								className="w-full rounded border px-2 py-1 text-xs"
								style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
							>
								{RECURRENCE_OPTIONS.map((opt) => (
									<option key={opt.value} value={opt.value}>
										Repeat: {opt.label}
									</option>
								))}
							</select>
							<label className="flex cursor-pointer items-center gap-2 text-xs">
								<input
									type="checkbox"
									checked={newHideInCal}
									onChange={(e) => setNewHideInCal(e.target.checked)}
									className="accent-[var(--gl-accent)]"
								/>
								<span>Hide in Calendar view</span>
							</label>
							<div
								role="button"
								tabIndex={0}
								onClick={handleCreateHobby}
								className="gl-flat-accent w-full justify-center"
							>
								Create Hobby
							</div>
						</Popover.Content>
					</Popover.Portal>
				</Popover.Root>
			</div>

			{/* Hobby Rows */}
			{records.length === 0 ? (
				<div className="py-6 text-center text-xs" style={{ color: 'var(--gl-text-faint)' }}>
					No hobbies yet. Click <strong>+ Add Hobby</strong> or set any task&apos;s Mode to <code>Hobby</code>.
				</div>
			) : (
				<div className="space-y-1">
					{records.map((rec) => {
						const dates = getCompletedDates(rec);
						const isDoneToday = dates.includes(todayIso);
						const streak = computeStreak(dates, todayIso);
						const recVal = typeof rec.properties.recurrence === 'string' ? rec.properties.recurrence : 'daily';
						const recOpt = RECURRENCE_OPTIONS.find((o) => o.value === recVal) ?? RECURRENCE_OPTIONS[0];
						const hiddenInCal = rec.properties.hideInCalendar === true;
						const isSelected = selectedId === rec.id;

						return (
							<div
								key={rec.id}
								onClick={(e) => {
									e.stopPropagation();
									setSelectedId(rec.id);
									containerRef.current?.focus();
								}}
								onDoubleClick={(e) => {
									e.stopPropagation();
									onOpenSidePeek(rec.id);
								}}
								className="flex cursor-pointer flex-wrap items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-[var(--gl-surface-hover)]"
								style={{
									outline: isSelected ? '1.5px solid var(--gl-accent)' : 'none',
									backgroundColor: isSelected ? 'var(--gl-accent-soft)' : undefined,
								}}
							>
								{/* Today check-in checkbox */}
								<div
									role="checkbox"
									aria-checked={isDoneToday}
									tabIndex={0}
									onClick={(e) => {
										e.stopPropagation();
										toggleDate(rec, todayIso);
									}}
									className="inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border transition-colors"
									style={{
										borderColor: isDoneToday ? 'var(--gl-tag-green-fg)' : 'var(--gl-border-strong)',
										backgroundColor: isDoneToday ? 'var(--gl-tag-green-fg)' : 'transparent',
										color: '#ffffff',
									}}
								>
									{isDoneToday && <Check className="h-3 w-3 stroke-[2.5]" />}
								</div>

								{/* Title */}
								<div className="min-w-0 flex-1 truncate text-[13px] font-medium">
									<RichWikilinkText text={rec.name} previewBridge={previewBridge} />
								</div>

								{/* 7-day mini completion dots */}
								<div className="hidden items-center gap-1 sm:flex" onClick={(e) => e.stopPropagation()}>
									{last7Days.map((iso) => {
										const checked = dates.includes(iso);
										return (
											<div
												key={iso}
												role="button"
												tabIndex={0}
												onClick={() => toggleDate(rec, iso)}
												title={`${iso}: ${checked ? 'Done' : 'Missed'}`}
												className="h-2.5 w-2.5 cursor-pointer rounded-sm transition-transform hover:scale-125"
												style={{
													backgroundColor: checked
														? 'var(--gl-tag-green-fg)'
														: 'var(--gl-border)',
												}}
											/>
										);
									})}
								</div>

								{/* Streak */}
								{streak > 0 && (
									<span
										className="inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums"
										style={{ color: 'var(--gl-tag-orange-fg)' }}
										title={`${streak}-day streak`}
									>
										<Flame className="h-3 w-3" />
										{streak}
									</span>
								)}

								{/* Recurrence cycle button */}
								<div
									role="button"
									tabIndex={0}
									onClick={(e) => {
										e.stopPropagation();
										const idx = RECURRENCE_OPTIONS.findIndex((o) => o.value === recVal);
										const next = RECURRENCE_OPTIONS[(idx + 1) % RECURRENCE_OPTIONS.length];
										onPatchRecord(rec.id, { recurrence: next.value }, `Repeat: ${next.label}`);
									}}
									title="Click to cycle recurrence"
									className="cursor-pointer"
								>
									<SemanticBadge label={recOpt.label} color={recOpt.color} />
								</div>

								{/* Hide in Calendar toggle */}
								<div
									role="button"
									tabIndex={0}
									onClick={(e) => {
										e.stopPropagation();
										onPatchRecord(
											rec.id,
											{ hideInCalendar: !hiddenInCal },
											!hiddenInCal ? 'Hide in Calendar' : 'Show in Calendar',
										);
									}}
									title={hiddenInCal ? 'Hidden in Calendar (click to show)' : 'Shown in Calendar (click to hide)'}
									className="gl-flat-icon"
									style={{ opacity: hiddenInCal ? 0.55 : 1 }}
								>
									{hiddenInCal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
								</div>
							</div>
						);
					})}
				</div>
			)}

			<div className="mt-2 flex items-center gap-1 text-[10.5px]" style={{ color: 'var(--gl-text-faint)' }}>
				<Repeat className="h-3 w-3" />
				<span>Double-click any hobby to edit details in Right Sidebar · Click eye icon to hide/show in Calendar</span>
			</div>
		</div>
	);
};
