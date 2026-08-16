"""Monitoring API router — plan-centric insights."""

from fastapi import APIRouter, Depends

from api.dependencies import prepared_data_dependency
from api.schemas.monitoring import MonitoringInsightsRequest, MonitoringInsightsResponse
from api.serializers import serialize_monitoring_results
from domain.monitoring_types import MonitoringParams
from models.types import PreparedData
from services.monitoring_service import MetricPlanPayload, MonitoringRequestPayload, evaluate_plan_monitoring

router = APIRouter(prefix="/monitoring", tags=["monitoring"])


@router.post(
    "/insights",
    response_model=MonitoringInsightsResponse,
    summary="Evaluate plan execution vs actuals",
    description=(
        "Compare cached plan projections to PreparedData actuals. "
        "Requires projections from a prior planner run (UI ``multiMetricResult``)."
    ),
)
def monitoring_insights(
    body: MonitoringInsightsRequest,
    prepared: PreparedData = Depends(prepared_data_dependency),
) -> MonitoringInsightsResponse:
    params = None
    if body.params is not None:
        params = MonitoringParams(
            trend_window=body.params.trend_window,
            band_k=body.params.band_k,
            band_history_months=body.params.band_history_months,
            rank_limit=body.params.rank_limit,
        )

    payload = MonitoringRequestPayload(
        reference_year=body.reference_year,
        reference_month=body.reference_month,
        n_months=body.n_months,
        as_of_year=body.as_of_year,
        as_of_month=body.as_of_month,
        metrics={
            metric_id: MetricPlanPayload(
                projections=metric_payload.projections,
                target=metric_payload.target,
                required_change=metric_payload.required_change,
                chain_trajectory=metric_payload.chain_trajectory,
                monthly_change=metric_payload.monthly_change,
            )
            for metric_id, metric_payload in body.metrics.items()
        },
        params=params,
    )
    results = evaluate_plan_monitoring(prepared, payload)
    return serialize_monitoring_results(body, results)
