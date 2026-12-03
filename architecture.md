# Gridline 架構設計

Gridline 是一個 **Inline-First（原生文件優先）** 的 Obsidian 互動元件系統。它不取代 Obsidian 原生筆記工作流，也不另開獨立資料庫 App 視窗，而是讓使用者在任意原生 `.md` 筆記中自由插入 ```` ```gridline ```` 互動元件（如資料庫表格、四象限矩陣、未來的看板／甘特圖／日曆），僅提供專門的視覺化渲染與雙向互動能力。所有元件共享同一份 Vault Markdown Frontmatter 作為單一事實來源，在任一元件內拖曳或編輯都會原子寫回原始 `.md` 檔案並即時同步至同頁其他元件。

本文件定義 Gridline 的系統分層、核心資料模型、Inline YAML 設定契約、雙向同步與撤銷機制、Phase 1（Table + 2×2 Matrix）實作規格，以及建置與驗證邊界。

---

## 一、核心設計原則

1. **Native Notes First（原生筆記為唯一版面宿主）**
   * 使用者以原生 Markdown 標題、段落、Callout、多欄排版自由組織頁面，在需要互動能力的位置放入 ```` ```gridline ```` 區塊即可。
   * 不強制建立 `_gridline/` 外部設定資料夾，也不強佔側欄／分頁工作區。
2. **Single Source of Truth（純 Markdown 單一事實來源）**
   * 每筆紀錄即是一篇 Vault 內的 `.md` 筆記；欄位值存於標準 YAML Frontmatter，優先沿用 Obsidian 原生格式（ISO 日期、`[[Wikilink]]` 關聯、平坦雙欄位日期區間）。
3. **Core / UI / Host 三層解耦與雙宿主運行**
   * 查詢引擎、Schema 推斷、篩選排序分組與撤銷堆疊全部實作為純 TypeScript（零 DOM、零 Obsidian 依賴）。
   * **Obsidian 原生筆記內嵌（`MarkdownRenderChild`）**：透過 ```` ```gridline ```` 程式碼區塊在 Live Preview 與 Reading View 渲染互動元件，並支援 UI 調整後自動寫回該區塊 YAML。
   * **瀏覽器原生筆記模擬器（Vite Standalone + `MockDataSourceAdapter`）**：在單一模擬 Markdown 文件內同時嵌入多個即時聯動的 Gridline 元件，提供毫秒級 HMR 調校與互動回歸驗證。
4. **作用域樣式隔離與 Viewport Portal**
   * 採用 `@layer theme, base, components, utilities;` ＋ `.gl-root` 作用域容器 ＋ Obsidian 原生 CSS 變數映射（零全域 Preflight 污染，相容亮暗與 MicroStereo 等主題）。
   * `SidePeekDrawer`、Radix Popover 與 Toast 全部 Portal 至 `document.body` 下的單例 `.gl-portal-root`，徹底避開 Obsidian 程式碼區塊容器（`contain` / `overflow`）對 `position: fixed` 與彈窗的裁切。
   * 同頁多元件透過 `instanceId` 嚴格隔離 Pragmatic DnD 拖曳監聽與鍵盤焦點快捷鍵。

---

## 二、系統分層與模組契約

### 2.1 分層拓樸

```mermaid
flowchart TD
	subgraph Hosts["宿主層（Host & Runtime Adapters）"]
		ObsPlugin["GridlinePlugin (Obsidian)"]
		ItemView["GridlineWorkbenchView (ItemView)"]
		Embed["GridlineEmbedChild (Code Block)"]
		BrowserDev["Browser Standalone Shell (Vite HMR)"]
	end

	subgraph Adapters["資料適配層（DataSourceAdapter 契約）"]
		ObsAdapter["ObsidianVaultAdapter"]
		PreviewBridge["ObsidianNotePreviewBridge"]
		MockAdapter["MockDataSourceAdapter"]
		BasesFuture["BasesAdapter (Phase 3 預留)"]
	end

	subgraph Core["純邏輯核心層（src/core，無 DOM / 無 Obsidian 依賴）"]
		Schema["SchemaEngine (推斷與合併)"]
		Query["QueryPipeline (Filter / Sort / Group / Aggregate)"]
		Mutation["MutationEngine + UndoManager"]
		ConfigIO["ConfigSerializer (驗證與版本遷移)"]
	end

	subgraph UI["視圖與互動層（src/ui，React 19 + Radix + Tailwind）"]
		Shell["GridlineShell (View Tabs / Control Bar / Shortcuts)"]
		Editors["InlinePropertyEditors (多型別儲存格編輯器)"]
		SidePeek["SidePeekDrawer (屬性表單 + 內文預覽)"]
		Registry["ViewRegistry (可插拔視圖註冊表)"]
		Table["TableView (Phase 1)"]
		Matrix["MatrixView 2x2 (Phase 1)"]
		FutureViews["Kanban / Calendar / Gantt / Bento (Phase 2-3)"]
	end

	ObsPlugin --> ItemView
	ObsPlugin --> Embed
	ItemView --> ObsAdapter
	Embed --> ObsAdapter
	ItemView --> PreviewBridge
	Embed --> PreviewBridge
	BrowserDev --> MockAdapter

	ObsAdapter --> Core
	MockAdapter --> Core
	BasesFuture -.-> Core

	Core --> Shell
	Shell --> Editors
	Shell --> SidePeek
	PreviewBridge --> SidePeek
	Shell --> Registry
	Registry --> Table
	Registry --> Matrix
	Registry -.-> FutureViews
