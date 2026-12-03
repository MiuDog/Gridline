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
	type DataSourceAdapter,
	type InlineItemData,
	type WorkspaceConfig,
} from '@core/index';
import { InlineItemsAdapter } from '@adapters/InlineItemsAdapter';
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
	private persistTimer: ReturnType<typeof setTimeout> | null = null;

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

			let inlineAdapter: InlineItemsAdapter | null = null;

			const schedulePersistToNote = (nextConfig?: WorkspaceConfig, nextItems?: InlineItemData[]) => {
				if (!this.plugin.settings.persistBlockChanges) return;
				if (this.persistTimer) clearTimeout(this.persistTimer);
				this.persistTimer = setTimeout(() => {
					const section = this.ctx.getSectionInfo(this.containerEl);
					if (!section) return;
					const file = this.plugin.app.vault.getAbstractFileByPath(this.ctx.sourcePath);
					if (!(file instanceof TFile)) return;

					const cfg = nextConfig ?? this.store?.getState().config ?? parsed.config;
					const items = nextItems ?? inlineAdapter?.exportItems();
					const nextYaml = serializeGridlineCodeBlock(
						cfg,
						effectiveOptions,
						this.store?.getState().activeViewId,
						items,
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
				}, 320);
			};

			// Default: self-contained plain-text inline items (never lists all vault files)
			// Opt-in: vault mode only when user explicitly specifies `source:` or `mode: vault`
			let adapter: DataSourceAdapter;
			if (parsed.config.dataMode === 'vault') {
				adapter = this.plugin.vaultAdapter;
			} else {
				inlineAdapter = new InlineItemsAdapter(parsed.config.items ?? [], (items) => {
					schedulePersistToNote(undefined, items);
				});
				adapter = inlineAdapter;
			}

			const store = createWorkspaceStore({
				adapter,
				initialConfig: parsed.config,
				onConfigChange: (nextConfig) => schedulePersistToNote(nextConfig),
			});
			this.store = store;

			this.themeObserver = new MutationObserver(() => syncPortalTheme());
			this.themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
			syncPortalTheme();

			this.root = createRoot(hostEl);
			this.root.render(
				React.createElement(GridlineShell, {
					store,
					adapter,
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
		if (this.persistTimer) clearTimeout(this.persistTimer);
		this.themeObserver?.disconnect();
		this.themeObserver = null;
		this.store?.getState().dispose();
		this.store = null;
		this.root?.unmount();
		this.root = null;
	}
}
