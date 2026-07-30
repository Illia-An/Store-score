from typing import Literal

from pydantic import BaseModel, Field


class PlanRequest(BaseModel):
    reference_year: int = Field(ge=2000)
    reference_month: int = Field(ge=1, le=12)
    target_score: float = Field(75.0, ge=0, le=100)
    n_months: int = Field(6, ge=1, le=60)
    max_monthly_improve: float = Field(4.0, gt=0)
    priority_power: float = Field(1.0, gt=0)
    trajectory: Literal["uniform", "front_loaded", "accelerated"] = "uniform"
    power: float = Field(2.0, gt=0)
    growth_factor: float = Field(0.5, ge=0, le=1)


class PlanSummary(BaseModel):
    current_chain: float
    target_score: float
    required_weighted: float
    achievable_weighted: float
    final_weighted: float
    feasible: bool


class MonthScore(BaseModel):
    year: int
    month: int
    score: float


class StoreProjection(BaseModel):
    store_id: int
    months: list[MonthScore]


class PlanResponse(BaseModel):
    reference_year: int
    reference_month: int
    summary: PlanSummary
    projections: list[StoreProjection]
    chain_trajectory: list[MonthScore]
