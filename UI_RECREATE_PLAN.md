# UI Recreate Plan — Store Score Allocation

Hand this file to another agent as the source of truth for recreating the current UI in a target project (typically **Angular**).

Do **not** port React/Next.js/shadcn code. Recreate **structure, copy, layout, behavior, and placeholders** using the target project's stack and design system.

---

## 0. How to use this document

1. Read this entire plan before coding.
2. Inspect the target Angular project: routing, shared UI kit, existing feature folders, theming.
3. Execute **§7 Execution steps** in order.
4. Mark each item in **§8 Acceptance checklist**.
5. Leave chart/heatmap as placeholders unless the target project already requires real visualizations.

### Source reference (this repo)

| Role | Path |
|------|------|
| Home page | `app/page.tsx` |
| Store / KPI page | `app/page-2/page.tsx` |
| Board layout | `components/planner-board.tsx` |
| Toolbar | `components/top-toolbar.tsx` |
| KPI select | `components/kpi-selector.tsx` |
| Reference form + table | `components/reference-config-form.tsx` |
| Planner params | `components/planner-parameters.tsx` |
| Theme tokens | `app/globals.css` |

Source stack (for context only): Next.js 16, React 19, Tailwind 4, shadcn/ui (`@base-ui/react`).

---

## 1. Goal and constraints

### Goal

Recreate a two-page planner configuration UI for store score / KPI allocation:

- **Page A (home):** configure KPI, reference period, planner parameters; show chain heatmap placeholder.
- **Page B (store):** simple KPI header + chart placeholder for store/chain/actual visuals.

### Must preserve

- Screen map and section hierarchy
- Field labels, placeholders, option lists
- Two-column desktop layout proportions
- Card-based grouping
- Local UI state behavior described below
- Placeholder regions for Heatmap and Chart (same intent, not same CSS framework)

### Must NOT copy

- Next.js App Router, `"use client"`, React hooks as-is
- shadcn / Base UI component APIs
- Tailwind class names as a requirement (map to Angular styles / Material / project DS)
- English copy may stay as-is unless the target project uses i18n — then add keys with the same meaning

### Project adaptation (fill in for the target repo)

> Agent: replace the placeholders below after inspecting the Angular app.

| Item | Value |
|------|-------|
| Target repo path | `<PATH_TO_ANGULAR_APP>` |
| Angular version | `<e.g. 17+>` |
| UI kit | `<Angular Material / CDK / internal DS / none>` |
| Feature folder | `<e.g. src/app/features/planner/>` |
| Shared layout / shell | `<reuse existing or create page-local shell>` |
| Routing style | `<standalone routes / NgModules>` |
| State approach | `<signals / RxJS / NgRx / form only>` |
| i18n | `<none / ngx-translate / …>` |
| Data source for v1 | **mocks** (match §5) unless APIs already exist |
| Charts library | defer; placeholders first |

---

## 2. Screen map

```
/  (or /planner)           Configuration + Chain view placeholders
/store (or /page-2)        KPI visuals placeholder + back navigation
```

Suggested Angular routes (adapt names to project conventions):

| Source | Suggested route | Component |
|--------|-----------------|-----------|
| `/` | `''` or `'planner'` | `PlannerPage` |
| `/page-2` | `'store'` | `StoreKpiPage` |

Navigation:

- Home toolbar **Store** → Store page
- Store page **Back** → Home

---

## 3. Information architecture

### Page A — Configuration

```
<main page shell>
  TopToolbar
  PlannerBoard
    LEFT column (~320px)
      Card: Choose KPI
      Card: Data & reference
    RIGHT column (flex 1)
      Card: Planner parameters
      Card: Chain view (heatmap placeholder)
```

### Page B — Store / KPI

```
<main page shell>
  Header row: [Back icon button] [KPI title bar]
  Section: "Visuals for all existing metrics"
  Chart placeholder (tall)
```

---

## 4. Layout and visual rules

Map tokens conceptually — do not require exact oklch values.

| Rule | Spec |
|------|------|
| Page background | Neutral app background |
| Content width | Centered, max ~1024px (`max-w-5xl`) |
| Page padding | ~24px horizontal, ~40px vertical |
| Vertical stack gap (toolbar ↔ board) | ~32px |
| Board columns | Desktop (`lg+`): `320px` left + `1fr` right, gap ~24px. Below `lg`: single column stack |
| Card | Border, rounded ~12px (`rounded-xl`), background surface, padding ~24px |
| Card title | Medium weight, ~16px |
| Muted helper text | Smaller (~14px), muted foreground |
| Placeholder box | Centered text, fixed height, border (dashed for heatmap; solid for chart) |
| Heatmap placeholder height | ~256px (`h-64`) |
| Chart placeholder height | ~384px (`h-96`) |
| Buttons | Outline (toolbar/nav), primary (Run planner), ghost (Reset), icon (Back) |
| Density | Form fields in responsive 1 / 2 / 3 column grid |

