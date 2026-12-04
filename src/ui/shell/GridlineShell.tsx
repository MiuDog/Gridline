import React, { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { Undo2, X } from 'lucide-react';
import {
	buildMergedSchema,
	createSchemaMap,
	executeQueryPipeline,
	type BoardViewConfig,
	type CalendarViewConfig,
	type ColumnsViewConfig,
	type DataSourceAdapter,
	type ExternalCalendarEvent,
	type ExternalCalendarSource,
	type HobbyListViewConfig,
	type MatrixViewConfig,
	type NotePreviewBridge,
	type SelectOption,
	type SubscribedCalendarMeta,
	type TableViewConfig,
	type TimelineViewConfig,
	type TodayViewConfig,
	type ToolbarMode,
} from '@core/index';
import type { ExternalCalendarFetcher } from '@adapters/ExternalCalendarService';
import type { WorkspaceStoreApi } from '@ui/store/createWorkspaceStore';
import { ViewControlBar } from './ViewControlBar';
import { TableView } from '@ui/views/table/TableView';
import { MatrixView } from '@ui/views/matrix/MatrixView';
import { CalendarView } from '@ui/views/calendar/CalendarView';
import { TodayTodoView } from '@ui/views/today/TodayTodoView';
import { TimelineView } from '@ui/views/timeline/TimelineView';
import { BoardView } from '@ui/views/board/BoardView';
import { HobbyListView } from '@ui/views/hobby/HobbyListView';
import { ColumnsView, type NativeMarkdownRenderer } from '@ui/views/columns/ColumnsView';
import { SidePeekDrawer } from '@ui/sidepeek/SidePeekDrawer';
import { getGridlinePortalContainer } from '@ui/components/portal';

export interface GridlineShellProps {
	store: WorkspaceStoreApi;
	adapter: DataSourceAdapter;
	previewBridge?: NotePreviewBridge;
	calendarFetcher?: ExternalCalendarFetcher;
	globalExternalCalendars?: ExternalCalendarSource[];
	resolveSubscribedCalendars?: (calendarIds: string[]) => Promise<SubscribedCalendarMeta[]>;
	markdownRenderer?: NativeMarkdownRenderer;
	onSyncExternalDeadlines?: (
		source: ExternalCalendarSource,
		events: ExternalCalendarEvent[],
	) => void;
	todayDeadlineRangeDays?: number;
	toolbarMode?: ToolbarMode;
	autoHeight?: boolean;
	maxHeight?: number;
	themeClass?: 'gl-theme-light' | 'gl-theme-dark';
}

export const GridlineShell: React.FC<GridlineShellProps> = ({
	store,
	adapter,
	previewBridge,
	calendarFetcher,
	globalExternalCalendars = [],
	resolveSubscribedCalendars,
	markdownRenderer,
	onSyncExternalDeadlines,
	todayDeadlineRangeDays = 7,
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
				if (e.shiftKey) void store.getState().redo();
				else void store.getState().undo();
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
					? { ...s, options: [...(s.options ?? []), option] }
					: s,
			),
		);
	};

	const state = store.getState();
	const referenceableNodes = useMemo(
		() => state.getReferenceableRecords(),
		[state, rawRecords],
	);

	return (
		<div
			ref={shellRef}
			className={`gl-root gl-inline-block relative flex w-full flex-col overflow-hidden ${
				autoHeight ? '' : 'h-full'
			} ${themeClass ?? ''}`}
		>
			{toolbarMode !== 'hidden' && activeView.type !== 'columns' && (
				<ViewControlBar
					views={config.views}
					activeView={activeView}
					schemas={mergedSchema}
					referenceableNodes={referenceableNodes}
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
					onCreateRecord={(title) =>
						void state.createNewRecord({ title, openPeek: false })
					}
					onReferenceExisting={
						adapter.referenceNodeInWidget
							? (nodeId) => void state.referenceExistingRecord(nodeId)
							: undefined
					}
					onUndo={() => void state.undo()}
					onRedo={() => void state.redo()}
				/>
			)}

			{activeView.type === 'table' ? (
				<TableView
					records={queryResult.records}
					allRecords={effectiveRecords}
					schemas={mergedSchema}
					view={activeView as TableViewConfig}
					selectedIds={selectedIds}
					autoHeight={autoHeight}
					maxHeight={maxHeight}
					previewBridge={previewBridge}
					onToggleSelect={state.toggleSelectRecord}
					onSetSelectedIds={state.setSelectedIds}
					onOpenSidePeek={state.openSidePeek}
					onRenameRecord={(id, title) => void state.renameRecord(id, title)}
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
					onAddColumn={state.addCustomProperty}
					onUpdateSchema={state.updateSchema}
					onDeleteColumn={state.deleteCustomProperty}
				/>
			) : activeView.type === 'today' ? (
				<TodayTodoView
					widgetId={config.id}
					records={queryResult.records}
					referenceableNodes={referenceableNodes}
					schemas={mergedSchema}
					view={activeView as TodayViewConfig}
					deadlineRangeDays={todayDeadlineRangeDays}
					calendarFetcher={calendarFetcher}
					globalExternalCalendars={globalExternalCalendars}
					resolveSubscribedCalendars={resolveSubscribedCalendars}
					previewBridge={previewBridge}
					onOpenSidePeek={state.openSidePeek}
					onPatchRecord={(id, patch, label) => void state.applyRecordPatch(id, patch, label)}
					onDeleteRecords={(ids) => void state.deleteRecords(ids)}
					onCreateRecord={(props, title) =>
						void state.createNewRecord({ properties: props, title, openPeek: false })
					}
					onReferenceExisting={
						adapter.referenceNodeInWidget
							? (nodeId, props) => void state.referenceExistingRecord(nodeId, props)
							: undefined
					}
					onUpdateView={(updater) =>
						state.updateViewConfig(activeView.id, (v) =>
							v.type === 'today' ? updater(v) : v,
						)
					}
				/>
			) : activeView.type === 'timeline' ? (
				<TimelineView
					records={queryResult.records}
					schemas={mergedSchema}
					view={activeView as TimelineViewConfig}
					previewBridge={previewBridge}
					onOpenSidePeek={state.openSidePeek}
					onPatchRecord={(id, patch, label) => void state.applyRecordPatch(id, patch, label)}
					onDeleteRecords={(ids) => void state.deleteRecords(ids)}
					onCreateRecord={(props, title) =>
						void state.createNewRecord({ properties: props, title, openPeek: false })
					}
					onUpdateView={(updater) =>
						state.updateViewConfig(activeView.id, (v) =>
							v.type === 'timeline' ? updater(v) : v,
						)
					}
				/>
			) : activeView.type === 'board' ? (
				<BoardView
					records={queryResult.records}
					referenceableNodes={referenceableNodes}
					schemas={mergedSchema}
					view={activeView as BoardViewConfig}
					previewBridge={previewBridge}
					onOpenSidePeek={state.openSidePeek}
					onPatchRecord={(id, patch, label) => void state.applyRecordPatch(id, patch, label)}
					onDeleteRecords={(ids) => void state.deleteRecords(ids)}
					onCreateRecord={(props, title) =>
						void state.createNewRecord({ properties: props, title, openPeek: false })
					}
					onReferenceExisting={
						adapter.referenceNodeInWidget
							? (nodeId, props) => void state.referenceExistingRecord(nodeId, props)
							: undefined
					}
					onUpdateSchema={state.updateSchema}
				/>
			) : activeView.type === 'columns' ? (
				<ColumnsView
					view={activeView as ColumnsViewConfig}
					markdownRenderer={markdownRenderer}
					onUpdateView={(updater) =>
						state.updateViewConfig(activeView.id, (v) =>
							v.type === 'columns' ? updater(v) : v,
						)
					}
				/>
			) : activeView.type === 'hobbylist' ? (
				<HobbyListView
					records={queryResult.records}
					view={activeView as HobbyListViewConfig}
					previewBridge={previewBridge}
					onOpenSidePeek={state.openSidePeek}
					onPatchRecord={(id, patch, label) => void state.applyRecordPatch(id, patch, label)}
					onDeleteRecords={(ids) => void state.deleteRecords(ids)}
					onCreateRecord={(props, title) =>
						void state.createNewRecord({ properties: props, title, openPeek: false })
					}
				/>
			) : activeView.type === 'calendar' ? (
				<CalendarView
					widgetId={config.id}
					records={queryResult.records}
					referenceableNodes={referenceableNodes}
					schemas={mergedSchema}
					view={activeView as CalendarViewConfig}
					previewBridge={previewBridge}
					calendarFetcher={calendarFetcher}
					globalExternalCalendars={globalExternalCalendars}
					onSyncExternalDeadlines={onSyncExternalDeadlines}
					onOpenSidePeek={state.openSidePeek}
					onPatchRecord={(id, patch, label) => void state.applyRecordPatch(id, patch, label)}
					onDeleteRecords={(ids) => void state.deleteRecords(ids)}
					onCreateRecord={(props, title) =>
						void state.createNewRecord({ properties: props, title, openPeek: false })
					}
					onReferenceExisting={
						adapter.referenceNodeInWidget
							? (nodeId, props) => void state.referenceExistingRecord(nodeId, props)
							: undefined
					}
					onUpdateView={(updater) =>
						state.updateViewConfig(activeView.id, (v) =>
							v.type === 'calendar' ? updater(v) : v,
						)
					}
				/>
			) : (
				<MatrixView
					records={queryResult.records}
					schemas={mergedSchema}
					view={activeView as MatrixViewConfig}
					previewBridge={previewBridge}
					onOpenSidePeek={state.openSidePeek}
					onPatchRecord={(id, patch, label) => void state.applyRecordPatch(id, patch, label)}
					onDeleteRecords={(ids) => void state.deleteRecords(ids)}
					onCreateRecord={(props) => void state.createNewRecord({ properties: props })}
					onUpdateView={(updater) =>
						state.updateViewConfig(activeView.id, (v) =>
							v.type === 'matrix' ? updater(v) : v,
						)
					}
				/>
			)}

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

			{toast &&
				portalContainer &&
				createPortal(
					<div
						className="gl-popover fixed bottom-4 right-4 z-50 flex items-center gap-2 px-3 py-2 text-xs"
						style={
							toast.kind === 'error'
								? { borderColor: 'var(--gl-tag-red-fg)', color: 'var(--gl-tag-red-fg)' }
								: undefined
						}
					>
						<span>{toast.text}</span>
						{toast.canUndo && (
							<div
								role="button"
								tabIndex={0}
								onClick={() => void state.undo()}
								className="gl-flat"
								data-active="true"
							>
								<Undo2 className="h-3 w-3" />
								Undo
							</div>
						)}
						<div role="button" tabIndex={0} onClick={state.dismissToast} className="gl-flat-icon">
							<X className="h-3 w-3" />
						</div>
					</div>,
					portalContainer,
				)}
		</div>
	);
};
