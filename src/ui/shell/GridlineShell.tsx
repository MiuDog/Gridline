import React, { useEffect, useMemo, useRef } from 'react';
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
} from '@core/index';
import type { WorkspaceStoreApi } from '@ui/store/createWorkspaceStore';
import { ViewControlBar } from './ViewControlBar';
import { TableView } from '@ui/views/table/TableView';
import { MatrixView } from '@ui/views/matrix/MatrixView';
import { SidePeekDrawer } from '@ui/sidepeek/SidePeekDrawer';

export interface GridlineShellProps {
	store: WorkspaceStoreApi;
	adapter: DataSourceAdapter;
	previewBridge?: NotePreviewBridge;
	showToolbar?: boolean;
	embedded?: boolean;
	themeClass?: 'gl-theme-light' | 'gl-theme-dark';
	headerExtra?: React.ReactNode;
}

export const GridlineShell: React.FC<GridlineShellProps> = ({
	store,
	adapter,
	previewBridge,
	showToolbar = true,
	embedded = false,
	themeClass,
	headerExtra,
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

	const searchInputRef = useRef<HTMLInputElement>(null);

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

	// Global keyboard shortcuts inside Gridline workspace
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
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

			if (e.key === '/' && !isInput && !e.metaKey && !e.ctrlKey) {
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
			className={`gl-root relative flex h-full w-full flex-col overflow-hidden ${themeClass ?? ''} ${
				embedded ? 'rounded-lg border' : ''
			}`}
			style={embedded ? { borderColor: 'var(--gl-border)' } : undefined}
		>
			{/* Top Workspace Title Header (full-page workbench only) */}
			{!embedded && (
				<div
					className="flex items-center justify-between gap-3 border-b px-4 py-2.5"
					style={{ borderColor: 'var(--gl-border)', backgroundColor: 'var(--gl-bg)' }}
				>
					<div className="flex items-center gap-2.5">
						<div
							className="flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold text-white"
							style={{ backgroundColor: 'var(--gl-accent)' }}
						>
							G
						</div>
						<h1 className="m-0 text-[15px] font-semibold tracking-tight">{config.title}</h1>
						<span
							className="rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider"
							style={{
								backgroundColor: 'var(--gl-surface)',
								color: 'var(--gl-text-muted)',
							}}
						>
							Markdown SSOT
						</span>
					</div>
					{headerExtra}
				</div>
			)}

			{/* Unified View Control Bar */}
			{showToolbar && (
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
					compact={embedded}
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

			{/* Active View Surface */}
			{activeView.type === 'table' ? (
				<TableView
					records={queryResult.records}
					allRecords={effectiveRecords}
					schemas={mergedSchema}
					view={activeView as TableViewConfig}
					selectedIds={selectedIds}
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

			{/* Side Peek Drawer */}
			{sidePeekRecord && (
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
				/>
			)}

			{/* Toast Feedback with Instant Undo */}
			{toast && (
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
				</div>
			)}
		</div>
	);
};
