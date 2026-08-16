"""Dataclasses for plan-centric monitoring results."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum

Period = tuple[int, int]


class MonitoringSignal(str, Enum):
    """Store-level monitoring classification relative to the plan."""

    ON_PLAN = "on_plan"
    AHEAD_OF_PLAN = "ahead_of_plan"
    BEHIND_PLAN = "behind_plan"
    OUTSIDE_BAND = "outside_band"
    INSUFFICIENT_HISTORY = "insufficient_history"


@dataclass(frozen=True)
class MonitoringParams:
    """Tunable monitoring knobs (API ``params`` block)."""

    trend_window: int = 3
    band_k: float = 2.0
    band_history_months: int = 6
    rank_limit: int = 10


@dataclass(frozen=True)
class BandStats:
    mean: float
    std: float
    low: float
    high: float


@dataclass(frozen=True)
class StoreLatestSnapshot:
    planned: float
    actual: float
    deviation: float
    trend_deviation: float | None
    trend_months_used: int
    outside_band: bool
    severity: float


@dataclass(frozen=True)
class StoreMeritSnapshot:
    value: float
    share: float | None
    planned_merit: float
    gap_vs_plan: float


@dataclass(frozen=True)
class StoreMonitoringRow:
    store_id: int
    latest: StoreLatestSnapshot | None
    merit: StoreMeritSnapshot | None
    signal: MonitoringSignal


@dataclass(frozen=True)
class ChainMonitoringSnapshot:
    planned_at_as_of: float | None
    actual_at_as_of: float | None
    gap_to_target: float | None
    on_track: bool | None


@dataclass(frozen=True)
class MonitoringRankings:
    best_on_plan: list[int] = field(default_factory=list)
    worst_on_plan: list[int] = field(default_factory=list)
    top_contributors: list[int] = field(default_factory=list)
    top_detractors: list[int] = field(default_factory=list)


@dataclass(frozen=True)
class MonitoringSummary:
    stores_evaluated: int
    stores_behind_plan: int
    stores_ahead_of_plan: int
    stores_outside_band: int
    stores_insufficient_history: int


@dataclass(frozen=True)
class MetricMonitoringResult:
    target: float
    required_change: float
    chain: ChainMonitoringSnapshot
    band: BandStats | None
    stores: list[StoreMonitoringRow]
    rankings: MonitoringRankings
    summary: MonitoringSummary
    evaluate_months: list[Period]
