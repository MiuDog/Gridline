import React, { useEffect, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
	ExternalLink,
	FileText,
	Maximize2,
	Minimize2,
	Pencil,
	Plus,
	Search,
	Trash2,
	Undo2,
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
import { RichWikilinkText } from '@ui/components/RichWikilinkText';
import { getGridlinePortalContainer } from '@ui/components/portal';

export interface NodeInspectorPanelProps {
	record: RecordItem | null;
	allRecords: RecordItem[];
	schemas: PropertySchema[];
	adapter: DataSourceAdapter;
	previewBridge?: NotePreviewBridge;
	canUndo?: boolean;
	undoLabel?: string;
	onUndo?(): void;
	onRename(recordId: string, newTitle: string): void;
	onPatchRecord(recordId: string, patch: PropertyPatch, label?: string): void;
	onDelete(recordId: string): void;
	onAddSelectOption?(schemaId: string, option: SelectOption): void;
	onAddCustomProperty?(schema: PropertySchema): void;
}

/**
 * Flat, sidebar-native node property inspector designed for Obsidian's native Right Sidebar.
 */
export const NodeInspectorPanel: React.FC<NodeInspectorPanelProps> = ({
	record,
	allRecords,
	schemas,
	adapter,
	previewBridge,
	canUndo,
	undoLabel,
	onUndo,
	onRename,
	onPatchRecord,
	onDelete,
	onAddSelectOption,
	onAddCustomProperty,
}) => {
	const [titleDraft, setTitleDraft] = useState(record?.name ?? '');
	const [body, setBody] = useState('');
	const [editingBody, setEditingBody] = useState(false);
	const [newPropOpen, setNewPropOpen] = useState(false);
	const [newPropName, setNewPropName] = useState('');
	const [newPropType, setNewPropType] = useState<PropertyType>('text');
	const [notePickerOpen, setNotePickerOpen] = useState(false);
	const [noteSearch, setNoteSearch] = useState('');
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : undefined;

	const vaultNotes = previewBridge?.listVaultNotes ? previewBridge.listVaultNotes() : [];
	const filteredVaultNotes = noteSearch.trim()
		? vaultNotes.filter((n) => n.name.toLowerCase().includes(noteSearch.trim().toLowerCase())).slice(0, 15)
		: vaultNotes.slice(0, 15);

	useEffect(() => {
		if (!record) {
			setTitleDraft('');
			setBody('');
			return;
		}
		setTitleDraft(record.name);
		setEditingBody(false);
		let active = true;
		void adapter.readNoteBody(record.id).then((content) => {
			if (active) setBody(content);
		});
		return () => {
			active = false;
		};
	}, [record?.id, record?.name, adapter]);

	if (!record) {
		return (
			<div className="gl-root flex h-full flex-col items-center justify-center p-6 text-center">
				<div className="text-xs font-medium" style={{ color: 'var(--gl-text-muted)' }}>
					No Gridline node selected
				</div>
				<div className="mt-1 text-[11px]" style={{ color: 'var(--gl-text-faint)' }}>
					Click any item in a Table, Calendar, or 2×2 Coordinate Grid to inspect and edit its properties here.
				</div>
			</div>
		);
	}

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
		if (!cleanLabel || !onAddCustomProperty) return;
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

	const INTERNAL_KEYS = new Set([
		'linkedNote',
		'collapsed',
		'completedDates',
		'externalSourceId',
		'externalUid',
		'externalUrl',
		'externalCourse',
	]);
	const CHART_ONLY_KEYS = new Set(['x', 'y', 'urgent', 'important', 'impact', 'effort']);
	const TASK_ONLY_KEYS = new Set(['taskMode', 'recurrence', 'hideInCalendar']);
	const isTaskNode =
		record.nodeType === 'task' ||
		typeof record.properties.taskMode === 'string';
	const isHobbyMode = record.properties.taskMode === 'hobby';

	const editableSchemas = schemas.filter((s) => {
		if (s.type === 'title') return false;
		if (INTERNAL_KEYS.has(s.id)) return false;
		if (isTaskNode) {
			if (CHART_ONLY_KEYS.has(s.id) && record.properties[s.id] === undefined) {
				return false;
			}
			if ((s.id === 'recurrence' || s.id === 'hideInCalendar') && !isHobbyMode) {
				return false;
			}
		} else {
			if (TASK_ONLY_KEYS.has(s.id) && record.properties[s.id] === undefined) {
				return false;
			}
		}
		return true;
	});

	return (
		<div className="gl-root flex h-full flex-col overflow-hidden">
			{/* Compact Action Strip */}
			<div
				className="flex items-center justify-between border-b px-3 py-1.5"
				style={{ borderColor: 'var(--gl-border)' }}
			>
				<span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--gl-text-muted)' }}>
					{isTaskNode ? 'Task Properties' : 'Node Properties'}
				</span>
				<div className="flex items-center gap-1">
					<div
						role="button"
						tabIndex={0}
						data-active={record.properties.collapsed === true ? 'true' : undefined}
						onClick={() => {
							const next = record.properties.collapsed !== true;
							onPatchRecord(record.id, { collapsed: next }, next ? 'Collapse node' : 'Expand node');
						}}
						title={record.properties.collapsed === true ? 'Expand node label (C)' : 'Collapse node label (C)'}
						className="gl-flat-icon"
					>
						{record.properties.collapsed === true ? (
							<Maximize2 className="h-3.5 w-3.5" />
						) : (
							<Minimize2 className="h-3.5 w-3.5" />
						)}
					</div>
					{onUndo && (
						<div
							role="button"
							tabIndex={0}
							aria-disabled={!canUndo}
							onClick={() => canUndo && onUndo()}
							title={undoLabel ? `Undo: ${undoLabel} (Ctrl+Z)` : 'Undo (Ctrl+Z)'}
							className="gl-flat-icon"
						>
							<Undo2 className="h-3.5 w-3.5" />
						</div>
					)}
					<div
						role="button"
						tabIndex={0}
						onClick={() => onDelete(record.id)}
						title="Delete node (Ctrl+Z to restore)"
						className="gl-flat-icon"
					>
						<Trash2 className="h-3.5 w-3.5" />
					</div>
				</div>
			</div>

			{/* Scrollable Inspector Body */}
			<div className="flex-1 overflow-y-auto px-3.5 py-3">
				{/* Title Editor + clickable wikilinks preview */}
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
					placeholder="Task title (use [[Note]] to link)"
					className="mb-1 w-full bg-transparent text-base font-bold tracking-tight outline-none"
				/>
				{record.computed.outlinks.length > 0 && (
					<div className="mb-3 text-[11px]" style={{ color: 'var(--gl-text-muted)' }}>
						Links: <RichWikilinkText text={record.name} previewBridge={previewBridge} />
					</div>
				)}

				{/* Property Rows */}
				<div className="mt-2 space-y-1 border-b pb-3" style={{ borderColor: 'var(--gl-border)' }}>
					{/* Dedicated Linked Note Property — referencing a Vault file sets node name to that file's name */}
					{previewBridge?.listVaultNotes && (
						<div className="grid grid-cols-[96px_1fr] items-center gap-2 py-0.5">
							<div className="truncate text-xs" style={{ color: 'var(--gl-text-muted)' }}>
								引用文件
							</div>
							<div className="flex min-w-0 items-center gap-1">
								<Popover.Root
									open={notePickerOpen}
									onOpenChange={(next) => {
										setNotePickerOpen(next);
										if (!next) setNoteSearch('');
									}}
								>
									<Popover.Trigger asChild>
										<div role="button" tabIndex={0} className="gl-cell-trigger text-xs">
											{typeof record.properties.linkedNote === 'string' &&
											record.properties.linkedNote ? (
												<span className="inline-flex min-w-0 items-center gap-1">
													<FileText className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--gl-accent)' }} />
													<span className="truncate font-medium">
														{record.properties.linkedNote.replace(/\.md$/, '').split('/').pop()}
													</span>
												</span>
											) : (
												<span style={{ color: 'var(--gl-text-faint)' }}>選擇筆記…</span>
											)}
										</div>
									</Popover.Trigger>
									<Popover.Portal container={portalContainer}>
										<Popover.Content className="gl-popover w-64 p-2" align="start" sideOffset={4}>
											<div
												className="mb-1.5 flex items-center gap-1.5 rounded px-2 py-1"
												style={{ backgroundColor: 'var(--gl-surface)' }}
											>
												<Search className="h-3.5 w-3.5 shrink-0 opacity-50" />
												<input
													type="text"
													value={noteSearch}
													onChange={(e) => setNoteSearch(e.target.value)}
													placeholder="Search Vault notes…"
													className="w-full bg-transparent text-xs outline-none"
													autoFocus
												/>
											</div>
											<div className="max-h-52 space-y-0.5 overflow-y-auto">
												{filteredVaultNotes.map((note) => (
													<div
														key={note.path}
														role="button"
														tabIndex={0}
														onClick={() => {
															onPatchRecord(
																record.id,
																{ linkedNote: note.path },
																`Link note "${note.name}"`,
															);
															onRename(record.id, `[[${note.name}]]`);
															setNotePickerOpen(false);
														}}
														className="gl-menu-item"
													>
														<span className="truncate">{note.name}</span>
													</div>
												))}
											</div>
										</Popover.Content>
									</Popover.Portal>
								</Popover.Root>

								{typeof record.properties.linkedNote === 'string' && record.properties.linkedNote && (
									<>
										<div
											role="button"
											tabIndex={0}
											onClick={() =>
												previewBridge.openInHost(String(record.properties.linkedNote), false)
											}
											title="Open linked note"
											className="gl-flat-icon"
										>
											<ExternalLink className="h-3 w-3" />
										</div>
										<div
											role="button"
											tabIndex={0}
											onClick={() =>
												onPatchRecord(record.id, { linkedNote: null }, 'Unlink note')
											}
											title="Unlink note"
											className="gl-flat-icon"
										>
											<X className="h-3 w-3" />
										</div>
									</>
								)}
							</div>
						</div>
					)}

					{editableSchemas
						.filter((s) => s.id !== 'linkedNote' && s.id !== 'collapsed')
						.map((schema) => (
						<div key={schema.id} className="grid grid-cols-[96px_1fr] items-center gap-2 py-0.5">
							<div className="truncate text-xs" style={{ color: 'var(--gl-text-muted)' }}>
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

					{onAddCustomProperty && (
						<div className="pt-1">
							<Popover.Root open={newPropOpen} onOpenChange={setNewPropOpen}>
								<Popover.Trigger asChild>
									<div role="button" tabIndex={0} className="gl-flat">
										<Plus className="h-3.5 w-3.5" />
										<span>Add property</span>
									</div>
								</Popover.Trigger>
								<Popover.Portal container={portalContainer}>
									<Popover.Content className="gl-popover w-60 space-y-2 p-3" align="start" sideOffset={4}>
										<div className="text-xs font-semibold">New Property</div>
										<input
											type="text"
											value={newPropName}
											onChange={(e) => setNewPropName(e.target.value)}
											placeholder="Property name"
											className="w-full rounded border px-2 py-1 text-xs outline-none"
											style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
											autoFocus
										/>
										<select
											value={newPropType}
											onChange={(e) => setNewPropType(e.target.value as PropertyType)}
											className="w-full rounded border px-2 py-1 text-xs"
											style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-surface)' }}
										>
											<option value="text">Text</option>
											<option value="number">Number</option>
											<option value="select">Select</option>
											<option value="multi_select">Multi-Select</option>
											<option value="checkbox">Checkbox</option>
											<option value="date">Date</option>
											<option value="url">URL</option>
										</select>
										<div
											role="button"
											tabIndex={0}
											onClick={handleAddProperty}
											className="gl-flat-accent w-full justify-center"
										>
											Create
										</div>
									</Popover.Content>
								</Popover.Portal>
							</Popover.Root>
						</div>
					)}
				</div>

				{/* Notes / Checklist */}
				<div className="pt-3">
					<div className="mb-1.5 flex items-center justify-between">
						<span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--gl-text-faint)' }}>
							Notes
						</span>
						{adapter.writeNoteBody && (
							<div
								role="button"
								tabIndex={0}
								onClick={() => setEditingBody((v) => !v)}
								className="gl-flat"
							>
								<Pencil className="h-3 w-3" />
								<span>{editingBody ? 'Done' : 'Edit'}</span>
							</div>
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
							rows={8}
							placeholder="Write notes or [[Note]] links…"
							className="w-full rounded border p-2 text-xs outline-none focus:border-[var(--gl-accent)]"
							style={{
								borderColor: 'var(--gl-border)',
								backgroundColor: 'var(--gl-surface)',
								fontFamily: 'var(--gl-font-mono)',
							}}
						/>
					) : body.trim() ? (
						<div className="whitespace-pre-wrap text-xs leading-relaxed">
							<RichWikilinkText text={body} previewBridge={previewBridge} />
						</div>
					) : (
						<div
							role="button"
							tabIndex={0}
							onClick={() => adapter.writeNoteBody && setEditingBody(true)}
							className="cursor-pointer rounded p-2 text-xs italic hover:bg-[var(--gl-surface-hover)]"
							style={{ color: 'var(--gl-text-faint)' }}
						>
							Click to add notes or [[wikilinks]]…
						</div>
					)}
				</div>
			</div>
		</div>
	);
};
