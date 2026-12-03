import {
	MarkdownRenderChild,
	type MarkdownPostProcessorContext,
} from 'obsidian';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
	parseGridlineCodeBlock,
	parseWidgetReferenceId,
	type DataSourceAdapter,
	type InlineItemData,
	type WorkspaceConfig,
} from '@core/index';
import { InlineItemsAdapter } from '@adapters/InlineItemsAdapter';
import { createWorkspaceStore, type WorkspaceStoreApi } from '@ui/store/createWorkspaceStore';
import { GridlineShell } from '@ui/shell/GridlineShell';
import { syncPortalTheme } from '@ui/components/portal';
import type { StoredWidgetDocument } from './PluginWidgetStore';
import type GridlinePlugin from './GridlinePlugin';

function stableHash(input: string): string {
	let h = 2166136261;
	for (let i = 0; i < input.length; i++) {
		h ^= input.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return (h >>> 0).toString(36);
}

export class GridlineEmbedChild extends MarkdownRenderChild {
	private readonly plugin: GridlinePlugin;
	private readonly source: string;
	private readonly ctx: MarkdownPostProcessorContext;
	private root: Root | null = null;
	private store: WorkspaceStoreApi | null = null;
	private themeObserver: MutationObserver | null = null;
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private disposed = false;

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
		void this.mount();
	}

	private async mount(): Promise<void> {
		try {
			const refId = parseWidgetReferenceId(this.source);
			let doc: StoredWidgetDocument | null = null;

			if (refId) {
				doc = await this.plugin.widgetStore.loadWidget(refId);
				if (!doc) {
					// Auto-initialize missing referenced widget so manual `id: my-cal` works seamlessly
					const fallbackParsed = parseGridlineCodeBlock(this.source, refId);
					doc = {
						schemaVersion: 1,
						id: refId,
						config: fallbackParsed.config,
						options: fallbackParsed.options,
						items: fallbackParsed.config.items ?? [],
						updatedAt: Date.now(),
					};
					await this.plugin.widgetStore.saveWidget(doc);
				}
			} else {
				// Backwards-compatible inline YAML block: persist state in plugin folder keyed by source hash
				// so edits NEVER rewrite the .md note or cause Live Preview remount flicker.
				const syntheticId = `inline-${stableHash(`${this.ctx.sourcePath}::${this.source.trim()}`)}`;
				const existing = await this.plugin.widgetStore.loadWidget(syntheticId);
				if (existing) {
					doc = existing;
				} else {
					const parsed = parseGridlineCodeBlock(this.source, syntheticId);
					doc = {
						schemaVersion: 1,
						id: syntheticId,
						config: parsed.config,
						options: parsed.options,
						items: parsed.config.items ?? [],
						updatedAt: Date.now(),
					};
					await this.plugin.widgetStore.saveWidget(doc);
				}
			}

			if (this.disposed) return;

			const activeDoc = doc;
			const effectiveOptions = {
				...activeDoc.options,
				toolbar:
					this.source.includes('toolbar:') || this.source.includes('showToolbar:')
						? activeDoc.options.toolbar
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

			const scheduleSaveToPluginDir = (
				nextConfig?: WorkspaceConfig,
				nextItems?: InlineItemData[],
			) => {
				if (this.saveTimer) clearTimeout(this.saveTimer);
				this.saveTimer = setTimeout(() => {
					const cfg = nextConfig ?? this.store?.getState().config ?? activeDoc.config;
					const items = nextItems ?? inlineAdapter?.exportItems() ?? activeDoc.items;
					void this.plugin.widgetStore.saveWidget({
						schemaVersion: 1,
						id: activeDoc.id,
						config: cfg,
						options: effectiveOptions,
						items,
						updatedAt: Date.now(),
					});
				}, 220);
			};

			let adapter: DataSourceAdapter;
			if (activeDoc.config.dataMode === 'vault') {
				adapter = this.plugin.vaultAdapter;
			} else {
				inlineAdapter = new InlineItemsAdapter(activeDoc.items ?? [], (items) => {
					scheduleSaveToPluginDir(undefined, items);
				});
				adapter = inlineAdapter;
			}

			const store = createWorkspaceStore({
				adapter,
				initialConfig: activeDoc.config,
				onConfigChange: (nextConfig) => scheduleSaveToPluginDir(nextConfig),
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
					calendarFetcher: this.plugin.calendarService,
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
		this.disposed = true;
		if (this.saveTimer) clearTimeout(this.saveTimer);
		this.themeObserver?.disconnect();
		this.themeObserver = null;
		this.store?.getState().dispose();
		this.store = null;
		this.root?.unmount();
		this.root = null;
	}
}
