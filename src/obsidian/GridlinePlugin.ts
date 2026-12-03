import { Plugin, type Editor } from 'obsidian';
import { createWidgetReferenceSnippet } from '@core/index';
import {
	ObsidianVaultAdapter,
	type ObsidianHostAppLike,
} from '@adapters/ObsidianVaultAdapter';
import { ObsidianNotePreviewBridge } from '@adapters/ObsidianNotePreviewBridge';
import { ObsidianExternalCalendarService } from '@adapters/ExternalCalendarService';
import { PluginWidgetStore } from './PluginWidgetStore';
import { GridlineEmbedChild } from './EmbedChild';
import {
	DEFAULT_GRIDLINE_SETTINGS,
	GridlineSettingsTab,
	type GridlineSettings,
} from './SettingsTab';
import '@ui/styles/gridline.css';

export default class GridlinePlugin extends Plugin {
	settings: GridlineSettings = { ...DEFAULT_GRIDLINE_SETTINGS };
	vaultAdapter!: ObsidianVaultAdapter;
	previewBridge!: ObsidianNotePreviewBridge;
	calendarService!: ObsidianExternalCalendarService;
	widgetStore!: PluginWidgetStore;

	async onload(): Promise<void> {
		await this.loadSettings();

		this.vaultAdapter = new ObsidianVaultAdapter(this.app as unknown as ObsidianHostAppLike);
		this.previewBridge = new ObsidianNotePreviewBridge(this.app);
		this.calendarService = new ObsidianExternalCalendarService();
		this.widgetStore = new PluginWidgetStore(this.app, this.manifest.dir);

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

		this.addSettingTab(new GridlineSettingsTab(this.app, this));
	}

	onunload(): void {
		this.vaultAdapter?.dispose();
	}

	private async createAndInsertWidget(
		editor: Editor,
		kind: 'table' | 'eisenhower' | 'impact-effort' | 'calendar',
	): Promise<void> {
		const doc = await this.widgetStore.createWidget(kind);
		const snippet = `\n${createWidgetReferenceSnippet(doc.id)}\n`;
		editor.replaceSelection(snippet);
	}

	async loadSettings(): Promise<void> {
		const loaded = (await this.loadData()) as Partial<GridlineSettings> | null;
		this.settings = {
			...DEFAULT_GRIDLINE_SETTINGS,
			...(loaded ?? {}),
		};
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}
