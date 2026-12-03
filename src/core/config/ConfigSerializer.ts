import yaml from 'js-yaml';
import type {
	DataSourceScope,
	FilterGroup,
	MatrixAxisConfig,
	MatrixViewConfig,
	PropertySchema,
	QuadrantKey,
	QuadrantMeta,
	SortRule,
	TableColumnConfig,
	TableGroupConfig,
	TableViewConfig,
	ViewConfig,
	WorkspaceConfig,
} from '../contracts/types';

export type ToolbarMode = 'full' | 'minimal' | 'hidden';

export interface GridlineBlockOptions {
	height?: number;
	maxHeight?: number;
	toolbar: ToolbarMode;
}

export interface ParsedInlineBlock {
	config: WorkspaceConfig;
	options: GridlineBlockOptions;
}

export function getDefaultProductivitySchema(): PropertySchema[] {
	return [
		{ id: 'title', label: 'Task', type: 'title' },
		{
			id: 'status',
			key: 'status',
			label: 'Status',
			type: 'select',
			options: [
				{ value: 'todo', label: 'Todo', color: 'gray' },
				{ value: 'doing', label: 'Doing', color: 'blue' },
				{ value: 'blocked', label: 'Blocked', color: 'red' },
				{ value: 'done', label: 'Done', color: 'green' },
			],
		},
		{
			id: 'priority',
			key: 'priority',
			label: 'Priority',
			type: 'select',
			options: [
				{ value: 'high', label: 'High', color: 'red' },
				{ value: 'medium', label: 'Medium', color: 'orange' },
				{ value: 'low', label: 'Low', color: 'gray' },
			],
		},
		{ id: 'urgent', key: 'urgent', label: 'Urgent', type: 'checkbox' },
		{ id: 'important', key: 'important', label: 'Important', type: 'checkbox' },
		{ id: 'impact', key: 'impact', label: 'Impact', type: 'number' },
		{ id: 'effort', key: 'effort', label: 'Effort', type: 'number' },
		{
			id: 'schedule',
			label: 'Schedule',
			type: 'date_range',
			rangeKeys: { startKey: 'start', endKey: 'due' },
		},
		{ id: 'due', key: 'due', label: 'Due', type: 'date' },
		{ id: 'taskProgress', label: 'Checklist', type: 'progress', progressSource: 'tasks' },
		{ id: 'project', key: 'project', label: 'Project', type: 'relation' },
		{
			id: 'tags',
			key: 'tags',
			label: 'Tags',
			type: 'multi_select',
			options: [
				{ value: 'product', color: 'purple' },
				{ value: 'engineering', color: 'blue' },
				{ value: 'personal', color: 'green' },
				{ value: 'planning', color: 'yellow' },
				{ value: 'design', color: 'pink' },
			],
		},
	];
}

export function createDefaultTableView(
	id = 'view-table',
	name = 'Table',
	schemas?: PropertySchema[],
): TableViewConfig {
	const cols: TableColumnConfig[] = (schemas ?? getDefaultProductivitySchema()).map((s) => ({
		propertyId: s.id,
		width:
			s.id === 'title'
				? 240
				: s.type === 'date_range'
					? 170
					: s.type === 'checkbox'
						? 86
						: 124,
		visible: !['urgent', 'important', 'impact', 'effort', 'schedule'].includes(s.id),
		aggregation:
			s.id === 'title'
				? ('count' as const)
				: s.type === 'number'
					? ('sum' as const)
					: ('none' as const),
	}));

	return {
		id,
		name,
		type: 'table',
		icon: 'table',
		sorts: [{ propertyId: 'due', direction: 'asc', nulls: 'last' }],
		visibleProperties: cols.filter((c) => c.visible).map((c) => c.propertyId),
		columns: cols,
		rowHeight: 'normal',
		freezeFirstColumn: true,
	};
}

