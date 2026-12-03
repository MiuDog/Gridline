import { ItemView, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createWorkspaceStore, type WorkspaceStoreApi } from '@ui/store/createWorkspaceStore';
import { GridlineShell } from '@ui/shell/GridlineShell';
import { syncPortalTheme } from '@ui/components/portal';
import type GridlinePlugin from './GridlinePlugin';

export const GRIDLINE_WORKBENCH_VIEW_TYPE = 'gridline-workbench';

export interface GridlineWorkbenchState extends Record<string, unknown> {
	workspaceId?: string;
	viewId?: string;
}

export class GridlineWorkbenchView extends ItemView {
	private readonly plugin: GridlinePlugin;
	private root: Root | null = null;
	private store: WorkspaceStoreApi | null = null;
	private workspaceId: string;
	private initialViewId?: string;
	private themeObserver: MutationObserver | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: GridlinePlugin) {
		super(leaf);
		this.plugin = plugin;
		this.workspaceId = plugin.settings.defaultWorkspaceId;
	}

	getViewType(): string {
		return GRIDLINE_WORKBENCH_VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'Gridline';
	}

	getIcon(): string {
		return 'layout-grid';
	}

	getState(): GridlineWorkbenchState {
		return {
			workspaceId: this.workspaceId,
			viewId: this.store?.getState().activeViewId ?? this.initialViewId,
		};
	}

	async setState(state: GridlineWorkbenchState, result: ViewStateResult): Promise<void> {
		const nextId =
			typeof state?.workspaceId === 'string' && state.workspaceId.trim()
				? state.workspaceId.trim()
				: this.plugin.settings.defaultWorkspaceId;
		const nextViewId = typeof state?.viewId === 'string' ? state.viewId : undefined;
		const needsReload = nextId !== this.workspaceId || !this.store;
		this.workspaceId = nextId;
		this.initialViewId = nextViewId;
		await super.setState(state, result);
		if (needsReload && this.root) {
			await this.mountWorkspace();
		} else if (nextViewId && this.store) {
			this.store.getState().setActiveView(nextViewId);
		}
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass('gl-obsidian-view-host');
		this.contentEl.style.height = '100%';
		this.contentEl.style.overflow = 'hidden';

		this.root = createRoot(this.contentEl);
		this.themeObserver = new MutationObserver(() => syncPortalTheme());
		this.themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
		syncPortalTheme();

		await this.mountWorkspace();
	}

	private async mountWorkspace(): Promise<void> {
		if (!this.root) return;
		this.store?.getState().dispose();

		const config = await this.plugin.configStore.loadWorkspace(this.workspaceId);
		const store = createWorkspaceStore({
			adapter: this.plugin.vaultAdapter,
			initialConfig: config,
			initialViewId: this.initialViewId,
			onConfigChange: (nextConfig) => {
				void this.plugin.configStore.saveWorkspace(nextConfig);
			},
		});
		this.store = store;

		this.root.render(
			React.createElement(GridlineShell, {
				store,
				adapter: this.plugin.vaultAdapter,
				previewBridge: this.plugin.previewBridge,
			}),
		);
	}

	async onClose(): Promise<void> {
		this.themeObserver?.disconnect();
		this.themeObserver = null;
		this.store?.getState().dispose();
		this.store = null;
		this.root?.unmount();
		this.root = null;
		this.contentEl.empty();
	}
}
