"""Baseline API schemas — single-metric (BC) and multi-metric summary."""

from pydantic import BaseModel, Field

from models.metrics import FIVE_PERCENT


class StoreBaseline(BaseModel):
    store_id: int
    weight: float
    score: float


class BaselineSummary(BaseModel):
    stores_with_score: int
    stores_total: int


class BaselineResponse(BaseModel):
    """Single-metric baseline (existing Angular / PR4 contract)."""

    reference_year: int
    reference_month: int
    metric_id: str = FIVE_PERCENT.id
    unit: str = FIVE_PERCENT.unit
    direction: str = FIVE_PERCENT.direction.value
    chain_score: float
    weighting: str = "equal"
    stores: list[StoreBaseline]
    summary: BaselineSummary


class MetricBaselineSummary(BaseModel):
    """Compact per-metric baseline for multi-metric responses."""

    value: float = Field(description="Chain-level score for the reference period.")
    unit: str
    direction: str
    weighting: str = "equal"
    stores_with_score: int | None = None
    stores_total: int | None = None


class MultiMetricBaselineResponse(BaseModel):
    """Baseline for all prepared metrics at a reference period.

    Example::

        {
            "reference_year": 2024,
            "reference_month": 1,
            "ref": [2024, 1],
            "metrics": {
                "five_percent": {"value": 70.0, "unit": "%", "direction": "higher_is_better"},
                "tts": {"value": 4.83, "unit": "min", "direction": "lower_is_better"}
            }
        }
    """

    reference_year: int
    reference_month: int
    ref: list[int]
    metrics: dict[str, MetricBaselineSummary]


class ReferencePeriodsResponse(BaseModel):
    years: list[int]
    months_by_year: dict[int, list[int]]
