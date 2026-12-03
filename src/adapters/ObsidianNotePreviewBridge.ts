import { Component, MarkdownRenderer, type App } from 'obsidian';
import type { NotePreviewBridge } from '@core/index';

export class ObsidianNotePreviewBridge implements NotePreviewBridge {
	readonly isObsidianHost = true;
	private readonly app: App;

	constructor(app: App) {
		this.app = app;
	}

	renderPreview(container: HTMLElement, recordPath: string, body: string): () => void {
		container.innerHTML = '';
		const comp = new Component();
		comp.load();
		void MarkdownRenderer.render(this.app, body || '*No content yet.*', container, recordPath, comp);
		return () => {
			comp.unload();
			container.innerHTML = '';
		};
	}

	openInHost(recordPath: string, newLeaf = false): void {
		void this.app.workspace.openLinkText(recordPath, '', newLeaf);
	}

	listVaultNotes(): Array<{ path: string; name: string }> {
		return this.app.vault
			.getMarkdownFiles()
			.map((f) => ({ path: f.path, name: f.basename }))
			.sort((a, b) => a.name.localeCompare(b.name));
	}
}