```

### 2.2 模組與介面責任表

| 模組 / 介面 | 預定路徑 | 責任 |
| :--- | :--- | :--- |
| `GridlinePlugin` | `src/obsidian/GridlinePlugin.ts` | 外掛入口；註冊 `ItemView`、```` ```gridline ```` Code Block 處理器、命令面板、設定頁與全域 Vault 事件分派。 |
| `GridlineWorkbenchView` | `src/obsidian/WorkbenchView.ts` | 繼承 `ItemView`；管理全頁工作台容器、WorkspaceConfig 載入與 React Root 生命週期清理。 |
| `GridlineEmbedChild` | `src/obsidian/EmbedChild.ts` | 繼承 `MarkdownRenderChild`；解析區塊內參照或內聯 YAML 並掛載精簡版 `GridlineShell`。 |
| `DataSourceAdapter` | `src/core/contracts/adapter.ts` | 宿主無關的資料讀寫與訂閱介面（`listRecords`, `patchRecord`, `batchPatch`, `createRecord`, `renameRecord`, `deleteRecord`, `subscribe`）。 |
| `ObsidianVaultAdapter` | `src/adapters/ObsidianVaultAdapter.ts` | 封裝 `metadataCache` 讀取、`processFrontMatter` 寫回、Per-File 寫入佇列、樂觀覆蓋層與回音抑制。 |
| `ObsidianNotePreviewBridge` | `src/adapters/ObsidianNotePreviewBridge.ts` | 橋接 Side Peek 的 Markdown 內文渲染（`MarkdownRenderer.render`）、Hover 預覽與開啟原生分頁。 |
| `MockDataSourceAdapter` | `src/adapters/MockDataSourceAdapter.ts` | 瀏覽器獨立模式的記憶體 / `localStorage` 實作，內建多情境擬真資料與可調寫入延遲。 |
| `SchemaEngine` | `src/core/schema/SchemaEngine.ts` | 合併使用者顯式欄位定義與 Frontmatter 自動型別推斷，維護 Select 選項清單與語意色票。 |
| `QueryPipeline` | `src/core/query/QueryPipeline.ts` | 依序執行資料範圍篩選、AND/OR 條件過濾、全文搜尋、多層排序、分組與聚合統計。 |
| `MutationEngine` | `src/core/mutation/MutationEngine.ts` | 將 UI 異動封裝為原子 Transaction（支援單次改多欄位），維護 `UndoManager` 堆疊與錯誤回滾。 |
| `ConfigSerializer` | `src/core/config/ConfigSerializer.ts` | 處理 `.gridline.json` 與 Code Block YAML 的解析、Schema 驗證、預設值補全與 `schemaVersion` 遷移。 |
| `GridlineShell` | `src/ui/shell/GridlineShell.tsx` | 統一外框：View Tabs、View Control Bar、全域快捷鍵（`Ctrl/Cmd+Z`、方向鍵、`/` 搜尋）與狀態提示。 |
| `ViewRegistry` | `src/ui/views/registry.ts` | 以 `ViewType` 註冊視圖元件、預設設定生成器與能力宣告（是否支援分組、拖曳、聚合等）。 |
| `TableView` | `src/ui/views/table/TableView.tsx` | Phase 1 資料庫表格（TanStack Table + TanStack Virtual + 凍結首欄 + 鍵盤網格焦點 + 底部聚合）。 |
| `MatrixView` | `src/ui/views/matrix/MatrixView.tsx` | Phase 1 2×2 四象限矩陣（雙軸條件定義 + Pragmatic DnD 跨區原子更新 + 未分類暫存區）。 |
| `SidePeekDrawer` | `src/ui/sidepeek/SidePeekDrawer.tsx` | 右側預覽抽屜；上方為完整屬性表單，下方透過 PreviewBridge 顯示筆記正文並支援上下筆快速切換。 |

### 2.3 核心類別關係

```mermaid
classDiagram
	class DataSourceAdapter {
		<<interface>>
		+getSnapshot(scope) RecordItem[]
		+subscribe(scope, listener) Unsubscribe
		+patchRecord(id, patch) Promise~void~
		+batchPatch(patches) Promise~void~
		+createRecord(input) Promise~RecordItem~
		+renameRecord(id, newName) Promise~string~
		+deleteRecord(id, trash) Promise~void~
	}

	class ObsidianVaultAdapter {
		-writeQueues Map~string, Promise~
		-echoMap Map~string, PendingEcho~
		+patchRecord(id, patch) Promise~void~
	}

	class MockDataSourceAdapter {
		-records Map~string, RecordItem~
		+seedDemoData() void
	}

	class WorkspaceStore {
		+config WorkspaceConfig
		+records RecordItem[]
		+optimisticOverlay Map~string, PropertyPatch~
		+activeViewId string
		+sidePeekRecordId string?
		+applyTransaction(tx) Promise~void~
		+undo() Promise~void~
		+redo() Promise~void~
	}

	class QueryPipeline {
		+execute(records, schema, viewConfig, search) QueryResult
	}

	class MutationEngine {
		-undoStack Transaction[]
		-redoStack Transaction[]
		+createPatchTx(record, patch, label) Transaction
	}

	DataSourceAdapter <|.. ObsidianVaultAdapter
	DataSourceAdapter <|.. MockDataSourceAdapter
	WorkspaceStore --> DataSourceAdapter : 讀寫與訂閱
	WorkspaceStore --> QueryPipeline : 計算視圖投影
	WorkspaceStore --> MutationEngine : 原子更新與撤銷
```