export function createEisenhowerMatrixView(
	id = 'view-matrix-eisenhower',
	name = 'Eisenhower 2×2',
): MatrixViewConfig {
	return {
		id,
		name,
		type: 'matrix',
		icon: 'layout-grid',
		sorts: [{ propertyId: 'due', direction: 'asc', nulls: 'last' }],
		visibleProperties: ['status', 'priority', 'due', 'taskProgress'],
		xAxis: {
			propertyId: 'urgent',
			label: 'Urgency',
			mode: 'boolean',
			highLabel: 'Urgent',
			lowLabel: 'Not Urgent',
		},
		yAxis: {
			propertyId: 'important',
			label: 'Importance',
			mode: 'boolean',
			highLabel: 'Important',
			lowLabel: 'Not Important',
		},
		quadrants: {
			q1_highX_highY: {
				title: 'Do Now',
				subtitle: 'Important & Urgent',
				color: 'red',
				wipLimit: 4,
			},
			q2_lowX_highY: {
				title: 'Schedule',
				subtitle: 'Important, Not Urgent',
				color: 'blue',
			},
			q3_highX_lowY: {
				title: 'Delegate',
				subtitle: 'Urgent, Not Important',
				color: 'orange',
			},
			q4_lowX_lowY: {
				title: 'Eliminate / Later',
				subtitle: 'Neither Urgent nor Important',
				color: 'gray',
			},
		},
		cardProperties: ['status', 'priority', 'due', 'taskProgress'],
		showUnassignedTray: true,
	};
}

export function createImpactEffortMatrixView(
	id = 'view-matrix-impact',
	name = 'Impact × Effort',
): MatrixViewConfig {
	return {
		id,
		name,
		type: 'matrix',
		icon: 'target',
		sorts: [{ propertyId: 'impact', direction: 'desc', nulls: 'last' }],
		visibleProperties: ['status', 'impact', 'effort', 'due'],
		xAxis: {
			propertyId: 'effort',
			label: 'Effort',
			mode: 'threshold',
			threshold: {
				operator: '>',
				cutoff: 3,
				highWriteValue: 5,
				lowWriteValue: 2,
			},
			highLabel: 'High Effort (>3)',
			lowLabel: 'Low Effort (≤3)',
		},
		yAxis: {
			propertyId: 'impact',
			label: 'Impact',
			mode: 'threshold',
			threshold: {
				operator: '>=',
				cutoff: 4,
				highWriteValue: 5,
				lowWriteValue: 2,
			},
			highLabel: 'High Impact (≥4)',
			lowLabel: 'Low Impact (<4)',
		},
		quadrants: {
			q1_highX_highY: {
				title: 'Major Projects',
				subtitle: 'High Impact · High Effort',
				color: 'purple',
			},
			q2_lowX_highY: {
				title: 'Quick Wins',
				subtitle: 'High Impact · Low Effort',
				color: 'green',
			},
			q3_highX_lowY: {
				title: 'Thankless Tasks',
				subtitle: 'Low Impact · High Effort',
				color: 'orange',
			},
			q4_lowX_lowY: {
				title: 'Fill-Ins',
				subtitle: 'Low Impact · Low Effort',
				color: 'gray',
			},
		},
		cardProperties: ['status', 'impact', 'effort', 'project'],
		showUnassignedTray: true,
	};
}

export function createDefaultWorkspaceConfig(
	id = 'inline-block',
	title = 'Gridline',
	source?: Partial<DataSourceScope>,
): WorkspaceConfig {
	const schema = getDefaultProductivitySchema();
	const tableView = createDefaultTableView('view-table', 'Table', schema);
	const eisenhowerView = createEisenhowerMatrixView('view-matrix-eisenhower', 'Eisenhower 2×2');
	const impactEffortView = createImpactEffortMatrixView('view-matrix-impact', 'Impact × Effort');

	return {
		schemaVersion: 1,
		id,
		title,
		source: {
			folders: source?.folders ?? [],
			excludeFolders: source?.excludeFolders ?? ['.obsidian'],
			tags: source?.tags ?? [],
			tagMode: source?.tagMode ?? 'any',
			requiredProperties: source?.requiredProperties ?? [],
			createInFolder: source?.createInFolder ?? '',
		},
		schema,
		views: [tableView, eisenhowerView, impactEffortView],
		defaultViewId: tableView.id,
	};
}

interface RawInlineBlockYaml {
	type?: 'table' | 'matrix';
	preset?: 'eisenhower' | 'impact-effort';
	title?: string;
	source?: Partial<DataSourceScope>;
	filter?: FilterGroup;
	sorts?: SortRule[];
	groupBy?: TableGroupConfig;
	columns?: TableColumnConfig[];
	freezeFirstColumn?: boolean;
	xAxis?: Partial<MatrixAxisConfig>;
	yAxis?: Partial<MatrixAxisConfig>;
	quadrants?: Partial<Record<QuadrantKey, QuadrantMeta>>;
	cardProperties?: string[];
	showUnassignedTray?: boolean;
	views?: ViewConfig[];
	activeView?: string;
	schema?: PropertySchema[];
	height?: number;
	maxHeight?: number;
	toolbar?: ToolbarMode;
	showToolbar?: boolean;
}

