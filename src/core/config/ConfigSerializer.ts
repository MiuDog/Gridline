import yaml from 'js-yaml';
import type {
	BoardViewConfig,
	CalendarViewConfig,
	ColumnsViewConfig,
	DataSourceScope,
	FilterGroup,
	HobbyListViewConfig,
	InlineItemData,
	MatrixAxisConfig,
	MatrixViewConfig,
	PropertySchema,
	QuadrantKey,
	QuadrantMeta,
	SortRule,
	TableColumnConfig,
	TableGroupConfig,
	TableViewConfig,
	TimelineViewConfig,
	TodayViewConfig,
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

/**
 * Lean schema for Task widgets (Calendar, Today's TODOs, Hobby List).
 * Keeps task properties clean without chart/matrix coordinates.
 */
export function getTaskSchema(): PropertySchema[] {
	return [
		{ id: 'title', label: 'Task', type: 'title' },
		{
			id: 'taskMode',
			key: 'taskMode',
			label: 'Mode',
			type: 'select',
			options: [
				{ value: 'todo', label: 'Todo', color: 'blue' },
				{ value: 'deadline', label: 'Deadline', color: 'red' },
				{ value: 'hobby', label: 'Hobby', color: 'green' },
			],
		},
		{
			id: 'status',
			key: 'status',
			label: 'Status',
			type: 'select',
			options: [
				{ value: 'todo', label: 'Todo', color: 'gray' },
				{ value: 'doing', label: 'Doing', color: 'blue' },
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
		{ id: 'due', key: 'due', label: 'Date', type: 'date' },
		{ id: 'start', key: 'start', label: 'Start', type: 'date' },
		{
			id: 'recurrence',
			key: 'recurrence',
			label: 'Recurrence',
			type: 'select',
			options: [
				{ value: 'daily', label: 'Daily', color: 'green' },
				{ value: 'weekdays', label: 'Weekdays', color: 'blue' },
				{ value: 'weekly', label: 'Weekly', color: 'purple' },
				{ value: 'monthly', label: 'Monthly', color: 'orange' },
			],
		},
		{ id: 'hideInCalendar', key: 'hideInCalendar', label: 'Hide in Calendar', type: 'checkbox' },
	];
}

/**
 * Lean schema for 2x2 Coordinate Matrix chart nodes — only coordinates, priority, and tags.
 */
export function getMatrixSchema(): PropertySchema[] {
	return [
		{ id: 'title', label: 'Node', type: 'title' },
		{ id: 'x', key: 'x', label: 'X', type: 'number' },
		{ id: 'y', key: 'y', label: 'Y', type: 'number' },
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
		{
			id: 'tags',
			key: 'tags',
			label: 'Tags',
			type: 'multi_select',
			options: [
				{ value: 'work', color: 'blue' },
				{ value: 'personal', color: 'green' },
				{ value: 'idea', color: 'purple' },
			],
		},
	];
}

/**
 * Lean starter schema for Tables — users freely add, rename, or delete columns.
 */
export function getTableSchema(): PropertySchema[] {
	return [
		{ id: 'title', label: 'Item', type: 'title' },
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
		{ id: 'due', key: 'due', label: 'Date', type: 'date' },
	];
}

/**
 * Lean schema for Gantt Timeline widgets.
 */
export function getTimelineSchema(): PropertySchema[] {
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
				{ value: 'done', label: 'Done', color: 'green' },
			],
		},
		{ id: 'start', key: 'start', label: 'Start', type: 'date' },
		{ id: 'due', key: 'due', label: 'End', type: 'date' },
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
	];
}

/**
 * Lean schema for Kanban Project Boards.
 */
