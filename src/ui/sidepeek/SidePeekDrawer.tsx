import React, { useEffect, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
	ChevronDown,
	ChevronUp,
	ExternalLink,
	Folder,
	Pencil,
	Plus,
	Trash2,
	X,
} from 'lucide-react';
import type {
	DataSourceAdapter,
	NotePreviewBridge,
	PropertyPatch,
	PropertySchema,
	PropertyType,
	RecordItem,
	SelectOption,
} from '@core/index';
import { InlinePropertyEditor } from '@ui/editors/InlinePropertyEditors';
import { getGridlinePortalContainer } from '@ui/components/portal';

export interface SidePeekDrawerProps {
	record: RecordItem;
	allRecords: RecordItem[];
	schemas: PropertySchema[];
	adapter: DataSourceAdapter;
	previewBridge?: NotePreviewBridge;
	hasPrev: boolean;
	hasNext: boolean;
	onPrev(): void;
	onNext(): void;
	onClose(): void;
	onRename(recordId: string, newTitle: string): void;
	onPatchRecord(recordId: string, patch: PropertyPatch, label?: string): void;
	onDelete(recordId: string): void;
	onAddSelectOption(schemaId: string, option: SelectOption): void;
	onAddCustomProperty(schema: PropertySchema): void;
}

function renderSimpleMarkdownLines(body: string): React.ReactNode {
	const lines = body.split(/\r?\n/);
	return lines.map((line, i) => {
		if (line.startsWith('### ')) {
			return (
				<h4 key={i} className="mb-1 mt-3 text-sm font-semibold">
					{line.slice(4)}
				</h4>
			);
		}
		if (line.startsWith('## ')) {
			return (
				<h3 key={i} className="mb-1.5 mt-3 text-[15px] font-semibold">
					{line.slice(3)}
				</h3>
			);
		}
		if (line.startsWith('# ')) {
			return (
				<h2 key={i} className="mb-2 mt-2 text-base font-bold">
					{line.slice(2)}
				</h2>
			);
		}
		const taskMatch = /^\s*[-*]\s+\[([ xX])\]\s*(.*)$/.exec(line);
		if (taskMatch) {
			const done = taskMatch[1].toLowerCase() === 'x';
			return (
				<div key={i} className="my-1 flex items-start gap-2 text-[13px]">
					<span
						className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px]"
						style={{
							borderColor: done ? 'var(--gl-accent)' : 'var(--gl-border-strong)',
							backgroundColor: done ? 'var(--gl-accent)' : 'transparent',
							color: '#fff',
						}}
					>
						{done ? '✓' : ''}
					</span>
					<span className={done ? 'line-through opacity-60' : ''}>{taskMatch[2]}</span>
				</div>
			);
		}
		if (!line.trim()) return <div key={i} className="h-2" />;
		return (
			<p key={i} className="my-1 text-[13px] leading-relaxed" style={{ color: 'var(--gl-text)' }}>
				{line}
			</p>
		);
	});
}