export function parseGridlineCodeBlock(
	sourceText: string,
	blockId = 'inline-block',
): ParsedInlineBlock {
	const raw = ((yaml.load(sourceText) as RawInlineBlockYaml | null) ?? {}) as RawInlineBlockYaml;

	const toolbar: ToolbarMode =
		raw.toolbar === 'full' || raw.toolbar === 'minimal' || raw.toolbar === 'hidden'
			? raw.toolbar
			: raw.showToolbar === false
				? 'hidden'
				: 'minimal';

	const options: GridlineBlockOptions = {
		height: typeof raw.height === 'number' && raw.height >= 160 ? raw.height : undefined,
		maxHeight: typeof raw.maxHeight === 'number' && raw.maxHeight >= 180 ? raw.maxHeight : undefined,
		toolbar,
	};

	const schema =
		Array.isArray(raw.schema) && raw.schema.length > 0
			? raw.schema
			: getDefaultProductivitySchema();

	const source: DataSourceScope = {
		folders: Array.isArray(raw.source?.folders) ? raw.source.folders : [],
		excludeFolders: Array.isArray(raw.source?.excludeFolders)
			? raw.source.excludeFolders
			: ['.obsidian'],
		tags: Array.isArray(raw.source?.tags) ? raw.source.tags : [],
		tagMode: raw.source?.tagMode === 'all' ? 'all' : 'any',
		requiredProperties: Array.isArray(raw.source?.requiredProperties)
			? raw.source.requiredProperties
			: [],
		createInFolder: raw.source?.createInFolder ?? '',
		templatePath: raw.source?.templatePath,
	};

	// Multi-view inline block if `views` array is explicitly supplied
	if (Array.isArray(raw.views) && raw.views.length > 0) {
		const views = raw.views.map((v) => ({
			...v,
			sorts: Array.isArray(v.sorts) ? v.sorts : [],
			visibleProperties: Array.isArray(v.visibleProperties) ? v.visibleProperties : [],
		}));
		const defaultViewId =
			raw.activeView && views.some((v) => v.id === raw.activeView)
				? raw.activeView
				: views[0].id;
		return {
			config: {
				schemaVersion: 1,
				id: blockId,
				title: raw.title ?? views[0].name ?? 'Gridline',
				source,
				schema,
				views,
				defaultViewId,
			},
			options,
		};
	}

	// Single-widget inline block (primary ergonomic syntax for native notes)
	let primaryView: ViewConfig;
	if (raw.type === 'matrix' || raw.preset === 'eisenhower' || raw.preset === 'impact-effort') {
		const base =
			raw.preset === 'impact-effort'
				? createImpactEffortMatrixView('view-matrix', raw.title ?? 'Impact × Effort')
				: createEisenhowerMatrixView('view-matrix', raw.title ?? 'Priority Matrix');

		primaryView = {
			...base,
			name: raw.title ?? base.name,
			filter: raw.filter ?? base.filter,
			sorts: Array.isArray(raw.sorts) ? raw.sorts : base.sorts,
			xAxis: raw.xAxis ? { ...base.xAxis, ...raw.xAxis } : base.xAxis,
			yAxis: raw.yAxis ? { ...base.yAxis, ...raw.yAxis } : base.yAxis,
			quadrants: raw.quadrants
				? {
						q1_highX_highY: raw.quadrants.q1_highX_highY ?? base.quadrants.q1_highX_highY,
						q2_lowX_highY: raw.quadrants.q2_lowX_highY ?? base.quadrants.q2_lowX_highY,
						q3_highX_lowY: raw.quadrants.q3_highX_lowY ?? base.quadrants.q3_highX_lowY,
						q4_lowX_lowY: raw.quadrants.q4_lowX_lowY ?? base.quadrants.q4_lowX_lowY,
					}
				: base.quadrants,
			cardProperties: Array.isArray(raw.cardProperties)
				? raw.cardProperties
				: base.cardProperties,
			showUnassignedTray:
				raw.showUnassignedTray !== undefined ? raw.showUnassignedTray : base.showUnassignedTray,
		};
	} else {
		const base = createDefaultTableView('view-table', raw.title ?? 'Table', schema);
		const columns = Array.isArray(raw.columns) && raw.columns.length > 0 ? raw.columns : base.columns;
		primaryView = {
			...base,
			name: raw.title ?? base.name,
			filter: raw.filter ?? base.filter,
			sorts: Array.isArray(raw.sorts) ? raw.sorts : base.sorts,
			groupBy: raw.groupBy ?? base.groupBy,
			columns,
			visibleProperties: columns.filter((c) => c.visible).map((c) => c.propertyId),
			freezeFirstColumn: raw.freezeFirstColumn ?? base.freezeFirstColumn,
		};
	}

	return {
		config: {
			schemaVersion: 1,
			id: blockId,
			title: raw.title ?? primaryView.name,
			source,
			schema,
			views: [primaryView],
			defaultViewId: primaryView.id,
		},
		options,
	};
}

