"""Persist / load StorePlanner run snapshots (knobs + KPI totals + estimates).

Does not alter ``dbo.TargetsByMetrics`` (current-plan vitrine). Snapshot tables:

* ``dbo.TargetsByMetrics_PlanRuns``
* ``dbo.TargetsByMetrics_PlanRunMetrics``
* ``dbo.TargetsByMetrics_PlanRunEstimates``

``SavedAt`` has no DB default — INSERT must supply the timestamp.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Sequence, TypedDict

from sqlalchemy import text
from sqlalchemy.engine import Connection

from db.targets import TargetRow

_BATCH_SIZE = 500

_INSERT_RUN = """
SET NOCOUNT ON;
INSERT INTO dbo.TargetsByMetrics_PlanRuns (
    SavedAt,
    ReferenceYear,
    ReferenceMonth,
    NMonths,
    PriorityPower,
    Trajectory,
    TrajectoryPower,
    GrowthFactor,
    MaxMonthlyImprove
)
VALUES (
    :SavedAt,
    :ReferenceYear,
    :ReferenceMonth,
    :NMonths,
    :PriorityPower,
    :Trajectory,
    :TrajectoryPower,
    :GrowthFactor,
    :MaxMonthlyImprove
);
SELECT CAST(SCOPE_IDENTITY() AS int) AS PlanRunId;
"""

_INSERT_METRIC = """
INSERT INTO dbo.TargetsByMetrics_PlanRunMetrics (
    PlanRunId, MetricType, TargetValue, CurrentChain, RequiredChange, FinalChain, Feasible
)
VALUES (
    :PlanRunId, :MetricType, :TargetValue, :CurrentChain, :RequiredChange, :FinalChain, :Feasible
)
"""

_INSERT_ESTIMATE = """
INSERT INTO dbo.TargetsByMetrics_PlanRunEstimates (
    PlanRunId, MetricType, StoreID, Year, Month, StoreWeight, EstimateValue
)
VALUES (
    :PlanRunId, :MetricType, :StoreID, :Year, :Month, :StoreWeight, :EstimateValue
)
"""

_SELECT_LATEST_RUN = """
SELECT TOP 1
    PlanRunId,
    SavedAt,
    ReferenceYear,
    ReferenceMonth,
    NMonths,
    PriorityPower,
    Trajectory,
    TrajectoryPower,
    GrowthFactor,
    MaxMonthlyImprove
FROM dbo.TargetsByMetrics_PlanRuns
ORDER BY PlanRunId DESC
"""

_SELECT_METRICS = """
SELECT MetricType, TargetValue, CurrentChain, RequiredChange, FinalChain, Feasible
FROM dbo.TargetsByMetrics_PlanRunMetrics
WHERE PlanRunId = :PlanRunId
"""

_SELECT_ESTIMATES = """
SELECT MetricType, StoreID, Year, Month, StoreWeight, EstimateValue
FROM dbo.TargetsByMetrics_PlanRunEstimates
WHERE PlanRunId = :PlanRunId
ORDER BY StoreID, MetricType, Year, Month
"""


class PlanRunHeader(TypedDict):
    SavedAt: datetime
    ReferenceYear: int
    ReferenceMonth: int
    NMonths: int
    PriorityPower: float
    Trajectory: str
    TrajectoryPower: float
    GrowthFactor: float
    MaxMonthlyImprove: float | None


class PlanRunMetricRow(TypedDict):
    MetricType: str
    TargetValue: float
    CurrentChain: float
    RequiredChange: float
    FinalChain: float
    Feasible: bool


@dataclass(frozen=True)
class PlanRunSnapshot:
    plan_run_id: int
    saved_at: datetime
    reference_year: int
    reference_month: int
    n_months: int
    priority_power: float
    trajectory: str
    power: float
    growth_factor: float
    max_monthly_improve: float | None
    metrics: tuple[PlanRunMetricRow, ...]
    estimates: tuple[TargetRow, ...]


def utc_saved_at() -> datetime:
    """Second-precision UTC timestamp for ``SavedAt datetime2`` (no DB default)."""
    return datetime.now(timezone.utc).replace(microsecond=0, tzinfo=None)


def insert_plan_run_snapshot(
    conn: Connection,
    header: PlanRunHeader,
    metrics: Sequence[PlanRunMetricRow],
    estimates: Sequence[TargetRow],
) -> int:
    """INSERT header + KPI rows + estimates. Returns new ``PlanRunId``."""
    if not metrics:
        raise ValueError("plan snapshot requires at least one metric row")
    if not estimates:
        raise ValueError("plan snapshot requires at least one estimate row")

    plan_run_id = conn.execute(text(_INSERT_RUN), header).scalar()
    if plan_run_id is None:
        raise RuntimeError("SCOPE_IDENTITY() did not return PlanRunId")
    run_id = int(plan_run_id)

    conn.execute(
        text(_INSERT_METRIC),
        [{**row, "PlanRunId": run_id} for row in metrics],
    )
    for start in range(0, len(estimates), _BATCH_SIZE):
        batch = [
            {**row, "PlanRunId": run_id}
            for row in estimates[start : start + _BATCH_SIZE]
        ]
        conn.execute(text(_INSERT_ESTIMATE), batch)
    return run_id


def fetch_latest_plan_run(conn: Connection) -> PlanRunSnapshot | None:
    """Load the newest snapshot by ``PlanRunId``, or ``None`` if none saved."""
    row = conn.execute(text(_SELECT_LATEST_RUN)).mappings().first()
    if row is None:
        return None
    run_id = int(row["PlanRunId"])
    metrics = tuple(
        PlanRunMetricRow(
            MetricType=str(m["MetricType"]),
            TargetValue=float(m["TargetValue"]),
            CurrentChain=float(m["CurrentChain"]),
            RequiredChange=float(m["RequiredChange"]),
            FinalChain=float(m["FinalChain"]),
            Feasible=bool(m["Feasible"]),
        )
        for m in conn.execute(text(_SELECT_METRICS), {"PlanRunId": run_id}).mappings()
    )
    estimates = tuple(
        TargetRow(
            MetricType=str(e["MetricType"]),
            StoreID=int(e["StoreID"]),
            Year=int(e["Year"]),
            Month=int(e["Month"]),
            StoreWeight=None if e["StoreWeight"] is None else float(e["StoreWeight"]),
            EstimateValue=(
                None if e["EstimateValue"] is None else float(e["EstimateValue"])
            ),
        )
        for e in conn.execute(text(_SELECT_ESTIMATES), {"PlanRunId": run_id}).mappings()
    )
    max_monthly = row["MaxMonthlyImprove"]
    return PlanRunSnapshot(
        plan_run_id=run_id,
        saved_at=row["SavedAt"],
        reference_year=int(row["ReferenceYear"]),
        reference_month=int(row["ReferenceMonth"]),
        n_months=int(row["NMonths"]),
        priority_power=float(row["PriorityPower"]),
        trajectory=str(row["Trajectory"]).strip(),
        power=float(row["TrajectoryPower"]),
        growth_factor=float(row["GrowthFactor"]),
        max_monthly_improve=None if max_monthly is None else float(max_monthly),
        metrics=metrics,
        estimates=estimates,
    )
