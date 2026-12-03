# Gridline

**Inline-first interactive productivity widgets for native Obsidian Markdown notes.**

Gridline does not replace Obsidian's note workflow or force you into a separate app window. You compose your own native Markdown documents — headings, callouts, daily notes, project hubs — and freely embed interactive ```` ```gridline ```` widgets anywhere inside the note. Every widget reads and writes standard `.md` YAML Frontmatter directly, with zero external config folders.

---

## Core Philosophy

- **Native Notes First**: Your `.md` files remain the page layout and single source of truth. Gridline only provides specialized rendering and interactive capabilities inside ```` ```gridline ```` blocks.
- **Self-Contained Block Config**: Each block's filter, sort, group, column widths, and matrix axes live cleanly as YAML inside the block itself and automatically persist back to the note when adjusted in the UI.
- **Multi-Block Live Sync**: Place multiple widgets inside the same note (for example, a 2×2 Priority Matrix at the top and a Tasks Table below). Dragging a card in one block updates the other instantly.
- **Zero Chrome / Theme Native**: Scoped `.gl-root` CSS layers map directly to Obsidian's theme variables (Light/Dark + custom themes like MicroStereo), with Portal-rendered Side Peek and Popovers that are never clipped by code block containers.

---

## Phase 1 MVP Widgets

- **Table Widget (`type: table`)**: TanStack Table + auto-height / virtualized scrolling, sticky frozen title column with hover `OPEN`, drag-resizable columns, collapsible Row Grouping, multi-row batch actions, keyboard grid navigation, and footer aggregations (`Count`, `Sum`, `Avg`, `Min`, `Max`, `% Checked`).
- **2×2 Matrix Widget (`type: matrix`)**: Generic dual-axis matrix powered by Pragmatic Drag and Drop — supports **Eisenhower (`urgent × important`)**, **Impact × Effort (numeric thresholds)**, or any custom property pair (`boolean`, `threshold`, `option_bucket`). Dragging cards across quadrants atomically updates both Frontmatter properties in a single undoable transaction, with WIP limits and an **Unassigned Tray**.
- **Side Peek Drawer**: Viewport-level Portal drawer for editing any note's Frontmatter properties inline, adding new properties, stepping through records (`Alt+↑/↓`), and previewing Markdown content without leaving your current note.

---

## Usage in Any Native Note

Use Obsidian's Command Palette (`Ctrl/Cmd + P`) to insert a widget at your cursor:
- `Gridline: Insert Table block in current note`
- `Gridline: Insert 2×2 Priority Matrix (Eisenhower) in current note`
- `Gridline: Insert 2×2 Matrix (Impact × Effort) in current note`

Or write a concise ```` ```gridline ```` block directly in Markdown:

### 2×2 Priority Matrix (Eisenhower)

````markdown
```gridline
type: matrix
preset: eisenhower
title: Weekly Priorities
source:
  folders: ["Projects"]
```
````

### Tasks Table

````markdown
```gridline
type: table
title: Project Tasks
maxHeight: 420
source:
  tags: ["task"]
```
````

---

## Development

```bash
# Install dependencies
npm install

# Run unit & adapter tests (Vitest)
npm test

# Launch Native Note Simulator in browser (HMR + Mock Vault)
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

- **Phase 1 (Current MVP)**: Core query/schema/mutation engine, Optimistic Frontmatter Sync, Inline Table & 2×2 Matrix widgets, Portal Side Peek Drawer, self-writing ```` ```gridline ```` YAML persistence.
- **Phase 2**: Inline Kanban Board (with Swimlanes), Calendar & Time-Blocking widget, Gantt Timeline with `depends_on` arrows, Formula properties.
- **Phase 3**: Gallery / List / Feed / Form widgets, Chart & KPI Cards, optional Obsidian native `BasesView` bridge.

See [architecture.md](architecture.md) for the complete architectural specification.

## License

[MIT](LICENSE)
