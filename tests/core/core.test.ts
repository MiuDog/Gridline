import { describe, expect, it } from 'vitest';
import {
	UndoManager,
	applyOverlayToRecord,
	buildMergedSchema,
	buildPatchForProperty,
	classifyMatrixRecords,
	computeAggregation,
	computeQuadrantWritePatch,
	createDefaultWorkspaceConfig,
	createEisenhowerMatrixView,
	createImpactEffortMatrixView,
	createInsertableSnippet,
	createPatchTransaction,
	createSchemaMap,
	createWidgetReferenceSnippet,
	evaluateFilterGroup,
	extractDefaultsFromFilter,
	getPropertyValue,
	groupRecords,
	matchesScope,
	normalizeCalendarUrl,
	parseGridlineCodeBlock,
	parseIcsFeed,
	parseWidgetReferenceId,
	replaceCodeBlockInMarkdown,
	serializeGridlineCodeBlock,
	sortRecords,
	type MatrixViewConfig,
	type PropertySchema,
	type RecordItem,
} from '@core/index';

function makeRecord(overrides: Partial<RecordItem> & { id: string; name: string }): RecordItem {
	return {
		path: overrides.path ?? overrides.id,
		folder: overrides.folder ?? 'Tasks',
		ctime: overrides.ctime ?? 1700000000000,
		mtime: overrides.mtime ?? 1700000100000,
		tags: overrides.tags ?? [],
		properties: overrides.properties ?? {},
		computed: overrides.computed ?? {
			taskProgress: { done: 0, total: 0, percent: 0 },
			outlinks: [],
		},
		...overrides,
	};
}

describe('SchemaEngine', () => {
	it('merges explicit schema with inferred properties and preserves leading title', () => {
		const records = [
			makeRecord({
				id: 'Tasks/A.md',
				name: 'A',
				properties: {
					status: 'doing',
					urgent: true,
					estimate: 4,
					start: '2026-12-01',
					due: '2026-12-05',
					project: ['[[Gridline]]'],
					homepage: 'https://obsidian.md',
				},
			}),
			makeRecord({
				id: 'Tasks/B.md',
				name: 'B',
				properties: {
					status: 'done',
					urgent: false,
					estimate: 2,
					project: ['[[FlatExplorer]]'],
				},
			}),
		];

		const explicit: PropertySchema[] = [
			{ id: 'schedule', label: 'Schedule', type: 'date_range', rangeKeys: { startKey: 'start', endKey: 'due' } },
		];

		const merged = buildMergedSchema(explicit, records);
		expect(merged[0].id).toBe('title');
		expect(merged.find((s) => s.id === 'schedule')?.type).toBe('date_range');
		// start and due are covered by schedule, so they should not be duplicated as inferred
		expect(merged.find((s) => s.id === 'start')).toBeUndefined();
		expect(merged.find((s) => s.id === 'due')).toBeUndefined();
		expect(merged.find((s) => s.id === 'urgent')?.type).toBe('checkbox');
		expect(merged.find((s) => s.id === 'estimate')?.type).toBe('number');
		expect(merged.find((s) => s.id === 'project')?.type).toBe('relation');
		expect(merged.find((s) => s.id === 'homepage')?.type).toBe('url');
		expect(merged.find((s) => s.id === 'status')?.type).toBe('select');
	});

	it('reads and writes date_range as flat dual frontmatter keys', () => {
		const schema: PropertySchema = {
			id: 'schedule',
			label: 'Schedule',
			type: 'date_range',
			rangeKeys: { startKey: 'start', endKey: 'due' },
		};
		const rec = makeRecord({
			id: 'Tasks/A.md',
			name: 'A',
			properties: { start: '2026-12-01', due: '2026-12-10' },
		});
		expect(getPropertyValue(rec, schema)).toEqual({ start: '2026-12-01', end: '2026-12-10' });
		expect(buildPatchForProperty(schema, { start: '2026-12-02', end: '2026-12-12' })).toEqual({
			start: '2026-12-02',
			due: '2026-12-12',
		});
	});

	it('normalizes relation values to standard wikilinks', () => {
		const schema: PropertySchema = { id: 'project', key: 'project', label: 'Project', type: 'relation' };
		expect(buildPatchForProperty(schema, ['Gridline', '[[FlatExplorer]]', 'Gridline'])).toEqual({
			project: ['[[Gridline]]', '[[FlatExplorer]]'],
		});
	});
});

