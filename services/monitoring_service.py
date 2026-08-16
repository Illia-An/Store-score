"""Orchestrate plan-centric monitoring over PreparedData and cached plan payloads."""

from __future__ import annotations

from dataclasses import dataclass

import pandas as pd

from domain.monitoring import evaluate_metric_monitoring, plan_horizon_months
from domain.monitoring_types import MetricMonitoringResult, MonitoringParams, Period
from models.errors import AppError, InsufficientDataError
from models.metrics import METRICS, get_metric
from models.types import PreparedData, Reference
from services.data_readiness import validate_prepared_metric


@dataclass(frozen=True)
class MetricPlanPayload:
    """One metric slice from the monitoring request body."""

    projections: list
    target: float
    required_change: float
    chain_trajectory: list | None = None
    monthly_change: dict[str, dict[str, float]] | None = None


@dataclass(frozen=True)
class MonitoringRequestPayload:
    reference_year: int
    reference_month: int
    n_months: int
    as_of_year: int | None
    as_of_month: int | None
    metrics: dict[str, MetricPlanPayload]
    params: MonitoringParams | None = None


def _parse_monthly_change(raw: dict[str, dict[str, float]] | None) -> dict[int, dict[int, float]]:
    if not raw:
        return {}
    parsed: dict[int, dict[int, float]] = {}
    for store_key, month_map in raw.items():
        store_id = int(store_key)
        parsed[store_id] = {int(month_key): float(value) for month_key, value in month_map.items()}
    return parsed


def _projections_to_map(projections: list) -> dict[int, dict[Period, float]]:
    planned: dict[int, dict[Period, float]] = {}
    for projection in projections:
        store_id = int(projection.store_id)
        store_map: dict[Period, float] = {}
        for month in projection.months:
            store_map[(int(month.year), int(month.month))] = float(month.score)
        planned[store_id] = store_map
    return planned


def _trajectory_to_map(trajectory: list | None) -> dict[Period, float]:
    if not trajectory:
        return {}
    return {(int(point.year), int(point.month)): float(point.score) for point in trajectory}


def _actuals_for_metric(
    prepared: PreparedData,
    metric_id: str,
    periods: set[Period],
    ref: Period,
) -> tuple[dict[int, dict[Period, float]], dict[Period, float], dict[int, float]]:
    metric_data = prepared.get_metric(metric_id)
    values = metric_data.values
    weights_df = metric_data.weights

    store_ids = [idx for idx in values.index if idx != "chain"]
    actual_by_store: dict[int, dict[Period, float]] = {}
    weights: dict[int, float] = {}

    for store_id in store_ids:
        store_map: dict[Period, float] = {}
        for period in periods:
            if period not in values.columns:
                continue
            raw = values.loc[store_id, period]
            if pd.isna(raw):
                continue
            store_map[period] = float(raw)
        if store_map:
            actual_by_store[int(store_id)] = store_map

    if ref in weights_df.columns:
        for store_id in store_ids:
            weight_raw = weights_df.loc[store_id, ref]
            if not pd.isna(weight_raw):
                weights[int(store_id)] = float(weight_raw)

    chain_actual: dict[Period, float] = {}
    if "chain" in values.index:
        for period in periods:
            if period not in values.columns:
                continue
            raw = values.loc["chain", period]
            if not pd.isna(raw):
                chain_actual[period] = float(raw)

    return actual_by_store, chain_actual, weights


def _collect_actual_months(prepared: PreparedData, metric_id: str) -> set[Period]:
    metric_data = prepared.get_metric(metric_id)
    periods: set[Period] = set()
    for col in metric_data.values.columns:
        periods.add((int(col[0]), int(col[1])))
    return periods


