"""Serialize domain planning / baseline results into API response models."""

from __future__ import annotations

import pandas as pd

from api.schemas.baseline import (
    BaselineResponse,
    BaselineSummary,
    MetricBaselineSummary,
    MultiMetricBaselineResponse,
    StoreBaseline,
)
from api.schemas.planning import (
    MetricPlanResponse,
    MonthScore,
    PlanResponse,
    PlanSummary,
    StoreProjection,
)
from models.errors import AppError, InsufficientDataError
from models.metrics import DEFAULT_METRIC_ID, FIVE_PERCENT, get_metric
from models.types import MetricPlanResult, MultiMetricPlanResult, PreparedData, Reference
from services.data_readiness import validate_prepared_metric
from services.data_service import get_chain_score_for_metric, get_prepared_metric
from services.export_service import format_projection_columns


def serialize_reference_periods(prepared: PreparedData) -> tuple[list[int], dict[int, list[int]]]:
    years = sorted(set(prepared.df_weights.columns.get_level_values("TheYear")))
    months_by_year = {
        int(year): sorted(set(prepared.df_weights[year].columns.get_level_values("TheMonth")))
        for year in years
    }
    return [int(year) for year in years], months_by_year


def _dataframe_to_nested(df: pd.DataFrame) -> dict[str, dict[str, float]]:
    """JSON-serialize a store×month DataFrame as ``{store_id: {month: value}}``."""
    nested: dict[str, dict[str, float]] = {}
    for store_id in df.index:
        nested[str(store_id)] = {
            str(col): float(df.loc[store_id, col]) for col in df.columns
        }
    return nested


def _projections_and_trajectory(
    store_end_of_period: pd.DataFrame,
    ref: Reference,
    weights: pd.Series | None = None,
) -> tuple[list[StoreProjection], list[MonthScore]]:
    formatted = format_projection_columns(store_end_of_period, ref)

    projections: list[StoreProjection] = []
    for store_id in formatted.index:
        months = [
            MonthScore(
                year=int(period[0]),
                month=int(period[1]),
                score=float(formatted[period][store_id]),
            )
            for period in formatted.columns
        ]
        projections.append(StoreProjection(store_id=int(store_id), months=months))

    chain_trajectory: list[MonthScore] = []
    if weights is not None:
        aligned = weights.reindex(formatted.index).fillna(0.0)
        for period in formatted.columns:
            chain_score = float((formatted[period] * aligned).sum())
            chain_trajectory.append(
                MonthScore(year=int(period[0]), month=int(period[1]), score=chain_score)
            )
    return projections, chain_trajectory


def serialize_baseline(
    prepared: PreparedData,
    year: int,
    month: int,
    *,
    metric_id: str = DEFAULT_METRIC_ID,
) -> BaselineResponse:
    ref: Reference = (year, month)
    metric_spec = get_metric(metric_id)
    try:
        metric_data = get_prepared_metric(prepared, metric_id)
    except KeyError as exc:
        raise InsufficientDataError(
            AppError(
                error="NO_VALID_METRIC_DATA",
                message=(
                    f"Расчёт невозможен: метрика {metric_spec.display_name} "
                    f"отсутствует в подготовленных данных."
                ),
                details={"metric_id": metric_id, "available": sorted(prepared.metrics)},
            )
        ) from exc

    validate_prepared_metric(metric_data, ref).raise_if_not_ready()

    weights, values = metric_data.baseline_series(ref)
    store_ids = [idx for idx in metric_data.values.index if idx != "chain"]
    stores_total = len(store_ids)

    stores = [
        StoreBaseline(
            store_id=int(store_id),
            weight=float(weights[store_id]),
            score=float(values[store_id]),
        )
        for store_id in weights.index
    ]

    return BaselineResponse(
        reference_year=year,
        reference_month=month,
        metric_id=metric_spec.id,
        unit=metric_spec.unit,
        direction=metric_spec.direction.value,
        chain_score=get_chain_score_for_metric(prepared, ref, metric_id),
        weighting=metric_spec.weighting_label(),
        stores=stores,
        summary=BaselineSummary(
            stores_with_score=len(stores),
            stores_total=stores_total,
        ),
    )


