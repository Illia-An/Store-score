"""Plan-centric monitoring — pure logic.

Compares actual KPI values to planner projections and computes deviation,
band, trend, merit, rankings, and per-store signals.

Positive deviation always means *better than planned* for the metric direction.
"""

from __future__ import annotations

import math
from typing import Iterable

import numpy as np

from domain.monitoring_types import (
    BandStats,
    ChainMonitoringSnapshot,
    MetricMonitoringResult,
    MonitoringParams,
    MonitoringRankings,
    MonitoringSignal,
    MonitoringSummary,
    Period,
    StoreLatestSnapshot,
    StoreMeritSnapshot,
    StoreMonitoringRow,
)
from models.metrics import MetricDirection, MetricSpec

# Treat |deviation| below this as exactly on plan.
ON_PLAN_TOLERANCE = 1e-9


def month_add(period: Period, delta: int) -> Period:
    """Shift a calendar month by ``delta`` (negative = earlier)."""
    year, month = period
    total = year * 12 + (month - 1) + delta
    return total // 12, total % 12 + 1


def plan_horizon_months(ref: Period, n_months: int) -> list[Period]:
    """Reference month plus ``n_months`` forward months (planner horizon)."""
    periods = [ref]
    cursor = ref
    for _ in range(n_months):
        cursor = month_add(cursor, 1)
        periods.append(cursor)
    return periods


def history_window(as_of: Period, history_months: int) -> set[Period]:
    """Inclusive calendar window ending at ``as_of`` with ``history_months`` length."""
    if history_months < 1:
        raise ValueError("history_months must be >= 1")
    return {month_add(as_of, -offset) for offset in range(history_months - 1, -1, -1)}


def resolve_evaluate_months(
    plan_months: Iterable[Period],
    actual_months: Iterable[Period],
    as_of: Period,
    history_months: int,
) -> list[Period]:
    """Months where plan, actual, and evaluation window all overlap."""
    plan_set = set(plan_months)
    actual_set = set(actual_months)
    window = history_window(as_of, history_months)
    overlap = plan_set & actual_set & window
    return sorted(overlap)


def direction_aware_deviation(actual: float, planned: float, metric_spec: MetricSpec) -> float:
    """Signed deviation from plan (positive = better than planned)."""
    if metric_spec.direction is MetricDirection.HIGHER_IS_BETTER:
        return float(actual - planned)
    return float(planned - actual)


def direction_aware_improvement(
    value_from: float,
    value_to: float,
    metric_spec: MetricSpec,
) -> float:
    """Signed improvement from ``value_from`` to ``value_to`` (positive = better)."""
    if metric_spec.direction is MetricDirection.HIGHER_IS_BETTER:
        return float(value_to - value_from)
    return float(value_from - value_to)


def gap_to_target(actual: float, target: float, metric_spec: MetricSpec) -> float:
    """Remaining improvement magnitude to reach ``target`` (always non-negative)."""
    if metric_spec.direction is MetricDirection.HIGHER_IS_BETTER:
        return float(max(target - actual, 0.0))
    return float(max(actual - target, 0.0))


def compute_plan_band(deviations: list[float], band_k: float) -> BandStats | None:
    """μ ± k·σ over pooled store×month deviations."""
    if not deviations:
        return None
    arr = np.asarray(deviations, dtype=float)
    mean = float(arr.mean())
    std = float(arr.std(ddof=0))
    if std == 0.0:
        std = 0.0
    return BandStats(
        mean=mean,
        std=std,
        low=mean - band_k * std,
        high=mean + band_k * std,
    )


def compute_deviation_trend(
    deviations_by_month: list[tuple[Period, float]],
    trend_window: int,
) -> tuple[float | None, int]:
    """Linear slope of deviation over the last ``trend_window`` months with data."""
    if trend_window < 1:
        raise ValueError("trend_window must be >= 1")
    if not deviations_by_month:
        return None, 0

    ordered = sorted(deviations_by_month, key=lambda item: item[0])
    tail = ordered[-trend_window:]
    months_used = len(tail)
    if months_used < trend_window:
        return None, months_used

    values = [dev for _period, dev in tail]
    if months_used < 2:
        return 0.0, months_used

    x = np.arange(months_used, dtype=float)
    y = np.asarray(values, dtype=float)
    x_mean = x.mean()
    y_mean = y.mean()
    denom = float(((x - x_mean) ** 2).sum())
    if denom == 0.0:
        return 0.0, months_used
    slope = float(((x - x_mean) * (y - y_mean)).sum() / denom)
    return slope, months_used


def compute_severity(trend_deviation: float | None, band: BandStats | None) -> float:
    """Distance of trend from band centre in σ units (0 when undefined)."""
    if trend_deviation is None or band is None or band.std == 0.0:
        return 0.0
    return abs(trend_deviation - band.mean) / band.std


