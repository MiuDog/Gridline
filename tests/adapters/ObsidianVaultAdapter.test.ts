import { describe, expect, it } from 'vitest';
import {
	ObsidianVaultAdapter,
	type EventRefLike,
	type FileCacheLike,
	type ObsidianHostAppLike,
	type VaultFileLike,
} from '@adapters/ObsidianVaultAdapter';
import type { RecordEvent } from '@core/index';

function createMockObsidianApp() {
	const files = new Map<string, { file: VaultFileLike; frontmatter: Record<string, unknown>; body: string; listItems?: Array<{ task?: string }> }>();
	const vaultListeners = new Map<string, Set<(...args: unknown[]) => void>>();
	const cacheListeners = new Map<string, Set<(...args: unknown[]) => void>>();
	const writeLog: string[] = [];
	let failNextWrite = false;
	let writeDelayMs = 0;

	const emitVault = (event: string, ...args: unknown[]) => {
		for (const cb of vaultListeners.get(event) ?? []) cb(...args);
	};
	const emitCache = (event: string, ...args: unknown[]) => {
		for (const cb of cacheListeners.get(event) ?? []) cb(...args);
	};

	const addNote = (path: string, frontmatter: Record<string, unknown>, body = '', listItems?: Array<{ task?: string }>) => {
		const parts = path.split('/');
		const filename = parts.pop()!;
		const folder = parts.join('/');
		const file: VaultFileLike = {
			path,
			basename: filename.replace(/\.md$/, ''),
			extension: 'md',
			parent: { path: folder || '/' },
			stat: { ctime: 1000, mtime: 2000 },
		};
		files.set(path, { file, frontmatter: { ...frontmatter }, body, listItems });
		return file;
	};

	const app: ObsidianHostAppLike = {
		vault: {
			getMarkdownFiles: () => Array.from(files.values()).map((v) => v.file),
			getAbstractFileByPath: (path) => files.get(path)?.file ?? null,
			cachedRead: async (file) => files.get(file.path)?.body ?? '',
			create: async (path, data) => {
				const f = addNote(path, {}, data);
				emitVault('create', f);
				return f;
			},
			createFolder: async () => undefined,
			trash: async (file) => {
				files.delete(file.path);
				emitVault('delete', file);
			},
			delete: async (file) => {
				files.delete(file.path);
				emitVault('delete', file);
			},
			on: ((name: string, cb: (...args: never[]) => void): EventRefLike => {
				if (!vaultListeners.has(name)) vaultListeners.set(name, new Set());
				vaultListeners.get(name)!.add(cb as (...args: unknown[]) => void);
				return { name, cb };
			}) as ObsidianHostAppLike['vault']['on'],
			offref: (ref) => {
				const name = String(ref.name);
				vaultListeners.get(name)?.delete(ref.cb as (...args: unknown[]) => void);
			},
		},
		metadataCache: {
			getFileCache: (file): FileCacheLike | null => {
				const entry = files.get(file.path);
				if (!entry) return null;
				return {
					frontmatter: { ...entry.frontmatter },
					listItems: entry.listItems,
				};
			},
			on: ((name: string, cb: (...args: never[]) => void): EventRefLike => {
				if (!cacheListeners.has(name)) cacheListeners.set(name, new Set());
				cacheListeners.get(name)!.add(cb as (...args: unknown[]) => void);
				return { name, cb };
			}) as ObsidianHostAppLike['metadataCache']['on'],
			offref: (ref) => {
				const name = String(ref.name);
				cacheListeners.get(name)?.delete(ref.cb as (...args: unknown[]) => void);
			},
		},
		fileManager: {
			processFrontMatter: async (file, fn) => {
				if (writeDelayMs > 0) {
					await new Promise((r) => setTimeout(r, writeDelayMs));
				}
				if (failNextWrite) {
					failNextWrite = false;
					throw new Error('Simulated disk I/O error');
				}
				const entry = files.get(file.path);
				if (!entry) throw new Error('missing');
				fn(entry.frontmatter);
				writeLog.push(JSON.stringify(entry.frontmatter));
				emitCache('changed', file);
			},
			renameFile: async (file, newPath) => {
				const oldPath = file.path;
				const entry = files.get(oldPath)!;
				files.delete(oldPath);
				const parts = newPath.split('/');
				const filename = parts.pop()!;
				entry.file.path = newPath;
				entry.file.basename = filename.replace(/\.md$/, '');
				entry.file.parent = { path: parts.join('/') || '/' };
				files.set(newPath, entry);
				emitVault('rename', entry.file, oldPath);
			},
		},
	};

	return {
		app,
		addNote,
		writeLog,
		setFailNextWrite: (v: boolean) => {
			failNextWrite = v;
		},
		setWriteDelayMs: (ms: number) => {
			writeDelayMs = ms;
		},
	};
}