export const SidePeekDrawer: React.FC<SidePeekDrawerProps> = ({
	record,
	allRecords,
	schemas,
	adapter,
	previewBridge,
	hasPrev,
	hasNext,
	onPrev,
	onNext,
	onClose,
	onRename,
	onPatchRecord,
	onDelete,
	onAddSelectOption,
	onAddCustomProperty,
}) => {
	const [width, setWidth] = useState(500);
	const [titleDraft, setTitleDraft] = useState(record.name);
	const [body, setBody] = useState('');
	const [editingBody, setEditingBody] = useState(false);
	const [newPropOpen, setNewPropOpen] = useState(false);
	const [newPropName, setNewPropName] = useState('');
	const [newPropType, setNewPropType] = useState<PropertyType>('text');
	const previewContainerRef = useRef<HTMLDivElement>(null);
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	useEffect(() => {
		setTitleDraft(record.name);
		setEditingBody(false);
		let active = true;
		void adapter.readNoteBody(record.id).then((content) => {
			if (active) setBody(content);
		});
		return () => {
			active = false;
		};
	}, [record.id, record.name, adapter]);

	useEffect(() => {
		if (!previewBridge?.isObsidianHost || editingBody || !previewContainerRef.current) return;
		return previewBridge.renderPreview(previewContainerRef.current, record.path, body);
	}, [previewBridge, record.path, body, editingBody]);

	const handleResizeStart = (e: React.MouseEvent) => {
		e.preventDefault();
		const startX = e.clientX;
		const startWidth = width;
		const onMove = (ev: MouseEvent) => {
			const next = Math.max(380, Math.min(760, startWidth - (ev.clientX - startX)));
			setWidth(next);
		};
		const onUp = () => {
			window.removeEventListener('mousemove', onMove);
			window.removeEventListener('mouseup', onUp);
		};
		window.addEventListener('mousemove', onMove);
		window.addEventListener('mouseup', onUp);
	};

	const commitTitle = () => {
		const trimmed = titleDraft.trim();
		if (trimmed && trimmed !== record.name) {
			onRename(record.id, trimmed);
		} else {
			setTitleDraft(record.name);
		}
	};

	const handleAddProperty = () => {
		const cleanLabel = newPropName.trim();
		if (!cleanLabel) return;
		const key = cleanLabel
			.toLowerCase()
			.replace(/[^a-z0-9\u4e00-\u9fff]+/g, '_')
			.replace(/^_+|_+$/g, '');
		if (!key) return;
		onAddCustomProperty({
			id: key,
			key,
			label: cleanLabel,
			type: newPropType,
			options: newPropType === 'select' || newPropType === 'multi_select' ? [] : undefined,
			progressSource: newPropType === 'progress' ? 'property' : undefined,
		});
		setNewPropName('');
		setNewPropOpen(false);
	};

	const editableSchemas = schemas.filter((s) => s.type !== 'title');

	return (
		<div
			className="fixed inset-y-0 right-0 z-40 flex max-w-full border-l"
			style={{
				width: `min(${width}px, 100vw)`,
				backgroundColor: 'var(--gl-bg)',
				borderColor: 'var(--gl-border)',
				boxShadow: 'var(--gl-shadow-drawer)',
			}}
		>
			{/* Left Resize Handle */}
			<div
				onMouseDown={handleResizeStart}
				className="w-1.5 shrink-0 cursor-col-resize hover:bg-[var(--gl-accent)]"
			/>

			<div className="flex min-w-0 flex-1 flex-col overflow-hidden">
				{/* Drawer Top Bar */}
				<div
					className="flex items-center justify-between border-b px-4 py-2"
					style={{ borderColor: 'var(--gl-border)' }}
				>
					<div className="flex items-center gap-1">
						<button
							type="button"
							disabled={!hasPrev}
							onClick={onPrev}
							title="Previous record (Alt+↑)"
							className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--gl-surface-hover)]"
							style={{ color: 'var(--gl-text-muted)' }}
						>
							<ChevronUp className="h-4 w-4" />
						</button>
						<button
							type="button"
							disabled={!hasNext}
							onClick={onNext}
							title="Next record (Alt+↓)"
							className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--gl-surface-hover)]"
							style={{ color: 'var(--gl-text-muted)' }}
						>
							<ChevronDown className="h-4 w-4" />
						</button>
						{record.folder && (
							<span
								className="ml-2 inline-flex items-center gap-1 text-[11px]"
								style={{ color: 'var(--gl-text-muted)' }}
							>
								<Folder className="h-3 w-3" />
								{record.folder}
							</span>
						)}
					</div>

					<div className="flex items-center gap-1">
						{previewBridge?.isObsidianHost && (
							<button
								type="button"
								onClick={() => previewBridge.openInHost(record.path, false)}
								title="Open full note in Obsidian"
								className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs hover:bg-[var(--gl-surface-hover)]"
								style={{ color: 'var(--gl-text-muted)' }}
							>
								<ExternalLink className="h-3.5 w-3.5" />
								<span>Open note</span>
							</button>
						)}
						<button
							type="button"
							onClick={() => {
								onDelete(record.id);
								onClose();
							}}
							title="Move note to trash"
							className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--gl-surface-hover)]"
							style={{ color: 'var(--gl-text-muted)' }}
						>
							<Trash2 className="h-3.5 w-3.5" />
						</button>
						<button
							type="button"
							onClick={onClose}
							title="Close Side Peek (Esc)"
							className="inline-flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--gl-surface-hover)]"
							style={{ color: 'var(--gl-text-muted)' }}
						>
							<X className="h-4 w-4" />
						</button>
					</div>
				</div>

				{/* Drawer Scroll Body */}
				<div className="flex-1 overflow-y-auto px-6 py-5">
					{/* Editable Note Title */}
					<input
						type="text"
						value={titleDraft}
						onChange={(e) => setTitleDraft(e.target.value)}
						onBlur={commitTitle}
						onKeyDown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								commitTitle();
								(e.target as HTMLInputElement).blur();
							}
						}}
						className="mb-4 w-full bg-transparent text-xl font-bold tracking-tight outline-none"
					/>

					{/* Frontmatter Property Sheet */}
					<div className="space-y-1.5 border-b pb-4" style={{ borderColor: 'var(--gl-border)' }}>
						{editableSchemas.map((schema) => (
							<div key={schema.id} className="grid grid-cols-[120px_1fr] items-center gap-2 py-0.5">
								<div
									className="truncate text-xs font-medium"
									style={{ color: 'var(--gl-text-muted)' }}
								>
									{schema.label}
								</div>
								<div className="min-w-0">
									<InlinePropertyEditor
										record={record}
										schema={schema}
										allRecords={allRecords}
										onCommit={(patch, label) => onPatchRecord(record.id, patch, label)}
										onAddOption={onAddSelectOption}
									/>
								</div>
							</div>
						))}

						{/* + Add Property */}
						<div className="pt-1">
							<Popover.Root open={newPropOpen} onOpenChange={setNewPropOpen}>
								<Popover.Trigger asChild>
									<button
										type="button"
										className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs hover:bg-[var(--gl-surface-hover)]"
										style={{ color: 'var(--gl-text-muted)' }}
									>
										<Plus className="h-3.5 w-3.5" />
										<span>Add property</span>
									</button>
								</Popover.Trigger>
								<Popover.Portal container={portalContainer}>
									<Popover.Content className="gl-popover w-64 space-y-2 p-3" align="start" sideOffset={4}>
										<div className="text-xs font-semibold">New Frontmatter Property</div>
										<input
											type="text"
											value={newPropName}
											onChange={(e) => setNewPropName(e.target.value)}
											placeholder="Property name (e.g. Owner)"
											className="w-full rounded border px-2 py-1 text-xs outline-none"
											style={{
												borderColor: 'var(--gl-border)',
												backgroundColor: 'var(--gl-surface)',
											}}
											autoFocus
										/>
										<select
											value={newPropType}
											onChange={(e) => setNewPropType(e.target.value as PropertyType)}
											className="w-full rounded border px-2 py-1 text-xs"
											style={{
												borderColor: 'var(--gl-border)',
												backgroundColor: 'var(--gl-surface)',
											}}
										>
											<option value="text">Text</option>
											<option value="number">Number</option>
											<option value="select">Select</option>
											<option value="multi_select">Multi-Select</option>
											<option value="checkbox">Checkbox</option>
											<option value="date">Date</option>
											<option value="progress">Progress (0–100%)</option>
											<option value="relation">Relation ([[Wikilink]])</option>
											<option value="url">URL</option>
										</select>
										<button
											type="button"
											onClick={handleAddProperty}
											className="w-full rounded py-1.5 text-xs font-medium text-white"
											style={{ backgroundColor: 'var(--gl-accent)' }}
										>
											Create Property
										</button>
									</Popover.Content>
								</Popover.Portal>
							</Popover.Root>
						</div>
					</div>

					{/* Markdown Body Section */}
					<div className="pt-4">
						<div className="mb-2 flex items-center justify-between">
							<span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--gl-text-faint)' }}>
								Note Content
							</span>
							{!previewBridge?.isObsidianHost && adapter.writeNoteBody && (
								<button
									type="button"
									onClick={() => setEditingBody((v) => !v)}
									className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs hover:bg-[var(--gl-surface-hover)]"
									style={{ color: 'var(--gl-text-muted)' }}
								>
									<Pencil className="h-3 w-3" />
									<span>{editingBody ? 'Preview' : 'Edit Markdown'}</span>
								</button>
							)}
						</div>

						{editingBody && adapter.writeNoteBody ? (
							<textarea
								value={body}
								onChange={(e) => {
									const next = e.target.value;
									setBody(next);
									void adapter.writeNoteBody?.(record.id, next);
								}}
								rows={12}
								className="w-full rounded-md border p-3 font-mono text-xs outline-none focus:border-[var(--gl-accent)]"
								style={{
									borderColor: 'var(--gl-border)',
									backgroundColor: 'var(--gl-surface)',
									fontFamily: 'var(--gl-font-mono)',
								}}
							/>
						) : previewBridge?.isObsidianHost ? (
							<div ref={previewContainerRef} className="markdown-rendered text-[13.5px]" />
						) : (
							<div className="rounded-md p-1">
								{body.trim() ? (
									renderSimpleMarkdownLines(body)
								) : (
									<span className="text-xs italic" style={{ color: 'var(--gl-text-faint)' }}>
										Empty note body.
									</span>
								)}
							</div>
						)}
					</div>
				</div>
			</div>
		</div>
	);
};
