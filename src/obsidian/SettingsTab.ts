import { App, PluginSettingTab, Setting } from 'obsidian';
import type GridlinePlugin from './GridlinePlugin';

export interface GridlineSettings {
	workspaceDir: string;
	defaultWorkspaceId: string;
}

export const DEFAULT_GRIDLINE_SETTINGS: GridlineSettings = {
	workspaceDir: '_gridline',
	defaultWorkspaceId: 'command-center',
};

export class GridlineSettingsTab extends PluginSettingTab {
	private readonly plugin: GridlinePlugin;

	constructor(app: App, plugin: GridlinePlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName('Workspace config folder')
			.setDesc('Vault folder where .gridline.json workspace configs are stored for cross-device sync.')
			.addText((text) =>
				text
					.setPlaceholder('_gridline')
					.setValue(this.plugin.settings.workspaceDir)
					.onChange(async (value) => {
						this.plugin.settings.workspaceDir = value.trim() || '_gridline';
						this.plugin.configStore.setWorkspaceDir(this.plugin.settings.workspaceDir);
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Default workspace ID')
			.setDesc('Workspace opened when launching Gridline from the ribbon or command palette.')
			.addText((text) =>
				text
					.setPlaceholder('command-center')
					.setValue(this.plugin.settings.defaultWorkspaceId)
					.onChange(async (value) => {
						this.plugin.settings.defaultWorkspaceId = value.trim() || 'command-center';
						await this.plugin.saveSettings();
					}),
			);
	}
}