export function getBoardSchema(): PropertySchema[] {
	return [
		{ id: 'title', label: 'Card', type: 'title' },
		{
			id: 'status',
			key: 'status',
			label: 'Column',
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
		{ id: 'due', key: 'due', label: 'Date', type: 'date' },
		{
			id: 'tags',
			key: 'tags',
			label: 'Tags',
			type: 'multi_select',
			options: [
				{ value: 'work', color: 'blue' },
				{ value: 'personal', color: 'green' },
				{ value: 'idea', color: 'purple' },
			],
		},
	];
}

export function getDefaultProductivitySchema(): PropertySchema[] {
	return [
		{ id: 'title', label: 'Item', type: 'title' },
		{
			id: 'taskMode',
			key: 'taskMode',
			label: 'Mode',
			type: 'select',
			options: [
				{ value: 'todo', label: 'Todo', color: 'blue' },
				{ value: 'deadline', label: 'Deadline', color: 'red' },
				{ value: 'hobby', label: 'Hobby', color: 'green' },
			],
		},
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
		{ id: 'due', key: 'due', label: 'Date', type: 'date' },
		{ id: 'start', key: 'start', label: 'Start', type: 'date' },
		{
			id: 'recurrence',
			key: 'recurrence',
			label: 'Recurrence',
			type: 'select',
			options: [
				{ value: 'daily', label: 'Daily', color: 'green' },
				{ value: 'weekdays', label: 'Weekdays', color: 'blue' },
				{ value: 'weekly', label: 'Weekly', color: 'purple' },
				{ value: 'monthly', label: 'Monthly', color: 'orange' },
			],
		},
		{ id: 'hideInCalendar', key: 'hideInCalendar', label: 'Hide in Calendar', type: 'checkbox' },
		{ id: 'urgent', key: 'urgent', label: 'Urgent', type: 'checkbox' },
		{ id: 'important', key: 'important', label: 'Important', type: 'checkbox' },
		{ id: 'x', key: 'x', label: 'X', type: 'number' },
		{ id: 'y', key: 'y', label: 'Y', type: 'number' },
		{ id: 'impact', key: 'impact', label: 'Impact', type: 'number' },
		{ id: 'effort', key: 'effort', label: 'Effort', type: 'number' },
		{
			id: 'tags',
			key: 'tags',
			label: 'Tags',
			type: 'multi_select',
			options: [
				{ value: 'work', color: 'blue' },
				{ value: 'personal', color: 'green' },
				{ value: 'idea', color: 'purple' },
				{ value: 'urgent', color: 'red' },
			],
		},
	];
}

export function createDefaultTableView(
	id = 'view-table',
	name = 'Table',
	schemas?: PropertySchema[],
): TableViewConfig {
	const visibleSet = new Set(['title', 'status', 'priority', 'due']);
	const cols: TableColumnConfig[] = (schemas ?? getDefaultProductivitySchema()).map((s) => ({
		propertyId: s.id,
		width: s.id === 'title' ? 280 : s.type === 'checkbox' ? 80 : 120,
		visible: visibleSet.has(s.id),
		aggregation: s.id === 'title' ? ('count' as const) : ('none' as const),
	}));

	return {
		id,
		name,
		type: 'table',
		icon: 'table',
		sorts: [],
		visibleProperties: cols.filter((c) => c.visible).map((c) => c.propertyId),
		columns: cols,
		rowHeight: 'normal',
		freezeFirstColumn: true,
	};
}

export function createDefaultCalendarView(
	id = 'view-calendar',
	name = 'Calendar',
): CalendarViewConfig {
	return {
		id,
		name,
		type: 'calendar',
		icon: 'calendar',
		sorts: [{ propertyId: 'due', direction: 'asc', nulls: 'last' }],
		visibleProperties: ['status', 'priority'],
		datePropertyId: 'due',
		endDatePropertyId: 'start',
		weekStartsOn: 1,
	};
}

export function createDefaultTodayView(
	id = 'view-today',
	name = "Today's TODOs",
): TodayViewConfig {
	return {
		id,
		name,
		type: 'today',
		icon: 'check-square',
		sorts: [{ propertyId: 'priority', direction: 'asc', nulls: 'last' }],
		visibleProperties: ['status', 'priority', 'due'],
		datePropertyId: 'due',
		includeOverdue: true,
		subscribedCalendarIds: [],
	};
}

export function createDefaultTimelineView(
	id = 'view-timeline',
	name = 'Gantt Timeline',
): TimelineViewConfig {
	return {
		id,
		name,
		type: 'timeline',
		icon: 'gantt-chart',
		sorts: [{ propertyId: 'start', direction: 'asc', nulls: 'last' }],
		visibleProperties: ['status', 'start', 'due'],
		startPropertyId: 'start',
		endPropertyId: 'due',
		scale: 'day',
	};
}

export function createDefaultBoardView(
	id = 'view-board',
	name = 'Project Board',
): BoardViewConfig {
	return {
		id,
		name,
		type: 'board',
		icon: 'kanban',
		sorts: [{ propertyId: 'priority', direction: 'asc', nulls: 'last' }],
		visibleProperties: ['priority', 'due'],
		groupByPropertyId: 'status',
		cardProperties: ['priority', 'due', 'tags'],
	};
}

export function createDefaultHobbyListView(
	id = 'view-hobbylist',
	name = 'Hobby List',
): HobbyListViewConfig {
	return {
		id,
		name,
		type: 'hobbylist',
		icon: 'repeat',
		sorts: [{ propertyId: 'title', direction: 'asc', nulls: 'last' }],
		visibleProperties: ['recurrence', 'hideInCalendar'],
	};
}

export function createDefaultColumnsView(
	id = 'view-columns',
	name = 'Columns',
): ColumnsViewConfig {
	return {
		id,
		name,
		type: 'columns',
		icon: 'columns',
		sorts: [],
		visibleProperties: [],
		columns: [
			{ id: 'col-1', ratio: 50, content: '' },
			{ id: 'col-2', ratio: 50, content: '' },
		],
	};
}

export function createEisenhowerMatrixView(
	id = 'view-matrix-eisenhower',
	name = 'Quadrant Grid',
): MatrixViewConfig {
	return {
		id,
		name,
		type: 'matrix',
		icon: 'layout-grid',
		sorts: [{ propertyId: 'due', direction: 'asc', nulls: 'last' }],
		visibleProperties: ['status', 'priority', 'due'],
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
				subtitle: 'I · Important & Urgent',
				color: 'red',
				wipLimit: 5,
			},
			q2_lowX_highY: {
				title: 'Schedule',
				subtitle: 'II · Important',
				color: 'blue',
			},
			q3_highX_lowY: {
				title: 'Delegate',
				subtitle: 'IV · Urgent',
				color: 'orange',
			},
			q4_lowX_lowY: {
				title: 'Later',
				subtitle: 'III · Low Priority',
				color: 'gray',
			},
		},
		cardProperties: ['status', 'priority', 'due'],
		showUnassignedTray: false,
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
		visibleProperties: ['status', 'impact', 'effort'],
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
			highLabel: 'High Effort',
			lowLabel: 'Low Effort',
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
			highLabel: 'High Impact',
			lowLabel: 'Low Impact',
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
				title: 'Reconsider',
				subtitle: 'Low Impact · High Effort',
				color: 'orange',
			},
			q4_lowX_lowY: {
				title: 'Fill-Ins',
				subtitle: 'Low Impact · Low Effort',
				color: 'gray',
			},
		},
		cardProperties: ['status', 'impact', 'effort'],
		showUnassignedTray: false,
	};
}