Aesthetic target: clean light tool UI, card panels, no decorative hero. Prefer the target project's existing look if one exists; match **structure** first.

---

## 5. Component specifications

### 5.1 TopToolbar

**Purpose:** View mode switch + navigate to Store + reset view.

| Control | Type | Options / behavior |
|---------|------|--------------------|
| Chain view | Dropdown / menu button | Shows **current label**; options below |
| Store | Outline button / link | Navigates to Store page |
| Reset | Ghost button, pushed to the right (`ml-auto`) | Sets view back to `chain-overall-view` |

**Options (`CHAIN_VIEWS`):**

| value | label | Default |
|-------|-------|---------|
| `set-estimates` | Set estimates | |
| `chain-overall-view` | Chain overall view | **Yes (initial)** |

**State:** `chainView: string`, default `"chain-overall-view"`.

**Note:** In the source UI, changing `chainView` only updates toolbar label; it does **not** yet swap board content. Recreate the same (UI state ready for future wiring). Do not invent layout switching unless the target project already defines it.

---

### 5.2 Choose KPI (card)

**Title:** `Choose KPI`

Inner control:

| Control | Type | Label | Placeholder |
|---------|------|-------|-------------|
| KPI | Select | Choose KPI | Choose KPI |

**Options (`KPIS`):**

| value | label |
|-------|-------|
| `5-percent-score` | 5% score |
| `time-to-serve` | Time to serve |

**State:** owned by parent board: `kpi: string`, initial `""` (empty = none selected).

**Downstream:** Pass selected KPI into Planner parameters (see §5.4).

---

### 5.3 Data & reference (card)

**Title:** `Data & reference`

| Control | Type | Label | Placeholder | Options |
|---------|------|-------|-------------|---------|
| Reference year | Select | Reference year | Select year | `2023`, `2024`, `2025`, `2026` |
| Reference month | Select | Reference month | Select month | `1` … `8` (strings) |
| Stores table | Scrollable table | — | — | Mock rows below |

**Table columns:** `Store` | `Weight` | `KPI`

**Mock rows (`STORE_ROWS`):**

| Store | Weight | KPI |
|-------|--------|-----|
| Store 001 | 0.25 | 92% |
| Store 002 | 0.18 | 87% |
| Store 003 | 0.32 | 78% |
| Store 004 | 0.15 | 95% |
| Store 005 | 0.10 | 81% |

**State:** `year: string` (initial `""`), `month: string` (initial `""`).

**UI detail:** Table sits in a fixed-height scroll area (~160px / `h-40`) with sticky header if easy in the DS.

---

### 5.4 Planner parameters (card)

**Title:** `Planner parameters`

**Subtitle:**

- If KPI selected: `Selected KPI: {label}`
- Else: `No KPI selected yet`

**Actions (top-right of card):**

| Button | Variant | Behavior in source |
|--------|---------|-------------------|
| Run planner | Primary / default | No-op for now (wire later) |
| Export Excel | Outline | No-op for now (wire later) |

**Numeric fields (`NUMERIC_FIELDS`):**

| id | Label | input type | Placeholder |
|----|-------|------------|-------------|
| `target` | Target (%) | number | `5` |
| `month` | Month | number | `1` |
| `max-monthly-improve` | Max monthly improve (%) | number | `2` |
| `priority-power` | Priority power | number | `1` |
| `trajectory-power` | Trajectory power | number | `1` |
| `growth-factor` | Growth factor | number | `1` |

**Trajectory select:**

| Field | Label | Default | Options |
|-------|-------|---------|---------|
| `trajectory` | Trajectory | `uniform` | see below |

| value | label |
|-------|-------|
| `uniform` | Uniform |
| `front-loaded` | Front loaded |
| `accelerated` | Accelerated |

**Layout:** Responsive field grid — 1 col mobile, 2 cols `sm+`, 3 cols `lg+`.

**State:** local form values; trajectory default `"uniform"`. Persist only in component state for v1.

---

### 5.5 Chain view (card)

**Title:** `Chain view`  
**Description:** `Heatmap of store weights and KPIs.`

**Body:** Placeholder region centered text: `Heatmap`  
Height ~256px, dashed border preferred.

No data binding required in v1.

---

### 5.6 Store / KPI page

**Header:**

- Back: icon button, `aria-label="Back to configuration"`, navigates home
- Title bar: full-width bar, centered text `KPI`, height ~48px, bordered card surface

**Section:**