def serialize_multi_metric_baseline(
    prepared: PreparedData,
    year: int,
    month: int,
) -> MultiMetricBaselineResponse:
    """Build a compact baseline summary for every prepared metric."""
    ref: Reference = (year, month)
    metrics: dict[str, MetricBaselineSummary] = {}

    if not prepared.metrics:
        raise InsufficientDataError(
            AppError(
                error="NO_VALID_METRIC_DATA",
                message="Расчёт невозможен: нет подготовленных метрик.",
                details={"available": []},
            )
        )

    # Validate reference period once via the default metric when present.
    anchor_id = (
        FIVE_PERCENT.id
        if prepared.has_metric(FIVE_PERCENT.id)
        else next(iter(prepared.metrics))
    )
    validate_prepared_metric(prepared.get_metric(anchor_id), ref).raise_if_not_ready()

    for metric_id, metric_data in prepared.metrics.items():
        readiness = validate_prepared_metric(metric_data, ref)
        if not readiness.ready:
            continue
        spec = metric_data.metric_spec
        weights, values = metric_data.baseline_series(ref)
        store_ids = [idx for idx in metric_data.values.index if idx != "chain"]
        metrics[metric_id] = MetricBaselineSummary(
            value=get_chain_score_for_metric(prepared, ref, metric_id),
            unit=spec.unit,
            direction=spec.direction.value,
            weighting=spec.weighting_label(),
            stores_with_score=len(weights),
            stores_total=len(store_ids),
        )

    if not metrics:
        raise InsufficientDataError(
            AppError(
                error="NO_VALID_METRIC_DATA",
                message="Расчёт невозможен: нет валидных данных метрик за выбранный период.",
                details={"reference_year": year, "reference_month": month},
            )
        )

    return MultiMetricBaselineResponse(
        reference_year=year,
        reference_month=month,
        ref=[year, month],
        metrics=metrics,
    )


def serialize_metric_plan_result(
    result: MetricPlanResult,
    ref: Reference,
    *,
    weights: pd.Series | None = None,
) -> MetricPlanResponse:
    """Serialize one :class:`~models.types.MetricPlanResult` to the API model."""
    if weights is None:
        # Equal weights over stores present in the projection matrix
        idx = result.store_end_of_period.index
        weights = pd.Series(1.0 / len(idx), index=idx) if len(idx) else pd.Series(dtype=float)

    projections, chain_trajectory = _projections_and_trajectory(
        result.store_end_of_period, ref, weights
    )
    return MetricPlanResponse(
        metric_id=result.metric_id,
        direction=result.direction,
        unit=result.unit,
        current_chain=result.current_chain,
        target=result.target,
        required_change=result.required_change,
        achievable_change=result.achievable_change,
        final_chain=result.final_chain,
        feasible=result.feasible,
        store_end_of_period=_dataframe_to_nested(result.store_end_of_period),
        monthly_change=_dataframe_to_nested(result.monthly_change),
        projections=projections,
        chain_trajectory=chain_trajectory,
    )


def serialize_multi_metric_plan_result(
    multi: MultiMetricPlanResult,
    prepared: PreparedData,
) -> PlanResponse:
    """Serialize :class:`~models.types.MultiMetricPlanResult` to :class:`PlanResponse`."""
    ref = multi.ref
    metrics_out: dict[str, MetricPlanResponse] = {}

    for metric_id, metric_result in multi.metrics.items():
        weights = None
        if prepared.has_metric(metric_id):
            weights, _values = prepared.get_metric(metric_id).baseline_series(ref)
        metrics_out[metric_id] = serialize_metric_plan_result(
            metric_result, ref, weights=weights
        )

    response = PlanResponse(
        reference_year=ref[0],
        reference_month=ref[1],
        n_months=multi.n_months,
        metrics=metrics_out,
    )

    # Single-metric BC: mirror the sole plan into legacy top-level fields.
    if len(metrics_out) == 1:
        only_id, only = next(iter(metrics_out.items()))
        response.metric_id = only_id  # type: ignore[assignment]
        response.unit = only.unit
        response.direction = only.direction
        response.summary = PlanSummary(
            current_chain=only.current_chain,
            target_score=only.target,
            required_weighted=only.required_change,
            achievable_weighted=only.achievable_change,
            final_weighted=only.final_chain,
            feasible=only.feasible,
        )
        response.projections = only.projections
        response.chain_trajectory = only.chain_trajectory

    return response