export function createDefaultWorkspaceConfig(
	id = 'inline-block',
	title = 'Gridline',
	source?: Partial<DataSourceScope>,
): WorkspaceConfig {
	const schema = getDefaultProductivitySchema();
	const tableView = createDefaultTableView('view-table', 'Table', schema);
	const eisenhowerView = createEisenhowerMatrixView('view-matrix-eisenhower', 'Quadrant Grid');
	const calendarView = createDefaultCalendarView('view-calendar', 'Calendar');

	return {
		schemaVersion: 1,
		id,
		title,
		dataMode: 'inline',
		items: [],
		source: {
			folders: source?.folders ?? [],
			excludeFolders: source?.excludeFolders ?? ['.obsidian'],
			tags: source?.tags ?? [],
			tagMode: source?.tagMode ?? 'any',
			requiredProperties: source?.requiredProperties ?? [],
			createInFolder: source?.createInFolder ?? '',
		},
		schema,
		views: [tableView, eisenhowerView, calendarView],
		defaultViewId: tableView.id,
	};
}

interface RawInlineBlockYaml {
	type?: 'table' | 'matrix' | 'calendar' | 'today' | 'timeline' | 'board' | 'hobbylist';
	mode?: 'inline' | 'vault';
	preset?: 'eisenhower' | 'impact-effort';
	title?: string;
	items?: InlineItemData[];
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
	datePropertyId?: string;
	weekStartsOn?: 0 | 1;
	views?: ViewConfig[];
	activeView?: string;
	schema?: PropertySchema[];
	height?: number;
	maxHeight?: number;
	toolbar?: ToolbarMode;
	showToolbar?: boolean;
}

