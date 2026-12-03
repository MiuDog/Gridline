import { App, PluginSettingTab, Setting } from 'obsidian';
import type { ToolbarMode } from '@core/index';
import type GridlinePlugin from './GridlinePlugin';

export interface GridlineSettings {
	defaultToolbar: ToolbarMode;
}

export const DEFAULT_GRIDLINE_SETTINGS: GridlineSettings = {
	defaultToolbar: 'minimal',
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
			.setName('Default inline toolbar style')
			.setDesc(
				'Shared data nodes are stored in .obsidian/plugins/gridline/nodes.json and widget configs in widgets/<id>.json — completely decoupled from your Vault files.',
			)
			.addDropdown((dd) =>
				dd
					.addOption('minimal', 'Minimal (recommended for notes)')
					.addOption('full', 'Full')
					.addOption('hidden', 'Hidden')
					.setValue(this.plugin.settings.defaultToolbar)
					.onChange(async (value) => {
						this.plugin.settings.defaultToolbar = value as ToolbarMode;
						await this.plugin.saveSettings();
					}),
			);
	}
}
