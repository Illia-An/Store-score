"""Planning endpoints — multi-metric orchestration with legacy request BC."""

from fastapi import APIRouter, Depends
from fastapi.responses import Response

from api.dependencies import prepared_data_dependency
from api.schemas.planning import (
    PlanRequest,
    PlanResponse,
    PlanSaveCachedRequest,
    PlanSaveResponse,
)
from api.serializers import export_filename, serialize_multi_metric_plan_result
from models.types import MultiMetricPlanResult, PreparedData, SharedPlanningParams
from services.export_service import (
    build_excel_bytes,
    build_multi_metric_excel_bytes,
    export_multi_filename,
    format_projection_columns,
)
from services.multi_metric_planning_service import run_multi_metric_planner
from services.targets_save_service import (
    CachedMetricProjections,
    save_cached_plan_targets,
)
router = APIRouter(prefix="/plans", tags=["plans"])


def _run_multi_plan(
    body: PlanRequest, prepared: PreparedData
) -> MultiMetricPlanResult:
    """Validate request → run :func:`run_multi_metric_planner`."""
    ref = (body.reference_year, body.reference_month)
    shared = SharedPlanningParams(**body.resolved_shared_params())
    return run_multi_metric_planner(
        prepared_data=prepared,
        ref=ref,
        horizon=body.resolved_horizon(),
        targets=body.resolved_targets(),
        params=shared,
    )


@router.post(
    "",
    response_model=PlanResponse,
    summary="Create store improvement plan(s)",
    description=(
        "Plan one or more KPIs independently via MultiMetricPlanningService.\n\n"
        "Preferred body uses ``targets`` (metric_id → target). "
        "Legacy ``metric_id`` + ``target_score`` is still accepted and converted "
        "to a single-entry ``targets`` map."
    ),
)
def create_plan(
    body: PlanRequest,
    prepared: PreparedData = Depends(prepared_data_dependency),
) -> PlanResponse:
    multi = _run_multi_plan(body, prepared)
    return serialize_multi_metric_plan_result(multi, prepared)


@router.post(
    "/export",
    summary="Export plan to Excel",
    description=(
        "Runs the same multi-metric planner as POST /plans.\n\n"
        "* Single metric — legacy workbook (``Store_Performance`` + ``Results_Summary``).\n"
        "* Multiple metrics — ``Summary`` sheet plus one sheet per KPI with "
        "direction-aware labels and store trajectories."
    ),
)
def export_plan(
    body: PlanRequest,
    prepared: PreparedData = Depends(prepared_data_dependency),
) -> Response:
    multi = _run_multi_plan(body, prepared)

    if len(multi.metrics) == 1:
        metric_id = next(iter(multi.metrics))
        metric_result = multi.metrics[metric_id]
        formatted = format_projection_columns(metric_result.store_end_of_period, multi.ref)
        results_dict = {
            "current_chain": metric_result.current_chain,
            "required_weighted": metric_result.required_change,
            "achievable_weighted": metric_result.achievable_change,
            "feasible": metric_result.feasible,
            "final_weighted": metric_result.final_chain,
        }
        excel_bytes = build_excel_bytes(formatted, results_dict, metric_result.target)
        filename = export_filename(multi.ref, metric_id)
    else:
        excel_bytes = build_multi_metric_excel_bytes(multi)
        filename = export_multi_filename(multi.ref)

    return Response(
        content=excel_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"'
        },
    )


@router.post(
    "/save",
    response_model=PlanSaveResponse,
    summary="Save cached plan estimates to TargetsByMetrics",
    description=(
        "UPSERTs store×metric×year×month rows from an already-computed plan cache "
        "(UI ``multiMetricResult``) into ``storeDetail.dbo.TargetsByMetrics``. "
        "Does not re-run the planner — every metric present in ``metrics`` is saved."
    ),
)
def save_plan(
    body: PlanSaveCachedRequest,
    prepared: PreparedData = Depends(prepared_data_dependency),
) -> PlanSaveResponse:
    cached = {
        metric_id: CachedMetricProjections(projections=payload.projections)
        for metric_id, payload in body.metrics.items()
    }
    result = save_cached_plan_targets(
        metrics=cached,
        prepared=prepared,
        ref=(body.reference_year, body.reference_month),
    )
    return PlanSaveResponse(
        rows_written=result.rows_written,
        metric_types=list(result.metric_types),
        store_count=result.store_count,
        reference_year=body.reference_year,
        reference_month=body.reference_month,
        n_months=body.n_months,
    )
