# Gridline

**Notion-grade multi-view productivity workspace for Obsidian, powered by local Markdown Frontmatter.**

Gridline combines Obsidian's local-first Markdown vault with unified, interactive database views. Every view reads and writes the exact same `.md` YAML Frontmatter — switch seamlessly between Table View and 2×2 Priority Matrix, drag cards across quadrants, edit properties inline, and preview notes in Side Peek without leaving your workspace.

---

## Phase 1 MVP Features

- **Single Source of Truth (Markdown SSOT)**: Standard YAML Frontmatter + Obsidian-native `[[Wikilink]]` relations + flat dual-key date ranges (`start` / `due`) + zero-I/O task checklist progress from `metadataCache`.
- **Table View**: Powered by TanStack Table + TanStack Virtual — sticky frozen title column with hover `OPEN`, column width drag-resizing, collapsible Row Grouping, multi-row batch actions, keyboard grid navigation (`↑ ↓ ← →`, `Enter`, `Space`, `Esc`), and per-column Footer Aggregations (`Count`, `Sum`, `Avg`, `Min`, `Max`, `% Checked`).
- **Generic 2×2 Matrix View**: Built with Atlassian Pragmatic Drag and Drop — supports **Eisenhower (`urgent × important`)**, **Impact × Effort (numeric thresholds)**, or any two custom properties (`boolean`, `threshold`, `option_bucket`). Dragging a card across quadrants atomically updates both Frontmatter fields in a single undoable transaction, with WIP limit indicators and an **Unassigned Tray** for notes missing axis attributes.
- **Unified View Control Bar**: View Tabs, AND/OR Filter Builder (with relative dates), multi-key Sort, Group By, Property visibility/ordering, instant search (`/`), transactional Undo/Redo (`Ctrl/Cmd+Z`), and filter-aware `+ New` note creation.
- **Side Peek Drawer**: Resizable right-hand drawer with inline title rename, complete Inline Property Editors (Text, Number, Select/Multi-Select with instant option creation, Date, Date Range, Relation, Checkbox, Progress, URL), `+ Add property`, `Alt+↑/↓` record stepping, and native Obsidian Markdown preview.
- **Tri-Host Runtime**:
  1. Full-page Obsidian `ItemView` Command Center
  2. Embedded ```` ```gridline ```` Markdown Code Blocks (reference or inline YAML mode)
  3. Browser Standalone Mode (`npm run dev`) with mock vault data and Light/Dark theme switcher

---

## Embedding in Notes

### Reference a Workspace

````markdown
```gridline
workspace: command-center
view: view-matrix-eisenhower
height: 540
showToolbar: true
```
````

### Inline Self-Contained View

````markdown
```gridline
source:
  folders: ["Projects/Gridline"]
  tags: ["task"]
view:
  type: matrix
  title: "Sprint Priority Matrix"
  xAxis:
    propertyId: urgent
    mode: boolean
  yAxis:
    propertyId: important
    mode: boolean
```
````

---

## Development

```bash
# Install dependencies
npm install

# Run unit & adapter tests (Vitest)
npm test

# Launch Browser Standalone Workbench (HMR + Mock Vault)
npm run dev

# Build Obsidian plugin bundle (outputs main.js + styles.css)
npm run build:plugin

# Build standalone web bundle
npm run build:web
```

### Manual Installation in Obsidian

1. Run `npm run build:plugin`.
2. Copy `manifest.json`, `main.js`, and `styles.css` into `<your-vault>/.obsidian/plugins/gridline/`.
3. Enable **Gridline** in Obsidian Settings → Community Plugins.

---

## Roadmap

- **Phase 1 (Current MVP)**: Core query/schema/mutation engine, Optimistic UI + Echo Suppression, Table View, 2×2 Matrix View, Side Peek Drawer, full-page `ItemView` & ```` ```gridline ```` embeds.
- **Phase 2**: Kanban Board (with Swimlanes), Calendar & Time-Blocking, Gantt Timeline with `depends_on` arrows, Formula properties.
- **Phase 3**: Gallery / List / Feed / Form views, Charts & KPI Cards, Bento Command Center Dashboard, Obsidian native `BasesView` integration.

See [architecture.md](architecture.md) for detailed system architecture, data model contracts, and sync invariants.

## License

[MIT](LICENSE)
