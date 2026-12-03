import { App, Notice, PluginSettingTab, Setting } from 'obsidian';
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

		new Setting(containerEl).setName('Data protection & backups').setHeading();

		new Setting(containerEl)
			.setName(`Active data nodes: ${this.plugin.nodeStore.nodeCount}`)
			.setDesc(
				'Gridline automatically maintains a rolling nodes.backup.json on every write and creates a pre-upgrade snapshot in backups/ whenever the plugin updates.',
			)
			.addButton((btn) =>
				btn.setButtonText('Create backup now').onClick(async () => {
					const path = await this.plugin.nodeStore.createSnapshotBackup('manual');
					new Notice(`Gridline backup saved: ${path}`);
				}),
			);

		new Setting(containerEl)
			.setName('Restore from latest backup')
			.setDesc(
				'Recovers nodes.json from the most recent verified backup snapshot if data was accidentally lost or corrupted.',
			)
			.addButton((btn) =>
				btn
					.setButtonText('Restore backup')
					.setWarning()
					.onClick(async () => {
						const ok = await this.plugin.nodeStore.restoreLatestBackup();
						if (ok) {
							new Notice(
								`Gridline restored ${this.plugin.nodeStore.nodeCount} node(s) from backup.`,
							);
							this.display();
						} else {
							new Notice('Gridline: No valid backup snapshot found.');
						}
					}),
			);
	}
}
