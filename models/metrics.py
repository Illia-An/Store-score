"""Metric configuration registry.

This module is the single source of truth for KPI metadata used by planning.
Registered metrics today:

* ``five_percent`` — HIGHER_IS_BETTER; default product path
* ``tts`` — LOWER_IS_BETTER; Time To Serve (minutes)

Add new metrics by defining a :class:`MetricSpec` and inserting it into
:data:`METRICS` (and, for SQL prepare, :data:`SQL_PREPARE_METRICS`).

:class:`~domain.planner.StorePlanner` is direction-aware; the planning service
selects matrices via ``PlanningParams.metric_id``.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum


class MetricDirection(Enum):
    """Whether an increase or a decrease in the metric value is an improvement."""

    HIGHER_IS_BETTER = "higher_is_better"
    LOWER_IS_BETTER = "lower_is_better"


class MetricAggregation(Enum):
    """How individual store values combine into a chain-level score.

    WEIGHTED
        Store contributions use volume (or other) weights that need not be equal.
        Used by the Excel data path (response counts).

    MEAN
        Equal weight across stores with valid values for the period.
        Used by the SQL / API data path today.
    """

    WEIGHTED = "weighted"
    MEAN = "mean"


@dataclass(frozen=True)
class MetricSpec:
    """Immutable description of one plannable KPI.

    Attributes:
        id:
            Stable machine key used in registries and (later) API params.
            Prefer snake_case, e.g. ``\"five_percent\"``.
        display_name:
            Short human-facing label for messages and UI (e.g. ``\"5%\"``).
        unit:
            Display unit suffix (e.g. ``\"%\"``, ``\"min\"``).
        direction:
            Whether higher or lower values are better. Drives gap / feasibility
            semantics once the planner becomes metric-aware.
        aggregation:
            How store values roll up to the chain score for this metric's
            primary product path.
        default_monthly_cap:
            Default maximum absolute change allowed per store per month
            (maps to planner ``max_monthly_improve`` for five_percent).
        floor:
            Inclusive lower bound for store values (and typical plan targets).
        ceiling:
            Inclusive upper bound for store values, or ``None`` if unbounded.
        column:
            Column name in the wide KPI dataframe produced by ``db.load``
            (and expected by prepare / readiness).
        default_target:
            Default chain-level planning target for this metric.
    """

    id: str
    display_name: str
    unit: str
    direction: MetricDirection
    aggregation: MetricAggregation
    default_monthly_cap: float
    floor: float
    ceiling: float | None
    column: str
    default_target: float

    def weighting_label(self) -> str:
        """API / UI label for how store weights were derived."""
        if self.aggregation is MetricAggregation.MEAN:
            return "equal"
        return "weighted"


# ---------------------------------------------------------------------------
# Registered metrics
# ---------------------------------------------------------------------------

FIVE_PERCENT = MetricSpec(
    id="five_percent",
    display_name="5%",
    unit="%",
    direction=MetricDirection.HIGHER_IS_BETTER,
    # SQL / API path uses equal store weights (mean). Excel path still uses
    # response-volume weights; that path does not read this field yet.
    aggregation=MetricAggregation.MEAN,
    default_monthly_cap=4.0,
    floor=0.0,
    ceiling=100.0,
    column="5Percent",
    default_target=75.0,
)

# TTS is a fully supported planning metric (LOWER_IS_BETTER). Defaults below
# are product proposals — override via PlanningParams / API request body.
TTS = MetricSpec(
    id="tts",
    display_name="TTS",
    unit="min",
    direction=MetricDirection.LOWER_IS_BETTER,
    aggregation=MetricAggregation.MEAN,
    default_monthly_cap=0.35,
    floor=2.0,
    ceiling=15.0,
    column="TTS",
    default_target=4.5,
)

DEFAULT_METRIC_ID = FIVE_PERCENT.id

METRICS: dict[str, MetricSpec] = {
    FIVE_PERCENT.id: FIVE_PERCENT,
    TTS.id: TTS,
}

# Specs prepared from the SQL wide KPI frame (equal-weight matrices).
SQL_PREPARE_METRICS: tuple[MetricSpec, ...] = (FIVE_PERCENT, TTS)


def get_metric(metric_id: str) -> MetricSpec:
    """Return the :class:`MetricSpec` for ``metric_id``.

    Raises:
        KeyError: If the id is not present in :data:`METRICS`.
    """
    try:
        return METRICS[metric_id]
    except KeyError as exc:
        known = ", ".join(sorted(METRICS)) or "(none)"
        raise KeyError(f"Unknown metric id {metric_id!r}. Registered: {known}") from exc


def register_metric(spec: MetricSpec, *, replace: bool = False) -> None:
    """Register a metric in :data:`METRICS`.

    Intended for tests or future startup wiring. Production code should prefer
    declaring specs next to :data:`FIVE_PERCENT` and listing them in ``METRICS``.

    Raises:
        ValueError: If ``spec.id`` is already registered and ``replace`` is false.
    """
    if spec.id in METRICS and not replace:
        raise ValueError(f"Metric {spec.id!r} is already registered")
    METRICS[spec.id] = spec
