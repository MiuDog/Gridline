import { describe, expect, it } from 'vitest';
import { PluginNodeStore, type PluginStorageLike } from '@adapters/PluginNodeStore';
import type { RecordEvent } from '@core/index';

function createMemoryStorage(): { storage: PluginStorageLike; files: Map<string, string> } {
	const files = new Map<string, string>();
	const dirs = new Set<string>();
	return {
		files,
		storage: {
			exists: async (p) => files.has(p) || dirs.has(p),
			read: async (p) => {
				const v = files.get(p);
				if (v === undefined) throw new Error('ENOENT');
				return v;
			},
			write: async (p, data) => {
				files.set(p, data);
			},
			mkdir: async (p) => {
				dirs.add(p);
			},
			list: async (dir) => {
				const prefix = dir.endsWith('/') ? dir : `${dir}/`;
				const matchedFiles = Array.from(files.keys()).filter((k) => k.startsWith(prefix));
				return { files: matchedFiles, folders: [] };
			},
			remove: async (p) => {
				files.delete(p);
			},
		},
	};
}

describe('PluginNodeStore (Shared Cross-Widget Node Pool, Full Undo & Data Protection)', () => {
	it('shares created and updated task nodes live across multiple independent widgets', async () => {
		const { storage, files } = createMemoryStorage();
		const store = new PluginNodeStore(storage, '.obsidian/plugins/gridline', '0.5.0');
		await store.load();

		const calendarEvents: RecordEvent[] = [];
		const matrixEvents: RecordEvent[] = [];
		const tableEvents: RecordEvent[] = [];

		store.subscribe({ folders: [] }, (ev) => calendarEvents.push(ev));
		store.subscribe({ folders: [] }, (ev) => matrixEvents.push(ev));
		store.subscribe({ folders: [] }, (ev) => tableEvents.push(ev));

		const created = await store.createRecord({
			title: 'Ship [[Gridline 0.5.0]]',
			properties: { due: '2026-12-05', status: 'todo' },
		});

		expect(calendarEvents).toHaveLength(1);
		expect(matrixEvents).toHaveLength(1);
		expect(tableEvents).toHaveLength(1);
		expect(created.computed.outlinks).toEqual(['Gridline 0.5.0']);

		await store.patchRecord(created.id, { x: 75, y: 80, urgent: true, important: true });
		await store.flushSave();

		const reloaded = new PluginNodeStore(storage, '.obsidian/plugins/gridline', '0.5.0');
		await reloaded.load();
		const snap = reloaded.getSnapshot({ folders: [] });
		expect(snap).toHaveLength(1);
		expect(snap[0].name).toBe('Ship [[Gridline 0.5.0]]');
		expect(snap[0].properties).toMatchObject({
			due: '2026-12-05',
			x: 75,
			y: 80,
			urgent: true,
			important: true,
		});
		expect(files.has('.obsidian/plugins/gridline/nodes.json')).toBe(true);

		store.dispose();
		reloaded.dispose();
	});

	it('supports full-CRUD Ctrl+Z Undo & Redo across Create, Rename, Patch, Body Edit, and Delete', async () => {
		const { storage } = createMemoryStorage();
		const store = new PluginNodeStore(storage, '.obsidian/plugins/gridline', '0.5.0');
		await store.load();

		const n1 = await store.createRecord({ title: 'Original Task', properties: { status: 'todo' } });
		await store.renameRecord(n1.id, 'Renamed Task');
		await store.patchRecord(n1.id, { status: 'doing', x: 50, y: 60 }, 'Move to Do Now');
		await store.writeNoteBody(n1.id, '- [ ] Important note');
		await store.deleteRecordsBatch([n1.id]);

		expect(store.getSnapshot({ folders: [] })).toHaveLength(0);

		// 1. Undo Delete -> restores exact node, properties, and body!
		await store.undo();
		const afterUndoDelete = store.getSnapshot({ folders: [] });
		expect(afterUndoDelete).toHaveLength(1);
		expect(afterUndoDelete[0].name).toBe('Renamed Task');
		expect(afterUndoDelete[0].properties).toMatchObject({ status: 'doing', x: 50, y: 60 });
		expect(await store.readNoteBody(n1.id)).toBe('- [ ] Important note');

		// 2. Undo Body Edit
		await store.undo();
		expect(await store.readNoteBody(n1.id)).toBe('');

		// 3. Undo Patch
		await store.undo();
		expect(store.getSnapshot({ folders: [] })[0].properties.status).toBe('todo');

		// 4. Undo Rename
		await store.undo();
		expect(store.getSnapshot({ folders: [] })[0].name).toBe('Original Task');

		// 5. Undo Create
		await store.undo();
		expect(store.getSnapshot({ folders: [] })).toHaveLength(0);

		// Redo Create + Rename
		await store.redo();
		await store.redo();
		expect(store.getSnapshot({ folders: [] })[0].name).toBe('Renamed Task');

		store.dispose();
	});

	it('self-heals from nodes.backup.json if nodes.json is truncated or corrupted', async () => {
		const { storage, files } = createMemoryStorage();
		const store = new PluginNodeStore(storage, '.obsidian/plugins/gridline', '0.5.0');
		await store.load();

		await store.createRecord({ title: 'Critical Task 1' });
		await store.flushSave();
		await store.createRecord({ title: 'Critical Task 2' });
		await store.flushSave();

		// Simulate power loss corrupting primary nodes.json
		files.set('.obsidian/plugins/gridline/nodes.json', '{"schemaVersion":1,"nodes":[CORRUPT');

		const recovered = new PluginNodeStore(storage, '.obsidian/plugins/gridline', '0.5.0');
		await recovered.load();
		expect(recovered.wasRecoveredFromBackup).toBe(true);
		expect(recovered.getSnapshot({ folders: [] }).length).toBeGreaterThanOrEqual(1);

		store.dispose();
		recovered.dispose();
	});

	it('creates an automatic pre-upgrade backup snapshot when pluginVersion changes and guards against empty pre-load overwrite', async () => {
		const { storage, files } = createMemoryStorage();
		const oldStore = new PluginNodeStore(storage, '.obsidian/plugins/gridline', '0.4.0');
		await oldStore.load();
		await oldStore.createRecord({ title: 'Survives Upgrade' });
		await oldStore.flushSave();

		// Guard: calling flushSave before load() must NOT wipe nodes.json
		const uninitialized = new PluginNodeStore(storage, '.obsidian/plugins/gridline', '0.5.0');
		await uninitialized.flushSave();
		expect(files.get('.obsidian/plugins/gridline/nodes.json')).toContain('Survives Upgrade');

		// Now load with new version 0.5.0 -> creates pre-0.5.0 backup snapshot automatically
		await uninitialized.load();
		const backupKeys = Array.from(files.keys()).filter((k) =>
			k.includes('/backups/nodes-') && k.includes('pre-0.5.0.json'),
		);
		expect(backupKeys).toHaveLength(1);
		expect(uninitialized.getSnapshot({ folders: [] })[0].name).toBe('Survives Upgrade');

		oldStore.dispose();
		uninitialized.dispose();
	});

	it('isolates widget nodes by default and supports explicit cross-widget referencing + safe unlink', async () => {
		const { storage } = createMemoryStorage();
		const store = new PluginNodeStore(storage, '.obsidian/plugins/gridline', '0.6.0');
		await store.load();

		// Create a node inside Matrix widget -> must NOT leak into Calendar widget
		const matrixNode = await store.createRecord({
			title: '段考準備',
			widgetId: 'matrix-1',
			properties: { x: 60, y: 70 },
		});

		expect(store.getSnapshot({ folders: [], widgetId: 'matrix-1', widgetType: 'matrix' })).toHaveLength(1);
		expect(store.getSnapshot({ folders: [], widgetId: 'cal-1', widgetType: 'calendar' })).toHaveLength(0);

		// Explicitly reference it into Calendar on 2026-12-10
		await store.referenceNodeInWidget(matrixNode.id, 'cal-1', { due: '2026-12-10' });
		const calSnap = store.getSnapshot({ folders: [], widgetId: 'cal-1', widgetType: 'calendar' });
		expect(calSnap).toHaveLength(1);
		expect(calSnap[0].properties.due).toBe('2026-12-10');

		// Removing from Calendar unlinks only Calendar, preserving node in Matrix!
		await store.deleteRecordsBatch([matrixNode.id], true, 'cal-1');
		expect(store.getSnapshot({ folders: [], widgetId: 'cal-1', widgetType: 'calendar' })).toHaveLength(0);
		expect(store.getSnapshot({ folders: [], widgetId: 'matrix-1', widgetType: 'matrix' })).toHaveLength(1);

		// Ctrl+Z restores the Calendar reference!
		await store.undo();
		expect(store.getSnapshot({ folders: [], widgetId: 'cal-1', widgetType: 'calendar' })).toHaveLength(1);

		store.dispose();
	});
});