describe('QueryPipeline', () => {
	const ws = createDefaultWorkspaceConfig();
	const schemaMap = createSchemaMap(ws.schema);

	const records = [
		makeRecord({
			id: 'Tasks/Alpha.md',
			name: 'Alpha',
			folder: 'Tasks',
			tags: ['product', 'phase-1'],
			properties: { status: 'doing', priority: 'high', urgent: true, important: true, effort: 5, impact: 5, due: '2026-12-03' },
		}),
		makeRecord({
			id: 'Tasks/Beta.md',
			name: 'Beta',
			folder: 'Tasks/Sub',
			tags: ['engineering'],
			properties: { status: 'todo', priority: 'medium', urgent: false, important: true, effort: 2, impact: 4, due: '2026-12-08' },
		}),
		makeRecord({
			id: 'Tasks/Gamma.md',
			name: 'Gamma',
			folder: 'Tasks',
			tags: ['personal'],
			properties: { status: 'done', priority: 'low', urgent: true, important: false, effort: 1, impact: 2, due: '2026-11-28' },
		}),
		makeRecord({
			id: 'Tasks/Unclassified.md',
			name: 'Unclassified',
			folder: 'Tasks',
			properties: { status: 'todo', urgent: true },
		}),
		makeRecord({
			id: '_gridline/config.md',
			name: 'config',
			folder: '_gridline',
			properties: { status: 'todo' },
		}),
	];

	it('filters by scope and excludes _gridline by default', () => {
		const matched = records.filter((r) => matchesScope(r, { folders: ['Tasks'] }));
		expect(matched.map((r) => r.name)).toEqual(['Alpha', 'Beta', 'Gamma', 'Unclassified']);
		expect(matchesScope(records[4], { folders: [] })).toBe(false);
	});

	it('evaluates nested AND/OR filter groups and relative dates', () => {
		const now = new Date(2026, 11, 3, 10, 0, 0); // 2026-12-03
		const filter = {
			kind: 'group' as const,
			id: 'root',
			combinator: 'and' as const,
			rules: [
				{
					kind: 'group' as const,
					id: 'sub',
					combinator: 'or' as const,
					rules: [
						{ kind: 'condition' as const, id: 'c1', propertyId: 'status', operator: 'eq' as const, value: 'doing' },
						{ kind: 'condition' as const, id: 'c2', propertyId: 'status', operator: 'eq' as const, value: 'todo' },
					],
				},
				{
					kind: 'condition' as const,
					id: 'c3',
					propertyId: 'due',
					operator: 'date_within' as const,
					value: { relative: 'next_7_days' as const },
				},
			],
		};
		const hit = records.filter((r) => evaluateFilterGroup(r, filter, schemaMap, now));
		expect(hit.map((r) => r.name)).toEqual(['Alpha', 'Beta']);
	});

	it('sorts by select option order and places nulls last', () => {
		const sorted = sortRecords(
			records.slice(0, 4),
			[{ propertyId: 'priority', direction: 'asc', nulls: 'last' }],
			schemaMap,
		);
		expect(sorted.map((r) => r.name)).toEqual(['Alpha', 'Beta', 'Gamma', 'Unclassified']);
	});

	it('groups records and computes aggregations', () => {
		const groups = groupRecords(
			records.slice(0, 4),
			{ propertyId: 'status', sortDirection: 'asc' },
			schemaMap,
		);
		expect(groups.map((g) => `${g.key}:${g.records.length}`)).toEqual(['todo:2', 'doing:1', 'done:1']);
		expect(computeAggregation(records.slice(0, 4), schemaMap.get('effort')!, 'sum').value).toBe(8);
		expect(computeAggregation(records.slice(0, 4), schemaMap.get('urgent')!, 'percent_checked').formatted).toBe('75%');
	});

	it('extracts top-level AND eq defaults for smart record creation', () => {
		const defaults = extractDefaultsFromFilter(
			{
				kind: 'group',
				id: 'g1',
				combinator: 'and',
				rules: [
					{ kind: 'condition', id: 'r1', propertyId: 'status', operator: 'eq', value: 'todo' },
					{ kind: 'condition', id: 'r2', propertyId: 'important', operator: 'eq', value: true },
				],
			},
			schemaMap,
		);
		expect(defaults).toEqual({ status: 'todo', important: true });
	});

	it('classifies records and computes dual-field write patches for boolean, threshold, and option_bucket matrices', () => {
		const eisenhower = createEisenhowerMatrixView();
		const res1 = classifyMatrixRecords(records.slice(0, 4), eisenhower, schemaMap);
		expect(res1.quadrants.q1_highX_highY.map((r) => r.name)).toEqual(['Alpha']);
		expect(res1.quadrants.q2_lowX_highY.map((r) => r.name)).toEqual(['Beta']);
		expect(res1.quadrants.q3_highX_lowY.map((r) => r.name)).toEqual(['Gamma']);
		expect(res1.unassigned.map((r) => r.name)).toEqual(['Unclassified']);
		expect(computeQuadrantWritePatch('q2_lowX_highY', eisenhower, schemaMap)).toEqual({
			urgent: false,
			important: true,
		});

		const impact = createImpactEffortMatrixView();
		const res2 = classifyMatrixRecords(records.slice(0, 3), impact, schemaMap);
		expect(res2.quadrants.q1_highX_highY.map((r) => r.name)).toEqual(['Alpha']);
		expect(res2.quadrants.q2_lowX_highY.map((r) => r.name)).toEqual(['Beta']);
		expect(res2.quadrants.q4_lowX_lowY.map((r) => r.name)).toEqual(['Gamma']);
		expect(computeQuadrantWritePatch('q2_lowX_highY', impact, schemaMap)).toEqual({
			effort: 2,
			impact: 5,
		});

		const bucketMatrix: MatrixViewConfig = {
			...eisenhower,
			xAxis: {
				propertyId: 'priority',
				label: 'Priority',
				mode: 'option_bucket',
				buckets: {
					highValues: ['high'],
					lowValues: ['medium', 'low'],
					highWriteValue: 'high',
					lowWriteValue: 'low',
				},
				highLabel: 'High',
				lowLabel: 'Normal',
			},
			yAxis: {
				propertyId: 'status',
				label: 'Status',
				mode: 'option_bucket',
				buckets: {
					highValues: ['doing', 'blocked'],
					lowValues: ['todo', 'done'],
					highWriteValue: 'doing',
					lowWriteValue: 'todo',
				},
				highLabel: 'Active',
				lowLabel: 'Idle',
			},
		};
		const res3 = classifyMatrixRecords(records.slice(0, 3), bucketMatrix, schemaMap);
		expect(res3.quadrants.q1_highX_highY.map((r) => r.name)).toEqual(['Alpha']);
		expect(res3.quadrants.q4_lowX_lowY.map((r) => r.name)).toEqual(['Beta', 'Gamma']);
		expect(computeQuadrantWritePatch('q1_highX_highY', bucketMatrix, schemaMap)).toEqual({
			priority: 'high',
			status: 'doing',
		});
	});
});

