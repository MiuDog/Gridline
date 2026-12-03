import {
	matchesScope,
	type CreateRecordInput,
	type DataSourceAdapter,
	type DataSourceScope,
	type InlineItemData,
	type PropertyPatch,
	type PropertyValue,
	type RecordEvent,
	type RecordItem,
	type TaskProgressMeta,
	type Unsubscribe,
} from '@core/index';

export type GridlineNodeType = 'task' | 'event' | 'item';

export interface GridlineNode {
	id: string;
	nodeType: GridlineNodeType;
	title: string;
	body: string;
	collections: string[];
	properties: Record<string, PropertyValue>;
	createdAt: number;
	updatedAt: number;
}

export interface NodeStoreFile {
	schemaVersion: 1;
	nodes: GridlineNode[];
	updatedAt: number;
}

export interface PluginStorageLike {
	exists(path: string): Promise<boolean>;
	read(path: string): Promise<string>;
	write(path: string, data: string): Promise<void>;
	mkdir(path: string): Promise<void>;
}

let nodeSeq = 0;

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

/**
 * Shared, plugin-owned data node repository stored in `.obsidian/plugins/gridline/nodes.json`.
 * Completely decoupled from Obsidian's native Vault files — all Gridline widgets (Table,
 * Calendar, 2×2 Coordinate Grid, etc.) subscribe to this single store and stay live-synced.
 */
export class PluginNodeStore implements DataSourceAdapter {
	private readonly storage: PluginStorageLike;
	private readonly dirPath: string;
	private readonly filePath: string;
	private nodes = new Map<string, GridlineNode>();
	private order: string[] = [];
	private subscribers = new Set<{ scope: DataSourceScope; listener: (ev: RecordEvent) => void }>();
	private saveTimer: ReturnType<typeof setTimeout> | null = null;
	private loaded = false;

	constructor(storage: PluginStorageLike, pluginDir: string) {
		this.storage = storage;
		this.dirPath = pluginDir.replace(/\\/g, '/').replace(/\/+$/, '');
		this.filePath = `${this.dirPath}/nodes.json`;
	}

	async load(): Promise<void> {
		if (this.loaded) return;
		this.loaded = true;
		try {
			if (await this.storage.exists(this.filePath)) {
				const raw = await this.storage.read(this.filePath);
				const parsed = JSON.parse(raw) as Partial<NodeStoreFile>;
				if (Array.isArray(parsed.nodes)) {
					this.nodes.clear();
					this.order = [];
					for (const n of parsed.nodes) {
						if (!n || typeof n.id !== 'string') continue;
						this.nodes.set(n.id, {
							id: n.id,
							nodeType: n.nodeType ?? 'task',
							title: typeof n.title === 'string' ? n.title : 'Untitled',
							body: typeof n.body === 'string' ? n.body : '',
							collections: Array.isArray(n.collections) ? n.collections : [],
							properties: n.properties ?? {},
							createdAt: typeof n.createdAt === 'number' ? n.createdAt : Date.now(),
							updatedAt: typeof n.updatedAt === 'number' ? n.updatedAt : Date.now(),
						});
						this.order.push(n.id);
					}
				}
			}
		} catch {
			// Start clean if nodes.json is missing or corrupted
		}
		this.broadcastSnapshot();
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
			await this.flushSave();
			this.broadcastSnapshot();
		}
		return imported;
	}

	private scheduleSave(): void {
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
		if (!(await this.storage.exists(this.dirPath))) {
			await this.storage.mkdir(this.dirPath);
		}
		const payload: NodeStoreFile = {
			schemaVersion: 1,
			nodes: this.order
				.map((id) => this.nodes.get(id))
				.filter((n): n is GridlineNode => Boolean(n)),
			updatedAt: Date.now(),
		};
		await this.storage.write(this.filePath, JSON.stringify(payload, null, 2));
	}

	private broadcastSnapshot(): void {
		for (const sub of this.subscribers) {
			sub.listener({ type: 'snapshot', records: this.getSnapshot(sub.scope) });
		}
	}

	private broadcastUpsert(record: RecordItem): void {
		for (const sub of this.subscribers) {
			if (matchesScope(record, sub.scope)) {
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

	getSnapshot(scope: DataSourceScope): RecordItem[] {
		const out: RecordItem[] = [];
		for (const id of this.order) {
			const node = this.nodes.get(id);
			if (!node) continue;
			const rec = nodeToRecord(node);
			if (matchesScope(rec, scope)) {
				out.push(rec);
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

	async patchRecord(id: string, patch: PropertyPatch): Promise<void> {
		const node = this.nodes.get(id);
		if (!node) return;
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
		this.scheduleSave();
		this.broadcastUpsert(nodeToRecord(updated));
	}

	async batchPatch(patches: Array<{ id: string; patch: PropertyPatch }>): Promise<void> {
		for (const { id, patch } of patches) {
			await this.patchRecord(id, patch);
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
		const node: GridlineNode = {
			id,
			nodeType: 'task',
			title: input.title.trim() || 'New task',
			body: input.body ?? '',
			collections: input.folder ? [input.folder] : [],
			properties: props,
			createdAt: now,
			updatedAt: now,
		};
		this.nodes.set(id, node);
		this.order.push(id);
		this.scheduleSave();
		const rec = nodeToRecord(node);
		this.broadcastUpsert(rec);
		return rec;
	}

	async renameRecord(id: string, newTitle: string): Promise<string> {
		const node = this.nodes.get(id);
		const clean = newTitle.trim();
		if (!node || !clean || clean === node.title) return id;
		const updated: GridlineNode = {
			...node,
			title: clean,
			updatedAt: Date.now(),
		};
		this.nodes.set(id, updated);
		this.scheduleSave();
		this.broadcastUpsert(nodeToRecord(updated));
		return id;
	}

	async deleteRecord(id: string): Promise<void> {
		if (!this.nodes.has(id)) return;
		this.nodes.delete(id);
		this.order = this.order.filter((itemId) => itemId !== id);
		this.scheduleSave();
		this.broadcastDelete(id);
	}

	async readNoteBody(id: string): Promise<string> {
		return this.nodes.get(id)?.body ?? '';
	}

	async writeNoteBody(id: string, body: string): Promise<void> {
		const node = this.nodes.get(id);
		if (!node) return;
		const updated: GridlineNode = {
			...node,
			body,
			updatedAt: Date.now(),
		};
		this.nodes.set(id, updated);
		this.scheduleSave();
		this.broadcastUpsert(nodeToRecord(updated));
	}

	dispose(): void {
		if (this.saveTimer) {
			clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
		this.subscribers.clear();
	}
}
