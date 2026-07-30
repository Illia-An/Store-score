from fastapi import APIRouter, Depends, Query

from api.dependencies import prepared_data_dependency
from api.schemas.baseline import BaselineResponse, ReferencePeriodsResponse
from api.serializers import serialize_baseline, serialize_reference_periods
from models.types import PreparedData

router = APIRouter(prefix="/baseline", tags=["baseline"])


@router.get("/reference-periods", response_model=ReferencePeriodsResponse)
def reference_periods(
    prepared: PreparedData = Depends(prepared_data_dependency),
) -> ReferencePeriodsResponse:
    years, months_by_year = serialize_reference_periods(prepared)
    return ReferencePeriodsResponse(years=years, months_by_year=months_by_year)


@router.get("", response_model=BaselineResponse)
def baseline(
    year: int = Query(..., ge=2000),
    month: int = Query(..., ge=1, le=12),
    prepared: PreparedData = Depends(prepared_data_dependency),
) -> BaselineResponse:
    return serialize_baseline(prepared, year, month)
