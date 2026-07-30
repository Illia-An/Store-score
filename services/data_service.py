from __future__ import annotations

from typing import BinaryIO

import pandas as pd
from sqlalchemy.engine import Engine
from sqlalchemy.engine import Connection

from adapters.excel_adapter import read_store_excel
from db.load import load_store_month_kpis
from models.errors import AppError, InsufficientDataError
from models.types import PreparedData, Reference
from services.data_readiness import validate_loaded_kpis


def load_and_prepare(source: BinaryIO | str) -> PreparedData:
    """Load Excel data and compute volume-weighted store scores."""
    df = read_store_excel(source)

    df_top_answers = df["TopAnswers"].copy()
    df_top_answers.loc["chain", :] = df_top_answers.sum()

    df_n_answers = df["CustSutisfDailyQuant"].copy()
    df_n_answers.loc["chain", :] = df_n_answers.sum()

    df_weights = df_n_answers / df_n_answers.loc["chain", :]
    df_pct = 100 * df_top_answers / df_n_answers

    return PreparedData(df=df, df_weights=df_weights, df_pct=df_pct)


def _kpi_wide_to_prepared(wide: pd.DataFrame) -> PreparedData:
    """Convert SQL wide KPI frame to planner-ready weights and score matrices."""
    df_pct = wide.pivot(index="StoreID", columns=["Year", "Month"], values="5Percent")
    df_pct.columns.names = ["TheYear", "TheMonth"]

    df_weights = pd.DataFrame(index=df_pct.index, columns=df_pct.columns, dtype=float)
    chain_pct: dict[tuple[int, int], float] = {}
    chain_weights: dict[tuple[int, int], float] = {}

    for col in df_pct.columns:
        valid = df_pct[col].notna()
        store_count = int(valid.sum())
        if store_count == 0:
            chain_pct[col] = float("nan")
            chain_weights[col] = float("nan")
            continue

        df_weights.loc[valid, col] = 1.0 / store_count
        chain_pct[col] = float(df_pct.loc[valid, col].mean())
        chain_weights[col] = 1.0

    df_pct.loc["chain"] = pd.Series(chain_pct)
    df_weights.loc["chain"] = pd.Series(chain_weights)

    return PreparedData(df=wide, df_weights=df_weights, df_pct=df_pct)


def load_and_prepare_from_db(
    *,
    engine: Engine | None = None,
    connection: Connection | None = None,
    store_id_max: int | None = None,
) -> PreparedData:
    """Load KPI data from SQL Server and prepare equal-weight score matrices."""
    try:
        wide = load_store_month_kpis(
            engine=engine,
            connection=connection,
            store_id_max=store_id_max,
        )
    except Exception as exc:
        raise InsufficientDataError(
            AppError(
                error="DB_CONNECTION_FAILED",
                message="Расчёт невозможен: не удалось подключиться к базе данных.",
                details={"reason": str(exc)},
            )
        ) from exc

    validate_loaded_kpis(wide).raise_if_not_ready()
    return _kpi_wide_to_prepared(wide)


def get_available_years(df_weights: pd.DataFrame) -> list[int]:
    return sorted(set(df_weights.columns.get_level_values("TheYear")))


def get_available_months(df_weights: pd.DataFrame, year: int) -> list[int]:
    return sorted(set(df_weights[year].columns.get_level_values("TheMonth")))


def build_reference_display(
    df_weights: pd.DataFrame, df_pct: pd.DataFrame, ref: Reference
) -> pd.DataFrame:
    df_weights_ref = df_weights.loc[:, ref].iloc[:-1]
    df_pct_ref = df_pct.loc[:, ref].iloc[:-1]
    return pd.concat([df_weights_ref, df_pct_ref], axis=1, keys=["weights", "top_scores_pct"])


def get_chain_score(df_pct: pd.DataFrame, ref: Reference) -> float:
    return float(df_pct.loc["chain", ref])


def get_reference_series(
    df_weights: pd.DataFrame, df_pct: pd.DataFrame, ref: Reference
) -> tuple[pd.Series, pd.Series]:
    weights = df_weights.loc[:, ref].iloc[:-1]
    pct = df_pct.loc[:, ref].iloc[:-1]
    valid = pct.notna() & weights.notna()
    return weights[valid], pct[valid]