/**
 * Serializes a WorkspaceConfig + inline options back into clean, minimal YAML
 * suitable for writing directly into a native Markdown ```gridline code block.
 */
export function serializeGridlineCodeBlock(
	config: WorkspaceConfig,
	options: GridlineBlockOptions,
	activeViewId?: string,
): string {
	const cleanSource: Partial<DataSourceScope> = {};
	if (config.source.folders.length > 0) cleanSource.folders = config.source.folders;
	if (config.source.tags && config.source.tags.length > 0) {
		cleanSource.tags = config.source.tags;
		if (config.source.tagMode === 'all') cleanSource.tagMode = 'all';
	}
	if (config.source.requiredProperties && config.source.requiredProperties.length > 0) {
		cleanSource.requiredProperties = config.source.requiredProperties;
	}
	if (config.source.createInFolder) cleanSource.createInFolder = config.source.createInFolder;

	const out: Record<string, unknown> = {};

	if (config.views.length === 1) {
		const view = config.views[0];
		out.type = view.type;
		if (view.name) out.title = view.name;
		if (Object.keys(cleanSource).length > 0) out.source = cleanSource;
		if (view.filter && view.filter.rules.length > 0) out.filter = view.filter;
		if (view.sorts.length > 0) out.sorts = view.sorts;

		if (view.type === 'table') {
			if (view.groupBy) out.groupBy = view.groupBy;
			out.columns = view.columns;
		} else {
			out.xAxis = view.xAxis;
			out.yAxis = view.yAxis;
			out.quadrants = view.quadrants;
			out.cardProperties = view.cardProperties;
			if (!view.showUnassignedTray) out.showUnassignedTray = false;
		}
	} else {
		out.title = config.title;
		if (Object.keys(cleanSource).length > 0) out.source = cleanSource;
		out.activeView = activeViewId ?? config.defaultViewId;
		out.views = config.views;
	}

	if (options.height) out.height = options.height;
	if (options.maxHeight) out.maxHeight = options.maxHeight;
	if (options.toolbar !== 'minimal') out.toolbar = options.toolbar;

	return yaml.dump(out, { lineWidth: 100, noRefs: true }).trimEnd();
}

/**
 * Safely replaces only the YAML interior of a fenced ```gridline block
 * between lineStart and lineEnd (inclusive fence lines from Obsidian SectionInfo).
 */
export function replaceCodeBlockInMarkdown(
	markdown: string,
	lineStart: number,
	lineEnd: number,
	nextYamlBody: string,
): string | null {
	const newline = markdown.includes('\r\n') ? '\r\n' : '\n';
	const lines = markdown.split(/\r?\n/);
	if (lineStart < 0 || lineEnd >= lines.length || lineStart >= lineEnd) {
		return null;
	}
	const openFence = lines[lineStart];
	const closeFence = lines[lineEnd];
	if (!/^\s*(`{3,}|~{3,})\s*gridline\b/i.test(openFence) || !/^\s*(`{3,}|~{3,})\s*$/.test(closeFence)) {
		return null;
	}
	const bodyLines = nextYamlBody ? nextYamlBody.split(/\r?\n/) : [];
	const updated = [
		...lines.slice(0, lineStart + 1),
		...bodyLines,
		...lines.slice(lineEnd),
	];
	return updated.join(newline);
}

/** Ready-to-insert Markdown code block templates for Obsidian Editor commands */
export function createInsertableSnippet(kind: 'table' | 'eisenhower' | 'impact-effort'): string {
	if (kind === 'eisenhower') {
		return [
			'```gridline',
			'type: matrix',
			'preset: eisenhower',
			'title: Priority Matrix',
			'```',
		].join('\n');
	}
	if (kind === 'impact-effort') {
		return [
			'```gridline',
			'type: matrix',
			'preset: impact-effort',
			'title: Impact × Effort',
			'```',
		].join('\n');
	}
	return [
		'```gridline',
		'type: table',
		'title: Tasks Table',
		'```',
	].join('\n');
}
