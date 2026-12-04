import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { ColumnPaneItem, ColumnsViewConfig } from '@core/index';

export type NativeMarkdownRenderer = (
	markdown: string,
	containerEl: HTMLElement,
) => () => void;

export interface ColumnsViewProps {
	view: ColumnsViewConfig;
	/** Native Obsidian MarkdownRenderer bridge; falls back to plain text in standalone web dev mode */
	markdownRenderer?: NativeMarkdownRenderer;
	onUpdateView(updater: (view: ColumnsViewConfig) => ColumnsViewConfig): void;
}

/** Shared in-memory clipboard so users can Copy/Cut/Paste columns within or across Multi-Column blocks */
let columnClipboard: { content: string; ratio: number } | null = null;

const GRIDLINE_FENCE_RE =
	/(^|\r?\n)([ \t]*)(`{3,}|~{3,})[ \t]*gridline\b[^\r\n]*\r?\n[\s\S]*?(?:\r?\n[ \t]*\3[ \t]*(?=\r?\n|$)|$)/gi;

/**
 * Strips any nested ```gridline fenced blocks from column Markdown so Gridline
 * widgets can never be placed inside a Multi-Column layout.
 */
export function sanitizeColumnMarkdown(raw: string): {
	markdown: string;
	blockedGridline: boolean;
} {
	let blocked = false;
	const cleaned = raw.replace(GRIDLINE_FENCE_RE, (_match, prefix: string) => {
		blocked = true;
		return `${prefix}> [!warning] Gridline widgets cannot be nested inside Multi-Column layouts.`;
	});
	return { markdown: cleaned, blockedGridline: blocked };
}

function normalizeRatios(cols: ColumnPaneItem[]): ColumnPaneItem[] {
	if (cols.length === 0) return [];
	const total = cols.reduce((acc, c) => acc + (c.ratio > 0 ? c.ratio : 1), 0);
	if (total <= 0) {
		const eq = Number((100 / cols.length).toFixed(2));
		return cols.map((c) => ({ ...c, ratio: eq }));
	}
	return cols.map((c) => ({
		...c,
		ratio: Number((((c.ratio > 0 ? c.ratio : 1) / total) * 100).toFixed(2)),
	}));
}

interface ColumnMarkdownPreviewProps {
	markdown: string;
	markdownRenderer?: NativeMarkdownRenderer;
}

const ColumnMarkdownPreview: React.FC<ColumnMarkdownPreviewProps> = ({
	markdown,
	markdownRenderer,
}) => {
	const hostRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const el = hostRef.current;
		if (!el) return;
		el.innerHTML = '';

		if (!markdown.trim()) return;

		const { markdown: safeMd } = sanitizeColumnMarkdown(markdown);
		if (markdownRenderer) {
			const cleanup = markdownRenderer(safeMd, el);
			return () => {
				cleanup();
				el.innerHTML = '';
			};
		}

		// Fallback for standalone web preview outside Obsidian
		const pre = document.createElement('div');
		pre.style.whiteSpace = 'pre-wrap';
		pre.textContent = safeMd;
		el.appendChild(pre);
		return () => {
			el.innerHTML = '';
		};
	}, [markdown, markdownRenderer]);

	if (!markdown.trim()) {
		return (
			<div className="gl-columns-placeholder">
				點擊選取欄位，再次點擊開始編輯 Obsidian 內容…
			</div>
		);
	}

	return <div ref={hostRef} className="gl-columns-markdown markdown-rendered" />;
};