---

## 三、核心資料模型（Canonical Data Model）

### 3.1 紀錄物件契約（`RecordItem`）

每篇符合資料來源範圍的 `.md` 筆記會被正規化為一份唯讀快照 `RecordItem`：

```ts
export type PropertyPrimitive = string | number | boolean | null;
export type PropertyValue = PropertyPrimitive | string[];

export interface TaskProgressMeta {
	done: number;
	total: number;
	/** 0..100，total === 0 時為 0 */
	percent: number;
}

export interface RecordItem {
	/** 穩定識別碼：預設為標準化 Vault 路徑（如 "Tasks/設計資料庫.md"） */
	id: string;
	/** Vault 相對路徑（一律使用正斜線 `/`） */
	path: string;
	/** 筆記標題（不含 .md 副檔名） */
	name: string;
	/** 所屬資料夾路徑（根目錄為 ""） */
	folder: string;
	/** 建立與最後修改時間戳（ms） */
	ctime: number;
	mtime: number;
	/** 合併 Frontmatter tags 與正文 #tag，統一移除前導 `#` 並去重 */
	tags: string[];
	/** YAML Frontmatter 屬性鍵值對（僅包含純資料欄位） */
	properties: Record<string, PropertyValue>;
	/** 從 FileCache 衍生的唯讀統計，不回寫 Frontmatter */
	computed: {
		taskProgress: TaskProgressMeta;
		outlinks: string[];
	};
}
```

> **識別碼與重命名規則**：不強制往使用者每篇筆記寫入 `gl_id` UUID 以維持 Markdown 乾淨。預設以標準化 `path` 作為 `id`；當 `vault.on('rename')` 發生時，由 `ObsidianVaultAdapter` 即時發送 `RecordEvent { type: 'renamed', oldId, newId, record }`，同步更新選取狀態、Side Peek 與本地暫存。

### 3.2 屬性型別系統與 YAML Frontmatter 映射

為兼顧「Notion 級豐富欄位體驗」與「Obsidian 原生 Properties 面板相容性」，所有屬性型別皆嚴格定義其 YAML 儲存格式：

| `PropertyType` | YAML Frontmatter 儲存格式 | 讀取 / 容錯正規化 | 寫回策略 | 適用視圖 |
| :--- | :--- | :--- | :--- | :--- |
| `title` | 檔案名稱（非 Frontmatter） | 取 `file.basename` | `fileManager.renameFile()`（自動維護雙鏈） | 全視圖 |
| `text` | `string` | 數字/布林轉字串顯示 | 寫入字串；空字串可選清除鍵 | 全視圖 |
| `number` | `number` | 接受可解析數字字串 | 寫入數值型別（支援 `plain \| currency \| percent` 顯示格式） | Table / Chart / KPI / Matrix |
| `checkbox` | `boolean` | 僅 `true` 視為勾選 | 寫入 `true` / `false` | Table / Matrix / Kanban |
| `select` | `string` | 單一字串；陣列取首項 | 寫入單一字串；清空時設為 `null` 或刪鍵 | Table / Kanban / Matrix / Chart |
| `multi_select` | `string[]` | 單一字串自動包成單元素陣列 | 寫入 YAML array；去重保序 | Table / Gallery / Filter |
| `date` | `"YYYY-MM-DD"` 或 `"YYYY-MM-DDTHH:mm"` | 接受 `Date` 物件或 ISO 字串 | 統一輸出本地日期 ISO 字串（相容 Obsidian 原生日期屬性） | Table / Calendar / Time-Block |
| `date_range` | **雙平坦欄位綁定**（`startKey` + `endKey`） | 同時讀取兩個日期鍵（如 `start`、`due`） | 單一編輯動作同步原子寫入兩鍵；**不寫入嵌套 YAML 物件** | Table / Timeline (Gantt) / Calendar |
| `relation` | `string[]`（Wikilink 陣列） | 解析 `[[Target]]` / `[[Target\|Alias]]` | 統一以 `["[[Note Name]]"]` 寫回，與反向連結和圖譜原生互通 | Table / Timeline 相依箭頭 / Project Rollup |
| `progress` | `number` (`0–100`) 或 `computed.taskProgress` | `source: "property"` 讀數值；`source: "tasks"` 讀唯讀勾選率 | 僅 `property` 模式允許寫回 `0–100` | Table / Roadmap / KPI |
| `url` | `string` | 驗證 `http(s)://` 或 `obsidian://` | 寫入字串 | Table / Gallery |
| `file_meta` | 系統唯讀（`file.folder` / `file.ctime` / `file.mtime` / `file.tags`） | 直接讀 `RecordItem` 系統欄 | 不可編輯（`file.tags` 另可透過 `multi_select` 對應 `tags` 欄位編輯） | 全視圖 |
| `formula` *(Phase 2)* | 不寫回 Frontmatter（存於 `Schema` 定義） | 由安全表達式求值器即時計算 | 唯讀 | Table / KPI / Chart |

### 3.3 欄位定義契約（`PropertySchema`）

