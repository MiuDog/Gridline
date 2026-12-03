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
	widgetId?: string;
	properties?: Record<string, unknown>;
	body?: string;
}

export interface UndoStateSnapshot {
	canUndo: boolean;
	canRedo: boolean;
	undoLabel?: string;
	redoLabel?: string;
}

export interface DataSourceAdapter {
	/** Synchronous snapshot of all records matching scope */
	getSnapshot(scope: DataSourceScope): RecordItem[];
	/** Optional list of ALL nodes across all widgets (for Reference Existing Node picker) */
	listAllRecords?(): RecordItem[];
	/** Subscribe to live record mutations for the given scope */
	subscribe(scope: DataSourceScope, listener: (event: RecordEvent) => void): Unsubscribe;
	/** Atomically patch one record's frontmatter properties */
	patchRecord(id: string, patch: PropertyPatch, label?: string): Promise<void>;
	/** Atomically patch multiple records */
	batchPatch(patches: Array<{ id: string; patch: PropertyPatch }>, label?: string): Promise<void>;
	/** Create a new record */
	createRecord(input: CreateRecordInput): Promise<RecordItem>;
	/** Reference an existing shared node into a widget (optionally patching due/x/y) */
	referenceNodeInWidget?(
		nodeId: string,
		widgetId: string,
		patch?: PropertyPatch,
	): Promise<void>;
	/** Rename record (returns new record id / path) */
	renameRecord(id: string, newTitle: string): Promise<string>;
	/** Delete record (or unlink from widgetId when shared across multiple widgets) */
	deleteRecord(id: string, trash?: boolean, widgetId?: string): Promise<void>;
	/** Optional batch delete/unlink as single undoable transaction */
	deleteRecordsBatch?(ids: string[], trash?: boolean, widgetId?: string): Promise<void>;
	/** Optional shared full-CRUD undo/redo support (provided by PluginNodeStore) */
	undo?(): Promise<string | null>;
	redo?(): Promise<string | null>;
	getUndoState?(): UndoStateSnapshot;
	subscribeUndoState?(listener: (state: UndoStateSnapshot) => void): Unsubscribe;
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
	/** Optional on-demand list of Vault markdown files for the Linked Note picker */
	listVaultNotes?(): Array<{ path: string; name: string }>;
	/** Whether the host supports native Obsidian editing */
	readonly isObsidianHost: boolean;
}
