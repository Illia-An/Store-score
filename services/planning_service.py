from __future__ import annotations

import pandas as pd

from domain.planner import StorePlanner
from models.types import PlanningParams, Reference
from services.data_readiness import validate_baseline, validate_planning_input


def run_planner(
    weights: pd.Series,
    pct: pd.Series,
    params: PlanningParams,
    *,
    ref: Reference | None = None,
    df_weights: pd.DataFrame | None = None,
    df_pct: pd.DataFrame | None = None,
) -> dict:
    """Run the store planning algorithm and return results."""
    if ref is not None and df_weights is not None and df_pct is not None:
        validate_baseline(df_pct, df_weights, ref).raise_if_not_ready()
    else:
        year, month = ref if ref is not None else (None, None)
        validate_planning_input(
            weights,
            pct,
            reference_year=year,
            reference_month=month,
        ).raise_if_not_ready()

    planner = StorePlanner(
        weights=weights,
        pct=pct,
        target_score=params.target_score,
        N_months=params.n_months,
        max_monthly_improve=params.max_monthly_improve,
        priority_power=params.priority_power,
        trajectory=params.trajectory,
        power=params.power,
        growth_factor=params.growth_factor,
    )
    return planner.plan()
