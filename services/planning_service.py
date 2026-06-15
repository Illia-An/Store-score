import pandas as pd

from domain.planner import StorePlanner
from models.types import PlanningParams


def run_planner(
    weights: pd.Series,
    pct: pd.Series,
    params: PlanningParams,
) -> dict:
    """Run the store planning algorithm and return results."""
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