describe('MutationEngine & UndoManager', () => {
	it('bundles dual-field mutations into one undoable transaction and remaps renamed paths', () => {
		const rec = makeRecord({
			id: 'Tasks/Alpha.md',
			name: 'Alpha',
			properties: { urgent: false, important: false },
		});
		const tx = createPatchTransaction(rec, { urgent: true, important: true }, 'Move to Do Now');
		const undo = new UndoManager();
		undo.push(tx);

		const optimistic = applyOverlayToRecord(rec, tx.entries[0].forward);
		expect(optimistic.properties).toEqual({ urgent: true, important: true });

		undo.remapRecordId('Tasks/Alpha.md', 'Tasks/Alpha-Renamed.md');
		const popped = undo.popUndo();
		expect(popped?.entries[0].recordId).toBe('Tasks/Alpha-Renamed.md');
		expect(popped?.entries[0].inverse).toEqual({ urgent: false, important: false });

		const redone = undo.popRedo();
		expect(redone?.entries[0].forward).toEqual({ urgent: true, important: true });
	});
});

describe('ConfigSerializer (Inline Note Blocks)', () => {
	it('parses and round-trips self-contained ```gridline YAML blocks', () => {
		const parsed = parseGridlineCodeBlock(`
type: matrix
preset: eisenhower
title: "Sprint Matrix"
maxHeight: 480
toolbar: full
source:
  folders: ["Projects/Gridline"]
  tags: ["task"]
`);
		expect(parsed.config.source.folders).toEqual(['Projects/Gridline']);
		expect(parsed.config.views[0].type).toBe('matrix');
		expect(parsed.config.views[0].name).toBe('Sprint Matrix');
		expect(parsed.options).toEqual({
			height: undefined,
			maxHeight: 480,
			toolbar: 'full',
		});

		const serialized = serializeGridlineCodeBlock(parsed.config, parsed.options);
		const reparsed = parseGridlineCodeBlock(serialized);
		expect(reparsed.config.views[0].type).toBe('matrix');
		expect(reparsed.config.views[0].name).toBe('Sprint Matrix');
		expect(reparsed.config.source.folders).toEqual(['Projects/Gridline']);
		expect(reparsed.options.maxHeight).toBe(480);
	});

	it('replaces only the interior of the targeted ```gridline fence inside a Markdown note', () => {
		const note = [
			'# Weekly Note',
			'',
			'```gridline',
			'type: table',
			'title: Old Title',
			'```',
			'',
			'Paragraph below stays untouched.',
		].join('\n');

		const updated = replaceCodeBlockInMarkdown(note, 2, 5, 'type: table\ntitle: New Title');
		expect(updated).toBe(
			[
				'# Weekly Note',
				'',
				'```gridline',
				'type: table',
				'title: New Title',
				'```',
				'',
				'Paragraph below stays untouched.',
			].join('\n'),
		);

		// Refuses to touch non-gridline fences
		expect(replaceCodeBlockInMarkdown(note, 0, 2, 'bad')).toBeNull();
		expect(createInsertableSnippet('eisenhower')).toContain('preset: eisenhower');
		expect(createInsertableSnippet('calendar')).toContain('type: calendar');
	});

	it('defaults new blocks to inline plain-text mode with empty items (never dumps vault files)', () => {
		const freshTable = parseGridlineCodeBlock('type: table\ntitle: Tasks\n');
		expect(freshTable.config.dataMode).toBe('inline');
		expect(freshTable.config.items).toEqual([]);

		const freshCal = parseGridlineCodeBlock('type: calendar\ntitle: Schedule\n');
		expect(freshCal.config.dataMode).toBe('inline');
		expect(freshCal.config.views[0].type).toBe('calendar');

		const optInVault = parseGridlineCodeBlock('type: table\nsource:\n  folders: ["Projects"]\n');
		expect(optInVault.config.dataMode).toBe('vault');

		const refSnippet = createWidgetReferenceSnippet('calendar-abc123');
		expect(refSnippet).toContain('id: calendar-abc123');
		expect(parseWidgetReferenceId('id: calendar-abc123\n')).toBe('calendar-abc123');
	});
});

