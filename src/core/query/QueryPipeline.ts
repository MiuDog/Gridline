import type {
	AggregationType,
	DataSourceScope,
	FilterCondition,
	FilterGroup,
	MatrixAxisConfig,
	MatrixViewConfig,
	PropertyPatch,
	PropertySchema,
	PropertyValue,
	QuadrantKey,
	RecordItem,
	RelativeDateValue,
	ResolvedPropertyValue,
	SortRule,
	TableGroupConfig,
	ViewConfig,
} from '../contracts/types';
import {
	extractWikilinkLabel,
	getPropertyValue,
	isDateRangeValue,
} from '../schema/SchemaEngine';

const DEFAULT_EXCLUDED_FOLDERS = ['_gridline', '.obsidian'];

function normalizePathPrefix(folder: string): string {
	return folder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

export function matchesScope(record: RecordItem, scope: DataSourceScope): boolean {
	const recFolder = normalizePathPrefix(record.folder);
	const excluded = [
		...DEFAULT_EXCLUDED_FOLDERS,
		...(scope.excludeFolders ?? []),
	].map(normalizePathPrefix).filter(Boolean);

	for (const ex of excluded) {
		if (recFolder === ex || recFolder.startsWith(`${ex}/`)) {
			return false;
		}
	}

	const folders = (scope.folders ?? []).map(normalizePathPrefix).filter(Boolean);
	if (folders.length > 0) {
		const hit = folders.some((f) => recFolder === f || recFolder.startsWith(`${f}/`));
		if (!hit) return false;
	}

	const requiredTags = (scope.tags ?? []).map((t) => t.replace(/^#/, '').toLowerCase()).filter(Boolean);
	if (requiredTags.length > 0) {
		const recTags = new Set(record.tags.map((t) => t.toLowerCase()));
		if (scope.tagMode === 'all') {
			if (!requiredTags.every((t) => recTags.has(t))) return false;
		} else {
			if (!requiredTags.some((t) => recTags.has(t))) return false;
		}
	}

	const reqProps = scope.requiredProperties ?? [];
	if (reqProps.length > 0) {
		for (const key of reqProps) {
			const val = record.properties[key];
			if (val === undefined || val === null || val === '') {
				return false;
			}
		}
	}

	return true;
}

function isRelativeDateValue(val: unknown): val is RelativeDateValue {
	return typeof val === 'object' && val !== null && 'relative' in val;
}

function parseDateMs(val: ResolvedPropertyValue): number | null {
	if (typeof val === 'number' && Number.isFinite(val)) return val;
	if (isDateRangeValue(val)) {
		const target = val.end ?? val.start;
		return target ? parseDateMs(target) : null;
	}
	if (typeof val !== 'string' || !val.trim()) return null;
	const trimmed = val.trim();
	// Parse YYYY-MM-DD as local midnight to avoid UTC off-by-one shifts
	const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
	if (dateOnly) {
		const y = Number(dateOnly[1]);
		const m = Number(dateOnly[2]) - 1;
		const d = Number(dateOnly[3]);
		return new Date(y, m, d).getTime();
	}
	const parsed = Date.parse(trimmed);
	return Number.isNaN(parsed) ? null : parsed;
}

function startOfDayMs(date: Date): number {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function resolveRelativeRange(token: RelativeDateValue['relative'], now: Date): [number, number] {
	const dayMs = 24 * 60 * 60 * 1000;
	const todayStart = startOfDayMs(now);
	const todayEnd = todayStart + dayMs - 1;
	switch (token) {
		case 'today':
			return [todayStart, todayEnd];
		case 'this_week': {
			// Monday..Sunday
			const day = now.getDay();
			const diffToMon = (day + 6) % 7;
			const monStart = todayStart - diffToMon * dayMs;
			return [monStart, monStart + 7 * dayMs - 1];
		}
		case 'next_7_days':
			return [todayStart, todayStart + 8 * dayMs - 1];
		case 'past_7_days':
			return [todayStart - 7 * dayMs, todayEnd];
	}
}

function isValueEmpty(val: ResolvedPropertyValue): boolean {
	if (val === null || val === undefined || val === '') return true;
	if (Array.isArray(val)) return val.length === 0;
	if (isDateRangeValue(val)) return !val.start && !val.end;
	return false;
}

function toComparableNumber(val: ResolvedPropertyValue): number | null {
	if (typeof val === 'number' && Number.isFinite(val)) return val;
	if (typeof val === 'object' && val !== null && 'percent' in val) {
		return val.percent;
	}
	if (typeof val === 'string' && val.trim() !== '') {
		const n = Number(val);
		return Number.isFinite(n) ? n : null;
	}
	return null;
}

function toTextSearchString(val: ResolvedPropertyValue): string {
	if (val === null || val === undefined) return '';
	if (typeof val === 'string') return extractWikilinkLabel(val);
	if (typeof val === 'number' || typeof val === 'boolean') return String(val);
	if (Array.isArray(val)) return val.map((item) => extractWikilinkLabel(item)).join(' ');
	if (isDateRangeValue(val)) return [val.start ?? '', val.end ?? ''].filter(Boolean).join(' ');
	if ('percent' in val) return `${val.done}/${val.total} ${val.percent}%`;
	return '';
}

export function evaluateCondition(
	record: RecordItem,
	cond: FilterCondition,
	schemaMap: Map<string, PropertySchema>,
	now: Date = new Date(),
): boolean {
	const schema = schemaMap.get(cond.propertyId);
	const actual: ResolvedPropertyValue = schema
		? getPropertyValue(record, schema)
		: (record.properties[cond.propertyId] ?? null);

	switch (cond.operator) {
		case 'is_empty':
			return isValueEmpty(actual);
		case 'is_not_empty':
			return !isValueEmpty(actual);
		case 'eq': {
			if (typeof cond.value === 'boolean') {
				return actual === cond.value;
			}
			if (typeof cond.value === 'number') {
				return toComparableNumber(actual) === cond.value;
			}
			if (Array.isArray(actual)) {
				return actual.some((item) => item.toLowerCase() === String(cond.value ?? '').toLowerCase());
			}
			return String(actual ?? '').toLowerCase() === String(cond.value ?? '').toLowerCase();
		}
		case 'neq': {
			if (typeof cond.value === 'boolean') {
				return actual !== cond.value;
			}
			if (typeof cond.value === 'number') {
				return toComparableNumber(actual) !== cond.value;
			}
			if (Array.isArray(actual)) {
				return !actual.some((item) => item.toLowerCase() === String(cond.value ?? '').toLowerCase());
			}
			return String(actual ?? '').toLowerCase() !== String(cond.value ?? '').toLowerCase();
		}
		case 'contains': {
			const needle = String(cond.value ?? '').toLowerCase().trim();
			if (!needle) return true;
			return toTextSearchString(actual).toLowerCase().includes(needle);
		}
		case 'not_contains': {
			const needle = String(cond.value ?? '').toLowerCase().trim();
			if (!needle) return true;
			return !toTextSearchString(actual).toLowerCase().includes(needle);
		}
		case 'gt':
		case 'gte':
		case 'lt':
		case 'lte': {
			const left = toComparableNumber(actual);
			const right = typeof cond.value === 'number' ? cond.value : Number(cond.value);
			if (left === null || !Number.isFinite(right)) return false;
			if (cond.operator === 'gt') return left > right;
			if (cond.operator === 'gte') return left >= right;
			if (cond.operator === 'lt') return left < right;
			return left <= right;
		}
		case 'in': {
			const list = Array.isArray(cond.value) ? cond.value : cond.value ? [String(cond.value)] : [];
			const lowerSet = new Set(list.map((s) => s.toLowerCase()));
			if (Array.isArray(actual)) {
				return actual.some((item) => lowerSet.has(item.toLowerCase()));
			}
			return lowerSet.has(String(actual ?? '').toLowerCase());
		}
		case 'not_in': {
			const list = Array.isArray(cond.value) ? cond.value : cond.value ? [String(cond.value)] : [];
			const lowerSet = new Set(list.map((s) => s.toLowerCase()));
			if (Array.isArray(actual)) {
				return !actual.some((item) => lowerSet.has(item.toLowerCase()));
			}
			return !lowerSet.has(String(actual ?? '').toLowerCase());
		}
		case 'date_before': {
			const actualMs = parseDateMs(actual);
			if (actualMs === null) return false;
			if (isRelativeDateValue(cond.value)) {
				const [rangeStart] = resolveRelativeRange(cond.value.relative, now);
				return actualMs < rangeStart;
			}
			const targetMs = parseDateMs(cond.value as PropertyValue);
			return targetMs !== null && actualMs < targetMs;
		}
		case 'date_after': {
			const actualMs = parseDateMs(actual);
			if (actualMs === null) return false;
			if (isRelativeDateValue(cond.value)) {
				const [, rangeEnd] = resolveRelativeRange(cond.value.relative, now);
				return actualMs > rangeEnd;
			}
			const targetMs = parseDateMs(cond.value as PropertyValue);
			return targetMs !== null && actualMs > targetMs;
		}
		case 'date_within': {
			const actualMs = parseDateMs(actual);
			if (actualMs === null) return false;
			if (isRelativeDateValue(cond.value)) {
				const [startMs, endMs] = resolveRelativeRange(cond.value.relative, now);
				return actualMs >= startMs && actualMs <= endMs;
			}
			const targetMs = parseDateMs(cond.value as PropertyValue);
			if (targetMs === null) return false;
			const dayMs = 24 * 60 * 60 * 1000;
			return actualMs >= targetMs && actualMs < targetMs + dayMs;
		}
	}
}

export function evaluateFilterGroup(
	record: RecordItem,
	group: FilterGroup | undefined,
	schemaMap: Map<string, PropertySchema>,
	now: Date = new Date(),
): boolean {
	if (!group || group.rules.length === 0) return true;
	if (group.combinator === 'and') {
		return group.rules.every((rule) =>
			rule.kind === 'group'
				? evaluateFilterGroup(record, rule, schemaMap, now)
				: evaluateCondition(record, rule, schemaMap, now),
		);
	}
	return group.rules.some((rule) =>
		rule.kind === 'group'
			? evaluateFilterGroup(record, rule, schemaMap, now)
			: evaluateCondition(record, rule, schemaMap, now),
	);
}

export function matchesSearch(
	record: RecordItem,
	query: string,
	schemas: PropertySchema[],
): boolean {
	const needle = query.trim().toLowerCase();
	if (!needle) return true;
	if (record.name.toLowerCase().includes(needle)) return true;
	if (record.tags.some((t) => t.toLowerCase().includes(needle))) return true;
	for (const schema of schemas) {
		if (schema.type === 'title') continue;
		const text = toTextSearchString(getPropertyValue(record, schema));
		if (text && text.toLowerCase().includes(needle)) return true;
	}
	return false;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function compareValues(
	a: ResolvedPropertyValue,
	b: ResolvedPropertyValue,
	schema: PropertySchema | undefined,
): number {
	if (schema?.type === 'select' && schema.options?.length) {
		const idxA = schema.options.findIndex((o) => o.value === a);
		const idxB = schema.options.findIndex((o) => o.value === b);
		if (idxA !== -1 && idxB !== -1 && idxA !== idxB) {
			return idxA - idxB;
		}
	}
	if (schema?.type === 'date' || schema?.type === 'date_range') {
		const msA = parseDateMs(a);
		const msB = parseDateMs(b);
		if (msA !== null && msB !== null) return msA - msB;
	}
	const numA = toComparableNumber(a);
	const numB = toComparableNumber(b);
	if (numA !== null && numB !== null) {
		return numA - numB;
	}
	if (typeof a === 'boolean' && typeof b === 'boolean') {
		return Number(a) - Number(b);
	}
	return collator.compare(toTextSearchString(a), toTextSearchString(b));
}

export function sortRecords(
	records: RecordItem[],
	sorts: SortRule[],
	schemaMap: Map<string, PropertySchema>,
): RecordItem[] {
	if (sorts.length === 0) return [...records];
	return [...records].sort((recA, recB) => {
		for (const rule of sorts) {
			const schema = schemaMap.get(rule.propertyId);
			const valA = schema ? getPropertyValue(recA, schema) : (recA.properties[rule.propertyId] ?? null);
			const valB = schema ? getPropertyValue(recB, schema) : (recB.properties[rule.propertyId] ?? null);
			const emptyA = isValueEmpty(valA);
			const emptyB = isValueEmpty(valB);
			if (emptyA && emptyB) continue;
			if (emptyA) return rule.nulls === 'first' ? -1 : 1;
			if (emptyB) return rule.nulls === 'first' ? 1 : -1;
			const cmp = compareValues(valA, valB, schema);
			if (cmp !== 0) {
				return rule.direction === 'asc' ? cmp : -cmp;
			}
		}
		return collator.compare(recA.name, recB.name);
	});
}

export interface RecordGroup {
	key: string;
	label: string;
	records: RecordItem[];
}

export function groupRecords(
	records: RecordItem[],
	groupBy: TableGroupConfig | undefined,
	schemaMap: Map<string, PropertySchema>,
): RecordGroup[] {
	if (!groupBy) {
		return [{ key: '__all__', label: 'All', records }];
	}
	const schema = schemaMap.get(groupBy.propertyId);
	const buckets = new Map<string, RecordItem[]>();

	for (const rec of records) {
		const raw = schema ? getPropertyValue(rec, schema) : (rec.properties[groupBy.propertyId] ?? null);
		let key: string;
		if (isValueEmpty(raw)) {
			key = '__empty__';
		} else if (typeof raw === 'boolean') {
			key = raw ? 'true' : 'false';
		} else if (Array.isArray(raw)) {
			key = raw[0] ? extractWikilinkLabel(raw[0]) : '__empty__';
		} else {
			key = toTextSearchString(raw) || '__empty__';
		}
		let list = buckets.get(key);
		if (!list) {
			list = [];
			buckets.set(key, list);
		}
		list.push(rec);
	}

	const keys = Array.from(buckets.keys());
	const optionOrder = new Map<string, number>();
	if (schema?.options) {
		schema.options.forEach((opt, idx) => optionOrder.set(opt.value, idx));
	}

	keys.sort((a, b) => {
		if (a === '__empty__') return 1;
		if (b === '__empty__') return -1;
		const ordA = optionOrder.get(a);
		const ordB = optionOrder.get(b);
		let cmp: number;
		if (ordA !== undefined && ordB !== undefined) {
			cmp = ordA - ordB;
		} else {
			cmp = collator.compare(a, b);
		}
		return groupBy.sortDirection === 'asc' ? cmp : -cmp;
	});

	return keys
		.filter((k) => !(groupBy.hideEmptyGroups && (buckets.get(k)?.length ?? 0) === 0))
		.map((k) => {
			let label = k === '__empty__' ? 'No Value' : k;
			if (schema?.type === 'checkbox') {
				if (k === 'true') label = 'Checked';
				if (k === 'false') label = 'Unchecked';
			} else if (schema?.options) {
				const opt = schema.options.find((o) => o.value === k);
				if (opt?.label) label = opt.label;
			}
			return {
				key: k,
				label,
				records: buckets.get(k) ?? [],
			};
		});
}

export interface AggregationResult {
	type: AggregationType;
	value: number | null;
	formatted: string;
}

export function computeAggregation(
	records: RecordItem[],
	schema: PropertySchema,
	type: AggregationType | undefined,
): AggregationResult {
	const agg = type ?? 'none';
	if (agg === 'none') return { type: 'none', value: null, formatted: '' };
	if (agg === 'count') {
		return { type: agg, value: records.length, formatted: String(records.length) };
	}

	const values = records.map((r) => getPropertyValue(r, schema));
	if (agg === 'count_empty') {
		const c = values.filter(isValueEmpty).length;
		return { type: agg, value: c, formatted: String(c) };
	}
	if (agg === 'count_not_empty') {
		const c = values.filter((v) => !isValueEmpty(v)).length;
		return { type: agg, value: c, formatted: String(c) };
	}
	if (agg === 'percent_checked') {
		if (records.length === 0) return { type: agg, value: 0, formatted: '0%' };
		const checked = values.filter((v) => v === true).length;
		const pct = Math.round((checked / records.length) * 100);
		return { type: agg, value: pct, formatted: `${pct}%` };
	}

	const nums = values
		.map(toComparableNumber)
		.filter((n): n is number => n !== null);
	if (nums.length === 0) {
		return { type: agg, value: null, formatted: '—' };
	}

	let res = 0;
	if (agg === 'sum') res = nums.reduce((a, b) => a + b, 0);
	else if (agg === 'avg') res = nums.reduce((a, b) => a + b, 0) / nums.length;
	else if (agg === 'min') res = Math.min(...nums);
	else if (agg === 'max') res = Math.max(...nums);

	const decimals = schema.numberFormat?.decimals ?? (Number.isInteger(res) ? 0 : 1);
	const formatted =
		schema.numberFormat?.style === 'percent'
			? `${res.toFixed(decimals)}%`
			: schema.numberFormat?.style === 'currency'
				? `${schema.numberFormat.currency ?? '$'}${res.toLocaleString(undefined, { maximumFractionDigits: decimals })}`
				: res.toLocaleString(undefined, { maximumFractionDigits: decimals });

	return { type: agg, value: res, formatted };
}

/**
 * Extracts simple top-level AND + eq filter rules as default frontmatter values
 * when creating a new record inside a filtered view.
 */
export function extractDefaultsFromFilter(
	filter: FilterGroup | undefined,
	schemaMap: Map<string, PropertySchema>,
): Record<string, PropertyValue> {
	const defaults: Record<string, PropertyValue> = {};
	if (!filter || filter.combinator !== 'and') return defaults;
	for (const rule of filter.rules) {
		if (rule.kind !== 'condition' || rule.operator !== 'eq') continue;
		if (rule.value === undefined || isRelativeDateValue(rule.value)) continue;
		const schema = schemaMap.get(rule.propertyId);
		if (!schema || schema.type === 'title' || schema.type === 'file_meta' || schema.type === 'date_range') {
			continue;
		}
		const key = schema.key ?? schema.id;
		defaults[key] = rule.value;
	}
	return defaults;
}

export type AxisSide = 'high' | 'low' | 'unassigned';

export function evaluateMatrixAxis(
	record: RecordItem,
	axis: MatrixAxisConfig,
	schemaMap: Map<string, PropertySchema>,
): AxisSide {
	const schema = schemaMap.get(axis.propertyId);
	const raw = schema ? getPropertyValue(record, schema) : (record.properties[axis.propertyId] ?? null);

	if (axis.mode === 'boolean') {
		if (raw === true) return 'high';
		if (raw === false) return 'low';
		return 'unassigned';
	}

	if (axis.mode === 'threshold') {
		const num = toComparableNumber(raw);
		if (num === null || !axis.threshold) return 'unassigned';
		const isHigh =
			axis.threshold.operator === '>='
				? num >= axis.threshold.cutoff
				: num > axis.threshold.cutoff;
		return isHigh ? 'high' : 'low';
	}

	if (axis.mode === 'option_bucket') {
		if (!axis.buckets || isValueEmpty(raw)) return 'unassigned';
		const valStr = Array.isArray(raw) ? (raw[0] ?? '') : String(raw);
		if (axis.buckets.highValues.includes(valStr)) return 'high';
		if (axis.buckets.lowValues.includes(valStr)) return 'low';
		return 'unassigned';
	}

	return 'unassigned';
}

export interface MatrixClassification {
	quadrants: Record<QuadrantKey, RecordItem[]>;
	unassigned: RecordItem[];
}

export function classifyMatrixRecords(
	records: RecordItem[],
	view: MatrixViewConfig,
	schemaMap: Map<string, PropertySchema>,
): MatrixClassification {
	const quadrants: Record<QuadrantKey, RecordItem[]> = {
		q1_highX_highY: [],
		q2_lowX_highY: [],
		q3_highX_lowY: [],
		q4_lowX_lowY: [],
	};
	const unassigned: RecordItem[] = [];

	for (const rec of records) {
		const xSide = evaluateMatrixAxis(rec, view.xAxis, schemaMap);
		const ySide = evaluateMatrixAxis(rec, view.yAxis, schemaMap);
		if (xSide === 'unassigned' || ySide === 'unassigned') {
			unassigned.push(rec);
			continue;
		}
		if (xSide === 'high' && ySide === 'high') quadrants.q1_highX_highY.push(rec);
		else if (xSide === 'low' && ySide === 'high') quadrants.q2_lowX_highY.push(rec);
		else if (xSide === 'high' && ySide === 'low') quadrants.q3_highX_lowY.push(rec);
		else quadrants.q4_lowX_lowY.push(rec);
	}

	return { quadrants, unassigned };
}

function getAxisWriteValue(axis: MatrixAxisConfig, side: 'high' | 'low'): PropertyValue {
	if (axis.mode === 'boolean') {
		return side === 'high';
	}
	if (axis.mode === 'threshold' && axis.threshold) {
		return side === 'high' ? axis.threshold.highWriteValue : axis.threshold.lowWriteValue;
	}
	if (axis.mode === 'option_bucket' && axis.buckets) {
		return side === 'high' ? axis.buckets.highWriteValue : axis.buckets.lowWriteValue;
	}
	return side === 'high';
}

export function computeQuadrantWritePatch(
	quadrant: QuadrantKey,
	view: MatrixViewConfig,
	schemaMap: Map<string, PropertySchema>,
): PropertyPatch {
	const xSide: 'high' | 'low' =
		quadrant === 'q1_highX_highY' || quadrant === 'q3_highX_lowY' ? 'high' : 'low';
	const ySide: 'high' | 'low' =
		quadrant === 'q1_highX_highY' || quadrant === 'q2_lowX_highY' ? 'high' : 'low';

	const xKey = schemaMap.get(view.xAxis.propertyId)?.key ?? view.xAxis.propertyId;
	const yKey = schemaMap.get(view.yAxis.propertyId)?.key ?? view.yAxis.propertyId;

	return {
		[xKey]: getAxisWriteValue(view.xAxis, xSide),
		[yKey]: getAxisWriteValue(view.yAxis, ySide),
	};
}

export interface QueryResult {
	records: RecordItem[];
	totalBeforeFilter: number;
}

export function executeQueryPipeline(
	allRecords: RecordItem[],
	scope: DataSourceScope,
	view: ViewConfig,
	schemas: PropertySchema[],
	schemaMap: Map<string, PropertySchema>,
	searchQuery: string,
	now: Date = new Date(),
): QueryResult {
	const scoped = allRecords.filter((rec) => matchesScope(rec, scope));
	const filtered = scoped.filter(
		(rec) =>
			evaluateFilterGroup(rec, view.filter, schemaMap, now) &&
			matchesSearch(rec, searchQuery, schemas),
	);
	const sorted = sortRecords(filtered, view.sorts, schemaMap);
	return {
		records: sorted,
		totalBeforeFilter: scoped.length,
	};
}