```ts
export type PropertyType =
	| 'title'
	| 'text'
	| 'number'
	| 'checkbox'
	| 'select'
	| 'multi_select'
	| 'date'
	| 'date_range'
	| 'relation'
	| 'progress'
	| 'url'
	| 'file_meta'
	| 'formula';

export type SemanticColor =
	| 'gray' | 'brown' | 'orange' | 'yellow'
	| 'green' | 'blue' | 'purple' | 'pink' | 'red';

export interface SelectOption {
	value: string;
	label?: string;
	color: SemanticColor;
}

export interface PropertySchema {
	/** 唯一欄位 ID（通常與 Frontmatter key 相同；date_range 或系統欄可自訂 ID） */
	id: string;
	/** 介面顯示名稱 */
	label: string;
	type: PropertyType;
	/** 對應的 Frontmatter 欄位鍵名（title / file_meta / date_range 例外） */
	key?: string;
	/** date_range 專用：綁定的起始與結束 Frontmatter 鍵名 */
	rangeKeys?: { startKey: string; endKey: string };
	/** select / multi_select 選項色票與順序 */
	options?: SelectOption[];
	/** number 顯示格式 */
	numberFormat?: {
		style: 'plain' | 'currency' | 'percent';
		currency?: string;
		decimals?: number;
	};
	/** progress 來源模式 */
	progressSource?: 'property' | 'tasks';
	/** file_meta 對應系統欄位 */
	metaField?: 'folder' | 'ctime' | 'mtime' | 'tags';
	/** 是否由 SchemaEngine 自動推斷產生（使用者顯式編輯後轉為 false） */
	inferred?: boolean;
}
```

### 3.4 統一標準 Markdown 筆記範例

同一篇筆記無需任何專有語法，即可同時驅動 Table、2×2 四象限、看板、甘特圖與日曆：

```markdown
---
status: doing
priority: high
urgent: true
important: true
effort: 2
impact: 5
start: 2026-12-02
due: 2026-12-08
project:
  - "[[Gridline 專案]]"
depends_on:
  - "[[完成核心資料模型設計]]"
tags:
  - product
  - phase-1
---

# 實作 TableView 與四象限同步

- [x] 定義 `DataSourceAdapter` 契約
- [x] 完成 `QueryPipeline` 篩選與排序
- [ ] 串接 Pragmatic DnD 跨象限拖曳
- [ ] 驗證 `processFrontMatter` 樂觀更新
```

---

## 四、View Config 與持久化設計

### 4.1 三層設定儲存策略

| 層級 | 儲存位置 | 內容 | 跨裝置同步 |
| :--- | :--- | :--- | :--- |
| **1. 外掛全域偏好** | `.obsidian/plugins/gridline/data.json` | 預設工作台路徑、工作台資料夾位置（預設 `_gridline/`）、日期格式、確認刪除開關、除錯日誌 | 隨 `.obsidian` 同步 |
| **2. 工作台設定檔** | `<workspaceDir>/<workspace-id>.gridline.json` | 完整 `WorkspaceConfig`：資料來源範圍、欄位 Schema、多個 View 分頁設定（Table / Matrix / Kanban...） | 純文字 JSON，原生相容 Obsidian Sync / Git / iCloud |
| **3. 筆記內嵌區塊** | 任意 `.md` 內的 ```` ```gridline ```` 區塊 | **參照模式**（指向某個工作台＋視圖 ID）或 **內聯模式**（精簡 YAML 自包含單一視圖） | 隨該筆記同步 |

#### 筆記內嵌 Code Block 兩種寫法

**模式 A：參照工作台（推薦用於多處複用）**

````markdown
```gridline
workspace: personal-tasks
view: eisenhower-matrix
height: 520
showToolbar: true
```
````

**模式 B：自包含內聯（推薦用於單篇專案筆記快速內嵌）**

````markdown
```gridline
source:
  folders: ["Projects/Gridline"]
  tags: ["task"]
view:
  type: matrix
  title: "本週優先級矩陣"
  xAxis: { propertyId: "urgent", mode: "boolean" }
  yAxis: { propertyId: "important", mode: "boolean" }
```
````

### 4.2 `WorkspaceConfig` 與視圖設定契約

```ts
export interface DataSourceScope {
	/** 納入的資料夾前綴；空陣列表示整個 Vault */
	folders: string[];
	/** 排除的資料夾前綴（預設自動排除 `_gridline` 與 `.obsidian`） */
	excludeFolders?: string[];
	/** 必要標籤（任一命中或全部命中由 tagMode 控制） */
	tags?: string[];
	tagMode?: 'any' | 'all';
	/** 必須存在指定 Frontmatter 鍵（例如只納入含有 `status` 的筆記） */
	requiredProperties?: string[];
	/** 新增筆記時的預設建立資料夾與範本路徑 */
	createInFolder?: string;
	templatePath?: string;
}

export type FilterOperator =
	| 'eq' | 'neq'
	| 'contains' | 'not_contains'
	| 'gt' | 'gte' | 'lt' | 'lte'
	| 'is_empty' | 'is_not_empty'
	| 'in' | 'not_in'
	| 'date_before' | 'date_after' | 'date_within';

export interface FilterCondition {
	kind: 'condition';
	id: string;
	propertyId: string;
	operator: FilterOperator;
	value?: PropertyValue | { relative: 'today' | 'this_week' | 'next_7_days' | 'past_7_days' };
}

