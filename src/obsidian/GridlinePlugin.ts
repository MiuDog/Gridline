import { Notice, Plugin, type Editor, type WorkspaceLeaf } from 'obsidian';
import {
	createWidgetReferenceSnippet,
	type ExternalCalendarEvent,
	type ExternalCalendarSource,
	type PropertySchema,
} from '@core/index';
import { ObsidianNotePreviewBridge } from '@adapters/ObsidianNotePreviewBridge';
import { ObsidianExternalCalendarService } from '@adapters/ExternalCalendarService';
import { PluginNodeStore, type ExternalDeadlineSyncResult } from '@adapters/PluginNodeStore';
import { PluginWidgetStore } from './PluginWidgetStore';
import { GridlineEmbedChild } from './EmbedChild';
import {
	GRIDLINE_INSPECTOR_VIEW_TYPE,
	GridlineNodeInspectorView,
} from './NodeInspectorView';
import {
	DEFAULT_GRIDLINE_SETTINGS,
	GridlineSettingsTab,
	type GridlineSettings,
} from './SettingsTab';
import '@ui/styles/gridline.css';

export interface CalendarSyncSummary {
	eventsCount: number;
	deadlineSync?: ExternalDeadlineSyncResult;
}

export function shouldImportSourceDeadlines(source: ExternalCalendarSource): boolean {
	if (typeof source.importDeadlinesAsTasks === 'boolean') {
		return source.importDeadlinesAsTasks;
	}
	return source.provider === 'moodle';
}

export function getEffectiveSyncIntervalMinutes(source: ExternalCalendarSource): number {
	if (typeof source.syncIntervalMinutes === 'number') {
		return Math.max(0, source.syncIntervalMinutes);
	}
	return source.provider === 'moodle' ? 60 : 0;
}

export default class GridlinePlugin extends Plugin {
	settings: GridlineSettings = { ...DEFAULT_GRIDLINE_SETTINGS };
	private settingsListeners = new Set<() => void>();
	private calendarSyncTimer: ReturnType<typeof setInterval> | null = null;
	private calendarStartupTimer: ReturnType<typeof setTimeout> | null = null;
	private syncingSourceIds = new Set<string>();
	nodeStore!: PluginNodeStore;
	previewBridge!: ObsidianNotePreviewBridge;
	calendarService!: ObsidianExternalCalendarService;
	widgetStore!: PluginWidgetStore;

