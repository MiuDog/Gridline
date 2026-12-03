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
		},
	};
}

describe('PluginNodeStore (Shared Cross-Widget Node Pool)', () => {
	it('shares created and updated task nodes live across multiple independent widgets', async () => {
		const { storage, files } = createMemoryStorage();
		const store = new PluginNodeStore(storage, '.obsidian/plugins/gridline');
		await store.load();

		const calendarEvents: RecordEvent[] = [];
		const matrixEvents: RecordEvent[] = [];
		const tableEvents: RecordEvent[] = [];

		store.subscribe({ folders: [] }, (ev) => calendarEvents.push(ev));
		store.subscribe({ folders: [] }, (ev) => matrixEvents.push(ev));
		store.subscribe({ folders: [] }, (ev) => tableEvents.push(ev));

		// Create a task in Calendar
		const created = await store.createRecord({
			title: 'Ship [[Gridline 0.4.0]]',
			properties: { due: '2026-12-05', status: 'todo' },
		});

		// Instantly visible in Calendar, Matrix, and Table
		expect(calendarEvents).toHaveLength(1);
		expect(matrixEvents).toHaveLength(1);
		expect(tableEvents).toHaveLength(1);
		expect(created.computed.outlinks).toEqual(['Gridline 0.4.0']);

		// Drag on Matrix updates coordinates -> live-synced to Table & Calendar
		await store.patchRecord(created.id, { x: 75, y: 80, urgent: true, important: true });
		await store.flushSave();

		// Reload from disk to verify persistence in plugin folder
		const reloaded = new PluginNodeStore(storage, '.obsidian/plugins/gridline');
		await reloaded.load();
		const snap = reloaded.getSnapshot({ folders: [] });
		expect(snap).toHaveLength(1);
		expect(snap[0].name).toBe('Ship [[Gridline 0.4.0]]');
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

	it('migrates legacy per-widget inline items cleanly into shared nodes.json', async () => {
		const { storage } = createMemoryStorage();
		const store = new PluginNodeStore(storage, '.obsidian/plugins/gridline');
		await store.load();

		const count = await store.importLegacyItems([
			{ title: 'Legacy Task A', status: 'doing', due: '2026-12-04' },
			{ title: 'Legacy Task B', status: 'todo' },
		]);
		expect(count).toBe(2);
		expect(store.getSnapshot({ folders: [] }).map((r) => r.name)).toEqual([
			'Legacy Task A',
			'Legacy Task B',
		]);

		store.dispose();
	});
});