describe('ICS External Calendar Parser', () => {
	it('parses all-day and timed VEVENT entries with folded lines and webcal URLs', () => {
		expect(normalizeCalendarUrl('webcal://p12-caldav.icloud.com/test.ics')).toBe(
			'https://p12-caldav.icloud.com/test.ics',
		);

		const sampleIcs = [
			'BEGIN:VCALENDAR',
			'VERSION:2.0',
			'BEGIN:VEVENT',
			'UID:evt-1@example.com',
			'DTSTART;VALUE=DATE:20261205',
			'SUMMARY:Product Launch\\, Phase 1',
			'LOCATION:Taipei',
			'END:VEVENT',
			'BEGIN:VEVENT',
			'UID:evt-2@example.com',
			'DTSTART;TZID=Asia/Taipei:20261206T143000',
			'DTEND;TZID=Asia/Taipei:20261206T153000',
			'SUMMARY:Design Sync',
			'DESCRIPTION:Review Gridline',
			'  and MicroStereo',
			'END:VEVENT',
			'END:VCALENDAR',
		].join('\r\n');

		const events = parseIcsFeed(sampleIcs, {
			id: 'ext-1',
			name: 'Google Work',
			color: 'purple',
		});

		expect(events).toHaveLength(2);
		expect(events[0]).toMatchObject({
			uid: 'evt-1@example.com',
			date: '2026-12-05',
			allDay: true,
			title: 'Product Launch, Phase 1',
			location: 'Taipei',
		});
		expect(events[1]).toMatchObject({
			uid: 'evt-2@example.com',
			date: '2026-12-06',
			startTime: '14:30',
			endTime: '15:30',
			allDay: false,
			description: 'Review Gridline and MicroStereo',
		});
	});
});
