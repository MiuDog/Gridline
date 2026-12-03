import {
	isMoodleDeadlineEvent,
	matchesScope,
	type CreateRecordInput,
	type DataSourceAdapter,
	type DataSourceScope,
	type ExternalCalendarEvent,
	type ExternalCalendarSource,
	type InlineItemData,
	type PropertyPatch,
	type PropertyValue,
	type RecordEvent,
	type RecordItem,
	type TaskProgressMeta,
	type UndoStateSnapshot,
	type Unsubscribe,
} from '@core/index';

export interface ExternalDeadlineSyncResult {
	created: number;
	updated: number;
	unchanged: number;
	totalDeadlines: number;
}

export type GridlineNodeType = 'task' | 'event' | 'item';

export interface GridlineNode {
	id: string;
	nodeType: GridlineNodeType;
	title: string;
	body: string;
	collections: string[];
	/** Widget IDs where this node is explicitly owned or referenced */
	widgetIds?: string[];
	properties: Record<string, PropertyValue>;
	createdAt: number;
	updatedAt: number;
}

export interface NodeStoreFile {
	schemaVersion: 1;
	pluginVersion?: string;
	nodes: GridlineNode[];
	updatedAt: number;
}

export interface PluginStorageLike {
	exists(path: string): Promise<boolean>;
	read(path: string): Promise<string>;
	write(path: string, data: string): Promise<void>;
	mkdir(path: string): Promise<void>;
	list?(path: string): Promise<{ files: string[]; folders: string[] }>;
	remove?(path: string): Promise<void>;
}

interface NodeHistoryOp {
	id: string;
	label: string;
	timestamp: number;
	/** Nodes snapshot before the operation (only affected nodes + order indices) */
	before: Array<{ node: GridlineNode | null; index: number; nodeId: string }>;
	/** Nodes snapshot after the operation */
	after: Array<{ node: GridlineNode | null; index: number; nodeId: string }>;
}

let nodeSeq = 0;
let historySeq = 0;

function cloneNode(node: GridlineNode): GridlineNode {
	const props: Record<string, PropertyValue> = {};
	for (const [k, v] of Object.entries(node.properties)) {
		props[k] = Array.isArray(v) ? [...v] : v;
	}
	return {
		...node,
		collections: [...node.collections],
		widgetIds: node.widgetIds ? [...node.widgetIds] : undefined,
		properties: props,
	};
}

function computeTaskProgress(body: string): TaskProgressMeta {
	const matches = body.match(/^\s*[-*]\s+\[([ xX])\]/gm);
	if (!matches || matches.length === 0) return { done: 0, total: 0, percent: 0 };
	const done = matches.filter((m) => /\[[xX]\]/.test(m)).length;
	return { done, total: matches.length, percent: Math.round((done / matches.length) * 100) };
}

function extractWikilinks(text: string): string[] {
	const links = new Set<string>();
	const re = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(text)) !== null) {
		links.add(m[1].trim());
	}
	return Array.from(links);
}

function nodeToRecord(node: GridlineNode): RecordItem {
	const rawTags = node.properties.tags;
	const tags = Array.isArray(rawTags)
		? rawTags.map((t) => String(t).replace(/^#/, ''))
		: [];
	return {
		id: node.id,
		path: node.id,
		name: node.title,
		folder: node.collections[0] ?? '',
		nodeType: node.nodeType,
		widgetIds: node.widgetIds ? [...node.widgetIds] : undefined,
		ctime: node.createdAt,
		mtime: node.updatedAt,
		tags,
		properties: { ...node.properties },
		computed: {
			taskProgress: computeTaskProgress(node.body),
			outlinks: extractWikilinks(`${node.title}\n${node.body}`),
		},
	};
}

function parseNodeStorePayload(raw: string): NodeStoreFile | null {
	try {
		const parsed = JSON.parse(raw) as Partial<NodeStoreFile>;
		if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.nodes)) {
			return null;
		}
		const validNodes: GridlineNode[] = [];
		for (const n of parsed.nodes) {
			if (!n || typeof n.id !== 'string') continue;
			validNodes.push({
				id: n.id,
				nodeType: n.nodeType ?? 'task',
				title: typeof n.title === 'string' ? n.title : 'Untitled',
				body: typeof n.body === 'string' ? n.body : '',
				collections: Array.isArray(n.collections) ? n.collections : [],
				widgetIds: Array.isArray(n.widgetIds) ? n.widgetIds : undefined,
				properties: n.properties ?? {},
				createdAt: typeof n.createdAt === 'number' ? n.createdAt : Date.now(),
				updatedAt: typeof n.updatedAt === 'number' ? n.updatedAt : Date.now(),
			});
		}
		return {
			schemaVersion: 1,
			pluginVersion: typeof parsed.pluginVersion === 'string' ? parsed.pluginVersion : undefined,
			nodes: validNodes,
			updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
		};
	} catch {
		return null;
	}
}

