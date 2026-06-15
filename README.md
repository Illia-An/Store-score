# Store Score Allocation

A **Streamlit web application** that helps plan customer satisfaction score improvements across a retail store chain. Upload historical store data, pick a baseline month, set a chain-wide target, and the app produces a month-by-month improvement plan for each store — complete with visualizations and Excel export.

The entry point is [`webapp.py`](webapp.py). The backend uses a layered service architecture: planning logic lives in [`domain/planner.py`](domain/planner.py), orchestration in [`services/`](services/), and Excel I/O in [`adapters/`](adapters/).

---

## What Problem Does This Solve?

Retail chains track customer satisfaction as a percentage score per store. The **chain-wide score** is not a simple average — it is a **weighted average**, where each store's influence depends on how many customer responses it collected.

This app answers a practical planning question:

> *"Starting from a given month, how much can each store realistically improve each month so that the chain reaches a target weighted average — while prioritizing weaker stores and respecting per-store improvement limits?"*

---

## Quick Start

### Prerequisites

- Python **3.12+**
- [uv](https://docs.astral.sh/uv/) (recommended) or pip

### Run locally

```bash
# Install dependencies
uv sync

# Start the web app
uv run streamlit run webapp.py
```

The app opens in your browser (default: `http://localhost:8501`).

### Run with Docker

```bash
docker build -t store-score-allocation .
docker run -p 8501:8501 store-score-allocation
```

Then open `http://localhost:8501`.

### Try it with sample data

A sample file is included: [`store_5pct_scores.xlsx`](store_5pct_scores.xlsx). It contains ~240 stores across 2024–2025. Upload it in the app to explore the workflow immediately.

---

## How the App Works

The interface is split into two panels.

```
┌─────────────────────────┬──────────────────────────────────────────┐
│  Data & Reference       │  Planner Input Parameters                │
│                         │                                          │
│  • Upload Excel         │  • Target score, months, caps            │
│  • Pick reference month │  • Priority & trajectory settings        │
│  • View baseline table  │  • Run Planner → Results & heatmaps      │
│  • Current chain score  │  • Export to Excel                       │
└─────────────────────────┴──────────────────────────────────────────┘
```

### Step 1 — Upload an Excel file

Use the **Load Excel File** uploader (`.xlsx` or `.xls`). On upload, the app:

1. Sorts rows by year and month
2. Pivots data so each store is a row and each year/month is a column
3. Keeps only stores with `StoreID < 500`
4. Computes per-store **weights** and **scores** for every month
5. Builds a synthetic **chain** row by summing across all stores

### Step 2 — Select a reference month

Choose a **Reference Year** and **Reference Month**. This is the **baseline** — the starting point for planning.

The left panel then shows:

- A table of each store's **weight** and **score (%)** for that month
- The **Current Weighted Average** — the chain score at baseline

### Step 3 — Configure planner parameters

| Parameter | Default | What it does |
|---|---|---|
| **Target Score** | 75.0 | Desired chain weighted average at the end of the plan (0–100) |
| **Number of Months** | 6 | How many months to plan ahead (1–60) |
| **Max Monthly Improve** | 4.0 | Maximum score gain allowed for any store in a single month |
| **Priority Power** | 1.0 | How strongly low-performing stores are prioritized (`gap ^ power`) |
| **Trajectory Mode** | uniform | How improvements are spread over time (see below) |
| **Trajectory Power** | 2.0 | Steepness of front-loaded or accelerated curves |
| **Growth Factor** | 0.5 | How much stores already above target can still grow toward 100% |

**Trajectory modes:**

- **uniform** — equal improvement each month
- **front_loaded** — more improvement early in the plan
- **accelerated** — more improvement later in the plan

### Step 4 — Run the planner

Click **Run Planner**. The app calls `StorePlanner` from `domain/planner.py` (via `services/planning_service.py`) with the reference month's weights and scores, then displays:

- Current, target, required, achievable, and final weighted averages
- Whether the target is **feasible** given store capacities

### Step 5 — Review and export

- **Heatmap** — projected end-of-month scores for selected stores across the planning horizon
- **Chain row** — weighted average trajectory for the whole chain
- **Export to Excel** — downloads projected scores and a results summary

Use **Reset App** to clear all loaded data and start over.

---

## Input Data Format

The Excel file must be a flat table with **one row per store per year per month**.

### Required columns

| Column | Type | Description |
|---|---|---|
| `StoreID` | integer | Store identifier. Only stores with ID &lt; 500 are included. |
| `TheYear` | integer | Calendar year (e.g. `2024`) |
| `TheMonth` | integer | Calendar month, 1–12 |
| `TopAnswers` | numeric | Count of top-tier satisfaction responses |
| `CustSutisfDailyQuant` | numeric | Total customer satisfaction responses (column name must match exactly, including the spelling) |

### Example rows

| TheYear | TheMonth | StoreID | TopAnswers | CustSutisfDailyQuant |
|---|---|---|---|---|
| 2024 | 10 | 108 | 76 | 104 |
| 2024 | 11 | 172 | 69 | 100 |
| 2025 | 8 | 94 | 170 | 321 |

### Derived metrics

From the raw columns, the app computes two key values for each store in each month:

**Store weight** — share of total responses:

```
weight = CustSutisfDailyQuant / chain_total_responses
```

**Store score (%)** — satisfaction percentage:

```
score = 100 × TopAnswers / CustSutisfDailyQuant
```

**Chain weighted average** — the number the planner optimizes toward:

```
chain_score = Σ (weight × score)   across all stores
```

---

## Planning Algorithm (Overview)

The planner in [`domain/planner.py`](domain/planner.py) runs in two phases.

### Phase 1 — Allocate total improvement per store

Given the gap between the current chain score and the target:

1. **Capacity** — each store can improve only so much over N months:
   - Stores **below target**: limited by their gap to target and `max_monthly_improve × N_months`
   - Stores **above target**: may still grow toward 100%, scaled by `growth_factor` and proximity to target
2. **Priority** — stores further below target (weighted by response volume) receive more of the required improvement
3. **Redistribution** — any improvement that could not be allocated in the first pass is redistributed to stores with remaining capacity

### Phase 2 — Spread improvements across months

Each store's total allocated improvement is distributed month by month:

1. A **trajectory curve** splits the total (uniform, front-loaded, or accelerated)
2. Each month, per-store caps are enforced (monthly max, remaining gap, 100% ceiling)
3. Leftover capacity is redistributed iteratively to better match the desired weighted distribution
4. Running scores are tracked to produce **end-of-month projections**

### Feasibility

The plan is marked **feasible** when the projected final chain weighted average meets or exceeds the target score. If store capacities are too constrained, the app still shows the best achievable outcome.

---

## Output

### On-screen results

| Metric | Meaning |
|---|---|
| Current Weighted Average | Chain score at the reference month |
| Target Weighted Average | Your chosen target |
| Required Weighted Increase | Gap between current and target |
| Achievable Weighted Increase | Total improvement the planner can allocate |
| Final Weighted Average | Projected chain score at end of plan |
| Feasible | Whether the target can be reached |

### Excel export

The **Export to Excel** button downloads a file with two sheets:

- **Store_Performance** — projected end-of-month scores per store (columns labeled as year/month)
- **Results_Summary** — the summary metrics above

---

## Project Structure

```
Store_Score_Allocation/
├── webapp.py                  # Streamlit UI (presentation layer)
├── models/
│   └── types.py               # PreparedData, PlanningParams dataclasses
├── adapters/
│   └── excel_adapter.py       # Excel read/pivot logic
├── domain/
│   └── planner.py             # StorePlanner — allocation algorithm
├── services/
│   ├── data_service.py        # Load data, reference helpers
│   ├── planning_service.py    # Run planner use case
│   └── export_service.py      # Excel export
├── tests/                     # pytest test suite
├── helper_functions.py        # Date utilities (add_months)
├── store_5pct_scores.xlsx     # Sample input data
├── pyproject.toml             # Dependencies and project metadata
├── Dockerfile                 # Container setup for deployment
└── notebooks/                 # Exploratory analysis notebooks
```

### Architecture

The app follows a **layered service pattern**:

| Layer | Location | Responsibility |
|---|---|---|
| Presentation | `webapp.py` | Streamlit widgets, layout, session state |
| Services | `services/` | Use-case orchestration (load, plan, export) |
| Domain | `domain/` | Core planning algorithm (`StorePlanner`) |
| Adapters | `adapters/` | External I/O (Excel parsing) |
| Models | `models/` | Shared data types |

---

## Dependencies

Core runtime dependencies (from `pyproject.toml`):

| Package | Purpose |
|---|---|
| streamlit | Web UI framework |
| pandas | Data loading and manipulation |
| openpyxl | Excel read/write |
| matplotlib, seaborn | Heatmap visualizations |
| scipy | Numerical support |

Install everything with:

```bash
uv sync
```

### Run tests

```bash
uv sync --extra dev
uv run pytest tests/ -v
```

---

## Tips

- **Upload data first** — the planner will not run until a file is loaded.
- **Reference month matters** — planning always starts from the year/month you select, not necessarily the latest data in the file.
- **Weights reflect volume** — a store with more customer responses has more influence on the chain average.
- **Column names are exact** — `CustSutisfDailyQuant` must be spelled exactly as shown (this matches the source data schema).
- **Scores are capped at 100%** — no store is projected above a perfect score.

---

## License

Not specified. Add a license file if you plan to distribute this project.
