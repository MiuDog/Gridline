import { MarkdownRenderChild } from 'obsidian';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { parseGridlineCodeBlock } from '@core/index';
import { createWorkspaceStore, type WorkspaceStoreApi } from '@ui/store/createWorkspaceStore';
import { GridlineShell } from '@ui/shell/GridlineShell';
import type GridlinePlugin from './GridlinePlugin';

export class GridlineEmbedChild extends MarkdownRenderChild {
	private readonly plugin: GridlinePlugin;
	private readonly source: string;
	private root: Root | null = null;
	private store: WorkspaceStoreApi | null = null;

	constructor(containerEl: HTMLElement, source: string, plugin: GridlinePlugin) {
		super(containerEl);
		this.source = source;
		this.plugin = plugin;
	}

	onload(): void {
		void this.mount();
	}

	private async mount(): Promise<void> {
		try {
			const parsed = parseGridlineCodeBlock(this.source);
			const config =
				parsed.mode === 'reference'
					? await this.plugin.configStore.loadWorkspace(parsed.workspace)
					: parsed.config;

			const hostEl = this.containerEl.createDiv({ cls: 'gl-embed-container' });
			hostEl.style.height = `${parsed.height ?? 520}px`;
			hostEl.style.width = '100%';

			const store = createWorkspaceStore({
				adapter: this.plugin.vaultAdapter,
				initialConfig: config,
				initialViewId: parsed.mode === 'reference' ? parsed.view : undefined,
				onConfigChange:
					parsed.mode === 'reference'
						? (nextConfig) => {
								void this.plugin.configStore.saveWorkspace(nextConfig);
							}
						: undefined,
			});
			this.store = store;

			this.root = createRoot(hostEl);
			this.root.render(
				React.createElement(GridlineShell, {
					store,
					adapter: this.plugin.vaultAdapter,
					previewBridge: this.plugin.previewBridge,
					showToolbar: parsed.showToolbar,
					embedded: true,
				}),
			);
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'Invalid Gridline block syntax';
			this.containerEl.createDiv({
				text: `Gridline block error: ${msg}`,
				cls: 'gl-root',
			});
		}
	}

	onunload(): void {
		this.store?.getState().dispose();
		this.store = null;
		this.root?.unmount();
		this.root = null;
	}
}
