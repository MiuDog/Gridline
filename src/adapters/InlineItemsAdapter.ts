import type {
	CreateRecordInput,
	DataSourceAdapter,
	DataSourceScope,
	InlineItemData,
	PropertyPatch,
	PropertyValue,
	RecordEvent,
	RecordItem,
	TaskProgressMeta,
	Unsubscribe,
} from '@core/index';

let itemSeq = 0;

function computeTaskProgress(body: string): TaskProgressMeta {
	const matches = body.match(/^\s*[-*]\s+\[([ xX])\]/gm);
	if (!matches || matches.length === 0) return { done: 0, total: 0, percent: 0 };
	const done = matches.filter((m) => /\[[xX]\]/.test(m)).length;
	return { done, total: matches.length, percent: Math.round((done / matches.length) * 100) };
}

function extractWikilinks(text: string): string[] {
	const links = new Set<string>();
	const re = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(text)) !== null) {
		links.add(m[1].trim());
	}
	return Array.from(links);
}

function inlineItemToRecord(item: InlineItemData, index: number): { record: RecordItem; body: string } {
	const id = item.id || `item-${index + 1}-${++itemSeq}`;
	const title = typeof item.title === 'string' && item.title.trim() ? item.title : 'Untitled';
	const body = typeof item.body === 'string' ? item.body : '';
	const properties: Record<string, PropertyValue> = {};

	for (const [key, val] of Object.entries(item)) {
		if (key === 'id' || key === 'title' || key === 'body' || val === undefined) continue;
		properties[key] = Array.isArray(val) ? [...val] : val;
	}

	const tags = Array.isArray(properties.tags)
		? properties.tags.map((t) => String(t).replace(/^#/, ''))
		: [];

	const now = Date.now();
	return {
		record: {
			id,
			path: id,
			name: title,
			folder: '',
			ctime: now,
			mtime: now,
			tags,
			properties,
			computed: {
				taskProgress: computeTaskProgress(body),
				outlinks: extractWikilinks(`${title}\n${body}`),
			},
		},
		body,
	};
}

function recordToInlineItem(record: RecordItem, body: string): InlineItemData {
	const item: InlineItemData = {
		title: record.name,
	};
	for (const [key, val] of Object.entries(record.properties)) {
		if (val === undefined || val === null || val === '') continue;
		if (Array.isArray(val) && val.length === 0) continue;
		item[key] = Array.isArray(val) ? [...val] : val;
	}
	if (body.trim()) {
		item.body = body;
	}
	return item;
}

/**
 * Lightweight self-contained adapter for plain-text items stored inside a ```gridline block.
 * Never lists or creates vault .md files; notes are referenced purely via native [[wikilinks]].
 */
export class InlineItemsAdapter implements DataSourceAdapter {
	private entries = new Map<string, { record: RecordItem; body: string }>();
	private order: string[] = [];
	private listeners = new Set<(event: RecordEvent) => void>();
	private readonly onItemsChange?: (items: InlineItemData[]) => void;

	constructor(initialItems: InlineItemData[] = [], onItemsChange?: (items: InlineItemData[]) => void) {
		this.onItemsChange = onItemsChange;
		initialItems.forEach((raw, idx) => {
			const built = inlineItemToRecord(raw, idx);
			this.entries.set(built.record.id, built);
			this.order.push(built.record.id);
		});
	}

	exportItems(): InlineItemData[] {
		return this.order
			.map((id) => this.entries.get(id))
			.filter((e): e is { record: RecordItem; body: string } => Boolean(e))
			.map((e) => recordToInlineItem(e.record, e.body));
	}

	private notifyChange(event: RecordEvent): void {
		for (const listener of this.listeners) {
			listener(event);
		}
		this.onItemsChange?.(this.exportItems());
	}

	getSnapshot(_scope: DataSourceScope): RecordItem[] {
		return this.order
			.map((id) => this.entries.get(id)?.record)
			.filter((r): r is RecordItem => Boolean(r));
	}

	subscribe(_scope: DataSourceScope, listener: (event: RecordEvent) => void): Unsubscribe {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	async patchRecord(id: string, patch: PropertyPatch): Promise<void> {
		const entry = this.entries.get(id);
		if (!entry) return;
		const nextProps: Record<string, PropertyValue> = { ...entry.record.properties };
		for (const [key, val] of Object.entries(patch)) {
			if (val === undefined) {
				delete nextProps[key];
			} else {
				nextProps[key] = Array.isArray(val) ? [...val] : val;
			}
		}
		const nextTags = Array.isArray(nextProps.tags)
			? nextProps.tags.map((t) => String(t).replace(/^#/, ''))
			: entry.record.tags;
		const updated: RecordItem = {
			...entry.record,
			mtime: Date.now(),
			tags: nextTags,
			properties: nextProps,
		};
		this.entries.set(id, { ...entry, record: updated });
		this.notifyChange({ type: 'upserted', record: updated });
	}

	async batchPatch(patches: Array<{ id: string; patch: PropertyPatch }>): Promise<void> {
		for (const item of patches) {
			await this.patchRecord(item.id, item.patch);
		}
	}

	async createRecord(input: CreateRecordInput): Promise<RecordItem> {
		const id = `item-${Date.now()}-${++itemSeq}`;
		const title = input.title.trim() || 'New item';
		const body = input.body ?? '';
		const props: Record<string, PropertyValue> = {};
		if (input.properties) {
			for (const [k, v] of Object.entries(input.properties)) {
				if (v !== undefined) props[k] = v as PropertyValue;
			}
		}
		const now = Date.now();
		const record: RecordItem = {
			id,
			path: id,
			name: title,
			folder: '',
			ctime: now,
			mtime: now,
			tags: Array.isArray(props.tags) ? props.tags.map(String) : [],
			properties: props,
			computed: {
				taskProgress: computeTaskProgress(body),
				outlinks: extractWikilinks(`${title}\n${body}`),
			},
		};
		this.entries.set(id, { record, body });
		this.order.push(id);
		this.notifyChange({ type: 'upserted', record });
		return record;
	}

	async renameRecord(id: string, newTitle: string): Promise<string> {
		const entry = this.entries.get(id);
		const clean = newTitle.trim();
		if (!entry || !clean || clean === entry.record.name) return id;
		const updated: RecordItem = {
			...entry.record,
			name: clean,
			mtime: Date.now(),
			computed: {
				...entry.record.computed,
				outlinks: extractWikilinks(`${clean}\n${entry.body}`),
			},
		};
		this.entries.set(id, { ...entry, record: updated });
		this.notifyChange({ type: 'upserted', record: updated });
		return id;
	}

	async deleteRecord(id: string): Promise<void> {
		if (!this.entries.has(id)) return;
		this.entries.delete(id);
		this.order = this.order.filter((itemId) => itemId !== id);
		this.notifyChange({ type: 'deleted', id });
	}

	async readNoteBody(id: string): Promise<string> {
		return this.entries.get(id)?.body ?? '';
	}

	async writeNoteBody(id: string, body: string): Promise<void> {
		const entry = this.entries.get(id);
		if (!entry) return;
		const updated: RecordItem = {
			...entry.record,
			mtime: Date.now(),
			computed: {
				taskProgress: computeTaskProgress(body),
				outlinks: extractWikilinks(`${entry.record.name}\n${body}`),
			},
		};
		this.entries.set(id, { record: updated, body });
		this.notifyChange({ type: 'upserted', record: updated });
	}
}
