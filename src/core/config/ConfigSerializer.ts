import yaml from 'js-yaml';
import type {
	DataSourceScope,
	MatrixViewConfig,
	PropertySchema,
	TableViewConfig,
	ViewConfig,
	WorkspaceConfig,
} from '../contracts/types';

export function createDefaultTableView(
	id = 'view-table',
	name = 'All Tasks',
	schemas?: PropertySchema[],
): TableViewConfig {
	const cols = (schemas ?? getDefaultProductivitySchema()).map((s) => ({
		propertyId: s.id,
		width: s.id === 'title' ? 260 : s.type === 'date_range' ? 175 : s.type === 'checkbox' ? 92 : 132,
		visible: true,
		aggregation: s.id === 'title' ? ('count' as const) : s.type === 'number' ? ('sum' as const) : ('none' as const),
	}));

	return {
		id,
		name,
		type: 'table',
		icon: 'table',
		sorts: [{ propertyId: 'due', direction: 'asc', nulls: 'last' }],
		visibleProperties: cols.map((c) => c.propertyId),
		columns: cols,
		rowHeight: 'normal',
		freezeFirstColumn: true,
	};
}

export function createEisenhowerMatrixView(
	id = 'view-matrix-eisenhower',
	name = 'Priority Matrix',
): MatrixViewConfig {
	return {
		id,
		name,
		type: 'matrix',
		icon: 'layout-grid',
		sorts: [{ propertyId: 'due', direction: 'asc', nulls: 'last' }],
		visibleProperties: ['status', 'priority', 'due', 'effort'],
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

export function createDefaultWorkspaceConfig(
	id = 'command-center',
	title = 'Gridline Workspace',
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
		icon: 'grid',
		source: {
			folders: source?.folders ?? [],
			excludeFolders: source?.excludeFolders ?? ['_gridline', '.obsidian'],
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

export function serializeWorkspaceConfig(config: WorkspaceConfig): string {
	return JSON.stringify(config, null, 2);
}

export function parseWorkspaceConfig(rawJson: string): WorkspaceConfig {
	const parsed = JSON.parse(rawJson) as Partial<WorkspaceConfig>;
	if (!parsed || typeof parsed !== 'object') {
		throw new Error('Invalid Gridline workspace config JSON');
	}
	const fallback = createDefaultWorkspaceConfig(
		typeof parsed.id === 'string' && parsed.id ? parsed.id : 'workspace',
		typeof parsed.title === 'string' && parsed.title ? parsed.title : 'Gridline Workspace',
	);

	const views: ViewConfig[] =
		Array.isArray(parsed.views) && parsed.views.length > 0
			? parsed.views.map((v) => ({
					...v,
					sorts: Array.isArray(v.sorts) ? v.sorts : [],
					visibleProperties: Array.isArray(v.visibleProperties) ? v.visibleProperties : [],
				}))
			: fallback.views;

	const defaultViewId =
		typeof parsed.defaultViewId === 'string' && views.some((v) => v.id === parsed.defaultViewId)
			? parsed.defaultViewId
			: views[0].id;

	return {
		schemaVersion: 1,
		id: fallback.id,
		title: fallback.title,
		icon: parsed.icon ?? fallback.icon,
		source: {
			folders: Array.isArray(parsed.source?.folders) ? parsed.source.folders : [],
			excludeFolders: Array.isArray(parsed.source?.excludeFolders)
				? parsed.source.excludeFolders
				: ['_gridline', '.obsidian'],
			tags: Array.isArray(parsed.source?.tags) ? parsed.source.tags : [],
			tagMode: parsed.source?.tagMode === 'all' ? 'all' : 'any',
			requiredProperties: Array.isArray(parsed.source?.requiredProperties)
				? parsed.source.requiredProperties
				: [],
			createInFolder: parsed.source?.createInFolder ?? '',
			templatePath: parsed.source?.templatePath,
		},
		schema: Array.isArray(parsed.schema) && parsed.schema.length > 0 ? parsed.schema : fallback.schema,
		views,
		defaultViewId,
	};
}

export type ParsedCodeBlock =
	| {
			mode: 'reference';
			workspace: string;
			view?: string;
			height?: number;
			showToolbar: boolean;
	  }
	| {
			mode: 'inline';
			config: WorkspaceConfig;
			height?: number;
			showToolbar: boolean;
	  };

interface RawCodeBlockYaml {
	workspace?: string;
	view?: string | Partial<ViewConfig> & {
		type?: 'table' | 'matrix';
		title?: string;
		xAxis?: Partial<MatrixViewConfig['xAxis']>;
		yAxis?: Partial<MatrixViewConfig['yAxis']>;
	};
	source?: Partial<DataSourceScope>;
	height?: number;
	showToolbar?: boolean;
}

export function parseGridlineCodeBlock(sourceText: string): ParsedCodeBlock {
	const raw = (yaml.load(sourceText) ?? {}) as RawCodeBlockYaml;
	const height = typeof raw.height === 'number' && raw.height > 120 ? raw.height : undefined;
	const showToolbar = raw.showToolbar !== false;

	if (typeof raw.workspace === 'string' && raw.workspace.trim()) {
		return {
			mode: 'reference',
			workspace: raw.workspace.trim(),
			view: typeof raw.view === 'string' && raw.view.trim() ? raw.view.trim() : undefined,
			height,
			showToolbar,
		};
	}

	const base = createDefaultWorkspaceConfig('inline-embed', 'Embedded View', raw.source);
	if (raw.view && typeof raw.view === 'object') {
		if (raw.view.type === 'matrix') {
			const matrixBase = createEisenhowerMatrixView(
				'inline-matrix',
				raw.view.title ?? raw.view.name ?? 'Matrix',
			);
			const merged: MatrixViewConfig = {
				...matrixBase,
				xAxis: { ...matrixBase.xAxis, ...(raw.view.xAxis ?? {}) },
				yAxis: { ...matrixBase.yAxis, ...(raw.view.yAxis ?? {}) },
			};
			base.views = [merged];
			base.defaultViewId = merged.id;
		} else {
			const tableBase = createDefaultTableView(
				'inline-table',
				raw.view.title ?? raw.view.name ?? 'Table',
				base.schema,
			);
			base.views = [tableBase];
			base.defaultViewId = tableBase.id;
		}
	}

	return {
		mode: 'inline',
		config: base,
		height,
		showToolbar,
	};
}