export interface FilterGroup {
	kind: 'group';
	id: string;
	combinator: 'and' | 'or';
	rules: Array<FilterCondition | FilterGroup>;
}

export interface SortRule {
	propertyId: string;
	direction: 'asc' | 'desc';
	nulls?: 'first' | 'last';
}

export type AggregationType =
	| 'none' | 'count' | 'count_empty' | 'count_not_empty'
	| 'sum' | 'avg' | 'min' | 'max' | 'percent_checked';

export interface BaseViewConfig {
	id: string;
	name: string;
	type: 'table' | 'matrix' | 'board' | 'calendar' | 'timeline' | 'gallery' | 'list' | 'bento';
	icon?: string;
	filter?: FilterGroup;
	sorts: SortRule[];
	/** 視圖內可見欄位順序與隱藏開關 */
	visibleProperties: string[];
}

export interface TableColumnConfig {
	propertyId: string;
	width: number;
	visible: boolean;
	aggregation?: AggregationType;
}

export interface TableViewConfig extends BaseViewConfig {
	type: 'table';
	columns: TableColumnConfig[];
	groupBy?: {
		propertyId: string;
		sortDirection: 'asc' | 'desc';
		hideEmptyGroups?: boolean;
		collapsedKeys?: string[];
	};
	rowHeight: 'compact' | 'normal' | 'tall';
	freezeFirstColumn: boolean;
}

export interface MatrixAxisConfig {
	propertyId: string;
	label: string;
	mode: 'boolean' | 'threshold' | 'option_bucket';
	/** mode === 'threshold'（數值門檻） */
	threshold?: {
		operator: '>=' | '>';
		cutoff: number;
		/** 拖入正向／負向象限時寫回的代表值 */
		highWriteValue: number;
		lowWriteValue: number;
	};
	/** mode === 'option_bucket'（將多選項切分至高／低兩側） */
	buckets?: {
		highValues: string[];
		lowValues: string[];
		highWriteValue: string;
		lowWriteValue: string;
	};
	highLabel: string;
	lowLabel: string;
}

export interface QuadrantMeta {
	title: string;
	subtitle?: string;
	color: SemanticColor;
	wipLimit?: number;
}

export interface MatrixViewConfig extends BaseViewConfig {
	type: 'matrix';
	xAxis: MatrixAxisConfig;
	yAxis: MatrixAxisConfig;
	/** 四個象限對應 (xHigh/xLow, yHigh/yLow) */
	quadrants: {
		q1_highX_highY: QuadrantMeta; // 例：重要且緊急（Do Now）
		q2_lowX_highY: QuadrantMeta;  // 例：重要不緊急（Schedule）
		q3_highX_lowY: QuadrantMeta;  // 例：緊急不重要（Delegate）
		q4_lowX_lowY: QuadrantMeta;   // 例：不緊急不重要（Eliminate）
	};
	/** 卡片上額外顯示的屬性晶片 */
	cardProperties: string[];
	showUnassignedTray: boolean;
}

export type ViewConfig = TableViewConfig | MatrixViewConfig; // Phase 2-3 持續聯集擴展

export interface WorkspaceConfig {
	schemaVersion: 1;
	id: string;
	title: string;
	icon?: string;
	source: DataSourceScope;
	/** 顯式欄位定義（其餘未列欄位由 SchemaEngine 自動推斷補充） */
	schema: PropertySchema[];
	views: ViewConfig[];
	defaultViewId: string;
}
```

---

## 五、雙向同步、樂觀更新與撤銷機制

### 5.1 原子寫回與回音抑制流程

Obsidian 的 `app.fileManager.processFrontMatter()` 屬非同步磁碟 I/O，寫完後 `metadataCache` 才會異步觸發 `changed` 事件。若 UI 等回調才重繪，拖曳卡片會先彈回原位再跳過去。Gridline 透過 **Optimistic Overlay + Per-File Write Queue + Echo Suppression** 徹底消除閃爍：

```mermaid
sequenceDiagram
	participant U as 使用者 (MatrixView)
	participant M as MutationEngine + UndoManager
	participant S as WorkspaceStore (Optimistic Overlay)
	participant A as ObsidianVaultAdapter
	participant O as Obsidian FileManager & MetadataCache

	U->>M: 拖曳卡片至 Q1 (urgent=true, important=true)
	M->>M: 封裝為單一 Transaction 並計算 inversePatch
	M->>S: 寫入 optimisticOverlay（0ms 即時更新畫面）
	S-->>U: 卡片立即定位於 Q1，無閃爍
	M->>A: enqueueWrite(path, patch)
	A->>A: 登記 pendingEchoMap(path, expectedProps, TTL=1500ms)
	A->>O: processFrontMatter(file, fm => 套用兩欄位)
	O-->>A: metadataCache.on('changed', file)
	alt 磁碟內容吻合 expectedProps
		A->>S: 確認同步完成，清除 optimisticOverlay（不重觸渲染抖動）
	else 外部同步修改了其他欄位
		A->>S: 以磁碟最新快照刷新 RecordItem 並清除過期 Overlay
	else 寫入失敗 / I/O 異常
		A->>S: 回滾 optimisticOverlay 並回傳錯誤
		S-->>U: 顯示錯誤 Toast 並還原卡片位置
	end