describe('ObsidianVaultAdapter', () => {
	it('scans records with zero file I/O and computes task progress from FileCache.listItems', () => {
		const mock = createMockObsidianApp();
		mock.addNote(
			'Tasks/Build.md',
			{ status: 'doing', urgent: true, important: true },
			'body',
			[{ task: 'x' }, { task: 'X' }, { task: ' ' }],
		);
		const adapter = new ObsidianVaultAdapter(mock.app);
		const snap = adapter.getSnapshot({ folders: ['Tasks'] });
		expect(snap).toHaveLength(1);
		expect(snap[0].computed.taskProgress).toEqual({ done: 2, total: 3, percent: 67 });
		adapter.dispose();
	});

	it('serializes concurrent patches to the same file via Per-File Write Queue and consumes echo cleanly', async () => {
		const mock = createMockObsidianApp();
		mock.addNote('Tasks/A.md', { status: 'todo', urgent: false, important: false });
		mock.setWriteDelayMs(10);

		const adapter = new ObsidianVaultAdapter(mock.app);
		const events: RecordEvent[] = [];
		adapter.subscribe({ folders: ['Tasks'] }, (ev) => events.push(ev));

		await Promise.all([
			adapter.patchRecord('Tasks/A.md', { urgent: true }),
			adapter.patchRecord('Tasks/A.md', { important: true }),
		]);

		expect(mock.writeLog).toHaveLength(2);
		expect(JSON.parse(mock.writeLog[1])).toEqual({ status: 'todo', urgent: true, important: true });
		expect(adapter.hasPendingEcho('Tasks/A.md')).toBe(false);
		expect(events.some((e) => e.type === 'upserted')).toBe(true);
		adapter.dispose();
	});

	it('clears pending echo and propagates error when processFrontMatter fails', async () => {
		const mock = createMockObsidianApp();
		mock.addNote('Tasks/A.md', { status: 'todo' });
		mock.setFailNextWrite(true);

		const adapter = new ObsidianVaultAdapter(mock.app);
		await expect(adapter.patchRecord('Tasks/A.md', { status: 'done' })).rejects.toThrow('Simulated disk I/O error');
		expect(adapter.hasPendingEcho('Tasks/A.md')).toBe(false);
		adapter.dispose();
	});

	it('propagates rename events with oldId and newId', async () => {
		const mock = createMockObsidianApp();
		mock.addNote('Tasks/Old.md', { status: 'todo' });
		const adapter = new ObsidianVaultAdapter(mock.app);
		const events: RecordEvent[] = [];
		adapter.subscribe({ folders: ['Tasks'] }, (ev) => events.push(ev));

		const newId = await adapter.renameRecord('Tasks/Old.md', 'NewName');
		expect(newId).toBe('Tasks/NewName.md');
		expect(events[0]).toMatchObject({
			type: 'renamed',
			oldId: 'Tasks/Old.md',
			newId: 'Tasks/NewName.md',
		});
		adapter.dispose();
	});
});
