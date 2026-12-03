import { createStore, type StoreApi } from 'zustand/vanilla';
import {
	UndoManager,
	applyOverlayToRecord,
	buildMergedSchema,
	createBatchPatchTransaction,
	createPatchTransaction,
	createSchemaMap,
	extractDefaultsFromFilter,
	mergePatch,
	type DataSourceAdapter,
	type PropertyPatch,
	type PropertySchema,
	type PropertyValue,
	type RecordEvent,
	type RecordItem,
	type Transaction,
	type Unsubscribe,
	type ViewConfig,
	type WorkspaceConfig,
} from '@core/index';

export interface ToastMessage {
	id: number;
	text: string;
	kind: 'info' | 'error';
	canUndo?: boolean;
}

export interface WorkspaceStoreState {
	config: WorkspaceConfig;
	rawRecords: RecordItem[];
	optimisticOverlay: Record<string, PropertyPatch>;
	activeViewId: string;
	searchQuery: string;
	sidePeekRecordId: string | null;
	selectedIds: string[];
	toast: ToastMessage | null;
	canUndo: boolean;
	canRedo: boolean;
	undoLabel?: string;
	redoLabel?: string;

	// Derived helpers
	getEffectiveRecords(): RecordItem[];
	getMergedSchema(): PropertySchema[];
	getActiveView(): ViewConfig;

	// Navigation & UI state
	setActiveView(viewId: string): void;
	setSearchQuery(query: string): void;
	openSidePeek(recordId: string | null): void;
	toggleSelectRecord(recordId: string): void;
	setSelectedIds(ids: string[]): void;
	clearSelection(): void;
	dismissToast(): void;

	// Data mutations (optimistic + undoable)
	applyRecordPatch(recordId: string, patch: PropertyPatch, label?: string): Promise<void>;
	applyBatchPatch(
		items: Array<{ recordId: string; patch: PropertyPatch }>,
		label?: string,
	): Promise<void>;
	createNewRecord(options?: {
		title?: string;
		properties?: Record<string, PropertyValue>;
		openPeek?: boolean;
	}): Promise<RecordItem | null>;
	referenceExistingRecord(
		nodeId: string,
		extraProps?: Record<string, PropertyValue>,
	): Promise<void>;
	getReferenceableRecords(): RecordItem[];
	renameRecord(recordId: string, newTitle: string): Promise<void>;
	deleteRecords(recordIds: string[]): Promise<void>;
	undo(): Promise<void>;
	redo(): Promise<void>;

	// Config mutations
	updateViewConfig(viewId: string, updater: (view: ViewConfig) => ViewConfig): void;
	addView(view: ViewConfig): void;
	deleteView(viewId: string): void;
	updateSchema(updater: (schema: PropertySchema[]) => PropertySchema[]): void;
	addCustomProperty(schema: PropertySchema): void;
	deleteCustomProperty(propertyId: string): void;
	syncExternalConfig(nextConfig: WorkspaceConfig): void;
	reloadSnapshot(): void;
	dispose(): void;
}

export type WorkspaceStoreApi = StoreApi<WorkspaceStoreState>;

let toastSeq = 0;

