from pydantic import BaseModel, Field


class StoreBaseline(BaseModel):
    store_id: int
    weight: float
    score: float


class BaselineSummary(BaseModel):
    stores_with_score: int
    stores_total: int


class BaselineResponse(BaseModel):
    reference_year: int
    reference_month: int
    chain_score: float
    weighting: str = "equal"
    stores: list[StoreBaseline]
    summary: BaselineSummary


class ReferencePeriodsResponse(BaseModel):
    years: list[int]
    months_by_year: dict[int, list[int]]
