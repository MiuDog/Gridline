import { normalizePath, type App } from 'obsidian';
import {
	createDefaultBoardView,
	createDefaultCalendarView,
	createDefaultColumnsView,
	createDefaultHobbyListView,
	createDefaultTableView,
	createDefaultTimelineView,
	createDefaultTodayView,
	createDefaultWorkspaceConfig,
	createEisenhowerMatrixView,
	createImpactEffortMatrixView,
	getBoardSchema,
	getMatrixSchema,
	getTableSchema,
	getTaskSchema,
	getTimelineSchema,
	type GridlineBlockOptions,
	type InlineItemData,
	type WorkspaceConfig,
} from '@core/index';

export interface StoredWidgetDocument {
	schemaVersion: 1;
	id: string;
	config: WorkspaceConfig;
	options: GridlineBlockOptions;
	/** Legacy 0.3.0 field; auto-migrated into shared nodes.json on load */
	items?: InlineItemData[];
	updatedAt: number;
}

/**
 * Stores all Gridline widget state (config + plain-text items) inside the plugin's
 * own folder (`.obsidian/plugins/gridline/widgets/<id>.json`).
 *
 * Benefits:
 * 1. User Markdown notes stay ultra-clean (only `id: <widget-id>` in the ```gridline block).
 * 2. Editing/creating/dragging items never rewrites the .md note, preventing Live Preview
 *    from destroying/remounting the widget and flashing Side Peek closed.
 */
export class PluginWidgetStore {
	private readonly app: App;
	private readonly widgetsDir: string;
	private readonly cache = new Map<string, StoredWidgetDocument>();
	private readonly listeners = new Map<string, Set<(doc: StoredWidgetDocument) => void>>();

	constructor(app: App, pluginDir?: string) {
		this.app = app;
		const baseDir = pluginDir || `${app.vault.configDir}/plugins/gridline`;
		this.widgetsDir = normalizePath(`${baseDir}/widgets`);
	}

	private getWidgetPath(widgetId: string): string {
		const safe = widgetId.replace(/[^a-zA-Z0-9_-]+/g, '-');
		return normalizePath(`${this.widgetsDir}/${safe}.json`);
	}

	private async ensureDir(): Promise<void> {
		const adapter = this.app.vault.adapter;
		if (!(await adapter.exists(this.widgetsDir))) {
			await adapter.mkdir(this.widgetsDir);
		}
	}

	createNewWidgetId(
		kind: 'table' | 'matrix' | 'calendar' | 'today' | 'timeline' | 'board' | 'hobbylist' | 'columns',
	): string {
		const rand = Math.random().toString(36).slice(2, 8);
		return `${kind}-${rand}`;
	}

	async createWidget(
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
	): Promise<StoredWidgetDocument> {
		const idKind =
			kind === 'eisenhower' || kind === 'impact-effort' ? 'matrix' : kind;
		const id = this.createNewWidgetId(idKind);
		const schema =
			kind === 'columns'
				? []
				: kind === 'calendar' || kind === 'today' || kind === 'hobbylist'
					? getTaskSchema()
					: kind === 'eisenhower' || kind === 'impact-effort'
						? getMatrixSchema()
						: kind === 'timeline'
							? getTimelineSchema()
							: kind === 'board'
								? getBoardSchema()
								: getTableSchema();

		const view =
			kind === 'columns'
				? createDefaultColumnsView('view-columns', 'Columns')
				: kind === 'calendar'
					? createDefaultCalendarView('view-calendar', 'Calendar')
					: kind === 'today'
						? createDefaultTodayView('view-today', "Today's TODOs")
						: kind === 'timeline'
							? createDefaultTimelineView('view-timeline', 'Gantt Timeline')
							: kind === 'board'
								? createDefaultBoardView('view-board', 'Project Board')
								: kind === 'hobbylist'
									? createDefaultHobbyListView('view-hobbylist', 'Hobby List')
									: kind === 'eisenhower'
										? createEisenhowerMatrixView('view-matrix', 'Priority Plane')
										: kind === 'impact-effort'
											? createImpactEffortMatrixView('view-matrix', 'Impact × Effort')
											: createDefaultTableView('view-table', 'Table', schema);

		const base = createDefaultWorkspaceConfig(id, view.name);
		const config: WorkspaceConfig = {
			...base,
			id,
			title: view.name,
			dataMode: 'inline',
			items: [],
			schema,
			views: [view],
			defaultViewId: view.id,
		};

		const doc: StoredWidgetDocument = {
			schemaVersion: 1,
			id,
			config,
			options: { toolbar: 'minimal' },
			items: [],
			updatedAt: Date.now(),
		};

		await this.saveWidget(doc);
		return doc;
	}

	async loadWidget(widgetId: string): Promise<StoredWidgetDocument | null> {
		const cached = this.cache.get(widgetId);
		if (cached) return cached;

		const path = this.getWidgetPath(widgetId);
		const adapter = this.app.vault.adapter;
		if (!(await adapter.exists(path))) {
			return null;
		}
		try {
			const raw = await adapter.read(path);
			const parsed = JSON.parse(raw) as StoredWidgetDocument;
			if (!parsed || !parsed.config) return null;
			this.cache.set(widgetId, parsed);
			return parsed;
		} catch {
			return null;
		}
	}

	async saveWidget(doc: StoredWidgetDocument): Promise<void> {
		const payload: StoredWidgetDocument = {
			...doc,
			updatedAt: Date.now(),
		};
		// Update in-memory cache and notify other mounted instances (e.g. Reading View <-> Live Preview) immediately
		this.cache.set(doc.id, payload);
		for (const cb of this.listeners.get(doc.id) ?? []) {
			cb(payload);
		}
		await this.ensureDir();
		const path = this.getWidgetPath(doc.id);
		await this.app.vault.adapter.write(path, JSON.stringify(payload, null, 2));
	}

	subscribe(widgetId: string, cb: (doc: StoredWidgetDocument) => void): () => void {
		let set = this.listeners.get(widgetId);
		if (!set) {
			set = new Set();
			this.listeners.set(widgetId, set);
		}
		set.add(cb);
		return () => {
			set?.delete(cb);
			if (set && set.size === 0) {
				this.listeners.delete(widgetId);
			}
		};
	}
}
