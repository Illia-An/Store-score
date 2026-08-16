"""API schemas for plan-centric monitoring."""

from __future__ import annotations

from pydantic import BaseModel, Field, model_validator

from api.schemas.planning import MonthScore, StoreProjection
from models.metrics import METRICS


class MonitoringParamsModel(BaseModel):
    trend_window: int = Field(3, ge=1, le=24)
    band_k: float = Field(2.0, gt=0)
    band_history_months: int = Field(6, ge=1, le=60)
    rank_limit: int = Field(10, ge=1, le=100)


class MonitoringMetricPayload(BaseModel):
    """Cached metric slice from UI ``multiMetricResult``."""

    projections: list[StoreProjection] = Field(min_length=1)
    target: float
    required_change: float
    chain_trajectory: list[MonthScore] | None = None
    monthly_change: dict[str, dict[str, float]] | None = None


class MonitoringInsightsRequest(BaseModel):
    reference_year: int = Field(ge=2000)
    reference_month: int = Field(ge=1, le=12)
    n_months: int = Field(ge=1, le=60)
    as_of_year: int | None = Field(default=None, ge=2000)
    as_of_month: int | None = Field(default=None, ge=1, le=12)
    metrics: dict[str, MonitoringMetricPayload] = Field(min_length=1)
    params: MonitoringParamsModel | None = None

    @model_validator(mode="after")
    def _validate_metric_ids(self) -> MonitoringInsightsRequest:
        unknown = sorted(set(self.metrics) - set(METRICS))
        if unknown:
            raise ValueError(f"Unknown metric id(s) in monitoring payload: {unknown}")
        if (self.as_of_year is None) ^ (self.as_of_month is None):
            raise ValueError("as_of_year and as_of_month must both be set or both omitted")
        return self


class BandResponse(BaseModel):
    mean: float
    std: float
    low: float
    high: float


class StoreLatestResponse(BaseModel):
    planned: float
    actual: float
    deviation: float
    trend_deviation: float | None
    trend_months_used: int
    outside_band: bool
    severity: float


class StoreMeritResponse(BaseModel):
    value: float
    share: float | None
    planned_merit: float
    gap_vs_plan: float


class StoreMonitoringResponse(BaseModel):
    store_id: int
    latest: StoreLatestResponse | None
    merit: StoreMeritResponse | None
    signal: str


class ChainMonitoringResponse(BaseModel):
    planned_at_as_of: float | None
    actual_at_as_of: float | None
    gap_to_target: float | None
    on_track: bool | None


class MonitoringRankingsResponse(BaseModel):
    best_on_plan: list[int]
    worst_on_plan: list[int]
    top_contributors: list[int]
    top_detractors: list[int]


class MonitoringSummaryResponse(BaseModel):
    stores_evaluated: int
    stores_behind_plan: int
    stores_ahead_of_plan: int
    stores_outside_band: int
    stores_insufficient_history: int


class MetricMonitoringResponse(BaseModel):
    target: float
    required_change: float
    chain: ChainMonitoringResponse
    band: BandResponse | None
    stores: list[StoreMonitoringResponse]
    rankings: MonitoringRankingsResponse
    summary: MonitoringSummaryResponse


class MonitoringPlanContext(BaseModel):
    n_months: int
    months_with_actual: int


class MonitoringInsightsResponse(BaseModel):
    reference_year: int
    reference_month: int
    as_of_year: int
    as_of_month: int
    plan_context: MonitoringPlanContext
    metrics: dict[str, MetricMonitoringResponse]
