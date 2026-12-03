import type { DataSourceScope, PropertyPatch, RecordItem } from './types';

export type Unsubscribe = () => void;

export type RecordEvent =
	| { type: 'snapshot'; records: RecordItem[] }
	| { type: 'upserted'; record: RecordItem }
	| { type: 'deleted'; id: string }
	| { type: 'renamed'; oldId: string; newId: string; record: RecordItem };

export interface CreateRecordInput {
	title: string;
	folder?: string;
	properties?: Record<string, unknown>;
	body?: string;
}

export interface DataSourceAdapter {
	/** Synchronous snapshot of all records matching scope */
	getSnapshot(scope: DataSourceScope): RecordItem[];
	/** Subscribe to live record mutations for the given scope */
	subscribe(scope: DataSourceScope, listener: (event: RecordEvent) => void): Unsubscribe;
	/** Atomically patch one record's frontmatter properties */
	patchRecord(id: string, patch: PropertyPatch): Promise<void>;
	/** Atomically patch multiple records */
	batchPatch(patches: Array<{ id: string; patch: PropertyPatch }>): Promise<void>;
	/** Create a new Markdown note with frontmatter */
	createRecord(input: CreateRecordInput): Promise<RecordItem>;
	/** Rename note (returns new record id / path) */
	renameRecord(id: string, newTitle: string): Promise<string>;
	/** Delete note (trash=true moves to system/Obsidian trash) */
	deleteRecord(id: string, trash?: boolean): Promise<void>;
	/** Optional body content reader for Side Peek preview */
	readNoteBody(id: string): Promise<string>;
	/** Optional body content writer for standalone/mock editing */
	writeNoteBody?(id: string, body: string): Promise<void>;
}

export interface NotePreviewBridge {
	/** Render note body into a host container, returning cleanup callback */
	renderPreview(container: HTMLElement, recordPath: string, body: string): () => void;
	/** Open the note in Obsidian native editor (or new tab) */
	openInHost(recordPath: string, newLeaf?: boolean): void;
	/** Whether the host supports native Obsidian editing */
	readonly isObsidianHost: boolean;
}
