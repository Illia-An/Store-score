"""Orchestrate independent single-metric plans into one :class:`MultiMetricPlanResult`.

Each metric in ``targets`` is planned in isolation via
:func:`~services.planning_service.run_planner_on_prepared`. No allocation logic
lives here — only validation, parameter wiring, and result assembly.
"""

from __future__ import annotations

from models.errors import AppError, InsufficientDataError
from models.metrics import get_metric
from models.types import (
    MetricPlanResult,
    MultiMetricPlanResult,
    PlanningParams,
    PreparedData,
    Reference,
    SharedPlanningParams,
)
from services.planning_service import run_planner_on_prepared


def _normalize_shared_params(
    params: SharedPlanningParams | PlanningParams | None,
) -> SharedPlanningParams:
    if params is None:
        return SharedPlanningParams()
    if isinstance(params, SharedPlanningParams):
        return params
    return SharedPlanningParams(
        priority_power=params.priority_power,
        trajectory=params.trajectory,
        power=params.power,
        growth_factor=params.growth_factor,
        max_monthly_improve=params.max_monthly_improve,
    )


def _validate_targets(targets: dict[str, float]) -> None:
    if not targets:
        raise InsufficientDataError(
            AppError(
                error="MISSING_TARGET",
                message="Расчёт невозможен: не указана ни одна целевая метрика.",
                details={},
            )
        )

    for metric_id, target in targets.items():
        if target is None:
            raise InsufficientDataError(
                AppError(
                    error="MISSING_TARGET",
                    message=f"Расчёт невозможен: не указана цель для метрики {metric_id!r}.",
                    details={"metric_id": metric_id},
                )
            )
        try:
            get_metric(metric_id)
        except KeyError as exc:
            raise InsufficientDataError(
                AppError(
                    error="UNKNOWN_METRIC",
                    message=f"Расчёт невозможен: неизвестная метрика {metric_id!r}.",
                    details={"metric_id": metric_id},
                )
            ) from exc


def _build_planning_params(
    metric_id: str,
    target: float,
    horizon: int,
    shared: SharedPlanningParams,
) -> PlanningParams:
    overrides: dict[str, float | int | str] = {
        "target_score": target,
        "n_months": horizon,
        "priority_power": shared.priority_power,
        "trajectory": shared.trajectory,
        "power": shared.power,
        "growth_factor": shared.growth_factor,
    }
    if shared.max_monthly_improve is not None:
        overrides["max_monthly_improve"] = shared.max_monthly_improve
    return PlanningParams.for_metric(metric_id, **overrides)


def _to_metric_plan_result(
    metric_id: str,
    target: float,
    results: dict,
) -> MetricPlanResult:
    spec = get_metric(metric_id)
    return MetricPlanResult(
        metric_id=metric_id,
        direction=spec.direction.value,
        unit=spec.unit,
        current_chain=float(results["current_chain"]),
        target=target,
        required_change=float(results["required_weighted"]),
        achievable_change=float(results["achievable_weighted"]),
        final_chain=float(results["final_weighted"]),
        feasible=bool(results["feasible"]),
        store_end_of_period=results["end_of_month_pct"],
        monthly_change=results["monthly_improve"],
    )


def run_multi_metric_planner(
    prepared_data: PreparedData,
    ref: Reference,
    horizon: int,
    targets: dict[str, float],
    params: SharedPlanningParams | PlanningParams | None = None,
) -> MultiMetricPlanResult:
    """Run independent plans for each metric in ``targets``.

    Args:
        prepared_data: Multi-metric prepared matrices.
        ref: Reference ``(year, month)``.
        horizon: Planning horizon in months (``n_months`` per metric).
        targets: Per-metric chain targets, e.g. ``{\"five_percent\": 75.0}``.
        params: Shared planner knobs; per-metric caps come from
            :class:`~models.metrics.MetricSpec` unless ``max_monthly_improve``
            is set on ``params``.

    Returns:
        :class:`~models.types.MultiMetricPlanResult` with one entry per target key.

    Raises:
        InsufficientDataError: Unknown metric, missing target, unreadiness, or
            invalid target — reuses existing readiness / planning errors.
    """
    _validate_targets(targets)
    shared = _normalize_shared_params(params)

    metric_results: dict[str, MetricPlanResult] = {}
    for metric_id, target in targets.items():
        planning_params = _build_planning_params(metric_id, target, horizon, shared)
        results, _weights = run_planner_on_prepared(prepared_data, planning_params, ref)
        metric_results[metric_id] = _to_metric_plan_result(metric_id, target, results)

    return MultiMetricPlanResult(ref=ref, n_months=horizon, metrics=metric_results)