def classify_signal(
    latest_deviation: float | None,
    trend_deviation: float | None,
    trend_months_used: int,
    trend_window: int,
    band: BandStats | None,
) -> MonitoringSignal:
    """Classify a store relative to the plan (see MONITORING.md)."""
    if latest_deviation is None:
        return MonitoringSignal.INSUFFICIENT_HISTORY

    if trend_months_used < trend_window:
        return MonitoringSignal.INSUFFICIENT_HISTORY

    if (
        trend_deviation is not None
        and band is not None
        and (trend_deviation < band.low or trend_deviation > band.high)
    ):
        return MonitoringSignal.OUTSIDE_BAND

    if latest_deviation > ON_PLAN_TOLERANCE:
        return MonitoringSignal.AHEAD_OF_PLAN
    if latest_deviation < -ON_PLAN_TOLERANCE:
        return MonitoringSignal.BEHIND_PLAN
    return MonitoringSignal.ON_PLAN


def _period_to_plan_index(ref: Period, period: Period) -> int | None:
    """Map calendar period to 1-based plan month index (ref = 0, not in monthly_change)."""
    if period == ref:
        return 0
    cursor = ref
    for index in range(1, 1000):
        cursor = month_add(cursor, 1)
        if cursor == period:
            return index
        if cursor > period:
            return None
    return None


def compute_store_merit(
    store_id: int,
    weight: float,
    actuals: dict[Period, float],
    ref: Period,
    as_of: Period,
    evaluate_months: list[Period],
    monthly_change: dict[int, dict[int, float]] | None,
    metric_spec: MetricSpec,
) -> StoreMeritSnapshot | None:
    """Merit vs planned improvement over ref → as_of."""
    if ref not in actuals or as_of not in actuals:
        return None

    signed = direction_aware_improvement(actuals[ref], actuals[as_of], metric_spec)
    merit_value = weight * signed

    planned_total = 0.0
    store_changes = (monthly_change or {}).get(store_id, {})
    for period in evaluate_months:
        if period == ref:
            continue
        idx = _period_to_plan_index(ref, period)
        if idx is None or idx < 1:
            continue
        magnitude = store_changes.get(idx)
        if magnitude is None:
            magnitude = store_changes.get(int(idx))
        if magnitude is not None:
            planned_total += float(magnitude)

    planned_merit = weight * planned_total
    return StoreMeritSnapshot(
        value=merit_value,
        share=None,
        planned_merit=planned_merit,
        gap_vs_plan=merit_value - planned_merit,
    )


def _apply_merit_shares(rows: list[StoreMonitoringRow]) -> list[StoreMonitoringRow]:
    total = sum(row.merit.value for row in rows if row.merit is not None)
    if math.isclose(total, 0.0, abs_tol=ON_PLAN_TOLERANCE):
        return rows
    updated: list[StoreMonitoringRow] = []
    for row in rows:
        if row.merit is None:
            updated.append(row)
            continue
        share = row.merit.value / total
        updated.append(
            StoreMonitoringRow(
                store_id=row.store_id,
                latest=row.latest,
                merit=StoreMeritSnapshot(
                    value=row.merit.value,
                    share=share,
                    planned_merit=row.merit.planned_merit,
                    gap_vs_plan=row.merit.gap_vs_plan,
                ),
                signal=row.signal,
            )
        )
    return updated


def rank_stores(
    rows: list[StoreMonitoringRow],
    *,
    rank_limit: int,
) -> MonitoringRankings:
    """Best/worst by trend deviation; contributors/detractors by merit value."""
    limit = max(rank_limit, 0)

    with_trend = [
        row
        for row in rows
        if row.latest is not None
        and row.latest.trend_deviation is not None
        and row.signal is not MonitoringSignal.INSUFFICIENT_HISTORY
    ]
    by_trend = sorted(with_trend, key=lambda r: r.latest.trend_deviation)  # type: ignore[union-attr]
    worst = [row.store_id for row in by_trend[:limit]]
    best = [row.store_id for row in reversed(by_trend[-limit:])]

    with_merit = [row for row in rows if row.merit is not None]
    by_merit = sorted(with_merit, key=lambda r: r.merit.value)  # type: ignore[union-attr]
    detractors = [row.store_id for row in by_merit if row.merit.value < 0][:limit]  # type: ignore[union-attr]
    contributors = [
        row.store_id for row in reversed(by_merit) if row.merit.value > 0  # type: ignore[union-attr]
    ][:limit]

    return MonitoringRankings(
        best_on_plan=best,
        worst_on_plan=worst,
        top_contributors=contributors,
        top_detractors=detractors,
    )


