import {
	matchesScope,
	type CreateRecordInput,
	type DataSourceAdapter,
	type DataSourceScope,
	type PropertyPatch,
	type PropertyValue,
	type RecordEvent,
	type RecordItem,
	type TaskProgressMeta,
	type Unsubscribe,
} from '@core/index';

interface StoredMockNote {
	record: RecordItem;
	body: string;
}

const STORAGE_KEY = 'gridline:mock-vault:v1';

function computeTaskProgressFromBody(body: string): TaskProgressMeta {
	const matches = body.match(/^\s*[-*]\s+\[([ xX])\]/gm);
	if (!matches || matches.length === 0) {
		return { done: 0, total: 0, percent: 0 };
	}
	const total = matches.length;
	const done = matches.filter((line) => /\[[xX]\]/.test(line)).length;
	return { done, total, percent: Math.round((done / total) * 100) };
}

function extractOutlinksFromBody(body: string): string[] {
	const links = new Set<string>();
	const re = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
	let match: RegExpExecArray | null;
	while ((match = re.exec(body)) !== null) {
		links.add(match[1].trim());
	}
	return Array.from(links);
}

function createSeedNotes(): StoredMockNote[] {
	const now = Date.now();
	const day = 24 * 60 * 60 * 1000;
	const items: Array<{
		folder: string;
		name: string;
		tags: string[];
		properties: Record<string, PropertyValue>;
		body: string;
	}> = [
		{
			folder: 'Projects/Gridline',
			name: '實作 TableView 凍結首欄與鍵盤網格導覽',
			tags: ['engineering', 'product'],
			properties: {
				status: 'doing',
				priority: 'high',
				urgent: true,
				important: true,
				impact: 5,
				effort: 4,
				start: '2026-12-02',
				due: '2026-12-05',
				project: ['[[Gridline MVP]]'],
				tags: ['engineering', 'product'],
			},
			body: '## 實作目標\n\n打造接近 Notion 表格手感的鍵盤焦點系統與凍結標題欄。\n\n- [x] 建立 TanStack Table 欄位映射\n- [x] 首欄 Sticky Left 與 OPEN 按鈕\n- [x] 方向鍵與 Enter 行內編輯\n- [ ] 補齊大量資料虛擬滾動壓測',
		},
		{
			folder: 'Projects/Gridline',
			name: '串接 2×2 四象限跨區拖曳與樂觀寫回',
			tags: ['engineering', 'design'],
			properties: {
				status: 'doing',
				priority: 'high',
				urgent: true,
				important: true,
				impact: 5,
				effort: 3,
				start: '2026-12-03',
				due: '2026-12-04',
				project: ['[[Gridline MVP]]'],
				tags: ['engineering', 'design'],
			},
			body: '## 驗收要點\n\n拖曳卡片跨象限時，同時以單一 Transaction 寫回 X 軸與 Y 軸 Frontmatter，且按一次 `Ctrl+Z` 可完整還原。\n\n- [x] 整合 Pragmatic Drag and Drop\n- [x] 目標象限語意色高亮\n- [ ] 驗證 Obsidian 真機寫回零閃爍',
		},
		{
			folder: 'Projects/Gridline',
			name: '撰寫 Obsidian 社群外掛發布與 README 文件',
			tags: ['product'],
			properties: {
				status: 'todo',
				priority: 'high',
				urgent: true,
				important: true,
				impact: 4,
				effort: 2,
				start: '2026-12-04',
				due: '2026-12-06',
				project: ['[[Gridline MVP]]'],
				tags: ['product'],
			},
			body: '## 文件清單\n\n- [x] 確認 `manifest.json` 與 `versions.json`\n- [ ] 補齊中英文使用指南與截圖\n- [ ] 附上 `gridline` Code Block 內嵌範例',
		},
		{
			folder: 'Projects/Gridline',
			name: '規劃 Phase 2 甘特圖相依箭頭與時間塊排程',
			tags: ['planning', 'product'],
			properties: {
				status: 'todo',
				priority: 'medium',
				urgent: false,
				important: true,
				impact: 5,
				effort: 5,
				start: '2026-12-10',
				due: '2026-12-22',
				project: ['[[Gridline Roadmap]]'],
				tags: ['planning', 'product'],
			},
			body: '## 架構筆記\n\n沿用 Phase 1 的 `start` / `due` 雙欄位日期區間與 `depends_on` Wikilink 關聯，不需遷移既有筆記。\n\n- [ ] 評估 CSS Grid 自研 Timeline 與縮放尺度\n- [ ] 設計每日 06:00–24:00 Time-Blocking 拖曳排程',
		},
		{
			folder: 'Projects/MicroStereo',
			name: '調校 MicroStereo 與 Gridline 主題色票一致性',
			tags: ['design'],
			properties: {
				status: 'todo',
				priority: 'medium',
				urgent: false,
				important: true,
				impact: 4,
				effort: 2,
				start: '2026-12-07',
				due: '2026-12-11',
				project: ['[[MicroStereo Theme]]'],
				tags: ['design'],
			},
			body: '確認 `--gl-bg`、`--gl-surface`、`--gl-border` 與 MicroStereo 明暗與極深色模式完全協調。\n\n- [x] 確認變數映射表\n- [ ] 檢視 125% 縮放下的微邊框銳利度',
		},
		{
			folder: 'Tasks/Personal',
			name: '整理 Q4 財務報表與年度訂閱清單',
			tags: ['personal', 'planning'],
			properties: {
				status: 'todo',
				priority: 'medium',
				urgent: false,
				important: true,
				impact: 4,
				effort: 2,
				start: '2026-12-08',
				due: '2026-12-15',
				project: ['[[2026 年度覆盤]]'],
				tags: ['personal', 'planning'],
			},
			body: '- [ ] 匯出信用卡與雲端服務帳單\n- [ ] 檢視未使用的 SaaS 訂閱\n- [ ] 更新年度儲蓄目標進度',
		},
		{
			folder: 'Tasks/Ops',
			name: '回覆合作方測試環境帳號申請',
			tags: ['personal'],
			properties: {
				status: 'todo',
				priority: 'medium',
				urgent: true,
				important: false,
				impact: 2,
				effort: 1,
				start: '2026-12-03',
				due: '2026-12-03',
				project: ['[[日常維運]]'],
				tags: ['personal'],
			},
			body: '- [ ] 確認權限清單\n- [ ] 寄送臨時登入說明',
		},
		{
			folder: 'Tasks/Ops',
			name: '更新本機 Node.js 與 Git 開發工具鏈',
			tags: ['engineering'],
			properties: {
				status: 'done',
				priority: 'low',
				urgent: true,
				important: false,
				impact: 2,
				effort: 1,
				start: '2026-12-01',
				due: '2026-12-02',
				project: ['[[日常維運]]'],
				tags: ['engineering'],
			},
			body: '- [x] 升級至 Node 24 LTS\n- [x] 驗證 npm cache 與 Vitest 執行速度',
		},
		{
			folder: 'Tasks/Personal',
			name: '備份舊電腦桌面截圖與靈感素材',
			tags: ['personal'],
			properties: {
				status: 'todo',
				priority: 'low',
				urgent: false,
				important: false,
				impact: 1,
				effort: 2,
				start: '2026-12-18',
				due: '2026-12-28',
				project: ['[[個人整理]]'],
				tags: ['personal'],
			},
			body: '- [ ] 依年份分類圖片\n- [ ] 上傳冷備份硬碟',
		},
		{
			folder: 'Tasks/Backlog',
			name: '研究 Obsidian BasesView 原生 API 整合方式',
			tags: ['engineering', 'planning'],
			properties: {
				status: 'blocked',
				priority: 'low',
				urgent: false,
				important: false,
				impact: 3,
				effort: 4,
				start: '2026-12-20',
				due: '2026-12-30',
				project: ['[[Gridline Roadmap]]'],
				tags: ['engineering', 'planning'],
			},
			body: '等待 Phase 1 穩定後，再撰寫薄層 `BasesAdapter` 掛載 `registerBasesView()`。\n\n- [x] 確認純資料驅動介面契約\n- [ ] 驗證 Obsidian 最新版本 Bases 生命週期',
		},
		{
			folder: 'Inbox',
			name: '設計每日指揮中心 Bento Dashboard 版型草圖',
			tags: ['design', 'planning'],
			properties: {
				status: 'todo',
				priority: 'medium',
				impact: 5,
				effort: 3,
				due: '2026-12-14',
				project: ['[[Gridline Roadmap]]'],
				tags: ['design', 'planning'],
			},
			body: '尚未指定「緊急 / 重要」屬性，可直接從右側 **Unassigned Tray** 拖進任一象限一次補齊！\n\n- [ ] 規劃左側時間軸 + 右上四象限 + 右下指標卡',
		},
		{
			folder: 'Inbox',
			name: '收集 Notion 表格微互動細節清單',
			tags: ['product'],
			properties: {
				status: 'todo',
				priority: 'low',
				due: '2026-12-16',
				project: ['[[Gridline MVP]]'],
				tags: ['product'],
			},
			body: '尚未設定四象限屬性與 Impact/Effort 分數，適合用來測試未分類拖放體驗。',
		},
	];

	return items.map((item, idx) => {
		const path = item.folder ? `${item.folder}/${item.name}.md` : `${item.name}.md`;
		return {
			record: {
				id: path,
				path,
				name: item.name,
				folder: item.folder,
				ctime: now - (items.length - idx) * day,
				mtime: now - idx * 3600 * 1000,
				tags: item.tags,
				properties: item.properties,
				computed: {
					taskProgress: computeTaskProgressFromBody(item.body),
					outlinks: extractOutlinksFromBody(item.body),
				},
			},
			body: item.body,
		};
	});
}