const MAX_HISTORY = 100;
const MAX_ROLLING_BACKUPS = 10;

/**
 * Shared, plugin-owned data node repository stored in `.obsidian/plugins/gridline/nodes.json`.
 *
 * Data Protection & Recovery guarantees:
 * 1. Serialized write queue prevents concurrent write corruption.
 * 2. Rolling last-known-good `nodes.backup.json` + automatic pre-upgrade snapshots in `backups/`.
 * 3. Self-healing load automatically falls back to `nodes.backup.json` or latest snapshot if `nodes.json` is corrupted.
 * 4. Empty-overwrite guard refuses to flush before `load()` completes.
 * 5. Full-CRUD shared Undo/Redo stack (Create, Patch, Batch Patch, Rename, Body Edit, Delete/Batch Delete).
 */
export class PluginNodeStore implements DataSourceAdapter {
	private readonly storage: PluginStorageLike;
	private readonly dirPath: string;
	private readonly filePath: string;
	private readonly backupPath: string;
	private readonly tmpPath: string;
	private readonly backupsDir: string;
	private readonly pluginVersion: string;

	private nodes = new Map<string, GridlineNode>();
	private order: string[] = [];
	private subscribers = new Set<{ scope: DataSourceScope; listener: (ev: RecordEvent) => void }>();
	private undoListeners = new Set<(state: UndoStateSnapshot) => void>();
	private undoStack: NodeHistoryOp[] = [];
	private redoStack: NodeHistoryOp[] = [];
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private writeChain: Promise<void> = Promise.resolve();
	private loaded = false;
	private dirty = false;
	private recoveredFromBackup = false;

	constructor(storage: PluginStorageLike, pluginDir: string, pluginVersion = '0.5.0') {
		this.storage = storage;
		this.dirPath = pluginDir.replace(/\\/g, '/').replace(/\/+$/, '');
		this.filePath = `${this.dirPath}/nodes.json`;
		this.backupPath = `${this.dirPath}/nodes.backup.json`;
		this.tmpPath = `${this.dirPath}/nodes.json.tmp`;
		this.backupsDir = `${this.dirPath}/backups`;
		this.pluginVersion = pluginVersion;
	}

	get wasRecoveredFromBackup(): boolean {
		return this.recoveredFromBackup;
	}

	get nodeCount(): number {
		return this.nodes.size;
	}

	private hydrateFromPayload(payload: NodeStoreFile): void {
		this.nodes.clear();
		this.order = [];
		for (const n of payload.nodes) {
			this.nodes.set(n.id, cloneNode(n));
			this.order.push(n.id);
		}
	}

