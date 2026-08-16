# Plan-centric monitoring

Monitoring compares **actual** KPI values (`PreparedData`) to **planned** values
(planner `projections`) and reports deviation, band, trend, merit, and signals
relative to the **plan target** — not raw chain statistics.

## Direction-aware deviation

Positive deviation always means *better than planned*.

| Metric | Formula |
|--------|---------|
| `five_percent` (higher is better) | `actual - planned` |
| `tts` (lower is better) | `planned - actual` |

## Evaluation window

```
evaluate_months = plan_months ∩ actual_months ∩ [as_of - history + 1 … as_of]
```

Default `as_of`: last month with actual data inside the plan horizon.

| Param | Default | Meaning |
|-------|---------|---------|
| `trend_window` | 3 | Minimum months for trend slope |
| `band_k` | 2.0 | σ multiplier for band |
| `band_history_months` | 6 | Months in band window |
| `rank_limit` | 10 | Max stores per ranking list |

## Band

Over all store×month deviations in `evaluate_months`:

```
μ = mean(deviation)
σ = std(deviation)
band_low  = μ - k·σ
band_high = μ + k·σ
```

## Trend

Per store: linear slope of deviation over the last `trend_window` months with
both plan and actual. Fewer than `trend_window` months → `insufficient_history`.

`outside_band` when `trend_deviation < band_low` or `trend_deviation > band_high`.

## Merit

Over reference → `as_of`:

```
signed_improvement_i = direction_aware(actual_ref, actual_as_of)
merit_i              = weight_i × signed_improvement_i
plan_merit_i         = weight_i × Σ monthly_change_i over evaluate months
merit_gap_i          = merit_i - plan_merit_i
merit_share_i        = merit_i / Σ merit
```

## Signals

Priority order:

1. `insufficient_history` — fewer than `trend_window` months with data
2. `outside_band` — trend deviation outside band
3. `ahead_of_plan` / `behind_plan` / `on_plan` — from latest deviation vs 0

## API

`POST /api/v1/monitoring/insights` — body extends plan cache with `as_of_*` and
`params`. Requires `projections`, `target`, `required_change` per metric.

Errors: `MISSING_PLAN`, `NO_ACTUAL_FOR_EVALUATION`, `PLAN_ACTUAL_MISMATCH`,
`INVALID_REFERENCE` (via data readiness).
