import {
	SEMANTIC_COLORS,
	type DateRangeValue,
	type PropertyPatch,
	type PropertySchema,
	type PropertyType,
	type PropertyValue,
	type RecordItem,
	type ResolvedPropertyValue,
	type SelectOption,
	type SemanticColor,
} from '../contracts/types';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?$/;
const WIKILINK_RE = /^\[\[.+]]$/;
const URL_RE = /^(https?:\/\/|obsidian:\/\/)\S+$/i;

export function pickDeterministicColor(seed: string): SemanticColor {
	let hash = 0;
	for (let i = 0; i < seed.length; i++) {
		hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
	}
	return SEMANTIC_COLORS[hash % SEMANTIC_COLORS.length];
}

export function isWikilink(value: string): boolean {
	return WIKILINK_RE.test(value.trim());
}

export function extractWikilinkLabel(value: string): string {
	const trimmed = value.trim();
	if (!trimmed.startsWith('[[') || !trimmed.endsWith(']]')) {
		return trimmed;
	}
	const inner = trimmed.slice(2, -2);
	const pipeIdx = inner.indexOf('|');
	if (pipeIdx >= 0) {
		return inner.slice(pipeIdx + 1).trim();
	}
	const slashIdx = inner.lastIndexOf('/');
	return slashIdx >= 0 ? inner.slice(slashIdx + 1).trim() : inner.trim();
}

export function formatWikilink(target: string): string {
	const clean = target.trim();
	if (!clean) return '';
	if (isWikilink(clean)) return clean;
	return `[[${clean}]]`;
}

function inferTypeFromValues(key: string, values: PropertyValue[]): PropertyType {
	const nonEmpty = values.filter((v) => v !== null && v !== undefined && v !== '');
	if (nonEmpty.length === 0) return 'text';

	if (nonEmpty.every((v) => typeof v === 'boolean')) {
		return 'checkbox';
	}

	if (nonEmpty.every((v) => typeof v === 'number')) {
		const lowerKey = key.toLowerCase();
		if (lowerKey.includes('progress') || lowerKey.includes('percent')) {
			return 'progress';
		}
		return 'number';
	}

	if (nonEmpty.every((v) => Array.isArray(v))) {
		const flat = nonEmpty.flatMap((v) => (Array.isArray(v) ? v : [])).filter(Boolean);
		if (flat.length > 0 && flat.every((item) => isWikilink(item))) {
			return 'relation';
		}
		return 'multi_select';
	}

	if (nonEmpty.every((v) => typeof v === 'string')) {
		const strs = nonEmpty as string[];
		if (strs.every((s) => ISO_DATE_RE.test(s.trim()))) {
			return 'date';
		}
		if (strs.every((s) => URL_RE.test(s.trim()))) {
			return 'url';
		}
		if (strs.every((s) => isWikilink(s))) {
			return 'relation';
		}
		const unique = new Set(strs.map((s) => s.trim()));
		const avgLen = strs.reduce((acc, s) => acc + s.length, 0) / strs.length;
		if (unique.size <= 12 && avgLen <= 24 && (strs.length >= 2 || key.toLowerCase() === 'status' || key.toLowerCase() === 'priority')) {
			return 'select';
		}
		return 'text';
	}

	return 'text';
}