	async load(): Promise<void> {
		if (this.loaded) return;

		let payload: NodeStoreFile | null = null;
		let loadedFromPrimary = false;

		// 1. Try primary nodes.json
		if (await this.storage.exists(this.filePath)) {
			try {
				const raw = await this.storage.read(this.filePath);
				payload = parseNodeStorePayload(raw);
				if (payload) loadedFromPrimary = true;
			} catch {
				payload = null;
			}
		}

		// 2. Self-healing fallback to nodes.backup.json
		if (!payload && (await this.storage.exists(this.backupPath))) {
			try {
				const raw = await this.storage.read(this.backupPath);
				payload = parseNodeStorePayload(raw);
				if (payload) this.recoveredFromBackup = true;
			} catch {
				payload = null;
			}
		}

		// 3. Self-healing fallback to newest snapshot in backups/
		if (!payload && this.storage.list && (await this.storage.exists(this.backupsDir))) {
			try {
				const listed = await this.storage.list(this.backupsDir);
				const sorted = listed.files
					.filter((f) => f.endsWith('.json'))
					.sort()
					.reverse();
				for (const candidate of sorted) {
					const raw = await this.storage.read(candidate);
					const parsed = parseNodeStorePayload(raw);
					if (parsed) {
						payload = parsed;
						this.recoveredFromBackup = true;
						break;
					}
				}
			} catch {
				// Ignore listing error
			}
		}

		if (payload) {
			this.hydrateFromPayload(payload);
		}
		this.loaded = true;

		// 4. Pre-upgrade snapshot protection when pluginVersion changes
		if (
			payload &&
			payload.nodes.length > 0 &&
			payload.pluginVersion &&
			payload.pluginVersion !== this.pluginVersion
		) {
			await this.createSnapshotBackup(`pre-${this.pluginVersion}`);
		}

		// 5. If we recovered from backup, immediately restore primary nodes.json safely
		if (this.recoveredFromBackup && payload) {
			this.dirty = true;
			await this.flushSave();
		} else if (loadedFromPrimary && payload && payload.pluginVersion !== this.pluginVersion) {
			this.dirty = true;
			await this.flushSave();
		}

		this.broadcastSnapshot();
	}

	async createSnapshotBackup(tag = 'manual'): Promise<string> {
		if (!(await this.storage.exists(this.dirPath))) {
			await this.storage.mkdir(this.dirPath);
		}
		if (!(await this.storage.exists(this.backupsDir))) {
			await this.storage.mkdir(this.backupsDir);
		}
		const stamp = new Date().toISOString().replace(/[:.]/g, '-');
		const safeTag = tag.replace(/[^a-zA-Z0-9._-]+/g, '-');
		const snapshotPath = `${this.backupsDir}/nodes-${stamp}-${safeTag}.json`;
		const serialized = JSON.stringify(this.buildFilePayload(), null, 2);
		await this.storage.write(snapshotPath, serialized);
		await this.pruneOldBackups();
		return snapshotPath;
	}

	private async pruneOldBackups(): Promise<void> {
		if (!this.storage.list || !this.storage.remove) return;
		try {
			const listed = await this.storage.list(this.backupsDir);
			const files = listed.files.filter((f) => f.endsWith('.json')).sort();
			while (files.length > MAX_ROLLING_BACKUPS) {
				const oldest = files.shift();
				if (oldest) await this.storage.remove(oldest);
			}
		} catch {
			// Non-fatal
		}
	}

	async restoreLatestBackup(): Promise<boolean> {
		const candidates: string[] = [];
		if (this.storage.list && (await this.storage.exists(this.backupsDir))) {
			try {
				const listed = await this.storage.list(this.backupsDir);
				candidates.push(
					...listed.files
						.filter((f) => f.endsWith('.json'))
						.sort()
						.reverse(),
				);
			} catch {
				// Ignore
			}
		}
		if (await this.storage.exists(this.backupPath)) {
			candidates.push(this.backupPath);
		}

		for (const path of candidates) {
			try {
				const raw = await this.storage.read(path);
				const parsed = parseNodeStorePayload(raw);
				if (parsed) {
					this.hydrateFromPayload(parsed);
					this.dirty = true;
					await this.flushSave();
					this.broadcastSnapshot();
					return true;
				}
			} catch {
				// Try next candidate
			}
		}
		return false;
	}

	private buildFilePayload(): NodeStoreFile {
		return {
			schemaVersion: 1,
			pluginVersion: this.pluginVersion,
			nodes: this.order
				.map((id) => this.nodes.get(id))
				.filter((n): n is GridlineNode => Boolean(n)),
			updatedAt: Date.now(),
		};
	}