def _resolve_as_of(
    ref: Reference,
    n_months: int,
    actual_months: set[Period],
    requested: Period | None,
) -> Period:
    horizon = set(plan_horizon_months(ref, n_months))
    candidates = sorted(horizon & actual_months)
    if not candidates:
        raise InsufficientDataError(
            AppError(
                error="NO_ACTUAL_FOR_EVALUATION",
                message="No actual KPI months overlap the plan horizon.",
                details={"reference": list(ref), "n_months": n_months},
            )
        )

    if requested is not None:
        if requested not in horizon:
            raise InsufficientDataError(
                AppError(
                    error="PLAN_ACTUAL_MISMATCH",
                    message="as_of is outside the plan horizon.",
                    details={"as_of": list(requested), "plan_horizon": [list(p) for p in sorted(horizon)]},
                )
            )
        if requested not in actual_months:
            raise InsufficientDataError(
                AppError(
                    error="NO_ACTUAL_FOR_EVALUATION",
                    message="No actual data for as_of month.",
                    details={"as_of": list(requested)},
                )
            )
        return requested

    return candidates[-1]


@dataclass(frozen=True)
class MonitoringEvaluationResult:
    as_of: Period
    metrics: dict[str, MetricMonitoringResult]


def evaluate_plan_monitoring(
    prepared: PreparedData,
    payload: MonitoringRequestPayload,
) -> MonitoringEvaluationResult:
    """Evaluate monitoring for every metric in ``payload``."""
    if not payload.metrics:
        raise InsufficientDataError(
            AppError(
                error="MISSING_PLAN",
                message="Monitoring requires at least one metric with projections.",
            )
        )

    ref: Reference = (payload.reference_year, payload.reference_month)
    knobs = payload.params or MonitoringParams()
    requested_as_of: Period | None = None
    if payload.as_of_year is not None and payload.as_of_month is not None:
        requested_as_of = (payload.as_of_year, payload.as_of_month)

    # Resolve as_of once using the first metric's actual coverage.
    first_metric_id = next(iter(payload.metrics))
    first_actual_months = _collect_actual_months(prepared, first_metric_id)
    as_of = _resolve_as_of(ref, payload.n_months, first_actual_months, requested_as_of)

    results: dict[str, MetricMonitoringResult] = {}
    for metric_id, metric_payload in payload.metrics.items():
        if metric_id not in METRICS:
            raise InsufficientDataError(
                AppError(
                    error="UNKNOWN_METRIC",
                    message=f"Unknown metric id {metric_id!r}.",
                    details={"metric_id": metric_id},
                )
            )
        if not metric_payload.projections:
            raise InsufficientDataError(
                AppError(
                    error="MISSING_PLAN",
                    message=f"No projections for metric {metric_id!r}.",
                    details={"metric_id": metric_id},
                )
            )

        validate_prepared_metric(prepared.get_metric(metric_id), ref).raise_if_not_ready()

        plan_months = plan_horizon_months(ref, payload.n_months)
        actual_months = _collect_actual_months(prepared, metric_id)

        planned_by_store = _projections_to_map(metric_payload.projections)
        periods_needed = set(plan_months) | {as_of, ref}
        actual_by_store, chain_actual, weights = _actuals_for_metric(
            prepared, metric_id, periods_needed, ref
        )

        evaluate_periods = sorted(set(plan_months) & actual_months)
        if not evaluate_periods:
            raise InsufficientDataError(
                AppError(
                    error="NO_ACTUAL_FOR_EVALUATION",
                    message="No overlapping plan and actual months for evaluation.",
                    details={"metric_id": metric_id},
                )
            )

        metric_spec = get_metric(metric_id)
        result = evaluate_metric_monitoring(
            metric_spec=metric_spec,
            target=float(metric_payload.target),
            required_change=float(metric_payload.required_change),
            ref=ref,
            as_of=as_of,
            plan_months=plan_months,
            planned_by_store=planned_by_store,
            actual_by_store=actual_by_store,
            chain_planned=_trajectory_to_map(metric_payload.chain_trajectory),
            chain_actual=chain_actual,
            weights=weights,
            monthly_change=_parse_monthly_change(metric_payload.monthly_change),
            params=knobs,
        )
        results[metric_id] = result

    return MonitoringEvaluationResult(as_of=as_of, metrics=results)