```

### 5.2 關鍵工程不變量（Invariants）

1. **單檔序列化寫入佇列（Per-File Write Queue）**
   * 同一個 `.md` 路徑在短時間內連續觸發多次編輯（例如快速勾選多個欄位或連續調整數值）時，透過 `Map<path, Promise<void>>` 串列執行，防止 `processFrontMatter` 互相覆蓋。
2. **交易式撤銷（Transactional Undo / Redo）**
   * 一次跨象限拖曳可能同時修改兩個欄位（`urgent` + `important`）；一次批次操作可能修改 20 筆紀錄。兩者皆封裝為單一 `Transaction` 物件，按一次 `Ctrl/Cmd + Z` 即完整還原該次操作的所有變更。
   * 撤銷堆疊預設保留最近 50 筆交易，僅存活於當前工作階段，不干擾 Obsidian 原生編輯器內文撤銷。
3. **重命名與刪除事件同步**
   * `vault.on('rename')`：同步改寫 `optimisticOverlay`、`pendingEchoMap`、`sidePeekRecordId` 與 Undo Stack 中尚未過期的目標路徑。
   * `vault.on('delete')`：從當前視圖移除紀錄；若該紀錄正在 Side Peek 開啟則自動關閉抽屜。
4. **無檔案 I/O 掃描效能目標**
   * 啟動與切換工作台時**完全不呼叫 `vault.cachedRead()`**，僅透過記憶體中的 `metadataCache.getFileCache(file)` 讀取 `frontmatter`、`tags`、`links` 與 `listItems`（用來計算 Checkbox 完成率）。
   * 目標效能基準：3,000 篇筆記的 Vault 首次建立工作台快照 `< 50ms`，篩選/排序重算 `< 16ms`（維持 60fps）。

---

## 六、Phase 1 核心視圖與共用微互動規格

Phase 1 聚焦跑通完整閉環：**統一 Control Bar + Side Peek Drawer + Inline Editors + Table View + 2×2 Matrix View**。

### 6.1 統一 View Control Bar（Toolbar）

* **View Tabs**：點擊分頁立即切換同資料來源下的不同視圖（如 `總表` ↔ `四象限`），支援 `+ 新增視圖`、右鍵重命名/複製/刪除視圖。
* **Filter Builder**：支援多條件與巢狀 `AND / OR` 條件晶片，可直接以屬性型別動態切換可用運算子（例如日期型別支援「今天」「本週」「未來 7 天」相對日期）。
* **Sort / Group / Properties**：以 Radix Popover 開啟；Properties 面板支援勾選顯示開關與拖曳調整欄位順序。
* **即時搜尋（`/` 快捷鍵聚焦）**：同時比對標題、標籤與可見文字屬性，去抖 `120ms`。
* **智慧新增（`+ New`）**：建立新 `.md` 筆記時，自動繼承當前工作台 `createInFolder` 與目前「單純等值篩選條件」（例如目前篩選 `status = todo`，新增時自動填入 `status: todo`），避免新建紀錄瞬間被過濾消失。

### 6.2 Side Peek Drawer（側邊筆記抽屜）

* **觸發方式**：點擊表格列 `OPEN` 按鈕、點擊四象限卡片，或在焦點列按下 `Space` / `Cmd+Enter`。
* **雙區結構**：
  * **上方屬性表單**：依 `Schema` 順序顯示所有屬性與 Inline Editors，支援直接修改筆記標題與 `+ 新增屬性`。
  * **下方筆記正文**：透過 `ObsidianNotePreviewBridge` 以原生 `MarkdownRenderer.render()` 呈現內文（相容 Callout、雙鏈、數學式、Checkbox 勾選），右上角提供「在新分頁開啟編輯」按鈕；瀏覽器獨立模式則顯示模擬 Markdown 預覽與簡易編輯區。
* **連續瀏覽**：抽屜開啟時按 `Alt + ↑ / ↓`（或抽屜頂部上下箭頭）可不關閉抽屜直接切換上一筆/下一筆紀錄；寬度可由左緣拖曳調整（`420px–720px`）。

### 6.3 Table View（資料庫表格）

* **渲染引擎**：`@tanstack/react-table` v8 ＋ `@tanstack/react-virtual` v3。
* **互動細節**：
  * **凍結首欄**：`Title` 欄固定於左側，橫向滾動時保留筆記識別度；hover 首欄時於右側浮現 `OPEN` 按鈕進入 Side Peek。
  * **欄寬與欄序**：表頭右緣支援拖曳改寬（防抖回寫 `TableViewConfig.columns[].width`）；表頭支援拖曳調整欄位順序。
  * **行內編輯（Inline Editing）**：單擊或按 `Enter` 直接原地開啟對應型別的編輯器（文字輸入框、數字框、彩色標籤 Popover 含模糊搜尋與即時建立新選項、日期選擇器、Checkbox 單擊切換、進度滑桿、Wikilink 關聯選擇器）。
  * **鍵盤網格導覽**：支援 `↑ ↓ ← →` 與 `Tab / Shift+Tab` 在儲存格間移動焦點、`Enter` 編輯、`Esc` 取消、`Ctrl/Cmd+Z` 撤銷。
  * **分組與底部聚合列**：支援依單一屬性分組折疊（Group By）；表尾每個欄位可獨立設定聚合函式（`Count`、`Sum`、`Avg`、`Min`、`Max`、`% Checked`）。
  * **批次選取**：左側 Checkbox 欄支援多選與 `Shift` 區間選取，浮出底部批次工具列（批次修改屬性、批次搬移資料夾、移至垃圾桶）。

### 6.4 2×2 Matrix View（通用雙軸四象限矩陣）

* **不限於艾森豪矩陣**：預設範本提供「緊急 × 重要（艾森豪）」、「影響力 × 執行成本（ICE / Impact-Effort）」，使用者也可任選兩個屬性設定 `boolean`、`threshold`（數值門檻）或 `option_bucket`（標籤分桶）規則。
* **跨象限拖曳（Pragmatic Drag and Drop）**：
  * 拖曳任一卡片跨越象限邊界時，目標象限顯示語意色虛線高亮。
  * 放下瞬間由 `MutationEngine` 計算新象限對應的 `(xWriteValue, yWriteValue)`，以單一 Transaction 同時更新兩個 Frontmatter 屬性並樂觀渲染。
  * 若某象限設定了 `wipLimit` 且卡片數超標，該象限標頭計數膠囊轉為警示色。
* **未分類暫存區（Unassigned Tray）**：
  * 凡 X 軸或 Y 軸屬性缺失（`null / undefined`）的筆記，集中顯示於矩陣側邊或底部的可折疊暫存區。
  * 使用者可將暫存卡片直接拖進任一象限，一次補齊雙軸屬性；亦可點象限內 `+` 按鈕直接建立已預設好該象限雙軸屬性的新筆記。
* **象限內排序**：沿用 View 的 `sorts` 規則（例如依截止日升冪或優先級降冪），讓每個象限內的任務自然按急迫度排列。

---

## 七、樣式隔離、主題適配與行動端邊界

### 7.1 樣式隔離與 Obsidian 變數映射

放棄 Shadow DOM，採用 **作用域根容器 `.gl-root` ＋ Tailwind CSS `@layer` ＋ 語意 Token 橋接**：

* **隔離規則**：所有 Gridline 樣式皆包在 `.gl-root`（及 Portal 掛載點 `.gl-portal-root`）下，關閉會污染全域元素的預設 Reset，避免影響 Obsidian 主工作區與筆記排版。
* **主題 Token 映射**：

| Gridline Token | Obsidian 原生變數來源 | 瀏覽器獨立模式 Fallback（Light / Dark） |
| :--- | :--- | :--- |
| `--gl-bg` | `var(--background-primary)` | `#ffffff` / `#191919` |
| `--gl-surface` | `var(--background-secondary)` | `#f7f7f5` / `#202020` |
| `--gl-surface-hover` | `var(--background-modifier-hover)` | `#efefec` / `#2c2c2c` |
| `--gl-border` | `var(--background-modifier-border)` | `#e6e6e3` / `#2f2f2f` |
| `--gl-text` | `var(--text-normal)` | `#37352f` / `#ebebea` |
| `--gl-text-muted` | `var(--text-muted)` | `#787774` / `#9b9b9b` |
| `--gl-accent` | `var(--interactive-accent)` | `#2383e2` / `#529cca` |
| `--gl-radius-sm / md` | `var(--radius-s)` / `var(--radius-m)` | `4px` / `8px` |