export function createWorkspaceStore(options: {
	adapter: DataSourceAdapter;
	initialConfig: WorkspaceConfig;
	initialViewId?: string;
	onConfigChange?: (nextConfig: WorkspaceConfig) => void;
	onInspectRecord?: (recordId: string, schemas: PropertySchema[]) => void;
}): WorkspaceStoreApi {
	const { adapter, initialConfig, onConfigChange, onInspectRecord } = options;
	const usesSharedUndo = typeof adapter.undo === 'function' && typeof adapter.redo === 'function';
	const undoManager = new UndoManager(50);
	let unsubscribe: Unsubscribe | null = null;
	let unsubscribeUndo: Unsubscribe | null = null;
	let toastTimer: ReturnType<typeof setTimeout> | null = null;
	let configSaveTimer: ReturnType<typeof setTimeout> | null = null;
	let pendingConfig: WorkspaceConfig | null = null;

	const resolvedDefaultView =
		options.initialViewId && initialConfig.views.some((v) => v.id === options.initialViewId)
			? options.initialViewId
			: initialConfig.defaultViewId;

	const flushPendingConfig = () => {
		if (configSaveTimer) {
			clearTimeout(configSaveTimer);
			configSaveTimer = null;
		}
		if (pendingConfig && onConfigChange) {
			const toSave = pendingConfig;
			pendingConfig = null;
			onConfigChange(toSave);
		}
	};

	const scheduleConfigPersist = (nextConfig: WorkspaceConfig) => {
		if (!onConfigChange) return;
		pendingConfig = nextConfig;
		if (configSaveTimer) clearTimeout(configSaveTimer);
		configSaveTimer = setTimeout(() => {
			flushPendingConfig();
		}, 120);
	};

	const store = createStore<WorkspaceStoreState>((set, get) => {
		const showToast = (text: string, kind: 'info' | 'error' = 'info', canUndo = false) => {
			if (toastTimer) clearTimeout(toastTimer);
			const id = ++toastSeq;
			set({ toast: { id, text, kind, canUndo } });
			toastTimer = setTimeout(() => {
				if (get().toast?.id === id) {
					set({ toast: null });
				}
			}, 3600);
		};

		const syncUndoMeta = () => {
			set({
				canUndo: undoManager.canUndo,
				canRedo: undoManager.canRedo,
				undoLabel: undoManager.peekUndoLabel,
				redoLabel: undoManager.peekRedoLabel,
			});
		};

		const applyTransaction = async (
			tx: Transaction,
			direction: 'forward' | 'inverse',
			pushToUndo: boolean,
		) => {
			if (tx.entries.length === 0) return;

			// 1. Apply optimistic overlay immediately
			set((state) => {
				const nextOverlay = { ...state.optimisticOverlay };
				for (const entry of tx.entries) {
					const patch = direction === 'forward' ? entry.forward : entry.inverse;
					nextOverlay[entry.recordId] = mergePatch(nextOverlay[entry.recordId], patch);
				}
				return { optimisticOverlay: nextOverlay };
			});

			if (pushToUndo) {
				undoManager.push(tx);
				syncUndoMeta();
			}

			// 2. Persist through DataSourceAdapter
			try {
				if (tx.entries.length === 1) {
					const only = tx.entries[0];
					await adapter.patchRecord(
						only.recordId,
						direction === 'forward' ? only.forward : only.inverse,
						tx.label,
					);
				} else {
					await adapter.batchPatch(
						tx.entries.map((entry) => ({
							id: entry.recordId,
							patch: direction === 'forward' ? entry.forward : entry.inverse,
						})),
						tx.label,
					);
				}
				// Clear overlay after confirmed write (adapter event will also refresh rawRecords)
				set((state) => {
					const nextOverlay = { ...state.optimisticOverlay };
					for (const entry of tx.entries) {
						delete nextOverlay[entry.recordId];
					}
					return { optimisticOverlay: nextOverlay };
				});
			} catch (err) {
				// Roll back overlay on write failure
				set((state) => {
					const nextOverlay = { ...state.optimisticOverlay };
					for (const entry of tx.entries) {
						delete nextOverlay[entry.recordId];
					}
					return { optimisticOverlay: nextOverlay };
				});
				const msg = err instanceof Error ? err.message : 'Failed to write changes';
				showToast(msg, 'error');
			}
		};

		const handleRecordEvent = (event: RecordEvent) => {
			set((state) => {
				if (event.type === 'snapshot') {
					return { rawRecords: event.records };
				}
				if (event.type === 'upserted') {
					const idx = state.rawRecords.findIndex((r) => r.id === event.record.id);
					const nextRecords =
						idx >= 0
							? state.rawRecords.map((r, i) => (i === idx ? event.record : r))
							: [event.record, ...state.rawRecords];
					const nextOverlay = { ...state.optimisticOverlay };
					delete nextOverlay[event.record.id];
					return { rawRecords: nextRecords, optimisticOverlay: nextOverlay };
				}
				if (event.type === 'deleted') {
					const nextOverlay = { ...state.optimisticOverlay };
					delete nextOverlay[event.id];
					return {
						rawRecords: state.rawRecords.filter((r) => r.id !== event.id),
						optimisticOverlay: nextOverlay,
						sidePeekRecordId: state.sidePeekRecordId === event.id ? null : state.sidePeekRecordId,
						selectedIds: state.selectedIds.filter((id) => id !== event.id),
					};
				}
				if (event.type === 'renamed') {
					undoManager.remapRecordId(event.oldId, event.newId);
					const nextOverlay = { ...state.optimisticOverlay };
					if (nextOverlay[event.oldId]) {
						nextOverlay[event.newId] = nextOverlay[event.oldId];
						delete nextOverlay[event.oldId];
					}
					const replaced = state.rawRecords.some((r) => r.id === event.oldId)
						? state.rawRecords.map((r) => (r.id === event.oldId ? event.record : r))
						: [event.record, ...state.rawRecords];
					return {
						rawRecords: replaced,
						optimisticOverlay: nextOverlay,
						sidePeekRecordId:
							state.sidePeekRecordId === event.oldId ? event.newId : state.sidePeekRecordId,
						selectedIds: state.selectedIds.map((id) => (id === event.oldId ? event.newId : id)),
					};
				}
				return state;
			});
		};

		const scopedSource = {
			...initialConfig.source,
			widgetId: initialConfig.id,
			widgetType: initialConfig.views[0]?.type,
		};
		const initialRecords = adapter.getSnapshot(scopedSource);
		unsubscribe = adapter.subscribe(scopedSource, handleRecordEvent);
		if (adapter.subscribeUndoState) {
			unsubscribeUndo = adapter.subscribeUndoState((undoSnap) => {
				set({
					canUndo: undoSnap.canUndo,
					canRedo: undoSnap.canRedo,
					undoLabel: undoSnap.undoLabel,
					redoLabel: undoSnap.redoLabel,
				});
			});
		}
		const initialUndo = adapter.getUndoState?.();

		return {
			config: initialConfig,
			rawRecords: initialRecords,
			optimisticOverlay: {},
			activeViewId: resolvedDefaultView,
			searchQuery: '',
			sidePeekRecordId: null,
			selectedIds: [],
			toast: null,
			canUndo: initialUndo?.canUndo ?? false,
			canRedo: initialUndo?.canRedo ?? false,
			undoLabel: initialUndo?.undoLabel,
			redoLabel: initialUndo?.redoLabel,

			getEffectiveRecords() {
				const { rawRecords, optimisticOverlay } = get();
				if (Object.keys(optimisticOverlay).length === 0) return rawRecords;
				return rawRecords.map((r) => applyOverlayToRecord(r, optimisticOverlay[r.id]));
			},

			getMergedSchema() {
				const { config } = get();
				return buildMergedSchema(config.schema, get().getEffectiveRecords());
			},

			getActiveView() {
				const { config, activeViewId } = get();
				return config.views.find((v) => v.id === activeViewId) ?? config.views[0];
			},

			setActiveView(viewId) {
				set({ activeViewId: viewId, selectedIds: [] });
			},

			setSearchQuery(query) {
				set({ searchQuery: query });
			},

			openSidePeek(recordId) {
				if (recordId && onInspectRecord) {
					onInspectRecord(recordId, get().getMergedSchema());
					return;
				}
				set({ sidePeekRecordId: recordId });
			},

			toggleSelectRecord(recordId) {
				set((state) => {
					const exists = state.selectedIds.includes(recordId);
					return {
						selectedIds: exists
							? state.selectedIds.filter((id) => id !== recordId)
							: [...state.selectedIds, recordId],
					};
				});
			},

			setSelectedIds(ids) {
				set({ selectedIds: ids });
			},

			clearSelection() {
				set({ selectedIds: [] });
			},

			dismissToast() {
				set({ toast: null });
			},

			async applyRecordPatch(recordId, patch, label = 'Update property') {
				const record = get().getEffectiveRecords().find((r) => r.id === recordId);
				if (!record) return;
				const tx = createPatchTransaction(record, patch, label);
				await applyTransaction(tx, 'forward', !usesSharedUndo);
				if (label && Object.keys(patch).length > 1) {
					showToast(label, 'info', true);
				}
			},

			async applyBatchPatch(items, label = 'Batch update') {
				const effective = get().getEffectiveRecords();
				const byId = new Map(effective.map((r) => [r.id, r]));
				const resolved = items
					.map((item) => {
						const record = byId.get(item.recordId);
						return record ? { record, patch: item.patch } : null;
					})
					.filter((x): x is { record: RecordItem; patch: PropertyPatch } => x !== null);
				if (resolved.length === 0) return;
				const tx = createBatchPatchTransaction(resolved, label);
				await applyTransaction(tx, 'forward', !usesSharedUndo);
				showToast(`${label} (${resolved.length})`, 'info', true);
			},

			async createNewRecord(opts) {
				const { config } = get();
				const activeView = get().getActiveView();
				const mergedSchema = get().getMergedSchema();
				const filterDefaults = extractDefaultsFromFilter(
					activeView.filter,
					createSchemaMap(mergedSchema),
				);
				const properties: Record<string, PropertyValue> = {
					status: 'todo',
					...filterDefaults,
					...(opts?.properties ?? {}),
				};
				try {
					const created = await adapter.createRecord({
						title: opts?.title ?? 'Untitled Task',
						folder: config.source.createInFolder || config.source.folders[0] || '',
						widgetId: config.id,
						properties,
					});
					if (opts?.openPeek !== false) {
						if (onInspectRecord) {
							onInspectRecord(created.id, get().getMergedSchema());
						} else {
							set({ sidePeekRecordId: created.id });
						}
					}
					showToast(`Created "${created.name}"`, 'info', usesSharedUndo);
					return created;
				} catch (err) {
					showToast(err instanceof Error ? err.message : 'Failed to create item', 'error');
					return null;
				}
			},

			async referenceExistingRecord(nodeId, extraProps) {
				if (!adapter.referenceNodeInWidget) return;
				const { config } = get();
				try {
					await adapter.referenceNodeInWidget(nodeId, config.id, extraProps);
					showToast('Referenced existing node', 'info', usesSharedUndo);
				} catch (err) {
					showToast(err instanceof Error ? err.message : 'Failed to reference node', 'error');
				}
			},

			getReferenceableRecords() {
				if (!adapter.listAllRecords) return [];
				const currentIds = new Set(get().rawRecords.map((r) => r.id));
				return adapter.listAllRecords().filter((r) => !currentIds.has(r.id));
			},

			async renameRecord(recordId, newTitle) {
				try {
					await adapter.renameRecord(recordId, newTitle);
				} catch (err) {
					showToast(err instanceof Error ? err.message : 'Failed to rename item', 'error');
				}
			},

			async deleteRecords(recordIds) {
				if (recordIds.length === 0) return;
				const { config } = get();
				try {
					if (adapter.deleteRecordsBatch) {
						await adapter.deleteRecordsBatch(recordIds, true, config.id);
					} else {
						for (const id of recordIds) {
							await adapter.deleteRecord(id, true, config.id);
						}
					}
					set({ selectedIds: [] });
					showToast(`Removed ${recordIds.length} item(s)`, 'info', usesSharedUndo);
				} catch (err) {
					showToast(err instanceof Error ? err.message : 'Failed to remove item', 'error');
				}
			},

			async undo() {
				if (usesSharedUndo && adapter.undo) {
					const label = await adapter.undo();
					if (label) showToast(`Undid: ${label}`);
					return;
				}
				const tx = undoManager.popUndo();
				syncUndoMeta();
				if (!tx) return;
				await applyTransaction(tx, 'inverse', false);
				showToast(`Undid: ${tx.label}`);
			},

			async redo() {
				if (usesSharedUndo && adapter.redo) {
					const label = await adapter.redo();
					if (label) showToast(`Redid: ${label}`);
					return;
				}
				const tx = undoManager.popRedo();
				syncUndoMeta();
				if (!tx) return;
				await applyTransaction(tx, 'forward', false);
				showToast(`Redid: ${tx.label}`);
			},

			updateViewConfig(viewId, updater) {
				set((state) => {
					const nextConfig: WorkspaceConfig = {
						...state.config,
						views: state.config.views.map((v) => (v.id === viewId ? updater(v) : v)),
					};
					scheduleConfigPersist(nextConfig);
					return { config: nextConfig };
				});
			},

			addView(view) {
				set((state) => {
					const nextConfig: WorkspaceConfig = {
						...state.config,
						views: [...state.config.views, view],
					};
					scheduleConfigPersist(nextConfig);
					return { config: nextConfig, activeViewId: view.id };
				});
			},

			deleteView(viewId) {
				set((state) => {
					if (state.config.views.length <= 1) return state;
					const remaining = state.config.views.filter((v) => v.id !== viewId);
					const nextActive =
						state.activeViewId === viewId ? remaining[0].id : state.activeViewId;
					const nextConfig: WorkspaceConfig = {
						...state.config,
						views: remaining,
						defaultViewId:
							state.config.defaultViewId === viewId ? remaining[0].id : state.config.defaultViewId,
					};
					scheduleConfigPersist(nextConfig);
					return { config: nextConfig, activeViewId: nextActive };
				});
			},

			updateSchema(updater) {
				set((state) => {
					const nextConfig: WorkspaceConfig = {
						...state.config,
						schema: updater(state.config.schema),
					};
					scheduleConfigPersist(nextConfig);
					return { config: nextConfig };
				});
			},

			addCustomProperty(schema) {
				set((state) => {
					if (state.config.schema.some((s) => s.id === schema.id)) return state;
					const nextSchema = [...state.config.schema, schema];
					const nextViews = state.config.views.map((view) => {
						if (view.type === 'table') {
							return {
								...view,
								visibleProperties: [...view.visibleProperties, schema.id],
								columns: [
									...view.columns,
									{ propertyId: schema.id, width: 132, visible: true, aggregation: 'none' as const },
								],
							};
						}
						return view;
					});
					const nextConfig: WorkspaceConfig = {
						...state.config,
						schema: nextSchema,
						views: nextViews,
					};
					scheduleConfigPersist(nextConfig);
					return { config: nextConfig };
				});
			},

			deleteCustomProperty(propertyId) {
				if (propertyId === 'title') return;
				set((state) => {
					const nextSchema = state.config.schema.filter((s) => s.id !== propertyId);
					const nextViews = state.config.views.map((view) => {
						if (view.type === 'table') {
							const nextCols = view.columns.filter((c) => c.propertyId !== propertyId);
							return {
								...view,
								columns: nextCols,
								visibleProperties: nextCols.filter((c) => c.visible).map((c) => c.propertyId),
							};
						}
						return view;
					});
					const nextConfig: WorkspaceConfig = {
						...state.config,
						schema: nextSchema,
						views: nextViews,
					};
					scheduleConfigPersist(nextConfig);
					return { config: nextConfig };
				});
			},

			syncExternalConfig(nextConfig) {
				set((state) => {
					const activeStillExists = nextConfig.views.some((v) => v.id === state.activeViewId);
					return {
						config: nextConfig,
						activeViewId: activeStillExists ? state.activeViewId : nextConfig.defaultViewId,
					};
				});
			},

			reloadSnapshot() {
				const records = adapter.getSnapshot(get().config.source);
				set({ rawRecords: records });
			},

			dispose() {
				flushPendingConfig();
				if (unsubscribe) {
					unsubscribe();
					unsubscribe = null;
				}
				if (unsubscribeUndo) {
					unsubscribeUndo();
					unsubscribeUndo = null;
				}
				if (toastTimer) clearTimeout(toastTimer);
			},
		};
	});

	return store;
}
