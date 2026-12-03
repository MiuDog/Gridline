import { Plugin, type WorkspaceLeaf } from 'obsidian';
import {
	ObsidianVaultAdapter,
	type ObsidianHostAppLike,
} from '@adapters/ObsidianVaultAdapter';
import { ObsidianNotePreviewBridge } from '@adapters/ObsidianNotePreviewBridge';
import { WorkspaceConfigStore } from './WorkspaceConfigStore';
import {
	GRIDLINE_WORKBENCH_VIEW_TYPE,
	GridlineWorkbenchView,
} from './WorkbenchView';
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
	configStore!: WorkspaceConfigStore;

	async onload(): Promise<void> {
		await this.loadSettings();

		this.vaultAdapter = new ObsidianVaultAdapter(this.app as unknown as ObsidianHostAppLike);
		this.previewBridge = new ObsidianNotePreviewBridge(this.app);
		this.configStore = new WorkspaceConfigStore(this.app, this.settings.workspaceDir);

		this.registerView(
			GRIDLINE_WORKBENCH_VIEW_TYPE,
			(leaf: WorkspaceLeaf) => new GridlineWorkbenchView(leaf, this),
		);

		this.registerMarkdownCodeBlockProcessor('gridline', (source, el, ctx) => {
			ctx.addChild(new GridlineEmbedChild(el, source, this));
		});

		this.addRibbonIcon('layout-grid', 'Open Gridline Workspace', () => {
			void this.activateWorkbench();
		});

		this.addCommand({
			id: 'open-workbench',
			name: 'Open Gridline Command Center',
			callback: () => {
				void this.activateWorkbench();
			},
		});

		this.addSettingTab(new GridlineSettingsTab(this.app, this));
	}

	onunload(): void {
		this.vaultAdapter?.dispose();
	}

	async activateWorkbench(workspaceId?: string): Promise<void> {
		const { workspace } = this.app;
		const existing = workspace.getLeavesOfType(GRIDLINE_WORKBENCH_VIEW_TYPE)[0];
		const leaf = existing ?? workspace.getLeaf('tab');
		await leaf.setViewState({
			type: GRIDLINE_WORKBENCH_VIEW_TYPE,
			active: true,
			state: {
				workspaceId: workspaceId ?? this.settings.defaultWorkspaceId,
			},
		});
		workspace.revealLeaf(leaf);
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
