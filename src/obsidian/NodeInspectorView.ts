import { ItemView, type WorkspaceLeaf } from 'obsidian';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
	buildMergedSchema,
	getDefaultProductivitySchema,
	type PropertySchema,
	type RecordItem,
	type UndoStateSnapshot,
} from '@core/index';
import { NodeInspectorPanel } from '@ui/sidepeek/NodeInspectorPanel';
import { syncPortalTheme } from '@ui/components/portal';
import type GridlinePlugin from './GridlinePlugin';

export const GRIDLINE_INSPECTOR_VIEW_TYPE = 'gridline-node-inspector';

/**
 * Native Obsidian Right Sidebar view for inspecting and editing any selected Gridline node.
 * Avoids covering notes with floating drawers and inherits native sidebar collapse/resize/theme.
 */
export class GridlineNodeInspectorView extends ItemView {
	private readonly plugin: GridlinePlugin;
	private root: Root | null = null;
	private selectedNodeId: string | null = null;
	private extraSchemas: PropertySchema[] = getDefaultProductivitySchema();
	private unsubscribeNodes: (() => void) | null = null;
	private unsubscribeUndo: (() => void) | null = null;
	private undoState: UndoStateSnapshot = { canUndo: false, canRedo: false };

	constructor(leaf: WorkspaceLeaf, plugin: GridlinePlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return GRIDLINE_INSPECTOR_VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'Gridline Inspector';
	}

	getIcon(): string {
		return 'sliders-horizontal';
	}

	setInspectedNode(nodeId: string | null, schemas?: PropertySchema[]): void {
		this.selectedNodeId = nodeId;
		if (schemas && schemas.length > 0) {
			this.extraSchemas = schemas;
		}
		this.renderPanel();
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.style.padding = '0';
		this.contentEl.style.height = '100%';
		this.contentEl.style.overflow = 'hidden';

		this.root = createRoot(this.contentEl);
		syncPortalTheme();

		this.unsubscribeNodes = this.plugin.nodeStore.subscribe({ folders: [] }, () => {
			this.renderPanel();
		});
		this.unsubscribeUndo = this.plugin.nodeStore.subscribeUndoState((state) => {
			this.undoState = state;
			this.renderPanel();
		});

		this.renderPanel();
	}

	private renderPanel(): void {
		if (!this.root) return;
		const allRecords: RecordItem[] = this.plugin.nodeStore.getSnapshot({ folders: [] });
		const record = this.selectedNodeId
			? allRecords.find((r) => r.id === this.selectedNodeId) ?? null
			: null;
		const mergedSchema = buildMergedSchema(this.extraSchemas, allRecords);

		this.root.render(
			React.createElement(NodeInspectorPanel, {
				record,
				allRecords,
				schemas: mergedSchema,
				adapter: this.plugin.nodeStore,
				previewBridge: this.plugin.previewBridge,
				canUndo: this.undoState.canUndo,
				undoLabel: this.undoState.undoLabel,
				onUndo: () => void this.plugin.nodeStore.undo(),
				onRename: (id, title) => void this.plugin.nodeStore.renameRecord(id, title),
				onPatchRecord: (id, patch, label) =>
					void this.plugin.nodeStore.patchRecord(id, patch, label),
				onDelete: (id) => {
					void this.plugin.nodeStore.deleteRecord(id);
					this.selectedNodeId = null;
					this.renderPanel();
				},
				onAddCustomProperty: (schema) => {
					if (!this.extraSchemas.some((s) => s.id === schema.id)) {
						this.extraSchemas = [...this.extraSchemas, schema];
						this.renderPanel();
					}
				},
			}),
		);
	}

	async onClose(): Promise<void> {
		this.unsubscribeNodes?.();
		this.unsubscribeNodes = null;
		this.unsubscribeUndo?.();
		this.unsubscribeUndo = null;
		this.root?.unmount();
		this.root = null;
		this.contentEl.empty();
	}
}