	async onload(): Promise<void> {
		await this.loadSettings();

		const pluginDir = this.manifest.dir || `${this.app.vault.configDir}/plugins/gridline`;
		this.nodeStore = new PluginNodeStore(
			this.app.vault.adapter,
			pluginDir,
			this.manifest.version,
		);
		await this.nodeStore.load();

		if (this.nodeStore.wasRecoveredFromBackup) {
			new Notice('Gridline: Recovered your data nodes automatically from backup snapshot.');
		}

		this.previewBridge = new ObsidianNotePreviewBridge(this.app);
		this.calendarService = new ObsidianExternalCalendarService();
		this.widgetStore = new PluginWidgetStore(this.app, pluginDir);

		// Register native Right Sidebar Node Inspector
		this.registerView(
			GRIDLINE_INSPECTOR_VIEW_TYPE,
			(leaf: WorkspaceLeaf) => new GridlineNodeInspectorView(leaf, this),
		);

		this.registerMarkdownCodeBlockProcessor('gridline', (source, el, ctx) => {
			ctx.addChild(new GridlineEmbedChild(el, source, ctx, this));
		});

		this.addCommand({
			id: 'insert-table-block',
			name: 'Insert Table block in current note',
			editorCallback: (editor: Editor) => {
				void this.createAndInsertWidget(editor, 'table');
			},
		});

		this.addCommand({
			id: 'insert-calendar-block',
			name: 'Insert Calendar block in current note',
			editorCallback: (editor: Editor) => {
				void this.createAndInsertWidget(editor, 'calendar');
			},
		});

		this.addCommand({
			id: 'insert-today-todos-block',
			name: "Insert Today's TODOs block in current note",
			editorCallback: (editor: Editor) => {
				void this.createAndInsertWidget(editor, 'today');
			},
		});

		this.addCommand({
			id: 'insert-gantt-timeline-block',
			name: 'Insert Gantt Timeline block in current note',
			editorCallback: (editor: Editor) => {
				void this.createAndInsertWidget(editor, 'timeline');
			},
		});

		this.addCommand({
			id: 'insert-project-board-block',
			name: 'Insert Project Board (Kanban) block in current note',
			editorCallback: (editor: Editor) => {
				void this.createAndInsertWidget(editor, 'board');
			},
		});

		this.addCommand({
			id: 'insert-hobby-list-block',
			name: 'Insert Hobby List block in current note',
			editorCallback: (editor: Editor) => {
				void this.createAndInsertWidget(editor, 'hobbylist');
			},
		});

		this.addCommand({
			id: 'insert-columns-block',
			name: 'Insert Multi-Column Layout (Columns) block in current note',
			editorCallback: (editor: Editor) => {
				void this.createAndInsertWidget(editor, 'columns');
			},
		});

		this.addCommand({
			id: 'insert-eisenhower-matrix-block',
			name: 'Insert 2×2 Coordinate Matrix (Urgent × Important) in current note',
			editorCallback: (editor: Editor) => {
				void this.createAndInsertWidget(editor, 'eisenhower');
			},
		});

		this.addCommand({
			id: 'insert-impact-effort-matrix-block',
			name: 'Insert 2×2 Coordinate Matrix (Impact × Effort) in current note',
			editorCallback: (editor: Editor) => {
				void this.createAndInsertWidget(editor, 'impact-effort');
			},
		});

		this.addCommand({
			id: 'open-node-inspector',
			name: 'Open Node Inspector in right sidebar',
			callback: () => {
				void this.inspectNode(null);
			},
		});

		this.addCommand({
			id: 'undo-data-change',
			name: 'Undo last data change',
			callback: async () => {
				const label = await this.nodeStore.undo();
				if (label) new Notice(`Gridline Undo: ${label}`);
			},
		});

		this.addCommand({
			id: 'redo-data-change',
			name: 'Redo last data change',
			callback: async () => {
				const label = await this.nodeStore.redo();
				if (label) new Notice(`Gridline Redo: ${label}`);
			},
		});

		this.addCommand({
			id: 'sync-external-calendars',
			name: 'Sync external calendars (Moodle / ICS) now',
			callback: async () => {
				const res = await this.syncAllExternalCalendars(true, false);
				if (res.syncedCount === 0 && res.errorCount === 0) {
					new Notice('Gridline: No enabled external calendars configured.');
					return;
				}
				const deadlineMsg =
					res.createdDeadlines > 0 || res.updatedDeadlines > 0
						? ` · Deadlines: +${res.createdDeadlines} new, ${res.updatedDeadlines} updated`
						: '';
				const errMsg = res.errorCount > 0 ? ` (${res.errorCount} failed)` : '';
				new Notice(`Gridline: Synced ${res.syncedCount} calendar(s)${deadlineMsg}${errMsg}.`);
			},
		});

		this.addSettingTab(new GridlineSettingsTab(this.app, this));
		this.startExternalCalendarScheduler();
	}

	onunload(): void {
		if (this.calendarStartupTimer) {
			clearTimeout(this.calendarStartupTimer);
			this.calendarStartupTimer = null;
		}
		if (this.calendarSyncTimer) {
			clearInterval(this.calendarSyncTimer);
			this.calendarSyncTimer = null;
		}
		void this.nodeStore?.flushSave();
		this.nodeStore?.dispose();
	}

	private startExternalCalendarScheduler(): void {
		if (this.calendarStartupTimer) clearTimeout(this.calendarStartupTimer);
		if (this.calendarSyncTimer) clearInterval(this.calendarSyncTimer);

		// Catch up any due external calendars shortly after Obsidian finishes loading
		this.calendarStartupTimer = setTimeout(() => {
			void this.syncAllExternalCalendars(true, true);
		}, 3500);

		// Lightweight 1-minute ticker that checks each calendar's own syncIntervalMinutes
		this.calendarSyncTimer = setInterval(() => {
			void this.syncAllExternalCalendars(true, true);
		}, 60_000);
	}

	/**
	 * Syncs deadline events from an already-fetched external calendar feed into PluginNodeStore.
	 */
	syncDeadlineEventsForSource(
		source: ExternalCalendarSource,
		events: ExternalCalendarEvent[],
	): ExternalDeadlineSyncResult | undefined {
		if (!shouldImportSourceDeadlines(source)) return undefined;
		return this.nodeStore.syncExternalDeadlineEvents(source, events);
	}

