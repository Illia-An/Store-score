from __future__ import annotations

import pandas as pd
from sqlalchemy import Engine, text
from sqlalchemy.engine import Connection

from db.config import get_settings
from db.connection import get_engine

KPI_MAP: dict[str, str] = {
    "%5": "5Percent",
    "avg_serve_time_minutes": "TTS",
    "svc_accuracy_dlvry": "CustIssueDelivery",
    "svc_accuracy_wo_dlvry": "CustIssueCounter",
}

ANALYTICAL_QUERY = """
SELECT
    StoreID_external AS StoreID,
    [year] AS [Year],
    [month] AS [Month],
    KPI,
    KPI_Score
FROM dbo.T_KPITrendAlerts
WHERE StoreID_external < :store_id_max
  AND KPI IN ('%5', 'avg_serve_time_minutes', 'svc_accuracy_dlvry', 'svc_accuracy_wo_dlvry')
"""


def _pivot_kpi_long_to_wide(df: pd.DataFrame) -> pd.DataFrame:
    wide = df.pivot_table(
        index=["StoreID", "Year", "Month"],
        columns="KPI",
        values="KPI_Score",
        aggfunc="first",
    ).reset_index()
    wide = wide.rename(columns=KPI_MAP)
    wide["YearMonth"] = pd.to_datetime(
        dict(year=wide["Year"], month=wide["Month"], day=1)
    )
    column_order = [
        "StoreID",
        "Year",
        "Month",
        "YearMonth",
        "5Percent",
        "TTS",
        "CustIssueDelivery",
        "CustIssueCounter",
    ]
    return wide.reindex(columns=column_order)


def load_store_month_kpis(
    *,
    engine: Engine | None = None,
    connection: Connection | None = None,
    store_id_max: int | None = None,
) -> pd.DataFrame:
    """
    Load store-month KPI facts from dbo.T_KPITrendAlerts and pivot to wide format.

    Returns columns:
    StoreID, Year, Month, YearMonth, 5Percent, TTS, CustIssueDelivery, CustIssueCounter
    """
    max_id = store_id_max if store_id_max is not None else get_settings().store_id_max
    params = {"store_id_max": max_id + 1}

    if connection is not None:
        raw = pd.read_sql(text(ANALYTICAL_QUERY), connection, params=params)
    else:
        active_engine = engine or get_engine()
        with active_engine.connect() as conn:
            raw = pd.read_sql(text(ANALYTICAL_QUERY), conn, params=params)

    if raw.empty:
        return raw

    return _pivot_kpi_long_to_wide(raw)
