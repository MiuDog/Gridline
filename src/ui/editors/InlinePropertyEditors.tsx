import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
	Calendar as CalendarIcon,
	Check,
	ExternalLink,
	Link2,
	Plus,
	Search,
	X,
} from 'lucide-react';
import {
	buildPatchForProperty,
	extractWikilinkLabel,
	formatWikilink,
	getPropertyValue,
	isDateRangeValue,
	pickDeterministicColor,
	type DateRangeValue,
	type PropertyPatch,
	type PropertySchema,
	type RecordItem,
	type SelectOption,
	type SemanticColor,
} from '@core/index';
import { getGridlinePortalContainer } from '@ui/components/portal';

export function SemanticBadge({
	label,
	color = 'gray',
	onRemove,
	className = '',
}: {
	label: string;
	color?: SemanticColor;
	onRemove?: () => void;
	className?: string;
}) {
	return (
		<span className={`gl-badge gl-badge-${color} ${className}`}>
			<span className="truncate">{label}</span>
			{onRemove && (
				<button
					type="button"
					onClick={(e) => {
						e.stopPropagation();
						onRemove();
					}}
					className="inline-flex items-center justify-center rounded hover:opacity-70"
					aria-label={`Remove ${label}`}
				>
					<X className="h-3 w-3" />
				</button>
			)}
		</span>
	);
}

export interface PropertyCellProps {
	record: RecordItem;
	schema: PropertySchema;
	allRecords?: RecordItem[];
	compact?: boolean;
	autoEdit?: boolean;
	onCommit(patch: PropertyPatch, label?: string): void;
	onAddOption?(schemaId: string, option: SelectOption): void;
	onEditComplete?(): void;
}

function formatNumber(val: number, schema: PropertySchema): string {
	const fmt = schema.numberFormat;
	const decimals = fmt?.decimals ?? (Number.isInteger(val) ? 0 : 1);
	if (fmt?.style === 'percent') return `${val.toFixed(decimals)}%`;
	if (fmt?.style === 'currency') {
		return `${fmt.currency ?? '$'}${val.toLocaleString(undefined, { maximumFractionDigits: decimals })}`;
	}
	return val.toLocaleString(undefined, { maximumFractionDigits: decimals });
}

