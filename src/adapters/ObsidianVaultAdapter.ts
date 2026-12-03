import yaml from 'js-yaml';
import {
	matchesScope,
	type CreateRecordInput,
	type DataSourceAdapter,
	type DataSourceScope,
	type PropertyPatch,
	type PropertyValue,
	type RecordEvent,
	type RecordItem,
	type TaskProgressMeta,
	type Unsubscribe,
} from '@core/index';

export interface VaultFileLike {
	path: string;
	basename: string;
	extension: string;
	parent: { path: string } | null;
	stat: { ctime: number; mtime: number };
}

export interface FileCacheLike {
	frontmatter?: Record<string, unknown>;
	frontmatterPosition?: { end: { offset: number } };
	tags?: Array<{ tag: string }>;
	links?: Array<{ link: string }>;
	listItems?: Array<{ task?: string }>;
}

export interface EventRefLike {
	[key: string]: unknown;
}

export interface ObsidianHostAppLike {
	vault: {
		getMarkdownFiles(): VaultFileLike[];
		getAbstractFileByPath(path: string): VaultFileLike | null;
		cachedRead(file: VaultFileLike): Promise<string>;
		create(path: string, data: string): Promise<VaultFileLike>;
		createFolder(path: string): Promise<unknown>;
		trash(file: VaultFileLike, system: boolean): Promise<void>;
		delete(file: VaultFileLike): Promise<void>;
		on(name: 'create' | 'delete', cb: (file: VaultFileLike) => void): EventRefLike;
		on(name: 'rename', cb: (file: VaultFileLike, oldPath: string) => void): EventRefLike;
		offref(ref: EventRefLike): void;
	};
	metadataCache: {
		getFileCache(file: VaultFileLike): FileCacheLike | null;
		on(name: 'changed', cb: (file: VaultFileLike) => void): EventRefLike;
		offref(ref: EventRefLike): void;
	};
	fileManager: {
		processFrontMatter(
			file: VaultFileLike,
			fn: (frontmatter: Record<string, unknown>) => void,
		): Promise<void>;
		renameFile(file: VaultFileLike, newPath: string): Promise<void>;
	};
}

interface PendingEcho {
	expected: PropertyPatch;
	expiresAt: number;
}

function normalizeFrontmatterValue(raw: unknown): PropertyValue | undefined {
	if (raw === undefined) return undefined;
	if (raw === null) return null;
	if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
		return raw;
	}
	if (raw instanceof Date) {
		return raw.toISOString().slice(0, 10);
	}
	if (Array.isArray(raw)) {
		return raw
			.filter((item) => item !== null && item !== undefined)
			.map((item) => (typeof item === 'string' ? item : String(item)));
	}
	return String(raw);
}

