import React, { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { Undo2, X } from 'lucide-react';
import {
	buildMergedSchema,
	createSchemaMap,
	executeQueryPipeline,
	type DataSourceAdapter,
	type MatrixViewConfig,
	type NotePreviewBridge,
	type SelectOption,
	type TableViewConfig,
	type ToolbarMode,
} from '@core/index';
import type { WorkspaceStoreApi } from '@ui/store/createWorkspaceStore';
import { ViewControlBar } from './ViewControlBar';
import { TableView } from '@ui/views/table/TableView';
import { MatrixView } from '@ui/views/matrix/MatrixView';
import { SidePeekDrawer } from '@ui/sidepeek/SidePeekDrawer';
import { getGridlinePortalContainer } from '@ui/components/portal';

export interface GridlineShellProps {
	store: WorkspaceStoreApi;
	adapter: DataSourceAdapter;
	previewBridge?: NotePreviewBridge;
	toolbarMode?: ToolbarMode;
	autoHeight?: boolean;
	maxHeight?: number;
	themeClass?: 'gl-theme-light' | 'gl-theme-dark';
}

export const GridlineShell: React.FC<GridlineShellProps> = ({
	store,
	adapter,
	previewBridge,
	toolbarMode = 'minimal',
	autoHeight = true,
	maxHeight,
	themeClass,
}) => {
	const config = useStore(store, (s) => s.config);
	const rawRecords = useStore(store, (s) => s.rawRecords);
	const optimisticOverlay = useStore(store, (s) => s.optimisticOverlay);
	const activeViewId = useStore(store, (s) => s.activeViewId);
	const searchQuery = useStore(store, (s) => s.searchQuery);
	const sidePeekRecordId = useStore(store, (s) => s.sidePeekRecordId);
	const selectedIds = useStore(store, (s) => s.selectedIds);
	const toast = useStore(store, (s) => s.toast);
	const canUndo = useStore(store, (s) => s.canUndo);
	const canRedo = useStore(store, (s) => s.canRedo);
	const undoLabel = useStore(store, (s) => s.undoLabel);
	const redoLabel = useStore(store, (s) => s.redoLabel);

	const shellRef = useRef<HTMLDivElement>(null);
	const searchInputRef = useRef<HTMLInputElement>(null);
	const portalContainer = typeof document !== 'undefined' ? getGridlinePortalContainer() : null;

	const effectiveRecords = useMemo(
		() => store.getState().getEffectiveRecords(),
		[store, rawRecords, optimisticOverlay],
	);

	const mergedSchema = useMemo(
		() => buildMergedSchema(config.schema, effectiveRecords),
		[config.schema, effectiveRecords],
	);
	const schemaMap = useMemo(() => createSchemaMap(mergedSchema), [mergedSchema]);

	const activeView = useMemo(
		() => config.views.find((v) => v.id === activeViewId) ?? config.views[0],
		[config.views, activeViewId],
	);

	const queryResult = useMemo(
		() =>
			executeQueryPipeline(
				effectiveRecords,
				config.source,
				activeView,
				mergedSchema,
				schemaMap,
				searchQuery,
			),
		[effectiveRecords, config.source, activeView, mergedSchema, schemaMap, searchQuery],
	);

	const sidePeekIndex = useMemo(
		() =>
			sidePeekRecordId
				? queryResult.records.findIndex((r) => r.id === sidePeekRecordId)
				: -1,
		[sidePeekRecordId, queryResult.records],
	);

	const sidePeekRecord = useMemo(
		() =>
			sidePeekRecordId
				? effectiveRecords.find((r) => r.id === sidePeekRecordId) ?? null
				: null,
		[sidePeekRecordId, effectiveRecords],
	);

	// Scoped keyboard shortcuts: only fire on the focused inline block or open Side Peek
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			const activeEl = document.activeElement;
			const isInsideThisBlock = Boolean(
				shellRef.current && activeEl && shellRef.current.contains(activeEl),
			);
			if (!isInsideThisBlock && !sidePeekRecordId) return;

			const target = e.target as HTMLElement | null;
			const isInput =
				target &&
				(target.tagName === 'INPUT' ||
					target.tagName === 'TEXTAREA' ||
					target.tagName === 'SELECT' ||
					target.isContentEditable);

			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !isInput) {
				e.preventDefault();
				if (e.shiftKey) {
					void store.getState().redo();
				} else {
					void store.getState().undo();
				}
				return;
			}

			if (e.key === '/' && isInsideThisBlock && !isInput && !e.metaKey && !e.ctrlKey) {
				e.preventDefault();
				searchInputRef.current?.focus();
				return;
			}

			if (e.key === 'Escape' && sidePeekRecordId && !isInput) {
				e.preventDefault();
				store.getState().openSidePeek(null);
				return;
			}

			if (e.altKey && sidePeekRecordId) {
				if (e.key === 'ArrowUp' && sidePeekIndex > 0) {
					e.preventDefault();
					store.getState().openSidePeek(queryResult.records[sidePeekIndex - 1].id);
				} else if (
					e.key === 'ArrowDown' &&
					sidePeekIndex >= 0 &&
					sidePeekIndex < queryResult.records.length - 1
				) {
					e.preventDefault();
					store.getState().openSidePeek(queryResult.records[sidePeekIndex + 1].id);
				}
			}
		};

		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [store, sidePeekRecordId, sidePeekIndex, queryResult.records]);

	const handleAddSelectOption = (schemaId: string, option: SelectOption) => {
		store.getState().updateSchema((prev) =>
			prev.map((s) =>
				s.id === schemaId
					? {
							...s,
							options: [...(s.options ?? []), option],
						}
					: s,
			),
		);
	};

	const state = store.getState();

	return (
		<div
			ref={shellRef}
			className={`gl-root gl-inline-block relative flex w-full flex-col overflow-hidden rounded-lg border ${
				autoHeight ? '' : 'h-full'
			} ${themeClass ?? ''}`}
			style={{ borderColor: 'var(--gl-border)' }}
		>
			{/* Quiet document-native inline toolbar */}
			{toolbarMode !== 'hidden' && (
				<ViewControlBar
					views={config.views}
					activeView={activeView}
					schemas={mergedSchema}
					searchQuery={searchQuery}
					totalCount={queryResult.totalBeforeFilter}
					filteredCount={queryResult.records.length}
					canUndo={canUndo}
					canRedo={canRedo}
					undoLabel={undoLabel}
					redoLabel={redoLabel}
					compact={toolbarMode === 'minimal'}
					searchInputRef={searchInputRef}
					onSelectView={state.setActiveView}
					onAddView={state.addView}
					onDeleteView={state.deleteView}
					onUpdateView={(updater) => state.updateViewConfig(activeView.id, updater)}
					onSearchChange={state.setSearchQuery}
					onCreateRecord={() => void state.createNewRecord()}
					onUndo={() => void state.undo()}
					onRedo={() => void state.redo()}
				/>
			)}

			{/* Active Inline Widget Surface */}
			{activeView.type === 'table' ? (
				<TableView
					records={queryResult.records}
					allRecords={effectiveRecords}
					schemas={mergedSchema}
					view={activeView as TableViewConfig}
					selectedIds={selectedIds}
					autoHeight={autoHeight}
					maxHeight={maxHeight}
					onToggleSelect={state.toggleSelectRecord}
					onSetSelectedIds={state.setSelectedIds}
					onOpenSidePeek={state.openSidePeek}
					onPatchRecord={(id, patch, label) => void state.applyRecordPatch(id, patch, label)}
					onBatchPatch={(items, label) => void state.applyBatchPatch(items, label)}
					onDeleteRecords={(ids) => void state.deleteRecords(ids)}
					onCreateRecord={(props) => void state.createNewRecord({ properties: props })}
					onUpdateView={(updater) =>
						state.updateViewConfig(activeView.id, (v) =>
							v.type === 'table' ? updater(v) : v,
						)
					}
					onAddSelectOption={handleAddSelectOption}
				/>
			) : (
				<MatrixView
					records={queryResult.records}
					schemas={mergedSchema}
					view={activeView as MatrixViewConfig}
					onOpenSidePeek={state.openSidePeek}
					onPatchRecord={(id, patch, label) => void state.applyRecordPatch(id, patch, label)}
					onCreateRecord={(props) => void state.createNewRecord({ properties: props })}
					onUpdateView={(updater) =>
						state.updateViewConfig(activeView.id, (v) =>
							v.type === 'matrix' ? updater(v) : v,
						)
					}
				/>
			)}

			{/* Portal-rendered Side Peek Drawer (never clipped by Obsidian note containers) */}
			{sidePeekRecord &&
				portalContainer &&
				createPortal(
					<SidePeekDrawer
						record={sidePeekRecord}
						allRecords={effectiveRecords}
						schemas={mergedSchema}
						adapter={adapter}
						previewBridge={previewBridge}
						hasPrev={sidePeekIndex > 0}
						hasNext={sidePeekIndex >= 0 && sidePeekIndex < queryResult.records.length - 1}
						onPrev={() => {
							if (sidePeekIndex > 0) {
								state.openSidePeek(queryResult.records[sidePeekIndex - 1].id);
							}
						}}
						onNext={() => {
							if (sidePeekIndex >= 0 && sidePeekIndex < queryResult.records.length - 1) {
								state.openSidePeek(queryResult.records[sidePeekIndex + 1].id);
							}
						}}
						onClose={() => state.openSidePeek(null)}
						onRename={(id, title) => void state.renameRecord(id, title)}
						onPatchRecord={(id, patch, label) => void state.applyRecordPatch(id, patch, label)}
						onDelete={(id) => void state.deleteRecords([id])}
						onAddSelectOption={handleAddSelectOption}
						onAddCustomProperty={state.addCustomProperty}
					/>,
					portalContainer,
				)}

			{/* Portal-rendered Toast Feedback with Instant Undo */}
			{toast &&
				portalContainer &&
				createPortal(
					<div
						className="gl-popover fixed bottom-4 right-4 z-50 flex items-center gap-2.5 px-3 py-2 text-xs"
						style={
							toast.kind === 'error'
								? { borderColor: 'var(--gl-tag-red-fg)', color: 'var(--gl-tag-red-fg)' }
								: undefined
						}
					>
						<span>{toast.text}</span>
						{toast.canUndo && (
							<button
								type="button"
								onClick={() => void state.undo()}
								className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold hover:bg-[var(--gl-surface-hover)]"
								style={{ color: 'var(--gl-accent)' }}
							>
								<Undo2 className="h-3 w-3" />
								Undo
							</button>
						)}
						<button
							type="button"
							onClick={state.dismissToast}
							className="rounded p-0.5 hover:bg-[var(--gl-surface-hover)]"
						>
							<X className="h-3 w-3" />
						</button>
					</div>,
					portalContainer,
				)}
		</div>
	);
};
