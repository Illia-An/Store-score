from fastapi import APIRouter, Depends
from fastapi.responses import Response

from api.dependencies import prepared_data_dependency
from api.schemas.planning import PlanRequest, PlanResponse
from api.serializers import export_filename, serialize_plan_results
from models.types import PlanningParams, PreparedData
from services.data_service import get_reference_series
from services.export_service import build_excel_bytes, format_projection_columns
from services.planning_service import run_planner

router = APIRouter(prefix="/plans", tags=["plans"])


def _run_plan(body: PlanRequest, prepared: PreparedData) -> tuple[dict, tuple[int, int], float]:
    ref = (body.reference_year, body.reference_month)
    weights, pct = get_reference_series(prepared.df_weights, prepared.df_pct, ref)
    params = PlanningParams(
        target_score=body.target_score,
        n_months=body.n_months,
        max_monthly_improve=body.max_monthly_improve,
        priority_power=body.priority_power,
        trajectory=body.trajectory,
        power=body.power,
        growth_factor=body.growth_factor,
    )
    results = run_planner(
        weights,
        pct,
        params,
        ref=ref,
        df_weights=prepared.df_weights,
        df_pct=prepared.df_pct,
    )
    return results, ref, body.target_score


@router.post("", response_model=PlanResponse)
def create_plan(
    body: PlanRequest,
    prepared: PreparedData = Depends(prepared_data_dependency),
) -> PlanResponse:
    results, ref, target_score = _run_plan(body, prepared)
    weights, _ = get_reference_series(prepared.df_weights, prepared.df_pct, ref)
    return serialize_plan_results(results, ref, target_score, weights)


@router.post("/export")
def export_plan(
    body: PlanRequest,
    prepared: PreparedData = Depends(prepared_data_dependency),
) -> Response:
    results, ref, target_score = _run_plan(body, prepared)
    formatted = format_projection_columns(results["end_of_month_pct"], ref)
    excel_bytes = build_excel_bytes(formatted, results, target_score)

    return Response(
        content=excel_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{export_filename(ref)}"'},
    )