export function extractRecordFromCache(
	file: VaultFileLike,
	cache: FileCacheLike | null,
): RecordItem {
	const properties: Record<string, PropertyValue> = {};
	const tagSet = new Set<string>();

	if (cache?.frontmatter) {
		for (const [key, raw] of Object.entries(cache.frontmatter)) {
			if (key === 'position') continue;
			const normalized = normalizeFrontmatterValue(raw);
			if (normalized !== undefined) {
				properties[key] = normalized;
			}
			if (key === 'tags') {
				const arr = Array.isArray(normalized)
					? normalized
					: typeof normalized === 'string'
						? normalized.split(/[,\s]+/)
						: [];
				for (const t of arr) {
					const clean = t.replace(/^#/, '').trim();
					if (clean) tagSet.add(clean);
				}
			}
		}
	}

	if (cache?.tags) {
		for (const item of cache.tags) {
			const clean = item.tag.replace(/^#/, '').trim();
			if (clean) tagSet.add(clean);
		}
	}

	let done = 0;
	let total = 0;
	if (cache?.listItems) {
		for (const item of cache.listItems) {
			if (typeof item.task === 'string' && item.task.length > 0) {
				total++;
				if (item.task.toLowerCase() === 'x') {
					done++;
				}
			}
		}
	}
	const taskProgress: TaskProgressMeta = {
		done,
		total,
		percent: total === 0 ? 0 : Math.round((done / total) * 100),
	};

	const outlinks = Array.from(new Set((cache?.links ?? []).map((l) => l.link)));
	const rawFolder = file.parent?.path ?? '';
	const folder = rawFolder === '/' ? '' : rawFolder.replace(/^\/+|\/+$/g, '');

	return {
		id: file.path,
		path: file.path,
		name: file.basename,
		folder,
		ctime: file.stat?.ctime ?? 0,
		mtime: file.stat?.mtime ?? 0,
		tags: Array.from(tagSet),
		properties,
		computed: {
			taskProgress,
			outlinks,
		},
	};
}

function valuesEqual(a: PropertyValue | undefined, b: PropertyValue | undefined): boolean {
	if (a === b) return true;
	if (Array.isArray(a) && Array.isArray(b)) {
		return a.length === b.length && a.every((v, idx) => v === b[idx]);
	}
	return false;
}

function matchesPendingEcho(record: RecordItem, echo: PendingEcho): boolean {
	for (const [key, expectedVal] of Object.entries(echo.expected)) {
		const actualVal = record.properties[key];
		if (!valuesEqual(actualVal, expectedVal)) {
			return false;
		}
	}
	return true;
}

const ECHO_TTL_MS = 1500;

export class ObsidianVaultAdapter implements DataSourceAdapter {
	private readonly app: ObsidianHostAppLike;
	private readonly writeQueues = new Map<string, Promise<void>>();
	private readonly pendingEchoMap = new Map<string, PendingEcho>();
	private readonly subscribers = new Set<{
		scope: DataSourceScope;
		listener: (event: RecordEvent) => void;
	}>();
	private readonly eventRefs: EventRefLike[] = [];
	private disposed = false;

	constructor(app: ObsidianHostAppLike) {
		this.app = app;
		this.bindHostEvents();
	}

	private bindHostEvents(): void {
		const onChanged = this.app.metadataCache.on('changed', (file) => {
			if (this.disposed || file.extension !== 'md') return;
			const record = extractRecordFromCache(file, this.app.metadataCache.getFileCache(file));
			const echo = this.pendingEchoMap.get(file.path);
			if (echo) {
				if (Date.now() <= echo.expiresAt && matchesPendingEcho(record, echo)) {
					this.pendingEchoMap.delete(file.path);
					// Still broadcast upserted so store clears its optimistic overlay cleanly
					this.broadcastUpsert(record);
					return;
				}
				if (Date.now() > echo.expiresAt) {
					this.pendingEchoMap.delete(file.path);
				}
			}
			this.broadcastUpsert(record);
		});

		const onCreate = this.app.vault.on('create', (file) => {
			if (this.disposed || file.extension !== 'md') return;
			const record = extractRecordFromCache(file, this.app.metadataCache.getFileCache(file));
			this.broadcastUpsert(record);
		});

		const onDelete = this.app.vault.on('delete', (file) => {
			if (this.disposed || file.extension !== 'md') return;
			this.pendingEchoMap.delete(file.path);
			for (const sub of this.subscribers) {
				sub.listener({ type: 'deleted', id: file.path });
			}
		});

		const onRename = this.app.vault.on('rename', (file, oldPath) => {
			if (this.disposed || file.extension !== 'md') return;
			const prevEcho = this.pendingEchoMap.get(oldPath);
			if (prevEcho) {
				this.pendingEchoMap.delete(oldPath);
				this.pendingEchoMap.set(file.path, prevEcho);
			}
			const record = extractRecordFromCache(file, this.app.metadataCache.getFileCache(file));
			for (const sub of this.subscribers) {
				sub.listener({ type: 'renamed', oldId: oldPath, newId: file.path, record });
			}
		});

		this.eventRefs.push(onChanged, onCreate, onDelete, onRename);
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

	dispose(): void {
		this.disposed = true;
		for (const ref of this.eventRefs) {
			this.app.vault.offref(ref);
			this.app.metadataCache.offref(ref);
		}
		this.eventRefs.length = 0;
		this.subscribers.clear();
		this.pendingEchoMap.clear();
		this.writeQueues.clear();
	}

	getSnapshot(scope: DataSourceScope): RecordItem[] {
		const files = this.app.vault.getMarkdownFiles();
		const records: RecordItem[] = [];
		for (const file of files) {
			const record = extractRecordFromCache(file, this.app.metadataCache.getFileCache(file));
			if (matchesScope(record, scope)) {
				records.push(record);
			}
		}
		return records;
	}

	subscribe(scope: DataSourceScope, listener: (event: RecordEvent) => void): Unsubscribe {
		const entry = { scope, listener };
		this.subscribers.add(entry);
		return () => {
			this.subscribers.delete(entry);
		};
	}

	private enqueueWrite(path: string, task: () => Promise<void>): Promise<void> {
		const prev = this.writeQueues.get(path) ?? Promise.resolve();
		const next = prev.catch(() => undefined).then(task);
		const tracked = next
			.then(
				() => undefined,
				() => undefined,
			)
			.finally(() => {
				if (this.writeQueues.get(path) === tracked) {
					this.writeQueues.delete(path);
				}
			});
		this.writeQueues.set(path, tracked);
		return next;
	}

	async patchRecord(id: string, patch: PropertyPatch): Promise<void> {
		return this.enqueueWrite(id, async () => {
			const file = this.app.vault.getAbstractFileByPath(id);
			if (!file || file.extension !== 'md') {
				throw new Error(`Note not found: ${id}`);
			}
			const existingEcho = this.pendingEchoMap.get(id);
			this.pendingEchoMap.set(id, {
				expected: { ...(existingEcho?.expected ?? {}), ...patch },
				expiresAt: Date.now() + ECHO_TTL_MS,
			});

			try {
				await this.app.fileManager.processFrontMatter(file, (fm) => {
					for (const [key, val] of Object.entries(patch)) {
						if (val === undefined) {
							delete fm[key];
						} else {
							fm[key] = Array.isArray(val) ? [...val] : val;
						}
					}
				});
			} catch (err) {
				this.pendingEchoMap.delete(id);
				throw err;
			}
		});
	}

	async batchPatch(patches: Array<{ id: string; patch: PropertyPatch }>): Promise<void> {
		await Promise.all(patches.map(({ id, patch }) => this.patchRecord(id, patch)));
	}

	async createRecord(input: CreateRecordInput): Promise<RecordItem> {
		const folder = (input.folder ?? '').replace(/^\/+|\/+$/g, '');
		if (folder && !this.app.vault.getAbstractFileByPath(folder)) {
			try {
				await this.app.vault.createFolder(folder);
			} catch {
				// Folder may already exist
			}
		}

		const safeTitle = (input.title.trim() || 'Untitled').replace(/[\\/:*?"<>|]/g, '-');
		const buildPath = (name: string) => (folder ? `${folder}/${name}.md` : `${name}.md`);
		let candidate = safeTitle;
		let idx = 1;
		while (this.app.vault.getAbstractFileByPath(buildPath(candidate))) {
			candidate = `${safeTitle} ${++idx}`;
		}
		const targetPath = buildPath(candidate);

		const props = input.properties ?? {};
		const hasProps = Object.keys(props).length > 0;
		const fmBlock = hasProps ? `---\n${yaml.dump(props).trimEnd()}\n---\n\n` : '';
		const body = input.body ?? '';
		const file = await this.app.vault.create(targetPath, `${fmBlock}${body}`);
		const record = extractRecordFromCache(file, {
			frontmatter: props,
		});
		return record;
	}

	async renameRecord(id: string, newTitle: string): Promise<string> {
		const file = this.app.vault.getAbstractFileByPath(id);
		const safeTitle = newTitle.trim().replace(/[\\/:*?"<>|]/g, '-');
		if (!file || !safeTitle || safeTitle === file.basename) return id;
		const folder = file.parent?.path && file.parent.path !== '/' ? file.parent.path : '';
		const nextPath = folder ? `${folder}/${safeTitle}.md` : `${safeTitle}.md`;
		if (this.app.vault.getAbstractFileByPath(nextPath)) {
			throw new Error(`A note named "${safeTitle}" already exists in this folder.`);
		}
		await this.app.fileManager.renameFile(file, nextPath);
		return nextPath;
	}

	async deleteRecord(id: string, trash = true): Promise<void> {
		const file = this.app.vault.getAbstractFileByPath(id);
		if (!file) return;
		if (trash) {
			await this.app.vault.trash(file, true);
		} else {
			await this.app.vault.delete(file);
		}
	}

	async readNoteBody(id: string): Promise<string> {
		const file = this.app.vault.getAbstractFileByPath(id);
		if (!file) return '';
		const raw = await this.app.vault.cachedRead(file);
		const cache = this.app.metadataCache.getFileCache(file);
		const fmEnd = cache?.frontmatterPosition?.end?.offset;
		if (typeof fmEnd === 'number' && fmEnd > 0) {
			return raw.slice(fmEnd).replace(/^\r?\n+/, '');
		}
		// Fallback YAML frontmatter stripping
		return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '');
	}

	/** Exposed for test verification */
	hasPendingEcho(path: string): boolean {
		return this.pendingEchoMap.has(path);
	}
}
