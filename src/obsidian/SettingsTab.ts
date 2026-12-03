import { App, Notice, PluginSettingTab, Setting } from 'obsidian';
import {
	EXTERNAL_CALENDAR_SYNC_INTERVALS,
	SEMANTIC_COLORS,
	type ExternalCalendarProvider,
	type ExternalCalendarSource,
	type SemanticColor,
	type ToolbarMode,
} from '@core/index';
import type GridlinePlugin from './GridlinePlugin';
import {
	getEffectiveSyncIntervalMinutes,
	shouldImportSourceDeadlines,
} from './GridlinePlugin';

export interface GridlineSettings {
	defaultToolbar: ToolbarMode;
	todayDeadlineRangeDays: number;
	externalCalendars: ExternalCalendarSource[];
}

export const DEFAULT_GRIDLINE_SETTINGS: GridlineSettings = {
	defaultToolbar: 'minimal',
	todayDeadlineRangeDays: 7,
	externalCalendars: [],
};

function formatLastSynced(ts?: number): string {
	if (!ts) return 'Never synced';
	const d = new Date(ts);
	const hh = String(d.getHours()).padStart(2, '0');
	const mm = String(d.getMinutes()).padStart(2, '0');
	return `Last synced ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${hh}:${mm}`;
}

export class GridlineSettingsTab extends PluginSettingTab {
	private readonly plugin: GridlinePlugin;
	private draftProvider: ExternalCalendarProvider = 'generic';
	private draftAccount = '';
	private draftName = '';
	private draftUrl = '';
	private draftColor: SemanticColor = 'purple';
	private draftSyncIntervalMinutes = 60;
	private draftImportDeadlines = false;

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

		new Setting(containerEl)
			.setName("Today's TODOs: Upcoming deadline range")
			.setDesc(
				"Show future deadline tasks due within this time range in the Today's TODOs widget.",
			)
			.addDropdown((dd) =>
				dd
					.addOption('1', '1 day (Tomorrow)')
					.addOption('3', '3 days')
					.addOption('5', '5 days')
					.addOption('7', '1 week (7 days)')
					.addOption('14', '2 weeks (14 days)')
					.addOption('30', '1 month (30 days)')
					.addOption('90', '3 months (90 days)')
					.addOption('0', 'All upcoming (no limit)')
					.setValue(String(this.plugin.settings.todayDeadlineRangeDays ?? 7))
					.onChange(async (value) => {
						this.plugin.settings.todayDeadlineRangeDays = Number(value);
						await this.plugin.saveSettings();
					}),
			);

		// =====================================================================
		// Multi-Account External Calendars (ICS / Webcal / Moodle)
		// =====================================================================
		const calHeading = new Setting(containerEl).setName('External calendar accounts').setHeading();
		if (this.plugin.settings.externalCalendars.length > 0) {
			calHeading.addButton((btn) =>
				btn.setButtonText('Sync all now').onClick(async () => {
					const res = await this.plugin.syncAllExternalCalendars(true, false);
					const deadlineMsg =
						res.createdDeadlines > 0 || res.updatedDeadlines > 0
							? ` · Deadlines: +${res.createdDeadlines} new, ${res.updatedDeadlines} updated`
							: '';
					const errMsg = res.errorCount > 0 ? ` (${res.errorCount} failed)` : '';
					new Notice(`Gridline: Synced ${res.syncedCount} calendar(s)${deadlineMsg}${errMsg}.`);
					this.display();
				}),
			);
		}

		const calIntro = containerEl.createEl('p', {
			text: 'Connect Google Calendar, Apple iCloud (webcal://), Outlook (.ics), or Moodle calendar export URLs here. Moodle sources can periodically fetch and import deadline events directly as Gridline Deadline tasks.',
		});
		calIntro.style.color = 'var(--text-muted)';
		calIntro.style.fontSize = '12.5px';
		calIntro.style.marginTop = '-8px';

