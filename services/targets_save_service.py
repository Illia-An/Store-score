"""Build and persist TargetsByMetrics rows from a multi-metric plan result."""

from __future__ import annotations

from dataclasses import dataclass

import pandas as pd

from db.targets import TargetRow, upsert_target_rows
from models.metrics import METRICS, get_metric
from models.types import MultiMetricPlanResult, PreparedData, Reference
from services.export_service import format_projection_columns

# Customer-facing labels stored in TargetsByMetrics.MetricType
TARGETS_METRIC_TYPE: dict[str, str] = {
    "five_percent": "5%",
    "tts": "tts",
}


@dataclass(frozen=True)
class TargetsSaveResult:
    rows_written: int
    metric_types: tuple[str, ...]
    store_count: int


@dataclass(frozen=True)
class CachedMetricProjections:
    """UI/API cache slice: calendar projections per store for one metric."""

    projections: list  # list of objects with store_id + months (year, month, score)


def metric_type_label(metric_id: str) -> str:
    """Map internal metric_id to TargetsByMetrics.MetricType string."""
    if metric_id in TARGETS_METRIC_TYPE:
        return TARGETS_METRIC_TYPE[metric_id]
    return get_metric(metric_id).display_name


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
    metrics: dict[str, CachedMetricProjections],
    prepared: PreparedData,
    ref: Reference,
) -> TargetsSaveResult:
    """UPSERT from UI/API cached projections (no planner re-run)."""
    rows = build_target_rows_from_projections(metrics, prepared, ref)
    return _to_save_result(rows, list(metrics))


def _to_save_result(rows: list[TargetRow], metric_ids: list[str]) -> TargetsSaveResult:
    written = upsert_target_rows(rows)
    ordered_types = tuple(
        dict.fromkeys(metric_type_label(mid) for mid in METRICS if mid in metric_ids)
    )
    store_ids = {row["StoreID"] for row in rows}
    return TargetsSaveResult(
        rows_written=written,
        metric_types=ordered_types,
        store_count=len(store_ids),
    )
