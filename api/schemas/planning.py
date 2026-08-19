"""API schemas for planning requests and multi-metric responses.

Request contract (PR #6)
------------------------
Preferred body uses ``targets`` (metric_id → chain target) plus optional
``horizon`` / ``params``. Legacy single-metric fields (``metric_id``,
``target_score``, ``n_months``, top-level planner knobs) remain accepted and
are converted to ``targets`` / shared params internally.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

from models.metrics import FIVE_PERCENT, METRICS, get_metric

MetricId = Literal["five_percent", "tts"]
TrajectoryMode = Literal["uniform", "front_loaded", "accelerated"]


class SharedParamsModel(BaseModel):
    """Shared planner knobs applied to every metric in a multi-metric run."""

    priority_power: float = Field(1.0, gt=0)
    trajectory: TrajectoryMode = "uniform"
    power: float = Field(2.0, gt=0)
    growth_factor: float = Field(0.5, ge=0, le=1)
    max_monthly_improve: float | None = Field(
        default=None,
        gt=0,
        description=(
            "Optional override applied to all metrics. "
            "When omitted, each metric uses MetricSpec.default_monthly_cap."
        ),
    )


class PlanRequest(BaseModel):
    """Plan one or more metrics for a reference period.

    Multi-metric example::

        {
            "reference_year": 2024,
            "reference_month": 1,
            "horizon": 6,
            "targets": {"five_percent": 75.0, "tts": 4.5},
            "params": {"trajectory": "uniform", "priority_power": 1.5}
        }

    Legacy single-metric example (still supported)::

        {
            "reference_year": 2024,
            "reference_month": 1,
            "metric_id": "five_percent",
            "target_score": 75.0,
            "n_months": 6,
            "max_monthly_improve": 4.0
        }
    """

    reference_year: int = Field(ge=2000)
    reference_month: int = Field(ge=1, le=12)

    # Preferred multi-metric contract
    targets: dict[str, float] | None = Field(
        default=None,
        description="Per-metric chain targets, e.g. {\"five_percent\": 75.0, \"tts\": 4.5}.",
    )
    horizon: int | None = Field(
        default=None,
        ge=1,
        le=60,
        description="Planning horizon in months (preferred). Falls back to n_months.",
    )
    params: SharedParamsModel | None = Field(
        default=None,
        description="Shared planner parameters for all metrics in targets.",
    )

    # Legacy single-metric fields (converted to targets when targets omitted)
    metric_id: MetricId | None = Field(
        default=None,
        description="Legacy: single metric id. Converted to targets={metric_id: target_score}.",
    )
    target_score: float | None = Field(
        default=None,
        description="Legacy: single chain target for metric_id.",
    )
    n_months: int | None = Field(
        default=None,
        ge=1,
        le=60,
        description="Legacy alias for horizon.",
    )
    max_monthly_improve: float | None = Field(default=None, gt=0)
    priority_power: float | None = Field(default=None, gt=0)
    trajectory: TrajectoryMode | None = None
    power: float | None = Field(default=None, gt=0)
    growth_factor: float | None = Field(default=None, ge=0, le=1)

    @staticmethod
    def _validate_known_target(metric_id: str, target: float) -> None:
        """Floor/ceiling checks for registered metrics only.

        Unknown ids are left for MultiMetricPlanningService → UNKNOWN_METRIC.
        """
        if metric_id not in METRICS:
            return
        spec = get_metric(metric_id)
        if target < spec.floor:
            raise ValueError(
                f"target for {metric_id!r} must be >= {spec.floor}"
            )
        if spec.ceiling is not None and target > spec.ceiling:
            raise ValueError(
                f"target for {metric_id!r} must be <= {spec.ceiling}"
            )

    @model_validator(mode="after")
    def _resolve_targets_and_params(self) -> PlanRequest:
        if self.targets is not None:
            # Empty / unknown targets → AppError from the orchestrator
            for metric_id, target in self.targets.items():
                self._validate_known_target(metric_id, target)
        else:
            # Legacy / default: one metric
            metric_id = self.metric_id or FIVE_PERCENT.id
            target = (
                self.target_score
                if self.target_score is not None
                else (
                    get_metric(metric_id).default_target
                    if metric_id in METRICS
                    else FIVE_PERCENT.default_target
                )
            )
            self._validate_known_target(metric_id, target)
            object.__setattr__(self, "targets", {metric_id: target})
            if self.metric_id is None:
                object.__setattr__(self, "metric_id", metric_id)  # type: ignore[arg-type]
            if self.target_score is None:
                object.__setattr__(self, "target_score", target)

        return self

    def resolved_horizon(self) -> int:
        if self.horizon is not None:
            return self.horizon
        if self.n_months is not None:
            return self.n_months
        return 6

    def resolved_targets(self) -> dict[str, float]:
        assert self.targets is not None
        return self.targets

    def resolved_shared_params(self) -> dict[str, Any]:
        """Build kwargs for :class:`~models.types.SharedPlanningParams`."""
        nested = self.params
        priority_power = (
            nested.priority_power
            if nested is not None
            else (self.priority_power if self.priority_power is not None else 1.0)
        )
        trajectory = (
            nested.trajectory
            if nested is not None
            else (self.trajectory if self.trajectory is not None else "uniform")
        )
        power = (
            nested.power
            if nested is not None
            else (self.power if self.power is not None else 2.0)
        )
        growth_factor = (
            nested.growth_factor
            if nested is not None
            else (self.growth_factor if self.growth_factor is not None else 0.5)
        )
        if nested is not None and nested.max_monthly_improve is not None:
            max_monthly = nested.max_monthly_improve
        elif self.max_monthly_improve is not None:
            max_monthly = self.max_monthly_improve
        else:
            max_monthly = None

        return {
            "priority_power": priority_power,
            "trajectory": trajectory,
            "power": power,
            "growth_factor": growth_factor,
            "max_monthly_improve": max_monthly,
        }


class PlanSummary(BaseModel):
    """Legacy summary block (single-metric BC for Angular)."""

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


class MetricPlanResponse(BaseModel):
    """One metric's plan inside a multi-metric response."""

    metric_id: str
    direction: str
    unit: str
    current_chain: float
    target: float
    required_change: float
    achievable_change: float
    final_chain: float
    feasible: bool
    store_end_of_period: dict[str, dict[str, float]] = Field(
        description="store_id → month_index → projected value"
    )
    monthly_change: dict[str, dict[str, float]] = Field(
        description="store_id → month_index (1..N) → improvement magnitude"
    )
    projections: list[StoreProjection] = Field(
        default_factory=list,
        description="Calendar-labeled store projections (same data as store_end_of_period).",
    )
    chain_trajectory: list[MonthScore] = Field(
        default_factory=list,
        description="Weighted chain score per calendar month.",
    )