		for (const cal of this.plugin.settings.externalCalendars) {
			const providerBadge = cal.provider === 'moodle' ? '[Moodle] ' : '';
			const groupLabel = cal.accountLabel ? `[${cal.accountLabel}] ` : '';
			const importDeadlines = shouldImportSourceDeadlines(cal);
			const intervalMin = getEffectiveSyncIntervalMinutes(cal);
			const metaParts = [
				formatLastSynced(cal.lastSyncedAt),
				importDeadlines ? 'Imports deadlines as Deadline tasks' : 'Calendar overlay only',
			];

			new Setting(containerEl)
				.setName(`${providerBadge}${groupLabel}${cal.name}`)
				.setDesc(`${cal.url}\n${metaParts.join(' · ')}`)
				.addDropdown((dd) => {
					for (const opt of EXTERNAL_CALENDAR_SYNC_INTERVALS) {
						dd.addOption(String(opt.value), opt.label);
					}
					dd.setValue(String(intervalMin)).onChange(async (val) => {
						cal.syncIntervalMinutes = Number(val);
						await this.plugin.saveSettings();
					});
				})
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
					btn.setButtonText('Sync now').onClick(async () => {
						try {
							const res = await this.plugin.syncExternalCalendarSource(cal, true);
							const dl = res.deadlineSync;
							const dlMsg = dl
								? ` · Deadlines: +${dl.created} new, ${dl.updated} updated (${dl.totalDeadlines} total)`
								: '';
							new Notice(
								`Gridline: Synced "${cal.name}" (${res.eventsCount} events${dlMsg}).`,
							);
							this.display();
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
			.setDesc(
				'Choose a provider (Generic ICS or Moodle), account group, and calendar name.',
			)
			.addDropdown((dd) =>
				dd
					.addOption('generic', 'Google / iCloud / Outlook (.ics)')
					.addOption('moodle', 'Moodle (.ics — Deadline tasks)')
					.setValue(this.draftProvider)
					.onChange((v) => {
						this.draftProvider = v as ExternalCalendarProvider;
						if (this.draftProvider === 'moodle') {
							this.draftImportDeadlines = true;
							if (this.draftColor === 'purple') this.draftColor = 'red';
							if (!this.draftAccount) this.draftAccount = 'Moodle';
							if (!this.draftName) this.draftName = 'Moodle Deadlines';
							if (this.draftSyncIntervalMinutes === 0) this.draftSyncIntervalMinutes = 60;
						} else {
							this.draftImportDeadlines = false;
						}
						this.display();
					}),
			)
			.addText((text) =>
				text
					.setPlaceholder(this.draftProvider === 'moodle' ? 'Account (e.g. Moodle)' : 'Account (e.g. Personal)')
					.setValue(this.draftAccount)
					.onChange((v) => {
						this.draftAccount = v;
					}),
			)
			.addText((text) =>
				text
					.setPlaceholder(this.draftProvider === 'moodle' ? 'Moodle Deadlines' : 'Calendar name')
					.setValue(this.draftName)
					.onChange((v) => {
						this.draftName = v;
					}),
			);

		new Setting(containerEl)
			.setName('Sync frequency & deadline import')
			.setDesc(
				this.draftProvider === 'moodle'
					? 'Moodle deadline events will be synced periodically as Gridline Deadline tasks (preserving your Done status).'
					: 'Configure auto-fetch interval and whether deadline events should be imported as Deadline tasks.',
			)
			.addDropdown((dd) => {
				for (const opt of EXTERNAL_CALENDAR_SYNC_INTERVALS) {
					dd.addOption(String(opt.value), opt.label);
				}
				dd.setValue(String(this.draftSyncIntervalMinutes)).onChange((v) => {
					this.draftSyncIntervalMinutes = Number(v);
				});
			})
			.addToggle((toggle) =>
				toggle
					.setTooltip('Import deadline events as Gridline Deadline tasks')
					.setValue(this.draftImportDeadlines)
					.onChange((v) => {
						this.draftImportDeadlines = v;
					}),
			);

		new Setting(containerEl)
			.setName(this.draftProvider === 'moodle' ? 'Moodle calendar export URL (.ics)' : 'Calendar ICS / Webcal URL')
			.addText((text) =>
				text
					.setPlaceholder(
						this.draftProvider === 'moodle'
							? 'https://moodle.../calendar/export_execute.php?...'
							: 'https://...basic.ics or webcal://...',
					)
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
						const isMoodle = this.draftProvider === 'moodle';
						const next: ExternalCalendarSource = {
							id: `${isMoodle ? 'moodle' : 'acct'}-${Date.now().toString(36)}`,
							accountLabel: this.draftAccount.trim() || (isMoodle ? 'Moodle' : 'Default'),
							provider: this.draftProvider,
							name: this.draftName.trim() || (isMoodle ? 'Moodle Deadlines' : 'External Calendar'),
							url,
							color: this.draftColor,
							enabled: true,
							syncIntervalMinutes: this.draftSyncIntervalMinutes,
							importDeadlinesAsTasks: this.draftImportDeadlines,
						};
						this.plugin.settings.externalCalendars = [
							...this.plugin.settings.externalCalendars,
							next,
						];
						this.draftProvider = 'generic';
						this.draftAccount = '';
						this.draftName = '';
						this.draftUrl = '';
						this.draftColor = 'purple';
						this.draftSyncIntervalMinutes = 60;
						this.draftImportDeadlines = false;
						await this.plugin.saveSettings();

						// Immediately perform an initial sync on connect
						try {
							const res = await this.plugin.syncExternalCalendarSource(next, true);
							const dl = res.deadlineSync;
							const dlMsg = dl
								? ` · Imported ${dl.created} deadline task(s)`
								: '';
							new Notice(
								`Gridline: Connected "${next.name}" (${res.eventsCount} events${dlMsg}).`,
							);
						} catch (err) {
							new Notice(
								`Gridline: Connected "${next.name}", but initial sync failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
							);
						}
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