function toDisplayLabel(key: string): string {
	return key
		.replace(/[_-]+/g, ' ')
		.replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Merge explicit schema definitions with properties discovered across records.
 * Always guarantees a leading `title` column.
 */
export function buildMergedSchema(
	explicitSchema: PropertySchema[],
	records: RecordItem[],
): PropertySchema[] {
	const result: PropertySchema[] = [];
	const byId = new Map<string, PropertySchema>();
	const coveredKeys = new Set<string>();

	const hasTitle = explicitSchema.some((s) => s.id === 'title' || s.type === 'title');
	if (!hasTitle) {
		const titleSchema: PropertySchema = { id: 'title', label: 'Title', type: 'title' };
		result.push(titleSchema);
		byId.set('title', titleSchema);
	}

	for (const raw of explicitSchema) {
		const copy: PropertySchema = {
			...raw,
			options: raw.options ? raw.options.map((o) => ({ ...o })) : undefined,
			rangeKeys: raw.rangeKeys ? { ...raw.rangeKeys } : undefined,
			numberFormat: raw.numberFormat ? { ...raw.numberFormat } : undefined,
		};
		result.push(copy);
		byId.set(copy.id, copy);
		if (copy.key) coveredKeys.add(copy.key);
		if (copy.rangeKeys) {
			coveredKeys.add(copy.rangeKeys.startKey);
			coveredKeys.add(copy.rangeKeys.endKey);
		}
	}

	// Collect all frontmatter keys & observed values
	const observedValues = new Map<string, PropertyValue[]>();
	for (const rec of records) {
		for (const [key, val] of Object.entries(rec.properties)) {
			if (val === undefined) continue;
			let list = observedValues.get(key);
			if (!list) {
				list = [];
				observedValues.set(key, list);
			}
			list.push(val);
		}
	}

	// Hydrate missing select/multi_select options on explicit schemas
	for (const schema of result) {
		if (schema.type !== 'select' && schema.type !== 'multi_select') continue;
		const key = schema.key ?? schema.id;
		const vals = observedValues.get(key) ?? [];
		const existing = new Map<string, SelectOption>();
		for (const opt of schema.options ?? []) {
			existing.set(opt.value, opt);
		}
		for (const v of vals) {
			const items = Array.isArray(v) ? v : typeof v === 'string' && v ? [v] : [];
			for (const item of items) {
				if (!existing.has(item)) {
					existing.set(item, { value: item, color: pickDeterministicColor(item) });
				}
			}
		}
		schema.options = Array.from(existing.values());
	}

	// Infer schemas for uncovered keys
	for (const [key, vals] of observedValues.entries()) {
		if (coveredKeys.has(key) || byId.has(key)) continue;
		const inferredType = inferTypeFromValues(key, vals);
		const schema: PropertySchema = {
			id: key,
			key,
			label: toDisplayLabel(key),
			type: inferredType,
			inferred: true,
		};
		if (inferredType === 'select' || inferredType === 'multi_select') {
			const seen = new Set<string>();
			const opts: SelectOption[] = [];
			for (const v of vals) {
				const items = Array.isArray(v) ? v : typeof v === 'string' && v ? [v] : [];
				for (const item of items) {
					if (!seen.has(item)) {
						seen.add(item);
						opts.push({ value: item, color: pickDeterministicColor(item) });
					}
				}
			}
			schema.options = opts;
		}
		if (inferredType === 'progress') {
			schema.progressSource = 'property';
		}
		result.push(schema);
		byId.set(schema.id, schema);
	}

	return result;
}

export function createSchemaMap(schemas: PropertySchema[]): Map<string, PropertySchema> {
	const map = new Map<string, PropertySchema>();
	for (const s of schemas) {
		map.set(s.id, s);
	}
	return map;
}

export function getPropertyValue(
	record: RecordItem,
	schema: PropertySchema,
): ResolvedPropertyValue {
	switch (schema.type) {
		case 'title':
			return record.name;
		case 'file_meta': {
			switch (schema.metaField) {
				case 'folder':
					return record.folder;
				case 'ctime':
					return record.ctime;
				case 'mtime':
					return record.mtime;
				case 'tags':
					return record.tags;
				default:
					return null;
			}
		}
		case 'date_range': {
			const startKey = schema.rangeKeys?.startKey ?? 'start';
			const endKey = schema.rangeKeys?.endKey ?? 'due';
			const rawStart = record.properties[startKey];
			const rawEnd = record.properties[endKey];
			return {
				start: typeof rawStart === 'string' && rawStart.trim() ? rawStart.trim() : null,
				end: typeof rawEnd === 'string' && rawEnd.trim() ? rawEnd.trim() : null,
			};
		}
		case 'progress': {
			if (schema.progressSource === 'tasks') {
				return record.computed.taskProgress;
			}
			const key = schema.key ?? schema.id;
			const raw = record.properties[key];
			if (typeof raw === 'number' && Number.isFinite(raw)) {
				return Math.max(0, Math.min(100, raw));
			}
			return null;
		}
		case 'checkbox': {
			const key = schema.key ?? schema.id;
			const raw = record.properties[key];
			if (raw === undefined || raw === null) return null;
			return raw === true;
		}
		case 'multi_select':
		case 'relation': {
			const key = schema.key ?? schema.id;
			const raw = record.properties[key];
			if (Array.isArray(raw)) return raw;
			if (typeof raw === 'string' && raw.trim()) return [raw.trim()];
			return [];
		}
		case 'select': {
			const key = schema.key ?? schema.id;
			const raw = record.properties[key];
			if (typeof raw === 'string') return raw.trim() || null;
			if (Array.isArray(raw) && raw.length > 0) return raw[0];
			return null;
		}
		case 'number': {
			const key = schema.key ?? schema.id;
			const raw = record.properties[key];
			if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
			if (typeof raw === 'string' && raw.trim() !== '') {
				const parsed = Number(raw);
				return Number.isFinite(parsed) ? parsed : null;
			}
			return null;
		}
		default: {
			const key = schema.key ?? schema.id;
			const raw = record.properties[key];
			if (raw === undefined) return null;
			return raw;
		}
	}
}

export function isDateRangeValue(val: ResolvedPropertyValue): val is DateRangeValue {
	return typeof val === 'object' && val !== null && !Array.isArray(val) && 'start' in val && 'end' in val;
}

export function buildPatchForProperty(
	schema: PropertySchema,
	nextValue: PropertyValue | DateRangeValue | undefined,
): PropertyPatch {
	if (schema.type === 'title' || schema.type === 'file_meta' || schema.type === 'formula') {
		return {};
	}
	if (schema.type === 'progress' && schema.progressSource === 'tasks') {
		return {};
	}
	if (schema.type === 'date_range') {
		const startKey = schema.rangeKeys?.startKey ?? 'start';
		const endKey = schema.rangeKeys?.endKey ?? 'due';
		const range = (nextValue ?? { start: null, end: null }) as DateRangeValue;
		return {
			[startKey]: range.start || null,
			[endKey]: range.end || null,
		};
	}
	const key = schema.key ?? schema.id;
	if (schema.type === 'relation' && Array.isArray(nextValue)) {
		const normalized = Array.from(
			new Set(nextValue.map((v) => formatWikilink(v)).filter(Boolean)),
		);
		return { [key]: normalized };
	}
	if (schema.type === 'multi_select' && Array.isArray(nextValue)) {
		const normalized = Array.from(new Set(nextValue.map((v) => v.trim()).filter(Boolean)));
		return { [key]: normalized };
	}
	if (schema.type === 'progress' && typeof nextValue === 'number') {
		return { [key]: Math.max(0, Math.min(100, Math.round(nextValue))) };
	}
	return { [key]: nextValue as PropertyValue | undefined };
}