export const ColumnsView: React.FC<ColumnsViewProps> = ({
	view,
	markdownRenderer,
	onUpdateView,
}) => {
	const rootRef = useRef<HTMLDivElement>(null);
	const trackRef = useRef<HTMLDivElement>(null);
	const textareaRef = useRef<HTMLTextAreaElement>(null);

	const columns = useMemo<ColumnPaneItem[]>(() => {
		if (Array.isArray(view.columns) && view.columns.length > 0) {
			return view.columns;
		}
		return [
			{ id: 'col-1', ratio: 50, content: '' },
			{ id: 'col-2', ratio: 50, content: '' },
		];
	}, [view.columns]);

	const [selectedColId, setSelectedColId] = useState<string | null>(null);
	const [editingColId, setEditingColId] = useState<string | null>(null);
	const [draftContent, setDraftContent] = useState('');
	const [dragRatios, setDragRatios] = useState<number[] | null>(null);
	const [statusHint, setStatusHint] = useState<string | null>(null);

	const showHint = useCallback((msg: string) => {
		setStatusHint(msg);
		window.setTimeout(() => {
			setStatusHint((prev) => (prev === msg ? null : prev));
		}, 2200);
	}, []);

	// Auto-resize textarea height to fit content cleanly
	useEffect(() => {
		const ta = textareaRef.current;
		if (!ta || !editingColId) return;
		ta.style.height = 'auto';
		ta.style.height = `${Math.max(96, ta.scrollHeight)}px`;
	}, [draftContent, editingColId]);

	const commitEdit = useCallback(
		(colId: string, nextRaw: string) => {
			const { markdown: safeMd, blockedGridline } = sanitizeColumnMarkdown(nextRaw);
			if (blockedGridline) {
				showHint('欄位內不可放置 Gridline 元件，已自動阻擋');
			}
			onUpdateView((v) => ({
				...v,
				columns: (v.columns ?? columns).map((c) =>
					c.id === colId ? { ...c, content: safeMd } : c,
				),
			}));
			setEditingColId(null);
		},
		[columns, onUpdateView, showHint],
	);

	// Deselect / commit when clicking completely outside this Columns widget
	useEffect(() => {
		const onDocPointerDown = (e: PointerEvent) => {
			if (!rootRef.current) return;
			if (!rootRef.current.contains(e.target as Node)) {
				if (editingColId) {
					commitEdit(editingColId, draftContent);
				}
				setSelectedColId(null);
			}
		};
		document.addEventListener('pointerdown', onDocPointerDown);
		return () => document.removeEventListener('pointerdown', onDocPointerDown);
	}, [editingColId, draftContent, commitEdit]);

	const addColumn = useCallback(
		(insertAfterId?: string, initialContent = '') => {
			const { markdown: safeMd, blockedGridline } = sanitizeColumnMarkdown(initialContent);
			if (blockedGridline) {
				showHint('欄位內不可放置 Gridline 元件，已自動阻擋');
			}
			const newId = `col-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
			onUpdateView((v) => {
				const base = v.columns && v.columns.length > 0 ? v.columns : columns;
				const newWeight = 100 / (base.length + 1);
				const scale = (100 - newWeight) / 100;
				const normalizedBase = normalizeRatios(base).map((c) => ({
					...c,
					ratio: Number((c.ratio * scale).toFixed(2)),
				}));
				const newCol: ColumnPaneItem = {
					id: newId,
					ratio: Number(newWeight.toFixed(2)),
					content: safeMd,
				};
				if (insertAfterId) {
					const idx = normalizedBase.findIndex((c) => c.id === insertAfterId);
					if (idx >= 0) {
						const next = [...normalizedBase];
						next.splice(idx + 1, 0, newCol);
						return { ...v, columns: normalizeRatios(next) };
					}
				}
				return { ...v, columns: normalizeRatios([...normalizedBase, newCol]) };
			});
			setSelectedColId(newId);
			setEditingColId(null);
			window.setTimeout(() => rootRef.current?.focus(), 0);
		},
		[columns, onUpdateView, showHint],
	);

	const deleteColumn = useCallback(
		(colId: string) => {
			if (columns.length <= 1) {
				onUpdateView((v) => ({
					...v,
					columns: (v.columns ?? columns).map((c) =>
						c.id === colId ? { ...c, content: '' } : c,
					),
				}));
				showHint('已清空最後一欄內容');
				return;
			}
			const idx = columns.findIndex((c) => c.id === colId);
			const remaining = normalizeRatios(columns.filter((c) => c.id !== colId));
			onUpdateView((v) => ({
				...v,
				columns: remaining,
			}));
			const nextSel = remaining[Math.min(idx, remaining.length - 1)]?.id ?? null;
			setSelectedColId(nextSel);
			setEditingColId(null);
		},
		[columns, onUpdateView, showHint],
	);

	const startResize = (dividerIndex: number, e: React.PointerEvent<HTMLDivElement>) => {
		e.preventDefault();
		e.stopPropagation();
		const trackEl = trackRef.current;
		if (!trackEl) return;

		const trackWidth = trackEl.getBoundingClientRect().width;
		if (trackWidth <= 0) return;

		const startX = e.clientX;
		const startRatios = normalizeRatios(columns).map((c) => c.ratio);
		const totalRatio = startRatios.reduce((a, b) => a + b, 0);
		const pairSum = startRatios[dividerIndex] + startRatios[dividerIndex + 1];
		const minRatio = Math.min(12, pairSum * 0.35);

		let latestRatios = [...startRatios];
		setDragRatios(latestRatios);

		const onMove = (ev: PointerEvent) => {
			const dx = ev.clientX - startX;
			const deltaRatio = (dx / trackWidth) * totalRatio;
			const nextLeft = Math.max(
				minRatio,
				Math.min(pairSum - minRatio, startRatios[dividerIndex] + deltaRatio),
			);
			const nextRight = pairSum - nextLeft;
			latestRatios = [...startRatios];
			latestRatios[dividerIndex] = Number(nextLeft.toFixed(2));
			latestRatios[dividerIndex + 1] = Number(nextRight.toFixed(2));
			setDragRatios(latestRatios);
		};

		const onUp = () => {
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			setDragRatios(null);
			onUpdateView((v) => ({
				...v,
				columns: (v.columns ?? columns).map((c, idx) => ({
					...c,
					ratio: latestRatios[idx] ?? c.ratio,
				})),
			}));
		};

		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
	};

	const equalizeColumns = () => {
		const eq = Number((100 / columns.length).toFixed(2));
		onUpdateView((v) => ({
			...v,
			columns: (v.columns ?? columns).map((c) => ({ ...c, ratio: eq })),
		}));
		showHint('已重設為等寬比例');
	};

	const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
		if (editingColId || !selectedColId) return;

		const idx = columns.findIndex((c) => c.id === selectedColId);
		const col = idx >= 0 ? columns[idx] : null;
		if (!col) return;

		const isMod = e.ctrlKey || e.metaKey;

		if (isMod && e.key.toLowerCase() === 'c') {
			e.preventDefault();
			e.stopPropagation();
			columnClipboard = { content: col.content, ratio: col.ratio };
			if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
				void navigator.clipboard.writeText(col.content).catch(() => undefined);
			}
			showHint('已複製欄位');
			return;
		}

		if (isMod && e.key.toLowerCase() === 'x') {
			e.preventDefault();
			e.stopPropagation();
			columnClipboard = { content: col.content, ratio: col.ratio };
			if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
				void navigator.clipboard.writeText(col.content).catch(() => undefined);
			}
			deleteColumn(col.id);
			showHint('已剪下欄位');
			return;
		}

		if (isMod && e.key.toLowerCase() === 'v') {
			e.preventDefault();
			e.stopPropagation();
			if (columnClipboard) {
				addColumn(col.id, columnClipboard.content);
				showHint('已貼上欄位');
				return;
			}
			if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
				void navigator.clipboard
					.readText()
					.then((text) => {
						addColumn(col.id, text ?? '');
						showHint('已貼上欄位');
					})
					.catch(() => undefined);
			}
			return;
		}

		if (e.key === 'Delete' || e.key === 'Backspace') {
			e.preventDefault();
			e.stopPropagation();
			deleteColumn(col.id);
			showHint('已刪除欄位');
			return;
		}

		if (e.key === 'Enter') {
			e.preventDefault();
			e.stopPropagation();
			setDraftContent(col.content);
			setEditingColId(col.id);
			return;
		}

		if (e.key === 'ArrowLeft' && idx > 0) {
			e.preventDefault();
			setSelectedColId(columns[idx - 1].id);
			return;
		}

		if (e.key === 'ArrowRight' && idx < columns.length - 1) {
			e.preventDefault();
			setSelectedColId(columns[idx + 1].id);
			return;
		}

		if (e.key === 'Escape') {
			e.preventDefault();
			setSelectedColId(null);
		}
	};

	const activeRatios = dragRatios ?? columns.map((c) => c.ratio);

	return (
		<div
			ref={rootRef}
			tabIndex={0}
			onKeyDown={handleContainerKeyDown}
			className="gl-columns-wrapper relative flex flex-col outline-none"
		>
			{(selectedColId || statusHint) && (
				<div
					className="flex items-center justify-between gap-2 px-2.5 py-1 text-[11px]"
					style={{
						borderBottom: '1px solid var(--gl-border)',
						color: 'var(--gl-text-muted)',
					}}
				>
					<span>
						{editingColId
							? '編輯模式 · 按 Esc 或點擊外部完成（支援 Obsidian 原生 Markdown）'
							: '已選取欄位 · 再次點擊 / Enter 編輯 · Ctrl+C 複製 · Ctrl+X 剪下 · Ctrl+V 貼上 · Del 刪除'}
					</span>
					{statusHint && (
						<span className="font-medium" style={{ color: 'var(--gl-accent)' }}>
							{statusHint}
						</span>
					)}
				</div>
			)}

			<div className="flex w-full items-stretch p-2">
				{/* Resizable columns track */}
				<div ref={trackRef} className="flex min-w-0 flex-1 items-stretch">
					{columns.map((col, idx) => {
						const isSelected = selectedColId === col.id;
						const isEditing = editingColId === col.id;
						const ratio = activeRatios[idx] ?? col.ratio;

						return (
							<React.Fragment key={col.id}>
								<div
									data-selected={isSelected ? 'true' : undefined}
									data-editing={isEditing ? 'true' : undefined}
									onClick={(e) => {
										e.stopPropagation();
										if (isEditing) return;

										// Let native links / checkboxes inside rendered Markdown work normally
										const target = e.target as HTMLElement | null;
										if (
											target?.closest('a') ||
											target?.closest('input[type="checkbox"]')
										) {
											return;
										}

										if (editingColId && editingColId !== col.id) {
											commitEdit(editingColId, draftContent);
										}

										if (isSelected) {
											// Second click on already-selected column enters edit mode
											setDraftContent(col.content);
											setEditingColId(col.id);
										} else {
											// First click selects the column for keyboard shortcuts
											setSelectedColId(col.id);
											rootRef.current?.focus();
										}
									}}
									className="gl-columns-pane"
									style={{
										flex: `${ratio} 1 0%`,
									}}
								>
									{isEditing ? (
										<textarea
											ref={textareaRef}
											value={draftContent}
											onChange={(e) => setDraftContent(e.target.value)}
											onBlur={() => commitEdit(col.id, draftContent)}
											onKeyDown={(e) => {
												e.stopPropagation();
												if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
													e.preventDefault();
													commitEdit(col.id, draftContent);
													window.setTimeout(() => rootRef.current?.focus(), 0);
												} else if (e.key === 'Tab') {
													e.preventDefault();
													const ta = e.currentTarget;
													const start = ta.selectionStart;
													const end = ta.selectionEnd;
													const next =
														draftContent.slice(0, start) + '  ' + draftContent.slice(end);
													setDraftContent(next);
													window.setTimeout(() => {
														ta.selectionStart = ta.selectionEnd = start + 2;
													}, 0);
												}
											}}
											placeholder="輸入 Obsidian 原生 Markdown（標題、清單、Callout、[[連結]]、圖片、公式…；不可嵌入 Gridline 元件）"
											className="gl-columns-editor"
											autoFocus
										/>
									) : (
										<ColumnMarkdownPreview
											markdown={col.content}
											markdownRenderer={markdownRenderer}
										/>
									)}
								</div>

								{/* Draggable divider between adjacent columns */}
								{idx < columns.length - 1 && (
									<div
										role="separator"
										aria-orientation="vertical"
										title="拖動調整欄位比例（雙擊重設等寬）"
										onPointerDown={(e) => startResize(idx, e)}
										onDoubleClick={(e) => {
											e.stopPropagation();
											equalizeColumns();
										}}
										className="gl-col-resizer"
									>
										<div className="gl-col-resizer-line" />
									</div>
								)}
							</React.Fragment>
						);
					})}
				</div>

				{/* Rightmost "+" button to append a new column */}
				<div
					role="button"
					tabIndex={0}
					title="新增一欄"
					onClick={(e) => {
						e.stopPropagation();
						if (editingColId) {
							commitEdit(editingColId, draftContent);
						}
						addColumn();
					}}
					onKeyDown={(e) => {
						if (e.key === 'Enter' || e.key === ' ') {
							e.preventDefault();
							addColumn();
						}
					}}
					className="gl-col-add-btn"
				>
					<Plus className="h-3.5 w-3.5" />
				</div>
			</div>
		</div>
	);
};