function hasExplicitVaultSource(source?: Partial<DataSourceScope>): boolean {
	if (!source) return false;
	return Boolean(
		(source.folders && source.folders.length > 0) ||
			(source.tags && source.tags.length > 0) ||
			(source.requiredProperties && source.requiredProperties.length > 0),
	);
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

	const dataMode: 'inline' | 'vault' =
		raw.mode === 'vault' || (raw.mode !== 'inline' && hasExplicitVaultSource(raw.source))
			? 'vault'
			: 'inline';

	const items: InlineItemData[] = Array.isArray(raw.items) ? raw.items : [];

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
				dataMode,
				items,
				source,
				schema,
				views,
				defaultViewId,
			},
			options,
		};
	}

	let primaryView: ViewConfig;
	if (raw.type === 'hobbylist') {
		const base = createDefaultHobbyListView('view-hobbylist', raw.title ?? 'Hobby List');
		primaryView = {
			...base,
			name: raw.title ?? base.name,
			filter: raw.filter ?? base.filter,
			sorts: Array.isArray(raw.sorts) ? raw.sorts : base.sorts,
		};
	} else if (raw.type === 'today') {
		const base = createDefaultTodayView('view-today', raw.title ?? "Today's TODOs");
		primaryView = {
			...base,
			name: raw.title ?? base.name,
			filter: raw.filter ?? base.filter,
			sorts: Array.isArray(raw.sorts) ? raw.sorts : base.sorts,
		};
	} else if (raw.type === 'timeline') {
		const base = createDefaultTimelineView('view-timeline', raw.title ?? 'Gantt Timeline');
		primaryView = {
			...base,
			name: raw.title ?? base.name,
			filter: raw.filter ?? base.filter,
			sorts: Array.isArray(raw.sorts) ? raw.sorts : base.sorts,
		};
	} else if (raw.type === 'board') {
		const base = createDefaultBoardView('view-board', raw.title ?? 'Project Board');
		primaryView = {
			...base,
			name: raw.title ?? base.name,
			filter: raw.filter ?? base.filter,
			sorts: Array.isArray(raw.sorts) ? raw.sorts : base.sorts,
		};
	} else if (raw.type === 'calendar') {
		const base = createDefaultCalendarView('view-calendar', raw.title ?? 'Calendar');
		primaryView = {
			...base,
			name: raw.title ?? base.name,
			filter: raw.filter ?? base.filter,
			sorts: Array.isArray(raw.sorts) ? raw.sorts : base.sorts,
			datePropertyId: raw.datePropertyId ?? base.datePropertyId,
			weekStartsOn: raw.weekStartsOn === 0 || raw.weekStartsOn === 1 ? raw.weekStartsOn : base.weekStartsOn,
		};
	} else if (raw.type === 'matrix' || raw.preset === 'eisenhower' || raw.preset === 'impact-effort') {
		const base =
			raw.preset === 'impact-effort'
				? createImpactEffortMatrixView('view-matrix', raw.title ?? 'Impact × Effort')
				: createEisenhowerMatrixView('view-matrix', raw.title ?? 'Quadrant Grid');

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
			dataMode,
			items,
			source,
			schema,
			views: [primaryView],
			defaultViewId: primaryView.id,
		},
		options,
	};
}

