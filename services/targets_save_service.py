"""Build and persist TargetsByMetrics rows from a multi-metric plan result."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

import pandas as pd

from db.connection import get_targets_engine
from db.plan_runs import (
    PlanRunHeader,
    PlanRunMetricRow,
    PlanRunSnapshot,
    fetch_latest_plan_run,
    insert_plan_run_snapshot,
    utc_saved_at,
)
from db.targets import TargetRow, upsert_target_rows
from models.metrics import METRICS, MetricSpec, get_metric
from models.types import MultiMetricPlanResult, PreparedData, Reference, SharedPlanningParams
from services.export_service import format_projection_columns

# Customer-facing labels stored in TargetsByMetrics.MetricType
TARGETS_METRIC_TYPE: dict[str, str] = {
    "five_percent": "5%",
    "tts": "tts",
}
METRIC_ID_FROM_TYPE: dict[str, str] = {label: metric_id for metric_id, label in TARGETS_METRIC_TYPE.items()}


@dataclass(frozen=True)
class TargetsSaveResult:
    rows_written: int
    metric_types: tuple[str, ...]
    store_count: int
    plan_run_id: int | None = None


@dataclass(frozen=True)
class CachedMetricProjections:
    """UI/API cache slice: calendar projections per store for one metric."""

    projections: list  # list of objects with store_id + months (year, month, score)


@dataclass(frozen=True)
class CachedMetricSave(CachedMetricProjections):
    """Cached projections plus chain totals needed for the run snapshot."""

    target: float = 0.0
    current_chain: float = 0.0
    required_change: float = 0.0
    final_chain: float = 0.0
    feasible: bool = False


def metric_type_label(metric_id: str) -> str:
    """Map internal metric_id to TargetsByMetrics.MetricType string."""
    if metric_id in TARGETS_METRIC_TYPE:
        return TARGETS_METRIC_TYPE[metric_id]
    return get_metric(metric_id).display_name


def metric_id_from_type(metric_type: str) -> str | None:
    """Map TargetsByMetrics.MetricType back to internal metric_id."""
    return METRIC_ID_FROM_TYPE.get(metric_type)


def _weights_for_metric(
    prepared: PreparedData,
    metric_id: str,
    ref: Reference,
    store_ids: list[int],
) -> pd.Series:
    if prepared.has_metric(metric_id):
        weights, _values = prepared.get_metric(metric_id).baseline_series(ref)
        return weights
    if not store_ids:
        return pd.Series(dtype=float)
    return pd.Series(1.0 / len(store_ids), index=store_ids)


def build_target_rows_from_projections(
    metrics: dict[str, CachedMetricProjections],
    prepared: PreparedData,
    ref: Reference,
) -> list[TargetRow]:
    """Flatten cached projections to rows ordered Store → Metric → Year → Month."""
    metric_ids = [mid for mid in METRICS if mid in metrics]
    if not metric_ids:
        return []

    # metric_id → store_id → list[(year, month, score)]
    by_metric_store: dict[str, dict[int, list[tuple[int, int, float]]]] = {}
    store_ids: set[int] = set()

    for metric_id in metric_ids:
        store_map: dict[int, list[tuple[int, int, float]]] = {}
        for projection in metrics[metric_id].projections:
            store_id = int(projection.store_id)
            months = [
                (int(m.year), int(m.month), float(m.score))
                for m in projection.months
            ]
            months.sort(key=lambda item: (item[0], item[1]))
            store_map[store_id] = months
            store_ids.add(store_id)
        by_metric_store[metric_id] = store_map

    sorted_stores = sorted(store_ids)
    weights_by_metric = {
        metric_id: _weights_for_metric(prepared, metric_id, ref, sorted_stores)
        for metric_id in metric_ids
    }

    rows: list[TargetRow] = []
    for store_id in sorted_stores:
        for metric_id in metric_ids:
            months = by_metric_store[metric_id].get(store_id)
            if not months:
                continue
            weight_series = weights_by_metric[metric_id]
            weight = (
                float(weight_series.loc[store_id])
                if store_id in weight_series.index
                else None
            )
            metric_type = metric_type_label(metric_id)
            for year, month, estimate in months:
                rows.append(
                    TargetRow(
                        MetricType=metric_type,
                        StoreID=store_id,
                        Year=year,
                        Month=month,
                        StoreWeight=weight,
                        EstimateValue=estimate,
                    )
                )
    return rows


def build_target_rows(
    multi: MultiMetricPlanResult,
    prepared: PreparedData,
) -> list[TargetRow]:
    """Flatten domain plan matrices to rows ordered Store → Metric → Year → Month."""
    metric_ids = [mid for mid in METRICS if mid in multi.metrics]
    if not metric_ids:
        return []

    weights_by_metric: dict[str, pd.Series] = {}
    formatted_by_metric: dict[str, pd.DataFrame] = {}
    store_ids: set[int] = set()

    for metric_id in metric_ids:
        result = multi.metrics[metric_id]
        formatted = format_projection_columns(result.store_end_of_period, multi.ref)
        formatted_by_metric[metric_id] = formatted
        store_ids.update(int(s) for s in formatted.index)
        weights_by_metric[metric_id] = _weights_for_metric(
            prepared, metric_id, multi.ref, sorted(int(s) for s in formatted.index)
        )

    rows: list[TargetRow] = []
    for store_id in sorted(store_ids):
        for metric_id in metric_ids:
            formatted = formatted_by_metric[metric_id]
            if store_id not in formatted.index:
                continue
            weight_series = weights_by_metric[metric_id]
            weight = (
                float(weight_series.loc[store_id])
                if store_id in weight_series.index
                else None
            )
            metric_type = metric_type_label(metric_id)
            for period in sorted(formatted.columns):
                year, month = int(period[0]), int(period[1])
                estimate = formatted.at[store_id, period]
                rows.append(
                    TargetRow(
                        MetricType=metric_type,
                        StoreID=int(store_id),
                        Year=year,
                        Month=month,
                        StoreWeight=weight,
                        EstimateValue=None if pd.isna(estimate) else float(estimate),
                    )
                )
    return rows


def save_plan_targets(
    multi: MultiMetricPlanResult,
    prepared: PreparedData,
) -> TargetsSaveResult:
    """UPSERT planned estimates from a domain :class:`MultiMetricPlanResult`."""
    rows = build_target_rows(multi, prepared)
    return _to_save_result(rows, list(multi.metrics))


def save_cached_plan_targets(
    *,
    metrics: dict[str, CachedMetricSave],
    prepared: PreparedData,
    ref: Reference,
    n_months: int,
    params: SharedPlanningParams,
    saved_at: datetime | None = None,
) -> TargetsSaveResult:
    """UPSERT the current-plan vitrine and INSERT a run snapshot (no re-plan)."""
    projection_cache = {
        metric_id: CachedMetricProjections(projections=payload.projections)
        for metric_id, payload in metrics.items()
    }
    rows = build_target_rows_from_projections(projection_cache, prepared, ref)
    header = PlanRunHeader(
        SavedAt=saved_at or utc_saved_at(),
        ReferenceYear=int(ref[0]),
        ReferenceMonth=int(ref[1]),
        NMonths=int(n_months),
        PriorityPower=float(params.priority_power),
        Trajectory=str(params.trajectory),
        TrajectoryPower=float(params.power),
        GrowthFactor=float(params.growth_factor),
        MaxMonthlyImprove=params.max_monthly_improve,
    )
    metric_rows = [
        PlanRunMetricRow(
            MetricType=metric_type_label(metric_id),
            TargetValue=float(payload.target),
            CurrentChain=float(payload.current_chain),
            RequiredChange=float(payload.required_change),
            FinalChain=float(payload.final_chain),
            Feasible=bool(payload.feasible),
        )
        for metric_id, payload in metrics.items()
        if metric_id in METRICS
    ]
    engine = get_targets_engine()
    with engine.begin() as conn:
        written = upsert_target_rows(rows, connection=conn)
        plan_run_id = insert_plan_run_snapshot(conn, header, metric_rows, rows)
    return _to_save_result(rows, list(metrics), written=written, plan_run_id=plan_run_id)


def _to_save_result(
    rows: list[TargetRow],
    metric_ids: list[str],
    *,
    written: int | None = None,
    plan_run_id: int | None = None,
) -> TargetsSaveResult:
    if written is None:
        written = upsert_target_rows(rows)
    ordered_types = tuple(
        dict.fromkeys(metric_type_label(mid) for mid in METRICS if mid in metric_ids)
    )
    store_ids = {row["StoreID"] for row in rows}
    return TargetsSaveResult(
        rows_written=written,
        metric_types=ordered_types,
        store_count=len(store_ids),
        plan_run_id=plan_run_id,
    )


def _month_offset(ref: Reference, year: int, month: int) -> int:
    return (year - ref[0]) * 12 + (month - ref[1])


def reconstruct_metric_payloads(
    snapshot: PlanRunSnapshot,
) -> dict[str, dict]:
    """Rebuild per-metric plan maps from a snapshot (no planner re-run)."""
    ref: Reference = (snapshot.reference_year, snapshot.reference_month)
    metrics_by_type = {row["MetricType"]: row for row in snapshot.metrics}
    estimates_by_type: dict[str, list[TargetRow]] = {}
    for row in snapshot.estimates:
        estimates_by_type.setdefault(row["MetricType"], []).append(row)

    payloads: dict[str, dict] = {}
    for metric_type, summary in metrics_by_type.items():
        metric_id = metric_id_from_type(metric_type)
        if metric_id is None or metric_id not in METRICS:
            continue
        spec = get_metric(metric_id)
        estimates = estimates_by_type.get(metric_type, [])
        payloads[metric_id] = _reconstruct_one_metric(spec.id, spec, summary, estimates, ref)
    return payloads


def _reconstruct_one_metric(
    metric_id: str,
    spec: MetricSpec,
    summary: PlanRunMetricRow,
    estimates: list[TargetRow],
    ref: Reference,
) -> dict:
    by_store: dict[int, list[tuple[int, int, float, float | None]]] = {}
    for row in estimates:
        if row["EstimateValue"] is None:
            continue
        by_store.setdefault(int(row["StoreID"]), []).append(
            (
                int(row["Year"]),
                int(row["Month"]),
                float(row["EstimateValue"]),
                row["StoreWeight"],
            )
        )

    store_end_of_period: dict[str, dict[str, float]] = {}
    monthly_change: dict[str, dict[str, float]] = {}
    projections: list[dict] = []
    weights: dict[int, float] = {}

    for store_id in sorted(by_store):
        months = sorted(by_store[store_id], key=lambda item: (item[0], item[1]))
        eop: dict[str, float] = {}
        calendar_months = []
        for year, month, score, weight in months:
            eop[str(_month_offset(ref, year, month))] = score
            calendar_months.append({"year": year, "month": month, "score": score})
            if store_id not in weights and weight is not None:
                weights[store_id] = float(weight)
        store_end_of_period[str(store_id)] = eop
        changes: dict[str, float] = {}
        offsets = sorted(int(key) for key in eop)
        for offset in offsets:
            if offset <= 0:
                continue
            prev = eop.get(str(offset - 1))
            cur = eop.get(str(offset))
            if prev is not None and cur is not None:
                changes[str(offset)] = cur - prev
        monthly_change[str(store_id)] = changes
        projections.append({"store_id": store_id, "months": calendar_months})

    chain_by_period: dict[tuple[int, int], list[tuple[float, float]]] = {}
    for store_id, months in by_store.items():
        n_stores = max(len(by_store), 1)
        weight = weights.get(store_id, 1.0 / n_stores)
        for year, month, score, stored_weight in months:
            w = float(stored_weight) if stored_weight is not None else weight
            chain_by_period.setdefault((year, month), []).append((w, score))
    chain_trajectory = [
        {
            "year": year,
            "month": month,
            "score": (
                sum(w * val for w, val in parts) / sum(w for w, _ in parts)
                if sum(w for w, _ in parts)
                else 0.0
            ),
        }
        for (year, month), parts in sorted(chain_by_period.items())
    ]

    current_chain = float(summary["CurrentChain"])
    final_chain = float(summary["FinalChain"])
    return {
        "metric_id": metric_id,
        "direction": spec.direction.value,
        "unit": spec.unit,
        "current_chain": current_chain,
        "target": float(summary["TargetValue"]),
        "required_change": float(summary["RequiredChange"]),
        "achievable_change": abs(final_chain - current_chain),
        "final_chain": final_chain,
        "feasible": bool(summary["Feasible"]),
        "store_end_of_period": store_end_of_period,
        "monthly_change": monthly_change,
        "projections": projections,
        "chain_trajectory": chain_trajectory,
    }


def load_latest_plan_snapshot() -> PlanRunSnapshot | None:
    """SELECT the newest saved run, or ``None`` when none exist."""
    engine = get_targets_engine()
    with engine.connect() as conn:
        return fetch_latest_plan_run(conn)