- Heading: `Visuals for all existing metrics` (muted, small)
- Placeholder: `Chart: store / chain / actual`, height ~384px, bordered card

---

## 6. State summary

```
TopToolbar
  chainView: 'chain-overall-view' | 'set-estimates'

PlannerBoard
  kpi: '' | '5-percent-score' | 'time-to-serve'

ReferenceConfigForm
  year: '' | '2023' | '2024' | '2025' | '2026'
  month: '' | '1'..'8'

PlannerParameters
  trajectory: 'uniform' | 'front-loaded' | 'accelerated'
  numeric fields: uncontrolled / empty until user types (placeholders only)
```

Suggested Angular shape:

- Standalone `PlannerPage` composes toolbar + board
- `kpi` as signal / parent state passed into parameters
- Reactive forms or signal forms for numeric + trajectory fields
- Router for Store navigation (prefer router over manual URL)

---

## 7. Execution steps (do in order)

1. **Inspect target app** — confirm Angular version, UI kit, where features live; fill §1 adaptation table.
2. **Add routes** — home planner route + store route; lazy-load if the project already does.
3. **Page shell** — centered max-width container matching §4.
4. **TopToolbar** — dropdown, Store link, Reset; local `chainView` state.
5. **PlannerBoard layout** — two-column grid with four cards.
6. **Choose KPI** — select bound to parent `kpi`.
7. **Data & reference** — year/month selects + mock table in scroll area.
8. **Planner parameters** — subtitle from KPI, numeric grid, trajectory, Run/Export buttons (stubs OK).
9. **Chain view** — heatmap placeholder only.
10. **Store page** — back button, KPI bar, chart placeholder.
11. **Wire navigation** — Store ↔ Back.
12. **Responsive check** — columns stack below large breakpoint.
13. **Run acceptance checklist** (§8).
14. **Stop** — do not implement real heatmap/chart/API unless explicitly requested next.

### Out of scope for this plan (unless target already requires it)

- Real heatmap / chart libraries and data series
- Backend API integration
- Excel export implementation
- Planner computation engine
- Switching board content when `chainView` changes
- Auth, permissions, theming overhaul

---

## 8. Acceptance checklist

- [ ] Planner page renders with toolbar + four content cards
- [ ] Desktop: left ~320px / right flexible; mobile: stacked
- [ ] KPI options: `5% score`, `Time to serve`
- [ ] Selecting KPI updates Planner parameters subtitle; empty shows `No KPI selected yet`
- [ ] Reference year options 2023–2026; month 1–8
- [ ] Table shows five mock stores with Weight and KPI columns
- [ ] All six numeric labels + Trajectory options match §5.4
- [ ] Run planner and Export Excel buttons are visible
- [ ] Heatmap placeholder visible with label `Heatmap`
- [ ] Toolbar default label is `Chain overall view`
- [ ] Changing dropdown updates toolbar label; Reset returns to `Chain overall view`
- [ ] Store navigates to store page
- [ ] Store page shows Back, `KPI` bar, chart placeholder text
- [ ] Back returns to planner page
- [ ] No React/Next/shadcn dependencies introduced into the Angular app

---

## 9. Starter prompt for the implementing agent

Copy-paste:

```text
Read UI_RECREATE_PLAN.md in full (or the copy provided in this chat).

Target project: <PATH_TO_ANGULAR_APP>
Source of truth for structure/copy/behavior: this plan (and optionally the reference Next UI at store-score-allocation/ui).

Recreate the UI on Angular using the project's existing design system.
Do not port React components.
Follow §7 steps in order.
Use mocks from §5.
Leave Heatmap and Chart as placeholders.
Fill the Project adaptation table in §1.
Complete §8 Acceptance checklist when done.
```

---

## 10. Angular mapping hints (non-prescriptive)

| Source concept | Typical Angular equivalent |
|----------------|----------------------------|
| Page | standalone route component |
| Client state | `signal` / component field |
| Select | `mat-select` or project select |
| Dropdown menu | `mat-menu` |
| Table | `mat-table` or plain HTML table |
| Scroll area | CSS `overflow: auto` / CDK scroll |
| Link button | `routerLink` on button |
| Field grid | CSS grid / flex utilities / project layout |
| Card | `mat-card` or bordered panel matching DS |

Prefer **project conventions** over these hints whenever they conflict.

---

## 11. Optional follow-ups (separate tasks)

1. Bind `chainView` to real view modes (Set estimates vs Chain overall).
2. Replace Heatmap / Chart placeholders with real visualizations.
3. Connect Run planner / Export Excel to backend.
4. Replace mock table with API data; sync weight/KPI into heatmap.
5. Add form validation and disabled Run until KPI + reference period are set.