def evaluate_metric_monitoring(
    *,
    metric_spec: MetricSpec,
    target: float,
    required_change: float,
    ref: Period,
    as_of: Period,
    plan_months: list[Period],
    planned_by_store: dict[int, dict[Period, float]],
    actual_by_store: dict[int, dict[Period, float]],
    chain_planned: dict[Period, float],
    chain_actual: dict[Period, float],
    weights: dict[int, float],
    monthly_change: dict[int, dict[int, float]] | None,
    params: MonitoringParams | None = None,
) -> MetricMonitoringResult:
    """Evaluate one metric's plan-centric monitoring snapshot."""
    knobs = params or MonitoringParams()
    evaluate_months = resolve_evaluate_months(
        plan_months,
        {p for store in actual_by_store.values() for p in store},
        as_of,
        knobs.band_history_months,
    )

    pooled_deviations: list[float] = []
    store_deviations: dict[int, list[tuple[Period, float]]] = {}

    store_ids = sorted(set(planned_by_store) | set(actual_by_store))
    for store_id in store_ids:
        planned_map = planned_by_store.get(store_id, {})
        actual_map = actual_by_store.get(store_id, {})
        series: list[tuple[Period, float]] = []
        for period in evaluate_months:
            if period not in planned_map or period not in actual_map:
                continue
            dev = direction_aware_deviation(actual_map[period], planned_map[period], metric_spec)
            series.append((period, dev))
            pooled_deviations.append(dev)
        if series:
            store_deviations[store_id] = series

    band = compute_plan_band(pooled_deviations, knobs.band_k)

    rows: list[StoreMonitoringRow] = []
    summary_counts = {
      "behind": 0,
      "ahead": 0,
      "outside": 0,
      "insufficient": 0,
    }

    for store_id in store_ids:
        series = store_deviations.get(store_id, [])
        latest_snapshot: StoreLatestSnapshot | None = None
        latest_dev: float | None = None

        if series:
            as_of_point = next((item for item in reversed(series) if item[0] == as_of), series[-1])
            period, latest_dev = as_of_point
            planned_val = planned_by_store[store_id][period]
            actual_val = actual_by_store[store_id][period]
            trend_dev, months_used = compute_deviation_trend(series, knobs.trend_window)
            outside = (
                trend_dev is not None
                and band is not None
                and (trend_dev < band.low or trend_dev > band.high)
            )
            latest_snapshot = StoreLatestSnapshot(
                planned=planned_val,
                actual=actual_val,
                deviation=latest_dev,
                trend_deviation=trend_dev,
                trend_months_used=months_used,
                outside_band=outside,
                severity=compute_severity(trend_dev, band),
            )

        signal = classify_signal(
            latest_dev,
            latest_snapshot.trend_deviation if latest_snapshot else None,
            latest_snapshot.trend_months_used if latest_snapshot else 0,
            knobs.trend_window,
            band,
        )

        if signal is MonitoringSignal.BEHIND_PLAN:
            summary_counts["behind"] += 1
        elif signal is MonitoringSignal.AHEAD_OF_PLAN:
            summary_counts["ahead"] += 1
        elif signal is MonitoringSignal.OUTSIDE_BAND:
            summary_counts["outside"] += 1
        elif signal is MonitoringSignal.INSUFFICIENT_HISTORY:
            summary_counts["insufficient"] += 1

        merit = compute_store_merit(
            store_id,
            weights.get(store_id, 0.0),
            actual_by_store.get(store_id, {}),
            ref,
            as_of,
            evaluate_months,
            monthly_change,
            metric_spec,
        )

        rows.append(
            StoreMonitoringRow(
                store_id=store_id,
                latest=latest_snapshot,
                merit=merit,
                signal=signal,
            )
        )

    rows = _apply_merit_shares(rows)
    rankings = rank_stores(rows, rank_limit=knobs.rank_limit)

    chain_planned_as_of = chain_planned.get(as_of)
    chain_actual_as_of = chain_actual.get(as_of)
    chain_dev = None
    if chain_planned_as_of is not None and chain_actual_as_of is not None:
        chain_dev = direction_aware_deviation(chain_actual_as_of, chain_planned_as_of, metric_spec)

    chain_snapshot = ChainMonitoringSnapshot(
        planned_at_as_of=chain_planned_as_of,
        actual_at_as_of=chain_actual_as_of,
        gap_to_target=(
            gap_to_target(chain_actual_as_of, target, metric_spec)
            if chain_actual_as_of is not None
            else None
        ),
        on_track=chain_dev >= 0 if chain_dev is not None else None,
    )

    evaluated = sum(1 for row in rows if row.latest is not None)
    return MetricMonitoringResult(
        target=target,
        required_change=required_change,
        chain=chain_snapshot,
        band=band,
        stores=rows,
        rankings=rankings,
        summary=MonitoringSummary(
            stores_evaluated=evaluated,
            stores_behind_plan=summary_counts["behind"],
            stores_ahead_of_plan=summary_counts["ahead"],
            stores_outside_band=summary_counts["outside"],
            stores_insufficient_history=summary_counts["insufficient"],
        ),
        evaluate_months=evaluate_months,
    )