export function serializeGridlineCodeBlock(
	config: WorkspaceConfig,
	options: GridlineBlockOptions,
	activeViewId?: string,
	inlineItems?: InlineItemData[],
): string {
	const out: Record<string, unknown> = {};

	if (config.views.length === 1) {
		const view = config.views[0];
		out.type = view.type;
		if (view.name) out.title = view.name;
		if (view.filter && view.filter.rules.length > 0) out.filter = view.filter;
		if (view.sorts.length > 0) out.sorts = view.sorts;

		if (view.type === 'table') {
			if (view.groupBy) out.groupBy = view.groupBy;
			out.columns = view.columns;
		} else if (view.type === 'calendar') {
			out.datePropertyId = view.datePropertyId;
			out.weekStartsOn = view.weekStartsOn;
		} else if (view.type === 'today') {
			out.datePropertyId = view.datePropertyId;
			out.includeOverdue = view.includeOverdue;
		} else if (view.type === 'timeline') {
			out.startPropertyId = view.startPropertyId;
			out.endPropertyId = view.endPropertyId;
			out.scale = view.scale;
		} else if (view.type === 'board') {
			out.groupByPropertyId = view.groupByPropertyId;
			out.cardProperties = view.cardProperties;
		} else if (view.type === 'hobbylist') {
			// No extra required fields
		} else if (view.type === 'columns') {
			out.columns = view.columns;
		} else {
			out.xAxis = view.xAxis;
			out.yAxis = view.yAxis;
			out.quadrants = view.quadrants;
		}
	} else {
		out.title = config.title;
		out.activeView = activeViewId ?? config.defaultViewId;
		out.views = config.views;
	}

	if (config.dataMode === 'vault') {
		out.mode = 'vault';
		const cleanSource: Partial<DataSourceScope> = {};
		if (config.source.folders.length > 0) cleanSource.folders = config.source.folders;
		if (config.source.tags && config.source.tags.length > 0) {
			cleanSource.tags = config.source.tags;
			if (config.source.tagMode === 'all') cleanSource.tagMode = 'all';
		}
		if (config.source.requiredProperties && config.source.requiredProperties.length > 0) {
			cleanSource.requiredProperties = config.source.requiredProperties;
		}
		if (Object.keys(cleanSource).length > 0) out.source = cleanSource;
	} else {
		const itemsToSave = inlineItems ?? config.items ?? [];
		if (itemsToSave.length > 0) {
			out.items = itemsToSave;
		}
	}

	if (options.height) out.height = options.height;
	if (options.maxHeight) out.maxHeight = options.maxHeight;
	if (options.toolbar !== 'minimal') out.toolbar = options.toolbar;

	return yaml.dump(out, { lineWidth: 100, noRefs: true }).trimEnd();
}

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

export function createWidgetReferenceSnippet(widgetId: string): string {
	return ['```gridline', `id: ${widgetId}`, '```'].join('\n');
}

export function parseWidgetReferenceId(sourceText: string): string | null {
	try {
		const raw = yaml.load(sourceText) as Record<string, unknown> | null;
		if (raw && typeof raw.id === 'string' && raw.id.trim()) {
			return raw.id.trim();
		}
	} catch {
		// Fall through
	}
	return null;
}

export function createInsertableSnippet(kind: 'table' | 'eisenhower' | 'impact-effort' | 'calendar'): string {
	if (kind === 'calendar') {
		return [
			'```gridline',
			'type: calendar',
			'title: Calendar',
			'```',
		].join('\n');
	}
	if (kind === 'eisenhower') {
		return [
			'```gridline',
			'type: matrix',
			'preset: eisenhower',
			'title: Priority Plane',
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
		'title: Table',
		'```',
	].join('\n');
}