def serialize_plan_results(
    results: dict,
    ref: Reference,
    target_score: float,
    weights: pd.Series,
    *,
    metric_id: str = DEFAULT_METRIC_ID,
) -> PlanResponse:
    """Backward-compatible wrapper around a raw planner dict (single metric)."""
    metric_spec = get_metric(metric_id)
    metric_result = MetricPlanResult(
        metric_id=metric_id,
        direction=metric_spec.direction.value,
        unit=metric_spec.unit,
        current_chain=float(results["current_chain"]),
        target=target_score,
        required_change=float(results["required_weighted"]),
        achievable_change=float(results["achievable_weighted"]),
        final_chain=float(results["final_weighted"]),
        feasible=bool(results["feasible"]),
        store_end_of_period=results["end_of_month_pct"],
        monthly_change=results["monthly_improve"],
    )
    multi = MultiMetricPlanResult(
        ref=ref,
        n_months=int(results["monthly_improve"].shape[1]),
        metrics={metric_id: metric_result},
    )
    # Build a minimal PreparedData-less path via direct serialize
    only = serialize_metric_plan_result(metric_result, ref, weights=weights)
    return PlanResponse(
        reference_year=ref[0],
        reference_month=ref[1],
        n_months=multi.n_months,
        metrics={metric_id: only},
        metric_id=metric_id,  # type: ignore[arg-type]
        unit=only.unit,
        direction=only.direction,
        summary=PlanSummary(
            current_chain=only.current_chain,
            target_score=only.target,
            required_weighted=only.required_change,
            achievable_weighted=only.achievable_change,
            final_weighted=only.final_chain,
            feasible=only.feasible,
        ),
        projections=only.projections,
        chain_trajectory=only.chain_trajectory,
    )


def export_filename(ref: Reference, metric_id: str = DEFAULT_METRIC_ID) -> str:
    if metric_id == FIVE_PERCENT.id:
        return f"store_planning_results_{ref[0]}_{ref[1]:02d}.xlsx"
    return f"store_planning_results_{metric_id}_{ref[0]}_{ref[1]:02d}.xlsx"


def serialize_monitoring_results(
    request: "MonitoringInsightsRequest",
    evaluation: "MonitoringEvaluationResult",
) -> "MonitoringInsightsResponse":
    """Map domain monitoring results to API response models."""
    from api.schemas.monitoring import (
        BandResponse,
        ChainMonitoringResponse,
        MetricMonitoringResponse,
        MonitoringInsightsResponse,
        MonitoringPlanContext,
        MonitoringRankingsResponse,
        MonitoringSummaryResponse,
        StoreLatestResponse,
        StoreMeritResponse,
        StoreMonitoringResponse,
    )
    from services.monitoring_service import MonitoringEvaluationResult as EvalResult

    assert isinstance(evaluation, EvalResult)

    metrics_out: dict[str, MetricMonitoringResponse] = {}
    months_with_actual = 0
    for metric_id, result in evaluation.metrics.items():
        months_with_actual = max(months_with_actual, len(result.evaluate_months))
        band = None
        if result.band is not None:
            band = BandResponse(
                mean=result.band.mean,
                std=result.band.std,
                low=result.band.low,
                high=result.band.high,
            )
        stores = [
            StoreMonitoringResponse(
                store_id=row.store_id,
                latest=(
                    StoreLatestResponse(
                        planned=row.latest.planned,
                        actual=row.latest.actual,
                        deviation=row.latest.deviation,
                        trend_deviation=row.latest.trend_deviation,
                        trend_months_used=row.latest.trend_months_used,
                        outside_band=row.latest.outside_band,
                        severity=row.latest.severity,
                    )
                    if row.latest is not None
                    else None
                ),
                merit=(
                    StoreMeritResponse(
                        value=row.merit.value,
                        share=row.merit.share,
                        planned_merit=row.merit.planned_merit,
                        gap_vs_plan=row.merit.gap_vs_plan,
                    )
                    if row.merit is not None
                    else None
                ),
                signal=row.signal.value,
            )
            for row in result.stores
        ]
        metrics_out[metric_id] = MetricMonitoringResponse(
            target=result.target,
            required_change=result.required_change,
            chain=ChainMonitoringResponse(
                planned_at_as_of=result.chain.planned_at_as_of,
                actual_at_as_of=result.chain.actual_at_as_of,
                gap_to_target=result.chain.gap_to_target,
                on_track=result.chain.on_track,
            ),
            band=band,
            stores=stores,
            rankings=MonitoringRankingsResponse(
                best_on_plan=result.rankings.best_on_plan,
                worst_on_plan=result.rankings.worst_on_plan,
                top_contributors=result.rankings.top_contributors,
                top_detractors=result.rankings.top_detractors,
            ),
            summary=MonitoringSummaryResponse(
                stores_evaluated=result.summary.stores_evaluated,
                stores_behind_plan=result.summary.stores_behind_plan,
                stores_ahead_of_plan=result.summary.stores_ahead_of_plan,
                stores_outside_band=result.summary.stores_outside_band,
                stores_insufficient_history=result.summary.stores_insufficient_history,
            ),
        )

    as_of_year, as_of_month = evaluation.as_of
    return MonitoringInsightsResponse(
        reference_year=request.reference_year,
        reference_month=request.reference_month,
        as_of_year=as_of_year,
        as_of_month=as_of_month,
        plan_context=MonitoringPlanContext(
            n_months=request.n_months,
            months_with_actual=months_with_actual,
        ),
        metrics=metrics_out,
    )
