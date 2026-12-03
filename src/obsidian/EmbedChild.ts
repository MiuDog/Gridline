import {
	MarkdownRenderChild,
	TFile,
	type MarkdownPostProcessorContext,
} from 'obsidian';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
	parseGridlineCodeBlock,
	replaceCodeBlockInMarkdown,
	serializeGridlineCodeBlock,
	type WorkspaceConfig,
} from '@core/index';
import { createWorkspaceStore, type WorkspaceStoreApi } from '@ui/store/createWorkspaceStore';
import { GridlineShell } from '@ui/shell/GridlineShell';
import { syncPortalTheme } from '@ui/components/portal';
import type GridlinePlugin from './GridlinePlugin';

export class GridlineEmbedChild extends MarkdownRenderChild {
	private readonly plugin: GridlinePlugin;
	private readonly source: string;
	private readonly ctx: MarkdownPostProcessorContext;
	private root: Root | null = null;
	private store: WorkspaceStoreApi | null = null;
	private themeObserver: MutationObserver | null = null;

	constructor(
		containerEl: HTMLElement,
		source: string,
		ctx: MarkdownPostProcessorContext,
		plugin: GridlinePlugin,
	) {
		super(containerEl);
		this.source = source;
		this.ctx = ctx;
		this.plugin = plugin;
	}

	onload(): void {
		this.mount();
	}

	private mount(): void {
		try {
			const blockId = `gl-${Math.random().toString(36).slice(2, 9)}`;
			const parsed = parseGridlineCodeBlock(this.source, blockId);
			const effectiveOptions = {
				...parsed.options,
				toolbar:
					this.source.includes('toolbar:') || this.source.includes('showToolbar:')
						? parsed.options.toolbar
						: this.plugin.settings.defaultToolbar,
			};

			const hostEl = this.containerEl.createDiv({ cls: 'gl-embed-container' });
			hostEl.style.width = '100%';
			if (effectiveOptions.height) {
				hostEl.style.height = `${effectiveOptions.height}px`;
			}
			if (effectiveOptions.maxHeight) {
				hostEl.style.maxHeight = `${effectiveOptions.maxHeight}px`;
			}

			const persistToNote = (nextConfig: WorkspaceConfig) => {
				if (!this.plugin.settings.persistBlockChanges) return;
				const section = this.ctx.getSectionInfo(this.containerEl);
				if (!section) return;
				const file = this.plugin.app.vault.getAbstractFileByPath(this.ctx.sourcePath);
				if (!(file instanceof TFile)) return;

				const nextYaml = serializeGridlineCodeBlock(
					nextConfig,
					effectiveOptions,
					this.store?.getState().activeViewId,
				);
				void this.plugin.app.vault.process(file, (content) => {
					const replaced = replaceCodeBlockInMarkdown(
						content,
						section.lineStart,
						section.lineEnd,
						nextYaml,
					);
					return replaced ?? content;
				});
			};

			const store = createWorkspaceStore({
				adapter: this.plugin.vaultAdapter,
				initialConfig: parsed.config,
				onConfigChange: persistToNote,
			});
			this.store = store;

			this.themeObserver = new MutationObserver(() => syncPortalTheme());
			this.themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
			syncPortalTheme();

			this.root = createRoot(hostEl);
			this.root.render(
				React.createElement(GridlineShell, {
					store,
					adapter: this.plugin.vaultAdapter,
					previewBridge: this.plugin.previewBridge,
					toolbarMode: effectiveOptions.toolbar,
					autoHeight: !effectiveOptions.height,
					maxHeight: effectiveOptions.maxHeight,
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
		this.themeObserver?.disconnect();
		this.themeObserver = null;
		this.store?.getState().dispose();
		this.store = null;
		this.root?.unmount();
		this.root = null;
	}
}
