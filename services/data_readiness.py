from __future__ import annotations

import math
from typing import Any

import pandas as pd

from models.errors import DataReadiness
from models.metrics import FIVE_PERCENT, MetricDirection, MetricSpec
from models.types import PreparedMetricData, Reference

DEFAULT_MIN_STORES = 1


def validate_loaded_kpis(
    df: pd.DataFrame,
    *,
    metric: MetricSpec = FIVE_PERCENT,
) -> DataReadiness:
    """Validate that SQL KPI data was loaded for ``metric`` (default: five_percent).

    Behaviour for the default metric is unchanged. Pass another :class:`MetricSpec`
    later for metric-specific load checks without duplicating this logic.
    """
    if df is None or df.empty:
        return DataReadiness(
            ready=False,
            code="DB_EMPTY",
            message=(
                f"Расчёт невозможен: в базе нет данных по KPI {metric.display_name}."
            ),
            details={"row_count": 0, "metric_id": metric.id},
        )

    if metric.column not in df.columns:
        return DataReadiness(
            ready=False,
            code="NO_VALID_SCORES",
            message=(
                "Расчёт невозможен: в загруженных данных отсутствует метрика "
                f"{metric.column}."
            ),
            details={"columns": list(df.columns), "metric_id": metric.id},
        )

    valid_scores = df[metric.column].notna().sum()
    if valid_scores == 0:
        return DataReadiness(
            ready=False,
            code="NO_VALID_SCORES",
            message=(
                "Расчёт невозможен: у магазинов отсутствуют значения "
                f"{metric.display_name}."
            ),
            details={"stores_with_score": 0, "metric_id": metric.id},
        )

    return DataReadiness(
        ready=True,
        details={
            "row_count": int(len(df)),
            "store_count": int(df["StoreID"].nunique()),
            "stores_with_score": int(valid_scores),
            "metric_id": metric.id,
        },
    )


def validate_baseline(
    df_pct: pd.DataFrame,
    df_weights: pd.DataFrame,
    ref: Reference,
    *,
    min_stores: int = DEFAULT_MIN_STORES,
    metric: MetricSpec = FIVE_PERCENT,
) -> DataReadiness:
    """Validate that a reference month has enough data to run the planner.

    ``metric`` only affects messaging / details today; call sites still pass
    five_percent matrices. Use :func:`validate_prepared_metric` for a
    metric-bundled entry point.
    """
    year, month = ref

    if ref not in df_pct.columns:
        return DataReadiness(
            ready=False,
            code="NO_REFERENCE_PERIOD",
            message=f"Расчёт невозможен: нет данных за выбранный месяц ({year}-{month:02d}).",
            details={
                "reference_year": year,
                "reference_month": month,
                "metric_id": metric.id,
            },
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
                f"Расчёт невозможен: у магазинов отсутствуют значения "
                f"{metric.display_name} "
                f"за выбранный период ({year}-{month:02d})."
            ),
            details={
                "reference_year": year,
                "reference_month": month,
                "stores_with_score": 0,
                "stores_required_min": min_stores,
                "metric_id": metric.id,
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
                "metric_id": metric.id,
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
                "metric_id": metric.id,
            },
        )

    return DataReadiness(
        ready=True,
        details={
            "reference_year": year,
            "reference_month": month,
            "stores_with_score": stores_with_score,
            "chain_score": float((valid_scores * weights).sum()),
            "metric_id": metric.id,
        },
    )


def validate_prepared_metric(
    metric_data: PreparedMetricData,
    ref: Reference,
    *,
    min_stores: int = DEFAULT_MIN_STORES,
) -> DataReadiness:
    """Validate a :class:`~models.types.PreparedMetricData` bundle at ``ref``.

    Not used by the planner yet; provided so future metric-aware gates avoid
    re-implementing :func:`validate_baseline`.
    """
    return validate_baseline(
        metric_data.values,
        metric_data.weights,
        ref,
        min_stores=min_stores,
        metric=metric_data.metric_spec,
    )


def validate_planning_input(
    weights: pd.Series,
    pct: pd.Series,
    *,
    min_stores: int = DEFAULT_MIN_STORES,
    reference_year: int | None = None,
    reference_month: int | None = None,
    metric: MetricSpec = FIVE_PERCENT,
) -> DataReadiness:
    """Validate extracted reference-series data before running the planner."""
    valid_mask = pct.notna() & weights.notna()
    stores_with_score = int(valid_mask.sum())

    period_label = ""
    details: dict[str, Any] = {
        "stores_with_score": stores_with_score,
        "stores_required_min": min_stores,
        "metric_id": metric.id,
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
                f"Расчёт невозможен: у магазинов отсутствуют значения "
                f"{metric.display_name} "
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


def validate_planning_target(
    target: float,
    current_chain: float,
    metric: MetricSpec,
) -> DataReadiness:
    """Validate that ``target`` is a feasible planning goal for ``metric``.

    Rules (all metrics):
        * Reject non-finite or negative targets.
        * Reject targets below ``metric.floor``.
        * Reject targets above ``metric.ceiling`` when a ceiling is configured.

    LOWER_IS_BETTER (e.g. TTS) additionally:
        * Reject targets **higher** than the current chain (worse than today —
          no improvement to allocate).
        * A target equal to the current chain is allowed (already at goal;
          planner returns zero movement).

    HIGHER_IS_BETTER keeps historical behaviour for targets at or below the
    current chain (planner allocates nothing; not treated as an error).
    """
    details: dict[str, Any] = {
        "metric_id": metric.id,
        "target": target,
        "current_chain": current_chain,
        "floor": metric.floor,
        "ceiling": metric.ceiling,
    }

    if not math.isfinite(target) or target < 0:
        return DataReadiness(
            ready=False,
            code="INVALID_TARGET",
            message=(
                f"Расчёт невозможен: целевое значение {metric.display_name} "
                f"должно быть неотрицательным числом."
            ),
            details=details,
        )

    if target < metric.floor:
        return DataReadiness(
            ready=False,
            code="INVALID_TARGET",
            message=(
                f"Расчёт невозможен: целевое значение {metric.display_name} "
                f"({target}) ниже допустимого минимума ({metric.floor} {metric.unit})."
            ),
            details=details,
        )

    if metric.ceiling is not None and target > metric.ceiling:
        return DataReadiness(
            ready=False,
            code="INVALID_TARGET",
            message=(
                f"Расчёт невозможен: целевое значение {metric.display_name} "
                f"({target}) выше допустимого максимума ({metric.ceiling} {metric.unit})."
            ),
            details=details,
        )

    if metric.direction is MetricDirection.LOWER_IS_BETTER and target > current_chain:
        return DataReadiness(
            ready=False,
            code="INVALID_TARGET",
            message=(
                f"Расчёт невозможен: целевое значение {metric.display_name} "
                f"({target} {metric.unit}) выше текущего уровня сети "
                f"({current_chain:.2f} {metric.unit}). "
                f"Для этой метрики цель должна быть не выше текущего значения."
            ),
            details=details,
        )

    return DataReadiness(ready=True, details=details)