	/**
	 * Fetches a single external calendar source, imports deadline tasks when enabled,
	 * and records `lastSyncedAt` if it belongs to global plugin settings.
	 */
	async syncExternalCalendarSource(
		source: ExternalCalendarSource,
		forceRefresh = true,
	): Promise<CalendarSyncSummary> {
		if (this.syncingSourceIds.has(source.id)) {
			const cached = await this.calendarService.fetchCalendar(source, false);
			return { eventsCount: cached.length };
		}

		this.syncingSourceIds.add(source.id);
		try {
			const events = await this.calendarService.fetchCalendar(source, forceRefresh);
			const deadlineSync = this.syncDeadlineEventsForSource(source, events);

			const target = this.settings.externalCalendars.find((c) => c.id === source.id);
			if (target) {
				target.lastSyncedAt = Date.now();
				await this.saveSettings();
			}

			return {
				eventsCount: events.length,
				deadlineSync,
			};
		} finally {
			this.syncingSourceIds.delete(source.id);
		}
	}

	/**
	 * Syncs all enabled external calendars in plugin settings.
	 * When `onlyDue` is true, only refreshes feeds whose `syncIntervalMinutes` has elapsed.
	 */
	async syncAllExternalCalendars(
		forceRefresh = true,
		onlyDue = false,
	): Promise<{
		syncedCount: number;
		errorCount: number;
		createdDeadlines: number;
		updatedDeadlines: number;
	}> {
		const now = Date.now();
		const targets = this.settings.externalCalendars.filter((cal) => {
			if (!cal.enabled || !cal.url.trim()) return false;
			if (!onlyDue) return true;
			const intervalMin = getEffectiveSyncIntervalMinutes(cal);
			if (intervalMin <= 0) return false;
			const last = cal.lastSyncedAt ?? 0;
			return now - last >= intervalMin * 60_000;
		});

		let syncedCount = 0;
		let errorCount = 0;
		let createdDeadlines = 0;
		let updatedDeadlines = 0;

		await Promise.all(
			targets.map(async (cal) => {
				try {
					const res = await this.syncExternalCalendarSource(cal, forceRefresh);
					syncedCount++;
					if (res.deadlineSync) {
						createdDeadlines += res.deadlineSync.created;
						updatedDeadlines += res.deadlineSync.updated;
					}
				} catch {
					errorCount++;
				}
			}),
		);

		return { syncedCount, errorCount, createdDeadlines, updatedDeadlines };
	}

	/** Opens or updates the Gridline Node Inspector inside Obsidian's native Right Sidebar */
	async inspectNode(nodeId: string | null, schemas?: PropertySchema[]): Promise<void> {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(GRIDLINE_INSPECTOR_VIEW_TYPE)[0];
		if (!leaf) {
			const rightLeaf = workspace.getRightLeaf(false);
			if (!rightLeaf) return;
			leaf = rightLeaf;
			await leaf.setViewState({
				type: GRIDLINE_INSPECTOR_VIEW_TYPE,
				active: true,
			});
		}
		workspace.revealLeaf(leaf);
		const view = leaf.view;
		if (view instanceof GridlineNodeInspectorView) {
			view.setInspectedNode(nodeId, schemas);
		}
	}

	private async createAndInsertWidget(
		editor: Editor,
		kind:
			| 'table'
			| 'eisenhower'
			| 'impact-effort'
			| 'calendar'
			| 'today'
			| 'timeline'
			| 'board'
			| 'hobbylist'
			| 'columns',
	): Promise<void> {
		const doc = await this.widgetStore.createWidget(kind);
		const snippet = `\n${createWidgetReferenceSnippet(doc.id)}\n`;
		editor.replaceSelection(snippet);
	}

	subscribeSettings(cb: () => void): () => void {
		this.settingsListeners.add(cb);
		return () => {
			this.settingsListeners.delete(cb);
		};
	}

	async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<GridlineSettings> | null;
		this.settings = {
			...DEFAULT_GRIDLINE_SETTINGS,
			...(loaded ?? {}),
			externalCalendars: Array.isArray(loaded?.externalCalendars)
				? loaded.externalCalendars
				: [],
		};
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		for (const cb of this.settingsListeners) cb();
	}
}
