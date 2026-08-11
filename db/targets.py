"""Persist planned store-month estimates to ``dbo.TargetsByMetrics``."""

from __future__ import annotations

from typing import Sequence, TypedDict

from sqlalchemy import Engine, text
from sqlalchemy.engine import Connection

from db.connection import get_targets_engine

_BATCH_SIZE = 500


class TargetRow(TypedDict):
    MetricType: str
    StoreID: int
    Year: int
    Month: int
    StoreWeight: float | None
    EstimateValue: float | None


_CREATE_STAGE = """
IF OBJECT_ID('tempdb..#TargetsStage') IS NOT NULL DROP TABLE #TargetsStage;
CREATE TABLE #TargetsStage (
    MetricType nvarchar(50) COLLATE SQL_Latin1_General_CP1255_CI_AS NOT NULL,
    StoreID int NOT NULL,
    Year int NOT NULL,
    Month int NOT NULL,
    StoreWeight float NULL,
    EstimateValue float NULL
);
"""

_INSERT_STAGE = """
INSERT INTO #TargetsStage
    (MetricType, StoreID, Year, Month, StoreWeight, EstimateValue)
VALUES
    (:MetricType, :StoreID, :Year, :Month, :StoreWeight, :EstimateValue)
"""

_MERGE_TARGETS = """
MERGE dbo.TargetsByMetrics AS t
USING #TargetsStage AS s
    ON t.MetricType = s.MetricType
   AND t.StoreID = s.StoreID
   AND t.Year = s.Year
   AND t.Month = s.Month
WHEN MATCHED THEN
    UPDATE SET
        StoreWeight = s.StoreWeight,
        EstimateValue = s.EstimateValue
WHEN NOT MATCHED THEN
    INSERT (MetricType, StoreID, Year, Month, StoreWeight, EstimateValue)
    VALUES (s.MetricType, s.StoreID, s.Year, s.Month, s.StoreWeight, s.EstimateValue);
"""


def upsert_target_rows(
    rows: Sequence[TargetRow],
    *,
    engine: Engine | None = None,
    connection: Connection | None = None,
) -> int:
    """UPSERT plan rows into ``dbo.TargetsByMetrics``. Returns number of rows staged."""
    if not rows:
        return 0

    if connection is not None:
        return _upsert_on_connection(connection, rows)

    active = engine or get_targets_engine()
    with active.begin() as conn:
        return _upsert_on_connection(conn, rows)


def _upsert_on_connection(conn: Connection, rows: Sequence[TargetRow]) -> int:
    conn.execute(text(_CREATE_STAGE))
    for start in range(0, len(rows), _BATCH_SIZE):
        batch = list(rows[start : start + _BATCH_SIZE])
        conn.execute(text(_INSERT_STAGE), batch)
    conn.execute(text(_MERGE_TARGETS))
    return len(rows)
