# Gridline

**Inline-first interactive productivity widgets for native Obsidian Markdown notes, backed by a shared plugin-owned data node layer.**

Gridline separates **productivity data nodes** (tasks, events, items) from your Obsidian Vault `.md` files. All data nodes live cleanly inside `.obsidian/plugins/gridline/nodes.json` and are shared live across every widget you embed — Table, Calendar (with external `.ics` sync), and Mathematical 2×2 Coordinate Grid. Your native Markdown notes only hold a clean 1-line `id:` reference, and reference Vault notes purely via Obsidian's native `[[Wikilink]]` syntax.

---

## Architecture Highlights

- **Decoupled Plugin Data Layer**:
  - `.obsidian/plugins/gridline/nodes.json` — Shared pool of Gridline data nodes (`task` / `event` / `item`). Zero Vault `.md` scanning, zero Vault file clutter.
  - `.obsidian/plugins/gridline/widgets/<id>.json` — Per-widget view configuration (filters, sorts, columns, axes, external calendars).
  - Native `.md` notes only keep a clean reference block:
    ````markdown
    ```gridline
    id: calendar-x7k2p9
    ```
    ````
- **Cross-Widget Live Reuse**: Create a task in a **Calendar** widget on your Daily Note → it immediately appears in your **2×2 Coordinate Matrix** and **Table** widgets on your Project Hub. Dragging or editing in any widget syncs everywhere in real time.
- **Native `[[Wikilink]]` Integration**: Type `[[Any Note]]` inside any node's title or notes to link directly to native Obsidian files without coupling schemas to your Vault.
- **Flat, Theme-Safe UI**: Unlayered flat controls (`.gl-flat`) stay clean even with 3D-button themes like MicroStereo, with single hover-aligned borders and Portal-rendered Side Peek drawers.

---

## Included Widgets

- **Table (`Insert Table block`)**: Flat inline property editors, double-click title rename, column resize, grouping, batch actions, keyboard grid focus, and footer aggregations.
- **2×2 Coordinate Grid (`Insert 2×2 Coordinate Matrix`)**: Mathematical Cartesian plane with `X/Y` axes, double-click plotting, continuous 2D drag positioning `(x, y)`, and quadrant presets (`Urgent × Important`, `Impact × Effort`).
- **Calendar (`Insert Calendar block`)**: Month grid, drag-to-reschedule, click `+` on any day to add a task, unscheduled tray, and **External Calendar (`.ics` / `webcal://`) subscription** for Google Calendar, Apple iCloud, and Outlook via Obsidian `requestUrl`.

---

## Development

```bash
npm install
npm test              # Vitest unit & store tests
npm run dev           # Browser Native Note Simulator (shared nodes.json)
npm run build:plugin  # Outputs main.js + styles.css for Obsidian
```

## License

[MIT](LICENSE)
