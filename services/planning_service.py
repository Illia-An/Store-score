"""Orchestrate readiness checks and StorePlanner execution.

Metric selection
----------------
``PlanningParams.metric_id`` chooses which :class:`~models.types.PreparedMetricData`
bundle feeds the (single) :class:`~domain.planner.StorePlanner`:

* ``five_percent`` → ``prepared.metrics["five_percent"]`` (HIGHER_IS_BETTER)
* ``tts`` → ``prepared.metrics["tts"]`` (LOWER_IS_BETTER)

There is no second planner. Direction, floor/ceiling, and capacity bounds come
from :class:`~models.metrics.MetricSpec`.
"""

from __future__ import annotations

import pandas as pd

from domain.planner import StorePlanner, clip_values
from models.errors import AppError, InsufficientDataError
from models.metrics import FIVE_PERCENT, get_metric
from models.types import PlanningParams, PreparedData, Reference
from services.data_readiness import (
    validate_baseline,
    validate_planning_input,
    validate_planning_target,
    validate_prepared_metric,
)


def run_planner(
    weights: pd.Series,
    pct: pd.Series,
    params: PlanningParams,
    *,
    ref: Reference | None = None,
    df_weights: pd.DataFrame | None = None,
    df_pct: pd.DataFrame | None = None,
) -> dict:
    """Run StorePlanner on explicit weight/value series.

    Prefer :func:`run_planner_on_prepared` when a :class:`PreparedData` is available
    so metric matrices are selected from ``params.metric_id``.
    """
    try:
        metric_spec = get_metric(params.metric_id) if params.metric_id else FIVE_PERCENT
    except KeyError as exc:
        raise InsufficientDataError(
            AppError(
                error="UNKNOWN_METRIC",
                message=f"Расчёт невозможен: неизвестная метрика {params.metric_id!r}.",
                details={"metric_id": params.metric_id},
            )
        ) from exc

    if ref is not None and df_weights is not None and df_pct is not None:
        validate_baseline(df_pct, df_weights, ref, metric=metric_spec).raise_if_not_ready()
    else:
        year, month = ref if ref is not None else (None, None)
        validate_planning_input(
            weights,
            pct,
            reference_year=year,
            reference_month=month,
            metric=metric_spec,
        ).raise_if_not_ready()

    values = clip_values(pct.astype(float), metric_spec)
    weights_n = weights.astype(float)
    current_chain = float((weights_n * values).sum())
    validate_planning_target(
        params.target_score, current_chain, metric_spec
    ).raise_if_not_ready()

    planner = StorePlanner(
        weights=weights_n,
        pct=values,
        target_score=params.target_score,
        N_months=params.n_months,
        max_monthly_improve=params.max_monthly_improve,
        priority_power=params.priority_power,
        trajectory=params.trajectory,
        power=params.power,
        growth_factor=params.growth_factor,
        metric_spec=metric_spec,
    )
    return planner.plan()


def run_planner_on_prepared(
    prepared: PreparedData,
    params: PlanningParams,
    ref: Reference,
) -> tuple[dict, pd.Series]:
    """Select metric matrices from ``prepared`` and run the shared planner.

    Returns:
        ``(results, weights)`` where ``weights`` are the reference-month store
        weights used for chain trajectory serialization.
    """
    try:
        metric_spec = get_metric(params.metric_id)
    except KeyError as exc:
        raise InsufficientDataError(
            AppError(
                error="UNKNOWN_METRIC",
                message=f"Расчёт невозможен: неизвестная метрика {params.metric_id!r}.",
                details={"metric_id": params.metric_id},
            )
        ) from exc

    if not prepared.has_metric(params.metric_id):
        raise InsufficientDataError(
            AppError(
                error="METRIC_NOT_PREPARED",
                message=(
                    f"Расчёт невозможен: метрика {metric_spec.display_name} "
                    f"отсутствует в подготовленных данных."
                ),
                details={
                    "metric_id": params.metric_id,
                    "available": sorted(prepared.metrics),
                },
            )
        )

    metric_data = prepared.get_metric(params.metric_id)
    validate_prepared_metric(metric_data, ref).raise_if_not_ready()
    weights, values = metric_data.baseline_series(ref)

    results = run_planner(
        weights,
        values,
        params,
        ref=ref,
        df_weights=metric_data.weights,
        df_pct=metric_data.values,
    )
    return results, weights
