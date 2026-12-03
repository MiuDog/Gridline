import { describe, expect, it } from 'vitest';
import { createDefaultWorkspaceConfig } from '@core/index';
import { MockDataSourceAdapter } from '@adapters/MockDataSourceAdapter';
import { createWorkspaceStore } from '@ui/store/createWorkspaceStore';

describe('WorkspaceStore', () => {
	it('applies optimistic multi-field patches and supports transactional undo/redo', async () => {
		const adapter = new MockDataSourceAdapter({ persistToStorage: false });
		const config = createDefaultWorkspaceConfig();
		const store = createWorkspaceStore({ adapter, initialConfig: config });

		const initial = store.getState().getEffectiveRecords();
		expect(initial.length).toBeGreaterThan(5);

		const target = initial.find((r) => r.properties.urgent === false && r.properties.important === true)!;
		expect(target).toBeDefined();

		await store.getState().applyRecordPatch(
			target.id,
			{ urgent: true, important: true },
			'Move to Do Now',
		);

		let updated = store.getState().getEffectiveRecords().find((r) => r.id === target.id)!;
		expect(updated.properties.urgent).toBe(true);
		expect(updated.properties.important).toBe(true);
		expect(store.getState().canUndo).toBe(true);

		await store.getState().undo();
		updated = store.getState().getEffectiveRecords().find((r) => r.id === target.id)!;
		expect(updated.properties.urgent).toBe(false);
		expect(updated.properties.important).toBe(true);
		expect(store.getState().canRedo).toBe(true);

		await store.getState().redo();
		updated = store.getState().getEffectiveRecords().find((r) => r.id === target.id)!;
		expect(updated.properties.urgent).toBe(true);

		store.getState().dispose();
	});

	it('inherits active eq filters when creating a new record and opens Side Peek', async () => {
		const adapter = new MockDataSourceAdapter({ persistToStorage: false });
		const config = createDefaultWorkspaceConfig();
		config.views[0].filter = {
			kind: 'group',
			id: 'root',
			combinator: 'and',
			rules: [
				{ kind: 'condition', id: 'c1', propertyId: 'priority', operator: 'eq', value: 'high' },
			],
		};
		const store = createWorkspaceStore({ adapter, initialConfig: config });
		const created = await store.getState().createNewRecord({ title: 'Filtered Task' });

		expect(created).not.toBeNull();
		expect(created?.properties.priority).toBe('high');
		expect(store.getState().sidePeekRecordId).toBe(created?.id);

		store.getState().dispose();
	});
});