class PlanResponse(BaseModel):
    """Multi-metric plan response with optional legacy single-metric fields.

    Primary contract: ``metrics`` keyed by metric_id.

    When exactly one metric was planned, top-level ``metric_id`` / ``summary`` /
    ``projections`` / ``chain_trajectory`` are also populated so existing
    five_percent clients (Angular) keep working unchanged.
    """

    reference_year: int
    reference_month: int
    n_months: int
    metrics: dict[str, MetricPlanResponse]

    # Legacy BC (populated for single-metric plans)
    metric_id: MetricId | None = None
    unit: str | None = None
    direction: str | None = None
    summary: PlanSummary | None = None
    projections: list[StoreProjection] | None = None
    chain_trajectory: list[MonthScore] | None = None


class PlanSaveResponse(BaseModel):
    """Result of UPSERT into TargetsByMetrics plus the new PlanRun snapshot id."""

    rows_written: int
    metric_types: list[str]
    store_count: int
    reference_year: int
    reference_month: int
    n_months: int
    plan_run_id: int | None = None


class PlanSaveMetricPayload(BaseModel):
    """Cached metric slice needed to persist estimates (no re-plan)."""

    projections: list[StoreProjection] = Field(
        min_length=1,
        description="Calendar-labeled store projections from the last plan run(s).",
    )
    target: float
    current_chain: float
    required_change: float
    final_chain: float
    feasible: bool


class PlanSaveCachedRequest(BaseModel):
    """Persist already-computed multi-metric plan cache (UI ``multiMetricResult``).

    Does **not** re-run the planner. Saves every metric present in ``metrics``.
    Writes the current-plan vitrine and a PlanRun snapshot (knobs + KPI totals).
    """

    reference_year: int = Field(ge=2000)
    reference_month: int = Field(ge=1, le=12)
    n_months: int = Field(ge=1, le=60)
    params: SharedParamsModel
    metrics: dict[str, PlanSaveMetricPayload] = Field(
        min_length=1,
        description="metric_id → projections and chain totals from the client plan cache.",
    )

    @model_validator(mode="after")
    def _validate_metric_ids(self) -> PlanSaveCachedRequest:
        unknown = sorted(set(self.metrics) - set(METRICS))
        if unknown:
            raise ValueError(f"Unknown metric id(s) in save payload: {unknown}")
        return self


class PlanLatestSnapshot(BaseModel):
    """Last saved planner run reconstructed into the UI plan cache shape."""

    plan_run_id: int
    saved_at: datetime
    reference_year: int
    reference_month: int
    n_months: int
    params: SharedParamsModel
    metrics: dict[str, MetricPlanResponse]


class PlanLatestResponse(BaseModel):
    """Empty ``plan`` means nothing has been saved yet."""

    plan: PlanLatestSnapshot | None = None