* **Radix Portal 容器**：統一將 Radix Popover / Select / Dropdown / Dialog 的 `container` 指向掛載在 `document.body` 下的單例 `<div class="gl-root gl-portal-root">`，解決內嵌區塊 `overflow` 裁切，同時保有完整主題與 Tailwind 樣式。

### 7.2 行動端與窄視窗適配邊界

* 依容器寬度（Container Query / ResizeObserver）與 `body.is-mobile` 調整佈局，而非只靠視窗寬度，確保在 Obsidian 左右分欄（Split Pane）內同樣可用：
  * **Toolbar**：窄於 `640px` 時將 Filter / Sort / Group 收納進單一「檢視選項」彈出選單。
  * **MatrixView**：寬度 `< 720px` 時自動切換為「四象限 Tab 切換 / 單欄堆疊」檢視，並提供卡片操作選單快速搬移象限（補強觸控跨區拖曳）。
  * **SidePeekDrawer**：行動端改為全螢幕覆蓋抽屜，觸控控制項保留 `44px` 最小可點擊高度。

---

## 八、專案目錄結構與雙模式建置管線

採用**單倉雙入口（Single-Repo Dual-Entry）**架構，兼顧瀏覽器開發流暢度與 Obsidian 零依賴單檔打包需求：

```text
Gridline/
├── architecture.md               # 本架構設計文件
├── manifest.json                 # Obsidian 外掛清單
├── versions.json                 # Obsidian 版本相容對照
├── package.json
├── tsconfig.json
├── vite.config.ts                # 支援 mode=dev（瀏覽器）與 mode=plugin（Obsidian main.js + styles.css）
├── dev.html                      # 瀏覽器獨立開發模式入口頁
├── src/
│   ├── core/                     # 純 TypeScript（禁止 import 'obsidian' 或 'react'）
│   │   ├── contracts/            # RecordItem, PropertySchema, ViewConfig, DataSourceAdapter
│   │   ├── schema/               # SchemaEngine（型別推斷、選項合併）
│   │   ├── query/                # QueryPipeline（Filter AST, Sort, Group, Aggregate）
│   │   ├── mutation/             # MutationEngine, UndoManager
│   │   └── config/               # ConfigSerializer, schemaVersion migration, presets
│   ├── adapters/
│   │   ├── ObsidianVaultAdapter.ts
│   │   ├── ObsidianNotePreviewBridge.ts
│   │   └── MockDataSourceAdapter.ts
│   ├── ui/                       # React 19 + Tailwind + Radix UI + Lucide
│   │   ├── styles/               # tokens.css, gl-base.css（scoped under .gl-root）
│   │   ├── store/                # Zustand WorkspaceStore
│   │   ├── shell/                # GridlineShell, ViewTabs, ViewControlBar, FilterBuilder
│   │   ├── editors/              # InlinePropertyEditors（Text/Number/Select/Date/Relation...）
│   │   ├── sidepeek/             # SidePeekDrawer
│   │   └── views/
│   │       ├── registry.ts
│   │       ├── table/            # TableView, TableHeader, TableRow, AggregationFooter
│   │       └── matrix/           # MatrixView, QuadrantPanel, MatrixCard, UnassignedTray
│   ├── obsidian/                 # Obsidian 外掛殼層
│   │   ├── GridlinePlugin.ts
│   │   ├── WorkbenchView.ts
│   │   ├── EmbedChild.ts
│   │   └── SettingsTab.ts
│   └── dev/                      # 瀏覽器獨立模式啟動器與 Demo 工作台切換（主題切換、Mock 重置）
│       ├── main.tsx
│       └── seedData.ts
└── tests/
    ├── core/                     # Schema / Query / Matrix 映射 / Undo 單元測試
    └── adapters/                 # 樂觀更新 / 回音抑制 / 併發佇列測試
```