function formatIsoDateOffset(daysFromToday: number): string {
	const d = new Date();
	d.setDate(d.getDate() + daysFromToday);
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

export const InlinePropertyEditor: React.FC<PropertyCellProps> = ({
	record,
	schema,
	allRecords = [],
	compact = false,
	autoEdit = false,
	onCommit,
	onAddOption,
	onEditComplete,
}) => {
	const value = getPropertyValue(record, schema);
	const [editing, setEditing] = useState(autoEdit);
	const [open, setOpen] = useState(autoEdit);
	const [draft, setDraft] = useState('');
	const [search, setSearch] = useState('');
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		if (autoEdit) {
			setEditing(true);
			setOpen(true);
		}
	}, [autoEdit]);

	useEffect(() => {
		if (editing && inputRef.current) {
			inputRef.current.focus();
			inputRef.current.select();
		}
	}, [editing]);

	const optionMap = useMemo(() => {
		const map = new Map<string, SelectOption>();
		for (const opt of schema.options ?? []) {
			map.set(opt.value, opt);
		}
		return map;
	}, [schema.options]);

	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	// 1. Checkbox
	if (schema.type === 'checkbox') {
		const checked = value === true;
		return (
			<button
				type="button"
				onClick={(e) => {
					e.stopPropagation();
					onCommit(buildPatchForProperty(schema, !checked), `Toggle ${schema.label}`);
				}}
				className="inline-flex h-5 w-5 items-center justify-center rounded border transition-colors"
				style={{
					borderColor: checked ? 'var(--gl-accent)' : 'var(--gl-border-strong)',
					backgroundColor: checked ? 'var(--gl-accent)' : 'transparent',
					color: '#ffffff',
				}}
				aria-label={schema.label}
			>
				{checked && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
			</button>
		);
	}

	// 2. Progress (tasks read-only or editable number)
	if (schema.type === 'progress') {
		const isTasks = schema.progressSource === 'tasks';
		const pct =
			typeof value === 'object' && value !== null && 'percent' in value
				? value.percent
				: typeof value === 'number'
					? value
					: 0;
		const fraction =
			typeof value === 'object' && value !== null && 'total' in value && value.total > 0
				? `${value.done}/${value.total}`
				: null;

		if (isTasks) {
			return (
				<div className="flex w-full items-center gap-2">
					<div
						className="h-1.5 flex-1 overflow-hidden rounded-full"
						style={{ backgroundColor: 'var(--gl-border)' }}
					>
						<div
							className="h-full rounded-full transition-all"
							style={{
								width: `${pct}%`,
								backgroundColor: pct === 100 ? 'var(--gl-tag-green-fg)' : 'var(--gl-accent)',
							}}
						/>
					</div>
					<span className="shrink-0 text-[11px] tabular-nums" style={{ color: 'var(--gl-text-muted)' }}>
						{fraction ? `${fraction}` : '—'}
					</span>
				</div>
			);
		}

		return (
			<Popover.Root open={open} onOpenChange={setOpen}>
				<Popover.Trigger asChild>
					<button type="button" className="flex w-full items-center gap-2 py-0.5 text-left">
						<div
							className="h-1.5 flex-1 overflow-hidden rounded-full"
							style={{ backgroundColor: 'var(--gl-border)' }}
						>
							<div
								className="h-full rounded-full"
								style={{ width: `${pct}%`, backgroundColor: 'var(--gl-accent)' }}
							/>
						</div>
						<span className="text-[11px] tabular-nums" style={{ color: 'var(--gl-text-muted)' }}>
							{pct}%
						</span>
					</button>
				</Popover.Trigger>
				<Popover.Portal container={portalContainer}>
					<Popover.Content className="gl-popover w-52 p-3" sideOffset={4} align="start">
						<div className="mb-1.5 flex items-center justify-between text-xs font-medium">
							<span>{schema.label}</span>
							<span className="tabular-nums">{pct}%</span>
						</div>
						<input
							type="range"
							min={0}
							max={100}
							step={5}
							value={pct}
							onChange={(e) =>
								onCommit(buildPatchForProperty(schema, Number(e.target.value)), `Set ${schema.label}`)
							}
							className="w-full accent-[var(--gl-accent)]"
						/>
					</Popover.Content>
				</Popover.Portal>
			</Popover.Root>
		);
	}

	// 3. Select / Multi-Select
	if (schema.type === 'select' || schema.type === 'multi_select') {
		const isMulti = schema.type === 'multi_select';
		const currentValues: string[] = isMulti
			? Array.isArray(value)
				? value
				: []
			: typeof value === 'string' && value
				? [value]
				: [];

		const options = schema.options ?? [];
		const q = search.trim().toLowerCase();
		const filteredOptions = q
			? options.filter(
					(o) =>
						o.value.toLowerCase().includes(q) || (o.label ?? '').toLowerCase().includes(q),
				)
			: options;
		const canCreate =
			search.trim().length > 0 &&
			!options.some((o) => o.value.toLowerCase() === search.trim().toLowerCase());

		const selectValue = (val: string) => {
			if (isMulti) {
				const exists = currentValues.includes(val);
				const next = exists
					? currentValues.filter((v) => v !== val)
					: [...currentValues, val];
				onCommit(buildPatchForProperty(schema, next), `Update ${schema.label}`);
			} else {
				onCommit(buildPatchForProperty(schema, val), `Set ${schema.label}`);
				setOpen(false);
				onEditComplete?.();
			}
		};

		const createAndSelect = () => {
			const clean = search.trim();
			if (!clean) return;
			const nextOpt: SelectOption = {
				value: clean,
				label: clean,
				color: pickDeterministicColor(clean),
			};
			onAddOption?.(schema.id, nextOpt);
			selectValue(clean);
			setSearch('');
		};

		return (
			<Popover.Root
				open={open}
				onOpenChange={(next) => {
					setOpen(next);
					if (!next) {
						setSearch('');
						onEditComplete?.();
					}
				}}
			>
				<Popover.Trigger asChild>
					<button
						type="button"
						onClick={(e) => e.stopPropagation()}
						className="flex min-h-[24px] w-full flex-wrap items-center gap-1 rounded px-1 py-0.5 text-left hover:bg-[var(--gl-surface-hover)]"
					>
						{currentValues.length === 0 ? (
							<span className="text-xs" style={{ color: 'var(--gl-text-faint)' }}>
								{compact ? '—' : 'Select…'}
							</span>
						) : (
							currentValues.map((val) => {
								const opt = optionMap.get(val);
								return (
									<SemanticBadge
										key={val}
										label={opt?.label ?? val}
										color={opt?.color ?? pickDeterministicColor(val)}
									/>
								);
							})
						)}
					</button>
				</Popover.Trigger>
				<Popover.Portal container={portalContainer}>
					<Popover.Content
						className="gl-popover w-56 p-1.5"
						sideOffset={4}
						align="start"
						onClick={(e) => e.stopPropagation()}
					>
						<div
							className="mb-1.5 flex items-center gap-1.5 rounded px-2 py-1"
							style={{ backgroundColor: 'var(--gl-surface)' }}
						>
							<Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--gl-text-faint)' }} />
							<input
								type="text"
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === 'Enter' && canCreate) {
										e.preventDefault();
										createAndSelect();
									}
								}}
								placeholder="Search or create…"
								className="w-full bg-transparent text-xs outline-none"
								autoFocus
							/>
						</div>

						<div className="max-h-52 space-y-0.5 overflow-y-auto">
							{filteredOptions.map((opt) => {
								const active = currentValues.includes(opt.value);
								return (
									<button
										key={opt.value}
										type="button"
										onClick={() => selectValue(opt.value)}
										className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-[var(--gl-surface-hover)]"
									>
										<SemanticBadge label={opt.label ?? opt.value} color={opt.color} />
										{active && <Check className="h-3.5 w-3.5" style={{ color: 'var(--gl-accent)' }} />}
									</button>
								);
							})}

							{canCreate && (
								<button
									type="button"
									onClick={createAndSelect}
									className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-xs hover:bg-[var(--gl-surface-hover)]"
								>
									<Plus className="h-3.5 w-3.5" style={{ color: 'var(--gl-accent)' }} />
									<span>Create</span>
									<SemanticBadge
										label={search.trim()}
										color={pickDeterministicColor(search.trim())}
									/>
								</button>
							)}
						</div>

						{currentValues.length > 0 && (
							<div
								className="mt-1.5 border-t pt-1"
								style={{ borderColor: 'var(--gl-border)' }}
							>
								<button
									type="button"
									onClick={() => {
										onCommit(
											buildPatchForProperty(schema, isMulti ? [] : null),
											`Clear ${schema.label}`,
										);
										setOpen(false);
									}}
									className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-xs hover:bg-[var(--gl-surface-hover)]"
									style={{ color: 'var(--gl-text-muted)' }}
								>
									<X className="h-3.5 w-3.5" />
									<span>Clear value</span>
								</button>
							</div>
						)}
					</Popover.Content>
				</Popover.Portal>
			</Popover.Root>
		);
	}

	// 4. Date
	if (schema.type === 'date') {
		const dateStr = typeof value === 'string' ? value : '';
		return (
			<Popover.Root
				open={open}
				onOpenChange={(next) => {
					setOpen(next);
					if (!next) onEditComplete?.();
				}}
			>
				<Popover.Trigger asChild>
					<button
						type="button"
						onClick={(e) => e.stopPropagation()}
						className="inline-flex min-h-[24px] w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-xs tabular-nums hover:bg-[var(--gl-surface-hover)]"
						style={{ color: dateStr ? 'var(--gl-text)' : 'var(--gl-text-faint)' }}
					>
						{dateStr ? (
							<>
								<CalendarIcon className="h-3 w-3 shrink-0 opacity-60" />
								<span>{dateStr}</span>
							</>
						) : (
							<span>{compact ? '—' : 'Set date…'}</span>
						)}
					</button>
				</Popover.Trigger>
				<Popover.Portal container={portalContainer}>
					<Popover.Content
						className="gl-popover w-60 p-3"
						sideOffset={4}
						align="start"
						onClick={(e) => e.stopPropagation()}
					>
						<label className="mb-1 block text-[11px] font-medium" style={{ color: 'var(--gl-text-muted)' }}>
							{schema.label}
						</label>
						<input
							type="date"
							value={dateStr.slice(0, 10)}
							onChange={(e) => {
								onCommit(
									buildPatchForProperty(schema, e.target.value || null),
									`Set ${schema.label}`,
								);
								setOpen(false);
							}}
							className="mb-2 w-full rounded border px-2 py-1.5 text-xs outline-none focus:border-[var(--gl-accent)]"
							style={{
								borderColor: 'var(--gl-border)',
								backgroundColor: 'var(--gl-surface)',
							}}
						/>
						<div className="grid grid-cols-2 gap-1">
							{[
								{ label: 'Today', offset: 0 },
								{ label: 'Tomorrow', offset: 1 },
								{ label: '+3 Days', offset: 3 },
								{ label: '+7 Days', offset: 7 },
							].map((preset) => (
								<button
									key={preset.label}
									type="button"
									onClick={() => {
										onCommit(
											buildPatchForProperty(schema, formatIsoDateOffset(preset.offset)),
											`Set ${schema.label}`,
										);
										setOpen(false);
									}}
									className="rounded border px-2 py-1 text-xs hover:bg-[var(--gl-surface-hover)]"
									style={{ borderColor: 'var(--gl-border)' }}
								>
									{preset.label}
								</button>
							))}
						</div>
						{dateStr && (
							<button
								type="button"
								onClick={() => {
									onCommit(buildPatchForProperty(schema, null), `Clear ${schema.label}`);
									setOpen(false);
								}}
								className="mt-2 w-full rounded px-2 py-1 text-center text-xs hover:bg-[var(--gl-surface-hover)]"
								style={{ color: 'var(--gl-text-muted)' }}
							>
								Clear date
							</button>
						)}
					</Popover.Content>
				</Popover.Portal>
			</Popover.Root>
		);
	}

	// 5. Date Range (dual flat keys: start + due)
	if (schema.type === 'date_range') {
		const range: DateRangeValue = isDateRangeValue(value) ? value : { start: null, end: null };
		const display =
			range.start && range.end
				? `${range.start} → ${range.end}`
				: range.start
					? `${range.start} → …`
					: range.end
						? `… → ${range.end}`
						: '';

		return (
			<Popover.Root
				open={open}
				onOpenChange={(next) => {
					setOpen(next);
					if (!next) onEditComplete?.();
				}}
			>
				<Popover.Trigger asChild>
					<button
						type="button"
						onClick={(e) => e.stopPropagation()}
						className="inline-flex min-h-[24px] w-full items-center gap-1 rounded px-1 py-0.5 text-left text-xs tabular-nums hover:bg-[var(--gl-surface-hover)]"
						style={{ color: display ? 'var(--gl-text)' : 'var(--gl-text-faint)' }}
					>
						<span className="truncate">{display || (compact ? '—' : 'Set range…')}</span>
					</button>
				</Popover.Trigger>
				<Popover.Portal container={portalContainer}>
					<Popover.Content
						className="gl-popover w-64 space-y-2 p-3"
						sideOffset={4}
						align="start"
						onClick={(e) => e.stopPropagation()}
					>
						<div>
							<label className="mb-1 block text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
								Start ({schema.rangeKeys?.startKey ?? 'start'})
							</label>
							<input
								type="date"
								value={range.start?.slice(0, 10) ?? ''}
								onChange={(e) =>
									onCommit(
										buildPatchForProperty(schema, {
											start: e.target.value || null,
											end: range.end,
										}),
										`Update ${schema.label}`,
									)
								}
								className="w-full rounded border px-2 py-1 text-xs"
								style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
							/>
						</div>
						<div>
							<label className="mb-1 block text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
								End ({schema.rangeKeys?.endKey ?? 'due'})
							</label>
							<input
								type="date"
								value={range.end?.slice(0, 10) ?? ''}
								onChange={(e) =>
									onCommit(
										buildPatchForProperty(schema, {
											start: range.start,
											end: e.target.value || null,
										}),
										`Update ${schema.label}`,
									)
								}
								className="w-full rounded border px-2 py-1 text-xs"
								style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
							/>
						</div>
					</Popover.Content>
				</Popover.Portal>
			</Popover.Root>
		);
	}

	// 6. Relation (Wikilinks)
	if (schema.type === 'relation') {
		const links = Array.isArray(value) ? value : [];
		const knownTargets = useMemo(() => {
			const set = new Set<string>();
			for (const r of allRecords) {
				const relVal = r.properties[schema.key ?? schema.id];
				if (Array.isArray(relVal)) {
					for (const item of relVal) set.add(extractWikilinkLabel(item));
				}
				set.add(r.name);
			}
			return Array.from(set).filter((name) =>
				search.trim() ? name.toLowerCase().includes(search.trim().toLowerCase()) : true,
			);
		}, [allRecords, schema.key, schema.id, search]);

		const toggleLink = (targetName: string) => {
			const formatted = formatWikilink(targetName);
			const exists = links.some(
				(l) => extractWikilinkLabel(l).toLowerCase() === targetName.toLowerCase(),
			);
			const next = exists
				? links.filter((l) => extractWikilinkLabel(l).toLowerCase() !== targetName.toLowerCase())
				: [...links, formatted];
			onCommit(buildPatchForProperty(schema, next), `Update ${schema.label}`);
		};

		return (
			<Popover.Root
				open={open}
				onOpenChange={(next) => {
					setOpen(next);
					if (!next) {
						setSearch('');
						onEditComplete?.();
					}
				}}
			>
				<Popover.Trigger asChild>
					<button
						type="button"
						onClick={(e) => e.stopPropagation()}
						className="flex min-h-[24px] w-full flex-wrap items-center gap-1 rounded px-1 py-0.5 text-left hover:bg-[var(--gl-surface-hover)]"
					>
						{links.length === 0 ? (
							<span className="text-xs" style={{ color: 'var(--gl-text-faint)' }}>
								{compact ? '—' : 'Link note…'}
							</span>
						) : (
							links.map((link) => (
								<span
									key={link}
									className="inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]"
									style={{
										borderColor: 'var(--gl-border)',
										backgroundColor: 'var(--gl-surface)',
									}}
								>
									<Link2 className="h-3 w-3 shrink-0 opacity-60" />
									<span className="truncate">{extractWikilinkLabel(link)}</span>
								</span>
							))
						)}
					</button>
				</Popover.Trigger>
				<Popover.Portal container={portalContainer}>
					<Popover.Content
						className="gl-popover w-64 p-1.5"
						sideOffset={4}
						align="start"
						onClick={(e) => e.stopPropagation()}
					>
						<div
							className="mb-1.5 flex items-center gap-1.5 rounded px-2 py-1"
							style={{ backgroundColor: 'var(--gl-surface)' }}
						>
							<Search className="h-3.5 w-3.5 shrink-0 opacity-50" />
							<input
								type="text"
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === 'Enter' && search.trim()) {
										e.preventDefault();
										toggleLink(search.trim());
										setSearch('');
									}
								}}
								placeholder="Link [[Note]]…"
								className="w-full bg-transparent text-xs outline-none"
								autoFocus
							/>
						</div>
						<div className="max-h-48 space-y-0.5 overflow-y-auto">
							{knownTargets.slice(0, 12).map((name) => {
								const active = links.some(
									(l) => extractWikilinkLabel(l).toLowerCase() === name.toLowerCase(),
								);
								return (
									<button
										key={name}
										type="button"
										onClick={() => toggleLink(name)}
										className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--gl-surface-hover)]"
									>
										<span className="truncate">{name}</span>
										{active && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--gl-accent)' }} />}
									</button>
								);
							})}
						</div>
					</Popover.Content>
				</Popover.Portal>
			</Popover.Root>
		);
	}

	// 7. File Meta (read-only)
	if (schema.type === 'file_meta') {
		const text =
			typeof value === 'number'
				? new Date(value).toLocaleDateString()
				: Array.isArray(value)
					? value.join(', ')
					: String(value ?? '—');
		return (
			<span className="truncate text-xs" style={{ color: 'var(--gl-text-muted)' }}>
				{text || '—'}
			</span>
		);
	}

	// 8. Number / Text / URL inline input
	const isNumber = schema.type === 'number';
	const isUrl = schema.type === 'url';
	const displayText =
		isNumber && typeof value === 'number'
			? formatNumber(value, schema)
			: typeof value === 'string'
				? value
				: '';

	const startTextEdit = (e: React.MouseEvent) => {
		e.stopPropagation();
		setDraft(value === null || value === undefined ? '' : String(value));
		setEditing(true);
	};

	const commitTextEdit = () => {
		setEditing(false);
		onEditComplete?.();
		const trimmed = draft.trim();
		if (isNumber) {
			const nextNum = trimmed === '' ? null : Number(trimmed);
			if (nextNum !== null && Number.isNaN(nextNum)) return;
			if (nextNum !== value) {
				onCommit(buildPatchForProperty(schema, nextNum), `Set ${schema.label}`);
			}
		} else if (trimmed !== String(value ?? '')) {
			onCommit(buildPatchForProperty(schema, trimmed || null), `Set ${schema.label}`);
		}
	};

	if (editing) {
		return (
			<input
				ref={inputRef}
				type={isNumber ? 'number' : 'text'}
				value={draft}
				onChange={(e) => setDraft(e.target.value)}
				onBlur={commitTextEdit}
				onKeyDown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						commitTextEdit();
					} else if (e.key === 'Escape') {
						e.preventDefault();
						setEditing(false);
						onEditComplete?.();
					}
				}}
				onClick={(e) => e.stopPropagation()}
				className="w-full rounded border px-1.5 py-0.5 text-xs outline-none"
				style={{
					borderColor: 'var(--gl-accent)',
					backgroundColor: 'var(--gl-bg)',
				}}
			/>
		);
	}

	if (isUrl && displayText) {
		return (
			<div className="group flex items-center gap-1 truncate">
				<a
					href={displayText}
					target="_blank"
					rel="noreferrer"
					onClick={(e) => e.stopPropagation()}
					className="inline-flex items-center gap-1 truncate text-xs underline decoration-dotted hover:opacity-80"
					style={{ color: 'var(--gl-accent)' }}
				>
					<span className="truncate">{displayText}</span>
					<ExternalLink className="h-3 w-3 shrink-0" />
				</a>
				<button
					type="button"
					onClick={startTextEdit}
					className="ml-auto hidden rounded px-1 text-[10px] group-hover:inline-block"
					style={{ backgroundColor: 'var(--gl-surface-hover)', color: 'var(--gl-text-muted)' }}
				>
					Edit
				</button>
			</div>
		);
	}

	return (
		<button
			type="button"
			onClick={startTextEdit}
			className={`flex min-h-[24px] w-full items-center rounded px-1 py-0.5 text-left text-xs hover:bg-[var(--gl-surface-hover)] ${
				isNumber ? 'justify-end tabular-nums' : ''
			}`}
			style={{ color: displayText ? 'var(--gl-text)' : 'var(--gl-text-faint)' }}
		>
			<span className="truncate">{displayText || (compact ? '—' : 'Empty')}</span>
		</button>
	);
};
