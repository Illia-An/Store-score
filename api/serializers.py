from __future__ import annotations

import pandas as pd

from api.schemas.baseline import BaselineResponse, BaselineSummary, StoreBaseline
from api.schemas.planning import MonthScore, PlanResponse, PlanSummary, StoreProjection
from models.types import PreparedData, Reference
from services.data_readiness import validate_baseline
from services.data_service import get_chain_score, get_reference_series
from services.export_service import format_projection_columns


def serialize_reference_periods(prepared: PreparedData) -> tuple[list[int], dict[int, list[int]]]:
    years = sorted(set(prepared.df_weights.columns.get_level_values("TheYear")))
    months_by_year = {
        int(year): sorted(set(prepared.df_weights[year].columns.get_level_values("TheMonth")))
        for year in years
    }
    return [int(year) for year in years], months_by_year


def serialize_baseline(prepared: PreparedData, year: int, month: int) -> BaselineResponse:
    ref: Reference = (year, month)
    readiness = validate_baseline(prepared.df_pct, prepared.df_weights, ref)
    readiness.raise_if_not_ready()

    weights, pct = get_reference_series(prepared.df_weights, prepared.df_pct, ref)
    store_ids = [idx for idx in prepared.df_pct.index if idx != "chain"]
    stores_total = len(store_ids)

    stores = [
        StoreBaseline(
            store_id=int(store_id),
            weight=float(weights[store_id]),
            score=float(pct[store_id]),
        )
        for store_id in weights.index
    ]

    return BaselineResponse(
        reference_year=year,
        reference_month=month,
        chain_score=get_chain_score(prepared.df_pct, ref),
        weighting="equal",
        stores=stores,
        summary=BaselineSummary(
            stores_with_score=len(stores),
            stores_total=stores_total,
        ),
    )


def serialize_plan_results(
    results: dict,
    ref: Reference,
    target_score: float,
    weights: pd.Series,
) -> PlanResponse:
    formatted = format_projection_columns(results["end_of_month_pct"], ref)

    projections: list[StoreProjection] = []
    for store_id in formatted.index:
        months = []
        for period in formatted.columns:
            score = float(formatted[period][store_id])
            months.append(
                MonthScore(
                    year=int(period[0]),
                    month=int(period[1]),
                    score=score,
                )
            )
        projections.append(StoreProjection(store_id=int(store_id), months=months))

    chain_trajectory = []
    for period in formatted.columns:
        chain_score = float((formatted[period] * weights).sum())
        chain_trajectory.append(
            MonthScore(year=int(period[0]), month=int(period[1]), score=chain_score)
        )

    return PlanResponse(
        reference_year=ref[0],
        reference_month=ref[1],
        summary=PlanSummary(
            current_chain=float(results["current_chain"]),
            target_score=target_score,
            required_weighted=float(results["required_weighted"]),
            achievable_weighted=float(results["achievable_weighted"]),
            final_weighted=float(results["final_weighted"]),
            feasible=bool(results["feasible"]),
        ),
        projections=projections,
        chain_trajectory=chain_trajectory,
    )


def export_filename(ref: Reference) -> str:
    return f"store_planning_results_{ref[0]}_{ref[1]:02d}.xlsx"
