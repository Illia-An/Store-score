from __future__ import annotations

from typing import BinaryIO

import pandas as pd
from sqlalchemy.engine import Connection, Engine

from adapters.excel_adapter import read_store_excel
from db.load import load_store_month_kpis
from models.errors import AppError, InsufficientDataError
from models.metrics import (
    DEFAULT_METRIC_ID,
    FIVE_PERCENT,
    SQL_PREPARE_METRICS,
    MetricSpec,
    get_metric,
)
from models.types import PreparedData, PreparedMetricData, Reference
from services.data_readiness import validate_loaded_kpis


def _equal_weight_metric_matrices(
    wide: pd.DataFrame,
    spec: MetricSpec,
) -> PreparedMetricData:
    """Pivot one KPI column and attach equal store weights plus a chain row."""
    values = wide.pivot(
        index="StoreID", columns=["Year", "Month"], values=spec.column
    )
    values.columns.names = ["TheYear", "TheMonth"]

    weights = pd.DataFrame(index=values.index, columns=values.columns, dtype=float)
    chain_values: dict[tuple[int, int], float] = {}
    chain_weights: dict[tuple[int, int], float] = {}

    for col in values.columns:
        valid = values[col].notna()
        store_count = int(valid.sum())
        if store_count == 0:
            chain_values[col] = float("nan")
            chain_weights[col] = float("nan")
            continue

        weights.loc[valid, col] = 1.0 / store_count
        chain_values[col] = float(values.loc[valid, col].mean())
        chain_weights[col] = 1.0

    values.loc["chain"] = pd.Series(chain_values)
    weights.loc["chain"] = pd.Series(chain_weights)

    return PreparedMetricData(metric_spec=spec, values=values, weights=weights)


def _kpi_wide_to_prepared(wide: pd.DataFrame) -> PreparedData:
    """Convert SQL wide KPI frame into multi-metric prepared matrices.

    Prepares every spec in :data:`~models.metrics.SQL_PREPARE_METRICS` whose
    column is present. The planner / API continue to read five_percent only via
    ``df_pct`` / ``df_weights``.
    """
    metrics: dict[str, PreparedMetricData] = {}
    for spec in SQL_PREPARE_METRICS:
        if spec.column not in wide.columns:
            continue
        metrics[spec.id] = _equal_weight_metric_matrices(wide, spec)

    return PreparedData.from_metric_map(df=wide, metrics=metrics)


def load_and_prepare(source: BinaryIO | str) -> PreparedData:
    """Load Excel data and compute volume-weighted store scores (five_percent only)."""
    df = read_store_excel(source)

    df_top_answers = df["TopAnswers"].copy()
    df_top_answers.loc["chain", :] = df_top_answers.sum()

    df_n_answers = df["CustSutisfDailyQuant"].copy()
    df_n_answers.loc["chain", :] = df_n_answers.sum()

    df_weights = df_n_answers / df_n_answers.loc["chain", :]
    df_pct = 100 * df_top_answers / df_n_answers

    five_percent = PreparedMetricData(
        metric_spec=FIVE_PERCENT,
        values=df_pct,
        weights=df_weights,
        metadata={"source": "excel", "weighting": "response_volume"},
    )
    return PreparedData.from_metric_map(df=df, metrics={FIVE_PERCENT.id: five_percent})


def load_and_prepare_from_db(
    *,
    engine: Engine | None = None,
    connection: Connection | None = None,
    store_id_max: int | None = None,
) -> PreparedData:
    """Load KPI data from SQL Server and prepare equal-weight metric matrices."""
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


def get_prepared_metric(
    prepared: PreparedData,
    metric_id: str = DEFAULT_METRIC_ID,
) -> PreparedMetricData:
    """Return prepared matrices for ``metric_id`` (defaults to five_percent)."""
    # Ensure the id is known to the global registry when callers pass literals.
    get_metric(metric_id)
    return prepared.get_metric(metric_id)


def get_reference_series_for_metric(
    prepared: PreparedData,
    ref: Reference,
    metric_id: str = DEFAULT_METRIC_ID,
) -> tuple[pd.Series, pd.Series]:
    """Metric-aware reference series; public helpers above stay unchanged."""
    return get_prepared_metric(prepared, metric_id).baseline_series(ref)


def get_chain_score_for_metric(
    prepared: PreparedData,
    ref: Reference,
    metric_id: str = DEFAULT_METRIC_ID,
) -> float:
    """Chain row value for ``metric_id`` at ``ref``."""
    return get_chain_score(get_prepared_metric(prepared, metric_id).values, ref)
