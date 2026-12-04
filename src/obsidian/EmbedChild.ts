import {
	Component,
	MarkdownRenderChild,
	MarkdownRenderer,
	type MarkdownPostProcessorContext,
} from 'obsidian';
import React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
	parseGridlineCodeBlock,
	parseWidgetReferenceId,
	type CalendarViewConfig,
	type ExternalCalendarSource,
	type SubscribedCalendarMeta,
	type WorkspaceConfig,
} from '@core/index';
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
	private unsubscribeSettings: (() => void) | null = null;
	private unsubscribeWidget: (() => void) | null = null;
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
			// Guard against nesting Gridline widgets inside Multi-Column layouts
			if (this.containerEl.closest('.gl-columns-pane')) {
				const warn = this.containerEl.createDiv({
					cls: 'gl-root',
					text: 'Gridline widgets cannot be nested inside Multi-Column layouts.',
				});
				warn.style.fontSize = '12px';
				warn.style.color = 'var(--gl-text-muted)';
				warn.style.padding = '6px 8px';
				return;
			}

			await this.plugin.nodeStore.load();

			const refId = parseWidgetReferenceId(this.source);
			let doc: StoredWidgetDocument | null = null;

			if (refId) {
				doc = await this.plugin.widgetStore.loadWidget(refId);
				if (!doc) {
					const fallbackParsed = parseGridlineCodeBlock(this.source, refId);
					doc = {
						schemaVersion: 1,
						id: refId,
						config: fallbackParsed.config,
						options: fallbackParsed.options,
						updatedAt: Date.now(),
					};
					await this.plugin.widgetStore.saveWidget(doc);
				}
			} else {
				const syntheticId = `inline-${stableHash(`${this.ctx.sourcePath}::${this.source.trim()}`)}`;
				const existing = await this.plugin.widgetStore.loadWidget(syntheticId);
				if (existing) {
					doc = existing;
				} else {
					const parsed = parseGridlineCodeBlock(this.source, syntheticId);
					if (parsed.config.items && parsed.config.items.length > 0) {
						await this.plugin.nodeStore.importLegacyItems(parsed.config.items);
					}
					doc = {
						schemaVersion: 1,
						id: syntheticId,
						config: { ...parsed.config, items: undefined },
						options: parsed.options,
						updatedAt: Date.now(),
					};
					await this.plugin.widgetStore.saveWidget(doc);
				}
			}

			// One-time migration if a 0.3.0 widget file still had embedded items[]
			if (doc.items && doc.items.length > 0) {
				await this.plugin.nodeStore.importLegacyItems(doc.items);
				doc = { ...doc, items: undefined };
				await this.plugin.widgetStore.saveWidget(doc);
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

			let savingSelf = false;
			const persistWidgetConfig = (nextConfig: WorkspaceConfig) => {
				savingSelf = true;
				void this.plugin.widgetStore
					.saveWidget({
						schemaVersion: 1,
						id: activeDoc.id,
						config: nextConfig,
						options: effectiveOptions,
						updatedAt: Date.now(),
					})
					.finally(() => {
						savingSelf = false;
					});
			};

			// Every widget shares the single plugin-owned PluginNodeStore (decoupled from Vault)
			// Clicking a node opens it directly in Obsidian's native Right Sidebar Inspector
			const store = createWorkspaceStore({
				adapter: this.plugin.nodeStore,
				initialConfig: activeDoc.config,
				onConfigChange: persistWidgetConfig,
				onInspectRecord: (recordId, schemas) => {
					void this.plugin.inspectNode(recordId, schemas);
				},
			});
			this.store = store;

			// Keep Reading View, Live Preview, and split panes showing the same widget ID in sync
			this.unsubscribeWidget = this.plugin.widgetStore.subscribe(activeDoc.id, (updatedDoc) => {
				if (this.disposed || savingSelf) return;
				store.getState().syncExternalConfig(updatedDoc.config);
			});

			this.themeObserver = new MutationObserver(() => syncPortalTheme());
			this.themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
			syncPortalTheme();

			const resolveSubscribedCalendars = async (
				calendarIds: string[],
			): Promise<SubscribedCalendarMeta[]> => {
				const enabledGlobal = this.plugin.settings.externalCalendars.filter((c) => c.enabled);
				return Promise.all(
					calendarIds.map(async (calId): Promise<SubscribedCalendarMeta> => {
						const calDoc = await this.plugin.widgetStore.loadWidget(calId);
						if (!calDoc) {
							return { id: calId, name: calId, found: false, externalSources: [] };
						}
						const calView = calDoc.config.views.find(
							(v): v is CalendarViewConfig => v.type === 'calendar',
						);
						const pickedGlobal =
							calView?.selectedExternalCalendarIds !== undefined
								? enabledGlobal.filter((c) =>
										calView.selectedExternalCalendarIds!.includes(c.id),
									)
								: enabledGlobal;
						const pickedLocal = (calView?.externalCalendars ?? []).filter((c) => c.enabled);
						const seen = new Set<string>();
						const externalSources: ExternalCalendarSource[] = [];
						for (const src of [...pickedGlobal, ...pickedLocal]) {
							if (!src.url.trim() || seen.has(src.id)) continue;
							seen.add(src.id);
							externalSources.push(src);
						}
						return {
							id: calId,
							name: calView?.name || calDoc.config.title || calId,
							found: true,
							externalSources,
						};
					}),
				);
			};

			const markdownRenderer = (markdown: string, targetEl: HTMLElement): (() => void) => {
				const child = new Component();
				child.load();
				this.addChild(child);
				void MarkdownRenderer.render(
					this.plugin.app,
					markdown,
					targetEl,
					this.ctx.sourcePath,
					child,
				);
				return () => {
					this.removeChild(child);
					child.unload();
				};
			};

			this.root = createRoot(hostEl);
			const renderShell = () => {
				this.root?.render(
					React.createElement(GridlineShell, {
						store,
						adapter: this.plugin.nodeStore,
						previewBridge: this.plugin.previewBridge,
						calendarFetcher: this.plugin.calendarService,
						globalExternalCalendars: this.plugin.settings.externalCalendars,
						resolveSubscribedCalendars,
						markdownRenderer,
						onSyncExternalDeadlines: (source, events) => {
							this.plugin.syncDeadlineEventsForSource(source, events);
						},
						todayDeadlineRangeDays: this.plugin.settings.todayDeadlineRangeDays,
						toolbarMode: effectiveOptions.toolbar,
						autoHeight: !effectiveOptions.height,
						maxHeight: effectiveOptions.maxHeight,
					}),
				);
			};
			renderShell();
			this.unsubscribeSettings = this.plugin.subscribeSettings(renderShell);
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
		this.unsubscribeWidget?.();
		this.unsubscribeWidget = null;
		this.unsubscribeSettings?.();
		this.unsubscribeSettings = null;
		this.themeObserver?.disconnect();
		this.themeObserver = null;
		this.store?.getState().dispose();
		this.store = null;
		this.root?.unmount();
		this.root = null;
	}
}