### 建置指令規劃

| 指令 | 輸出目標 | 用途 |
| :--- | :--- | :--- |
| `npm run dev` | Vite Dev Server (`dev.html`) | 瀏覽器獨立模式即時開發 UI/UX（毫秒級 HMR、明暗模式一鍵切換） |
| `npm run build:plugin` | `main.js` + `styles.css` | 產出符合 Obsidian 規範的 CommonJS 單檔外掛與作用域樣式（external: `obsidian`, `electron`, `@codemirror/*`） |
| `npm run dev:plugin` | 監看建置並複製至測試 Vault | 搭配 Obsidian Hot-Reload 外掛進行真機資料同步測試 |
| `npm run test` | Vitest | 執行 `tests/core` 與 `tests/adapters` 自動化測試 |

---

## 九、分期交付邊界與驗證矩陣

### 9.1 分期里程碑

| 階段 | 交付範圍 | 明確不做（延後處理） |
| :--- | :--- | :--- |
| **Phase 1：地基與差異化 MVP** | `src/core` 全核心引擎、`MockDataSourceAdapter`、`ObsidianVaultAdapter`（含樂觀更新與 Undo）、`GridlineShell`（Tabs / Filter / Sort / Group / Search）、`InlinePropertyEditors`、`SidePeekDrawer`、**`TableView`**、**`MatrixView`（2×2 四象限）**、全頁 `ItemView` ＋ 基礎 Code Block 內嵌。 | Formula 表達式引擎、IndexedDB 快取、Kanban / Gantt / Calendar、Bento Dashboard、`BasesView` 整合。 |
| **Phase 2：專案與時間管理** | `BoardView`（Kanban + 橫向泳道）、`CalendarView`（月/週曆＋未排程拖入）、`TimeBlockView`（小時時間軸）、`TimelineView`（甘特圖＋`depends_on` 相依箭頭）、`Formula` 唯讀計算欄位。 | Bento 自由排版、圖表引擎。 |
| **Phase 3：數據洞察與原生整合** | `GalleryView` / `ListView` / `FeedView` / `FormView`、`ChartView` / `KpiCardsView`、`BentoDashboardView`、Obsidian 原生 `BasesAdapter`（`registerBasesView`）、大型 Vault IndexedDB 加速索引。 | 雲端協作與即時多人同步。 |

### 9.2 Phase 1 驗收測試矩陣

| 層級 | 驗證重點 | 工具 / 環境 |
| :--- | :--- | :--- |
| **Core 單元測試** | Schema 自動推斷與顯式合併；AND/OR 巢狀篩選；多層排序穩定性；聚合計算；Matrix 三種分軸模式（Boolean / Threshold / Option Bucket）的分類與寫回值計算；Undo/Redo Transaction 正確性；Config 驗證與遷移。 | Vitest (`tests/core/`) |
| **Adapter 同步測試** | 同檔案並發寫入序列化；跨象限雙欄位原子寫入；樂觀覆蓋層與回音抑制不閃爍；外部修改覆蓋過期 Overlay；寫入失敗自動回滾；檔案重命名同步 `id` 與 Undo Stack。 | Vitest + Mock Obsidian Vault (`tests/adapters/`) |
| **瀏覽器互動驗證** | Table 首欄凍結、欄寬拖曳、鍵盤網格焦點、行內多型別編輯、底部聚合；Matrix 跨象限拖曳、未分類暫存區拖入、WIP 警示；Side Peek 雙向編輯與上下筆切換；亮/暗模式變數切換。 | Browser Standalone Mode (`npm run dev`) |
| **Obsidian 真機驗證** | `ItemView` 全頁工作台與 ```` ```gridline ```` 內嵌區塊同時開啟同一筆記庫，在四象限拖曳卡片後即時檢查原始 `.md` Frontmatter、原生 Properties 面板與 MicroStereo 等主題外觀。 | Obsidian 桌面測試 Vault |