	/** One-time helper to import legacy per-widget inline items into the shared node pool */
	async importLegacyItems(items: InlineItemData[], collection?: string): Promise<number> {
		if (!items || items.length === 0) return 0;
		let imported = 0;
		const now = Date.now();
		for (const item of items) {
			const id = item.id || `node-${now}-${++nodeSeq}`;
			if (this.nodes.has(id)) continue;
			const props: Record<string, PropertyValue> = {};
			for (const [k, v] of Object.entries(item)) {
				if (k === 'id' || k === 'title' || k === 'body' || v === undefined) continue;
				props[k] = Array.isArray(v) ? [...v] : v;
			}
			const node: GridlineNode = {
				id,
				nodeType: 'task',
				title: typeof item.title === 'string' && item.title.trim() ? item.title : 'Untitled',
				body: typeof item.body === 'string' ? item.body : '',
				collections: collection ? [collection] : [],
				properties: props,
				createdAt: now,
				updatedAt: now,
			};
			this.nodes.set(id, node);
			this.order.push(id);
			imported++;
		}
		if (imported > 0) {
			this.dirty = true;
			await this.flushSave();
			this.broadcastSnapshot();
		}
		return imported;
	}

	private scheduleSave(): void {
		this.dirty = true;
		if (this.saveTimer) clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => {
			void this.flushSave();
		}, 180);
	}

	async flushSave(): Promise<void> {
		if (this.saveTimer) {
			clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
		// Empty-overwrite guard: never write if load() has not finished or nothing changed
		if (!this.loaded || !this.dirty) return;

		const serialized = JSON.stringify(this.buildFilePayload(), null, 2);
		this.dirty = false;

		this.writeChain = this.writeChain
			.catch(() => undefined)
			.then(async () => {
				if (!(await this.storage.exists(this.dirPath))) {
					await this.storage.mkdir(this.dirPath);
				}

				// 1. Copy previous valid primary file to nodes.backup.json before overwriting
				if (await this.storage.exists(this.filePath)) {
					try {
						const prevRaw = await this.storage.read(this.filePath);
						if (parseNodeStorePayload(prevRaw)) {
							await this.storage.write(this.backupPath, prevRaw);
						}
					} catch {
						// Ignore read error on corrupted primary
					}
				}

				// 2. Write & verify temp file first, then commit primary nodes.json
				await this.storage.write(this.tmpPath, serialized);
				if (!parseNodeStorePayload(serialized)) {
					throw new Error('Refused to write invalid node store JSON');
				}
				await this.storage.write(this.filePath, serialized);
				if (this.storage.remove && (await this.storage.exists(this.tmpPath))) {
					await this.storage.remove(this.tmpPath).catch(() => undefined);
				}
			});

		await this.writeChain;
	}

	// =========================================================================
	// Full-CRUD Shared Undo / Redo Engine
	// =========================================================================

	getUndoState(): UndoStateSnapshot {
		return {
			canUndo: this.undoStack.length > 0,
			canRedo: this.redoStack.length > 0,
			undoLabel: this.undoStack[this.undoStack.length - 1]?.label,
			redoLabel: this.redoStack[this.redoStack.length - 1]?.label,
		};
	}

	subscribeUndoState(listener: (state: UndoStateSnapshot) => void): Unsubscribe {
		this.undoListeners.add(listener);
		listener(this.getUndoState());
		return () => {
			this.undoListeners.delete(listener);
		};
	}

	private emitUndoState(): void {
		const snap = this.getUndoState();
		for (const cb of this.undoListeners) cb(snap);
	}

	private pushHistory(op: Omit<NodeHistoryOp, 'id' | 'timestamp'>): void {
		const now = Date.now();
		const last = this.undoStack[this.undoStack.length - 1];
		// Coalesce rapid repeated edits to the same single node (e.g. typing in body)
		if (
			last &&
			last.label === op.label &&
			now - last.timestamp < 800 &&
			last.before.length === 1 &&
			op.before.length === 1 &&
			last.before[0].nodeId === op.before[0].nodeId &&
			last.before[0].node !== null &&
			op.after[0].node !== null
		) {
			last.after = op.after;
			last.timestamp = now;
		} else {
			this.undoStack.push({
				...op,
				id: `h-${now}-${++historySeq}`,
				timestamp: now,
			});
			if (this.undoStack.length > MAX_HISTORY) {
				this.undoStack.shift();
			}
		}
		this.redoStack = [];
		this.emitUndoState();
	}

	private applySnapshotEntries(
		entries: Array<{ node: GridlineNode | null; index: number; nodeId: string }>,
	): void {
		for (const entry of entries) {
			if (entry.node === null) {
				this.nodes.delete(entry.nodeId);
				this.order = this.order.filter((id) => id !== entry.nodeId);
				this.broadcastDelete(entry.nodeId);
			} else {
				const restored = cloneNode(entry.node);
				const existed = this.nodes.has(restored.id);
				this.nodes.set(restored.id, restored);
				if (!existed) {
					const insertAt = Math.max(0, Math.min(this.order.length, entry.index));
					this.order.splice(insertAt, 0, restored.id);
				}
				this.broadcastUpsert(restored);
			}
		}
		this.scheduleSave();
	}

	async undo(): Promise<string | null> {
		const op = this.undoStack.pop();
		if (!op) return null;
		this.redoStack.push(op);
		this.applySnapshotEntries(op.before);
		this.emitUndoState();
		return op.label;
	}

	async redo(): Promise<string | null> {
		const op = this.redoStack.pop();
		if (!op) return null;
		this.undoStack.push(op);
		this.applySnapshotEntries(op.after);
		this.emitUndoState();
		return op.label;
	}

	// =========================================================================
	// DataSourceAdapter Implementation
	// =========================================================================

	private broadcastSnapshot(): void {
		for (const sub of this.subscribers) {
			sub.listener({ type: 'snapshot', records: this.getSnapshot(sub.scope) });
		}
	}

	private matchesNodeScope(node: GridlineNode, scope: DataSourceScope): boolean {
		const rec = nodeToRecord(node);
		if (!matchesScope(rec, scope)) return false;

		// Today's TODOs aggregates scheduled tasks, upcoming deadlines, and active hobbies across ALL widgets
		if (scope.widgetType === 'today') {
			return (
				node.properties.taskMode === 'hobby' ||
				node.properties.taskMode === 'deadline' ||
				(typeof node.properties.due === 'string' && node.properties.due.trim().length > 0) ||
				(typeof node.properties.start === 'string' && node.properties.start.trim().length > 0)
			);
		}

		// Hobby List aggregates all hobby-mode nodes across the plugin
		if (scope.widgetType === 'hobbylist') {
			return node.properties.taskMode === 'hobby';
		}

		if (!scope.widgetId) return true;

		// Explicit widget membership: only show in widgets that own or reference this node
		if (node.widgetIds && node.widgetIds.length > 0) {
			return node.widgetIds.includes(scope.widgetId);
		}

		// Legacy nodes created before 0.6.0 (no widgetIds):
		// Keep legacy plotted nodes visible in Matrix; never leak into fresh Tables, Boards, Timelines, or Calendar Unscheduled
		if (scope.widgetType === 'matrix') {
			return typeof node.properties.x === 'number' || typeof node.properties.y === 'number';
		}
		if (scope.widgetType === 'calendar') {
			return typeof node.properties.due === 'string' && node.properties.due.trim().length > 0;
		}
		return false;
	}

	private broadcastUpsert(node: GridlineNode): void {
		const record = nodeToRecord(node);
		for (const sub of this.subscribers) {
			if (this.matchesNodeScope(node, sub.scope)) {
				sub.listener({ type: 'upserted', record });
			} else {
				sub.listener({ type: 'deleted', id: record.id });
			}
		}
	}

	private broadcastDelete(id: string): void {
		for (const sub of this.subscribers) {
			sub.listener({ type: 'deleted', id });
		}
	}

	listAllRecords(): RecordItem[] {
		const out: RecordItem[] = [];
		for (const id of this.order) {
			const node = this.nodes.get(id);
			if (node) out.push(nodeToRecord(node));
		}
		return out;
	}

	getSnapshot(scope: DataSourceScope): RecordItem[] {
		const out: RecordItem[] = [];
		for (const id of this.order) {
			const node = this.nodes.get(id);
			if (!node) continue;
			if (this.matchesNodeScope(node, scope)) {
				out.push(nodeToRecord(node));
			}
		}
		return out;
	}

	subscribe(scope: DataSourceScope, listener: (event: RecordEvent) => void): Unsubscribe {
		const sub = { scope, listener };
		this.subscribers.add(sub);
		return () => {
			this.subscribers.delete(sub);
		};
	}

	async patchRecord(id: string, patch: PropertyPatch, label = 'Update property'): Promise<void> {
		const node = this.nodes.get(id);
		if (!node) return;
		const idx = this.order.indexOf(id);
		const before = cloneNode(node);

		const nextProps: Record<string, PropertyValue> = { ...node.properties };
		for (const [k, v] of Object.entries(patch)) {
			if (v === undefined) delete nextProps[k];
			else nextProps[k] = Array.isArray(v) ? [...v] : v;
		}
		const updated: GridlineNode = {
			...node,
			properties: nextProps,
			updatedAt: Date.now(),
		};
		this.nodes.set(id, updated);
		this.pushHistory({
			label,
			before: [{ nodeId: id, index: idx, node: before }],
			after: [{ nodeId: id, index: idx, node: cloneNode(updated) }],
		});
		this.scheduleSave();
		this.broadcastUpsert(updated);
	}

	async batchPatch(
		patches: Array<{ id: string; patch: PropertyPatch }>,
		label = 'Batch update',
	): Promise<void> {
		const beforeList: NodeHistoryOp['before'] = [];
		const afterList: NodeHistoryOp['after'] = [];

		for (const { id, patch } of patches) {
			const node = this.nodes.get(id);
			if (!node) continue;
			const idx = this.order.indexOf(id);
			beforeList.push({ nodeId: id, index: idx, node: cloneNode(node) });

			const nextProps: Record<string, PropertyValue> = { ...node.properties };
			for (const [k, v] of Object.entries(patch)) {
				if (v === undefined) delete nextProps[k];
				else nextProps[k] = Array.isArray(v) ? [...v] : v;
			}
			const updated: GridlineNode = {
				...node,
				properties: nextProps,
				updatedAt: Date.now(),
			};
			this.nodes.set(id, updated);
			afterList.push({ nodeId: id, index: idx, node: cloneNode(updated) });
			this.broadcastUpsert(updated);
		}

		if (beforeList.length > 0) {
			this.pushHistory({ label, before: beforeList, after: afterList });
			this.scheduleSave();
		}
	}

	async createRecord(input: CreateRecordInput): Promise<RecordItem> {
		const now = Date.now();
		const id = `node-${now}-${++nodeSeq}`;
		const props: Record<string, PropertyValue> = {};
		if (input.properties) {
			for (const [k, v] of Object.entries(input.properties)) {
				if (v !== undefined) props[k] = v as PropertyValue;
			}
		}
		const isChartOrTableWidget = Boolean(
			input.widgetId &&
				(input.widgetId.startsWith('matrix-') ||
					input.widgetId.startsWith('table-') ||
					input.widgetId.startsWith('board-')),
		);
		const inferredNodeType: GridlineNodeType =
			props.taskMode !== undefined
				? 'task'
				: isChartOrTableWidget
					? 'item'
					: 'task';

		const node: GridlineNode = {
			id,
			nodeType: inferredNodeType,
			title: input.title.trim() || (inferredNodeType === 'item' ? 'New node' : 'New task'),
			body: input.body ?? '',
			collections: input.folder ? [input.folder] : [],
			widgetIds: input.widgetId ? [input.widgetId] : undefined,
			properties: props,
			createdAt: now,
			updatedAt: now,
		};
		const insertIndex = this.order.length;
		this.nodes.set(id, node);
		this.order.push(id);
		this.pushHistory({
			label: `Create "${node.title}"`,
			before: [{ nodeId: id, index: insertIndex, node: null }],
			after: [{ nodeId: id, index: insertIndex, node: cloneNode(node) }],
		});
		this.scheduleSave();
		this.broadcastUpsert(node);
		return nodeToRecord(node);
	}

	async referenceNodeInWidget(
		nodeId: string,
		widgetId: string,
		patch?: PropertyPatch,
	): Promise<void> {
		const node = this.nodes.get(nodeId);
		if (!node || !widgetId) return;
		const idx = this.order.indexOf(nodeId);
		const before = cloneNode(node);

		const existingWidgets = node.widgetIds ?? [];
		const nextWidgetIds = existingWidgets.includes(widgetId)
			? existingWidgets
			: [...existingWidgets, widgetId];

		const nextProps: Record<string, PropertyValue> = { ...node.properties };
		if (patch) {
			for (const [k, v] of Object.entries(patch)) {
				if (v === undefined) delete nextProps[k];
				else nextProps[k] = Array.isArray(v) ? [...v] : v;
			}
		}

		const updated: GridlineNode = {
			...node,
			widgetIds: nextWidgetIds,
			properties: nextProps,
			updatedAt: Date.now(),
		};
		this.nodes.set(nodeId, updated);
		this.pushHistory({
			label: `Reference "${node.title}"`,
			before: [{ nodeId, index: idx, node: before }],
			after: [{ nodeId, index: idx, node: cloneNode(updated) }],
		});
		this.scheduleSave();
		this.broadcastUpsert(updated);
	}

	async renameRecord(id: string, newTitle: string): Promise<string> {
		const node = this.nodes.get(id);
		const clean = newTitle.trim();
		if (!node || !clean || clean === node.title) return id;
		const idx = this.order.indexOf(id);
		const before = cloneNode(node);
		const updated: GridlineNode = {
			...node,
			title: clean,
			updatedAt: Date.now(),
		};
		this.nodes.set(id, updated);
		this.pushHistory({
			label: `Rename to "${clean}"`,
			before: [{ nodeId: id, index: idx, node: before }],
			after: [{ nodeId: id, index: idx, node: cloneNode(updated) }],
		});
		this.scheduleSave();
		this.broadcastUpsert(updated);
		return id;
	}

	async deleteRecord(id: string, trash = true, widgetId?: string): Promise<void> {
		await this.deleteRecordsBatch([id], trash, widgetId);
	}

	async deleteRecordsBatch(ids: string[], _trash = true, widgetId?: string): Promise<void> {
		const beforeList: NodeHistoryOp['before'] = [];
		const afterList: NodeHistoryOp['after'] = [];

		for (const id of ids) {
			const node = this.nodes.get(id);
			if (!node) continue;
			const idx = this.order.indexOf(id);
			beforeList.push({ nodeId: id, index: idx, node: cloneNode(node) });

			// If shared across multiple widgets, unlink only from this widget; otherwise delete node
			if (widgetId && node.widgetIds && node.widgetIds.length > 1 && node.widgetIds.includes(widgetId)) {
				const unlinked: GridlineNode = {
					...cloneNode(node),
					widgetIds: node.widgetIds.filter((w) => w !== widgetId),
					updatedAt: Date.now(),
				};
				this.nodes.set(id, unlinked);
				afterList.push({ nodeId: id, index: idx, node: cloneNode(unlinked) });
				this.broadcastUpsert(unlinked);
			} else {
				this.nodes.delete(id);
				this.order = this.order.filter((itemId) => itemId !== id);
				afterList.push({ nodeId: id, index: idx, node: null });
				this.broadcastDelete(id);
			}
		}

		if (beforeList.length === 0) return;

		const label =
			beforeList.length === 1
				? `Remove "${beforeList[0].node?.title ?? 'item'}"`
				: `Remove ${beforeList.length} items`;

		this.pushHistory({ label, before: beforeList, after: afterList });
		this.scheduleSave();
	}

	async readNoteBody(id: string): Promise<string> {
		return this.nodes.get(id)?.body ?? '';
	}

	async writeNoteBody(id: string, body: string): Promise<void> {
		const node = this.nodes.get(id);
		if (!node || node.body === body) return;
		const idx = this.order.indexOf(id);
		const before = cloneNode(node);
		const updated: GridlineNode = {
			...node,
			body,
			updatedAt: Date.now(),
		};
		this.nodes.set(id, updated);
		this.pushHistory({
			label: 'Edit notes',
			before: [{ nodeId: id, index: idx, node: before }],
			after: [{ nodeId: id, index: idx, node: cloneNode(updated) }],
		});
		this.scheduleSave();
		this.broadcastUpsert(updated);
	}

	/**
	 * Idempotently syncs external calendar deadline events (e.g. Moodle assignments/quizzes)
	 * into Gridline nodes with `taskMode: 'deadline'`.
	 *
	 * Preserves user-managed fields (`status`, `priority`, `body`, `urgent`, `important`)
	 * on subsequent syncs while updating `due`, `dueTime`, and `title` if changed upstream.
	 */
	syncExternalDeadlineEvents(
		source: Pick<ExternalCalendarSource, 'id' | 'name' | 'provider'>,
		events: ExternalCalendarEvent[],
	): ExternalDeadlineSyncResult {
		const deadlineEvents = events.filter((ev) => ev.isDeadline ?? isMoodleDeadlineEvent(ev));
		let created = 0;
		let updated = 0;
		let unchanged = 0;

		const existingByUid = new Map<string, GridlineNode>();
		for (const node of this.nodes.values()) {
			if (
				node.properties.externalSourceId === source.id &&
				typeof node.properties.externalUid === 'string'
			) {
				existingByUid.set(node.properties.externalUid, node);
			}
		}

		const now = Date.now();
		for (const ev of deadlineEvents) {
			const cleanTitle = ev.title.trim() || '(No title)';
			const existing = existingByUid.get(ev.uid);

			if (existing) {
				const nextProps: Record<string, PropertyValue> = { ...existing.properties };
				let changed = false;

				if (existing.title !== cleanTitle) {
					changed = true;
				}
				if (existing.properties.due !== ev.date) {
					nextProps.due = ev.date;
					changed = true;
				}
				if (ev.startTime && existing.properties.dueTime !== ev.startTime) {
					nextProps.dueTime = ev.startTime;
					changed = true;
				}
				if (existing.properties.externalCalendarName !== source.name) {
					nextProps.externalCalendarName = source.name;
					changed = true;
				}
				if (ev.url && existing.properties.externalUrl !== ev.url) {
					nextProps.externalUrl = ev.url;
					changed = true;
				}

				if (changed) {
					const nextNode: GridlineNode = {
						...existing,
						title: cleanTitle,
						properties: nextProps,
						updatedAt: now,
					};
					this.nodes.set(existing.id, nextNode);
					this.broadcastUpsert(nextNode);
					updated++;
				} else {
					unchanged++;
				}
				continue;
			}

			const tags: string[] = [];
			if (source.provider === 'moodle') tags.push('moodle');
			if (ev.categories) {
				for (const cat of ev.categories) {
					const cleanCat = cat.replace(/^#/, '').trim();
					if (cleanCat && !tags.includes(cleanCat)) tags.push(cleanCat);
				}
			}

			const bodyLines: string[] = [];
			bodyLines.push(`Source: ${source.name}${source.provider === 'moodle' ? ' (Moodle)' : ''}`);
			if (ev.categories && ev.categories.length > 0) {
				bodyLines.push(`Course: ${ev.categories.join(', ')}`);
			}
			if (ev.startTime) {
				bodyLines.push(`Due time: ${ev.date} ${ev.startTime}`);
			}
			if (ev.url) {
				bodyLines.push(`Link: ${ev.url}`);
			}
			if (ev.description) {
				bodyLines.push('', ev.description);
			}

			const props: Record<string, PropertyValue> = {
				taskMode: 'deadline',
				status: 'todo',
				due: ev.date,
				externalSourceId: source.id,
				externalUid: ev.uid,
				externalProvider: source.provider ?? 'generic',
				externalCalendarName: source.name,
			};
			if (ev.startTime) props.dueTime = ev.startTime;
			if (tags.length > 0) props.tags = tags;
			if (ev.url) props.externalUrl = ev.url;

			const id = `node-ext-${now}-${++nodeSeq}`;
			const node: GridlineNode = {
				id,
				nodeType: 'task',
				title: cleanTitle,
				body: bodyLines.join('\n'),
				collections: [],
				properties: props,
				createdAt: now,
				updatedAt: now,
			};
			this.nodes.set(id, node);
			this.order.push(id);
			existingByUid.set(ev.uid, node);
			this.broadcastUpsert(node);
			created++;
		}

		if (created > 0 || updated > 0) {
			this.scheduleSave();
		}

		return {
			created,
			updated,
			unchanged,
			totalDeadlines: deadlineEvents.length,
		};
	}

	dispose(): void {
		if (this.saveTimer) {
			clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
		this.subscribers.clear();
		this.undoListeners.clear();
	}
}
