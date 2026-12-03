import { Notice, Plugin, type Editor, type WorkspaceLeaf } from 'obsidian';
import { createWidgetReferenceSnippet, type PropertySchema } from '@core/index';
import { ObsidianNotePreviewBridge } from '@adapters/ObsidianNotePreviewBridge';
import { ObsidianExternalCalendarService } from '@adapters/ExternalCalendarService';
import { PluginNodeStore } from '@adapters/PluginNodeStore';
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

export default class GridlinePlugin extends Plugin {
	settings: GridlineSettings = { ...DEFAULT_GRIDLINE_SETTINGS };
	private settingsListeners = new Set<() => void>();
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

		this.addSettingTab(new GridlineSettingsTab(this.app, this));
	}

	onunload(): void {
		void this.nodeStore?.flushSave();
		this.nodeStore?.dispose();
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
			| 'hobbylist',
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
