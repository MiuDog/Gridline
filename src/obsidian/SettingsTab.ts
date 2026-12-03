import { App, PluginSettingTab, Setting } from 'obsidian';
import type { ToolbarMode } from '@core/index';
import type GridlinePlugin from './GridlinePlugin';

export interface GridlineSettings {
	defaultToolbar: ToolbarMode;
	persistBlockChanges: boolean;
}

export const DEFAULT_GRIDLINE_SETTINGS: GridlineSettings = {
	defaultToolbar: 'minimal',
	persistBlockChanges: true,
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
			.setDesc('Controls how the toolbar appears on ```gridline blocks unless overridden in YAML.')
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

		new Setting(containerEl)
			.setName('Persist UI view adjustments to note')
			.setDesc(
				'Automatically write filter, sort, column width, and axis changes back into the ```gridline YAML block.',
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.persistBlockChanges)
					.onChange(async (value) => {
						this.plugin.settings.persistBlockChanges = value;
						await this.plugin.saveSettings();
					}),
			);
	}
}
