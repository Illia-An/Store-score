"""Baseline endpoints — single-metric (BC) and multi-metric summary."""

from typing import Union

from fastapi import APIRouter, Depends, Query

from api.dependencies import prepared_data_dependency
from api.schemas.baseline import (
    BaselineResponse,
    MultiMetricBaselineResponse,
    ReferencePeriodsResponse,
)
from api.schemas.planning import MetricId
from api.serializers import (
    serialize_baseline,
    serialize_multi_metric_baseline,
    serialize_reference_periods,
)
from models.metrics import FIVE_PERCENT
from models.types import PreparedData

router = APIRouter(prefix="/baseline", tags=["baseline"])


@router.get("/reference-periods", response_model=ReferencePeriodsResponse)
def reference_periods(
    prepared: PreparedData = Depends(prepared_data_dependency),
) -> ReferencePeriodsResponse:
    years, months_by_year = serialize_reference_periods(prepared)
    return ReferencePeriodsResponse(years=years, months_by_year=months_by_year)


@router.get(
    "",
    response_model=Union[BaselineResponse, MultiMetricBaselineResponse],
    summary="Baseline chain scores",
    description=(
        "Return baseline for a reference period.\n\n"
        "* Default / ``metric_id=<id>`` — single-metric response "
        "(existing Angular contract).\n"
        "* ``all_metrics=true`` — compact multi-metric summary for every "
        "prepared KPI."
    ),
)
def baseline(
    year: int = Query(..., ge=2000),
    month: int = Query(..., ge=1, le=12),
    metric_id: MetricId = Query(
        FIVE_PERCENT.id,  # type: ignore[arg-type]
        description="Single-metric selection (ignored when all_metrics=true).",
    ),
    all_metrics: bool = Query(
        False,
        description="When true, return baseline for all prepared metrics.",
    ),
    prepared: PreparedData = Depends(prepared_data_dependency),
) -> BaselineResponse | MultiMetricBaselineResponse:
    if all_metrics:
        return serialize_multi_metric_baseline(prepared, year, month)
    return serialize_baseline(prepared, year, month, metric_id=metric_id)
