import { App, Notice, PluginSettingTab, Setting } from 'obsidian';
import {
	SEMANTIC_COLORS,
	type ExternalCalendarSource,
	type SemanticColor,
	type ToolbarMode,
} from '@core/index';
import type GridlinePlugin from './GridlinePlugin';

export interface GridlineSettings {
	defaultToolbar: ToolbarMode;
	externalCalendars: ExternalCalendarSource[];
}

export const DEFAULT_GRIDLINE_SETTINGS: GridlineSettings = {
	defaultToolbar: 'minimal',
	externalCalendars: [],
};

export class GridlineSettingsTab extends PluginSettingTab {
	private readonly plugin: GridlinePlugin;
	private draftAccount = '';
	private draftName = '';
	private draftUrl = '';
	private draftColor: SemanticColor = 'purple';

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

		// =====================================================================
		// Multi-Account External Calendars (ICS / Webcal)
		// =====================================================================
		new Setting(containerEl).setName('External calendar accounts').setHeading();

		const calIntro = containerEl.createEl('p', {
			text: 'Connect multiple Google Calendar, Apple iCloud (webcal://), or Outlook (.ics) accounts here. Each Gridline Calendar widget can independently select which connected calendars to display.',
		});
		calIntro.style.color = 'var(--text-muted)';
		calIntro.style.fontSize = '12.5px';
		calIntro.style.marginTop = '-8px';

		for (const cal of this.plugin.settings.externalCalendars) {
			const groupLabel = cal.accountLabel ? `[${cal.accountLabel}] ` : '';
			new Setting(containerEl)
				.setName(`${groupLabel}${cal.name}`)
				.setDesc(cal.url)
				.addToggle((toggle) =>
					toggle
						.setTooltip('Enable or disable globally')
						.setValue(cal.enabled)
						.onChange(async (val) => {
							cal.enabled = val;
							await this.plugin.saveSettings();
						}),
				)
				.addButton((btn) =>
					btn.setButtonText('Test').onClick(async () => {
						try {
							const events = await this.plugin.calendarService.fetchCalendar(cal, true);
							new Notice(`Gridline: Connected "${cal.name}" (${events.length} events loaded).`);
						} catch (err) {
							new Notice(
								`Gridline: Failed to load "${cal.name}": ${err instanceof Error ? err.message : 'Unknown error'}`,
							);
						}
					}),
				)
				.addButton((btn) =>
					btn
						.setButtonText('Remove')
						.setWarning()
						.onClick(async () => {
							this.plugin.settings.externalCalendars =
								this.plugin.settings.externalCalendars.filter((c) => c.id !== cal.id);
							await this.plugin.saveSettings();
							this.display();
						}),
				);
		}

		new Setting(containerEl)
			.setName('Add external calendar account')
			.setDesc('Enter an account group (e.g. Personal Google / Work Outlook), calendar name, and .ics or webcal:// URL.')
			.addText((text) =>
				text
					.setPlaceholder('Account (e.g. Personal)')
					.setValue(this.draftAccount)
					.onChange((v) => {
						this.draftAccount = v;
					}),
			)
			.addText((text) =>
				text
					.setPlaceholder('Calendar name')
					.setValue(this.draftName)
					.onChange((v) => {
						this.draftName = v;
					}),
			);

		new Setting(containerEl)
			.setName('Calendar ICS / Webcal URL')
			.addText((text) =>
				text
					.setPlaceholder('https://...basic.ics or webcal://...')
					.setValue(this.draftUrl)
					.onChange((v) => {
						this.draftUrl = v;
					}),
			)
			.addDropdown((dd) => {
				for (const color of SEMANTIC_COLORS) {
					dd.addOption(color, color);
				}
				dd.setValue(this.draftColor).onChange((v) => {
					this.draftColor = v as SemanticColor;
				});
			})
			.addButton((btn) =>
				btn
					.setButtonText('Connect')
					.setCta()
					.onClick(async () => {
						const url = this.draftUrl.trim();
						if (!url) {
							new Notice('Please enter an .ics or webcal:// URL.');
							return;
						}
						const next: ExternalCalendarSource = {
							id: `acct-${Date.now().toString(36)}`,
							accountLabel: this.draftAccount.trim() || 'Default',
							name: this.draftName.trim() || 'External Calendar',
							url,
							color: this.draftColor,
							enabled: true,
						};
						this.plugin.settings.externalCalendars = [
							...this.plugin.settings.externalCalendars,
							next,
						];
						this.draftAccount = '';
						this.draftName = '';
						this.draftUrl = '';
						await this.plugin.saveSettings();
						new Notice(`Gridline: Connected "${next.name}".`);
						this.display();
					}),
			);

		// =====================================================================
		// Data Protection & Backups
		// =====================================================================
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
