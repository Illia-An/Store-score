from __future__ import annotations

import math
from typing import Any

import pandas as pd
from models.errors import DataReadiness
from models.types import Reference

DEFAULT_MIN_STORES = 1


def validate_loaded_kpis(df: pd.DataFrame) -> DataReadiness:
    """Validate that SQL KPI data was loaded."""
    if df is None or df.empty:
        return DataReadiness(
            ready=False,
            code="DB_EMPTY",
            message="Расчёт невозможен: в базе нет данных по KPI 5%.",
            details={"row_count": 0},
        )

    if "5Percent" not in df.columns:
        return DataReadiness(
            ready=False,
            code="NO_VALID_SCORES",
            message="Расчёт невозможен: в загруженных данных отсутствует метрика 5Percent.",
            details={"columns": list(df.columns)},
        )

    valid_scores = df["5Percent"].notna().sum()
    if valid_scores == 0:
        return DataReadiness(
            ready=False,
            code="NO_VALID_SCORES",
            message="Расчёт невозможен: у магазинов отсутствуют значения 5%.",
            details={"stores_with_score": 0},
        )

    return DataReadiness(
        ready=True,
        details={
            "row_count": int(len(df)),
            "store_count": int(df["StoreID"].nunique()),
            "stores_with_score": int(valid_scores),
        },
    )


def validate_baseline(
    df_pct: pd.DataFrame,
    df_weights: pd.DataFrame,
    ref: Reference,
    *,
    min_stores: int = DEFAULT_MIN_STORES,
) -> DataReadiness:
    """Validate that a reference month has enough data to run the planner."""
    year, month = ref

    if ref not in df_pct.columns:
        return DataReadiness(
            ready=False,
            code="NO_REFERENCE_PERIOD",
            message=f"Расчёт невозможен: нет данных за выбранный месяц ({year}-{month:02d}).",
            details={"reference_year": year, "reference_month": month},
        )

    store_ids = [idx for idx in df_pct.index if idx != "chain"]
    scores = df_pct.loc[store_ids, ref]
    valid_mask = scores.notna()
    valid_scores = scores[valid_mask]
    stores_with_score = int(valid_mask.sum())

    if stores_with_score == 0:
        return DataReadiness(
            ready=False,
            code="NO_VALID_SCORES",
            message=(
                f"Расчёт невозможен: у магазинов отсутствуют значения 5% "
                f"за выбранный период ({year}-{month:02d})."
            ),
            details={
                "reference_year": year,
                "reference_month": month,
                "stores_with_score": 0,
                "stores_required_min": min_stores,
            },
        )

    if stores_with_score < min_stores:
        return DataReadiness(
            ready=False,
            code="TOO_FEW_STORES",
            message=(
                f"Расчёт невозможен: недостаточно магазинов с данными "
                f"(найдено: {stores_with_score}, требуется минимум: {min_stores})."
            ),
            details={
                "reference_year": year,
                "reference_month": month,
                "stores_with_score": stores_with_score,
                "stores_required_min": min_stores,
            },
        )

    weights = df_weights.loc[store_ids, ref][valid_mask]
    if weights.isna().any() or not math.isclose(float(weights.sum()), 1.0, rel_tol=1e-9, abs_tol=1e-9):
        return DataReadiness(
            ready=False,
            code="INVALID_WEIGHTS",
            message="Расчёт невозможен: некорректные веса магазинов для выбранного периода.",
            details={
                "reference_year": year,
                "reference_month": month,
                "weight_sum": float(weights.sum(skipna=True)),
            },
        )

    return DataReadiness(
        ready=True,
        details={
            "reference_year": year,
            "reference_month": month,
            "stores_with_score": stores_with_score,
            "chain_score": float((valid_scores * weights).sum()),
        },
    )


def validate_planning_input(
    weights: pd.Series,
    pct: pd.Series,
    *,
    min_stores: int = DEFAULT_MIN_STORES,
    reference_year: int | None = None,
    reference_month: int | None = None,
) -> DataReadiness:
    """Validate extracted reference-series data before running the planner."""
    valid_mask = pct.notna() & weights.notna()
    stores_with_score = int(valid_mask.sum())

    period_label = ""
    details: dict[str, Any] = {
        "stores_with_score": stores_with_score,
        "stores_required_min": min_stores,
    }
    if reference_year is not None and reference_month is not None:
        period_label = f" ({reference_year}-{reference_month:02d})"
        details["reference_year"] = reference_year
        details["reference_month"] = reference_month

    if stores_with_score == 0:
        return DataReadiness(
            ready=False,
            code="NO_VALID_SCORES",
            message=(
                f"Расчёт невозможен: у магазинов отсутствуют значения 5% "
                f"за выбранный период{period_label}."
            ),
            details=details,
        )

    if stores_with_score < min_stores:
        return DataReadiness(
            ready=False,
            code="TOO_FEW_STORES",
            message=(
                f"Расчёт невозможен: недостаточно магазинов с данными "
                f"(найдено: {stores_with_score}, требуется минимум: {min_stores})."
            ),
            details=details,
        )

    valid_weights = weights[valid_mask]
    if not math.isclose(float(valid_weights.sum()), 1.0, rel_tol=1e-9, abs_tol=1e-9):
        return DataReadiness(
            ready=False,
            code="INVALID_WEIGHTS",
            message="Расчёт невозможен: некорректные веса магазинов для выбранного периода.",
            details={**details, "weight_sum": float(valid_weights.sum())},
        )

    valid_scores = pct[valid_mask]
    return DataReadiness(
        ready=True,
        details={
            **details,
            "chain_score": float((valid_scores * valid_weights).sum()),
        },
    )
