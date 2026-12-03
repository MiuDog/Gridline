import { normalizePath, TFile, type App } from 'obsidian';
import {
	createDefaultWorkspaceConfig,
	parseWorkspaceConfig,
	serializeWorkspaceConfig,
	type WorkspaceConfig,
} from '@core/index';

export class WorkspaceConfigStore {
	private readonly app: App;
	private workspaceDir: string;

	constructor(app: App, workspaceDir = '_gridline') {
		this.app = app;
		this.workspaceDir = normalizePath(workspaceDir);
	}

	setWorkspaceDir(dir: string): void {
		this.workspaceDir = normalizePath(dir || '_gridline');
	}

	getConfigPath(workspaceId: string): string {
		const safeId = workspaceId.replace(/[^a-zA-Z0-9_-]+/g, '-');
		return normalizePath(`${this.workspaceDir}/${safeId}.gridline.json`);
	}

	async ensureDir(): Promise<void> {
		if (!this.app.vault.getAbstractFileByPath(this.workspaceDir)) {
			try {
				await this.app.vault.createFolder(this.workspaceDir);
			} catch {
				// Ignore if folder was created concurrently
			}
		}
	}

	async loadWorkspace(workspaceId: string): Promise<WorkspaceConfig> {
		const path = this.getConfigPath(workspaceId);
		const file = this.app.vault.getAbstractFileByPath(path);
		if (file instanceof TFile) {
			try {
				const raw = await this.app.vault.cachedRead(file);
				return parseWorkspaceConfig(raw);
			} catch {
				// Fall back to clean default on malformed JSON
			}
		}
		const fallback = createDefaultWorkspaceConfig(
			workspaceId,
			workspaceId === 'command-center' ? 'Gridline — Command Center' : workspaceId,
		);
		await this.saveWorkspace(fallback);
		return fallback;
	}

	async saveWorkspace(config: WorkspaceConfig): Promise<void> {
		await this.ensureDir();
		const path = this.getConfigPath(config.id);
		const content = serializeWorkspaceConfig(config);
		const existing = this.app.vault.getAbstractFileByPath(path);
		if (existing instanceof TFile) {
			await this.app.vault.modify(existing, content);
		} else {
			await this.app.vault.create(path, content);
		}
	}
}