export class MockDataSourceAdapter implements DataSourceAdapter {
	private notes = new Map<string, StoredMockNote>();
	private listeners = new Set<{ scope: DataSourceScope; listener: (ev: RecordEvent) => void }>();
	private readonly persistToStorage: boolean;
	private readonly simulatedDelayMs: number;

	constructor(options?: { persistToStorage?: boolean; simulatedDelayMs?: number }) {
		this.persistToStorage = options?.persistToStorage ?? false;
		this.simulatedDelayMs = options?.simulatedDelayMs ?? 0;
		this.loadInitial();
	}

	private loadInitial(): void {
		if (this.persistToStorage && typeof localStorage !== 'undefined') {
			try {
				const raw = localStorage.getItem(STORAGE_KEY);
				if (raw) {
					const parsed = JSON.parse(raw) as StoredMockNote[];
					if (Array.isArray(parsed) && parsed.length > 0) {
						for (const item of parsed) {
							this.notes.set(item.record.id, item);
						}
						return;
					}
				}
			} catch {
				// Fall back to fresh seed data
			}
		}
		this.seedDemoData(false);
	}

	private persist(): void {
		if (!this.persistToStorage || typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(this.notes.values())));
		} catch {
			// Ignore quota errors in browser dev mode
		}
	}

	private async delay(): Promise<void> {
		if (this.simulatedDelayMs > 0) {
			await new Promise((resolve) => setTimeout(resolve, this.simulatedDelayMs));
		}
	}

	private emit(event: RecordEvent): void {
		for (const sub of this.listeners) {
			if (event.type === 'snapshot') {
				sub.listener({
					type: 'snapshot',
					records: this.getSnapshot(sub.scope),
				});
			} else if (event.type === 'upserted') {
				if (matchesScope(event.record, sub.scope)) {
					sub.listener(event);
				} else {
					sub.listener({ type: 'deleted', id: event.record.id });
				}
			} else {
				sub.listener(event);
			}
		}
	}

	seedDemoData(broadcast = true): void {
		this.notes.clear();
		for (const item of createSeedNotes()) {
			this.notes.set(item.record.id, item);
		}
		this.persist();
		if (broadcast) {
			this.emit({ type: 'snapshot', records: Array.from(this.notes.values()).map((n) => n.record) });
		}
	}

	getSnapshot(scope: DataSourceScope): RecordItem[] {
		const list: RecordItem[] = [];
		for (const note of this.notes.values()) {
			if (matchesScope(note.record, scope)) {
				list.push(note.record);
			}
		}
		return list;
	}

	subscribe(scope: DataSourceScope, listener: (event: RecordEvent) => void): Unsubscribe {
		const entry = { scope, listener };
		this.listeners.add(entry);
		return () => {
			this.listeners.delete(entry);
		};
	}

	async patchRecord(id: string, patch: PropertyPatch): Promise<void> {
		await this.delay();
		const entry = this.notes.get(id);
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
		this.notes.set(id, { ...entry, record: updated });
		this.persist();
		this.emit({ type: 'upserted', record: updated });
	}

	async batchPatch(patches: Array<{ id: string; patch: PropertyPatch }>): Promise<void> {
		for (const item of patches) {
			await this.patchRecord(item.id, item.patch);
		}
	}

	async createRecord(input: CreateRecordInput): Promise<RecordItem> {
		await this.delay();
		const folder = (input.folder ?? 'Inbox').replace(/^\/+|\/+$/g, '');
		const baseTitle = input.title.trim() || 'Untitled Task';
		let candidateName = baseTitle;
		let suffix = 1;
		const makePath = (name: string) => (folder ? `${folder}/${name}.md` : `${name}.md`);
		while (this.notes.has(makePath(candidateName))) {
			candidateName = `${baseTitle} ${++suffix}`;
		}
		const path = makePath(candidateName);
		const now = Date.now();
		const props: Record<string, PropertyValue> = {};
		if (input.properties) {
			for (const [k, v] of Object.entries(input.properties)) {
				if (v !== undefined) props[k] = v as PropertyValue;
			}
		}
		const body = input.body ?? `## ${candidateName}\n\n- [ ] Define next concrete step`;
		const record: RecordItem = {
			id: path,
			path,
			name: candidateName,
			folder,
			ctime: now,
			mtime: now,
			tags: Array.isArray(props.tags) ? props.tags.map(String) : [],
			properties: props,
			computed: {
				taskProgress: computeTaskProgressFromBody(body),
				outlinks: extractOutlinksFromBody(body),
			},
		};
		this.notes.set(path, { record, body });
		this.persist();
		this.emit({ type: 'upserted', record });
		return record;
	}

	async renameRecord(id: string, newTitle: string): Promise<string> {
		await this.delay();
		const entry = this.notes.get(id);
		const clean = newTitle.trim();
		if (!entry || !clean || clean === entry.record.name) return id;
		const nextPath = entry.record.folder ? `${entry.record.folder}/${clean}.md` : `${clean}.md`;
		if (this.notes.has(nextPath)) return id;

		const updated: RecordItem = {
			...entry.record,
			id: nextPath,
			path: nextPath,
			name: clean,
			mtime: Date.now(),
		};
		this.notes.delete(id);
		this.notes.set(nextPath, { ...entry, record: updated });
		this.persist();
		this.emit({ type: 'renamed', oldId: id, newId: nextPath, record: updated });
		return nextPath;
	}

	async deleteRecord(id: string): Promise<void> {
		await this.delay();
		if (!this.notes.has(id)) return;
		this.notes.delete(id);
		this.persist();
		this.emit({ type: 'deleted', id });
	}

	async readNoteBody(id: string): Promise<string> {
		return this.notes.get(id)?.body ?? '';
	}

	async writeNoteBody(id: string, body: string): Promise<void> {
		const entry = this.notes.get(id);
		if (!entry) return;
		const updated: RecordItem = {
			...entry.record,
			mtime: Date.now(),
			computed: {
				taskProgress: computeTaskProgressFromBody(body),
				outlinks: extractOutlinksFromBody(body),
			},
		};
		this.notes.set(id, { record: updated, body });
		this.persist();
		this.emit({ type: 'upserted', record: updated });
	}
}
