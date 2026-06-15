from dataclasses import dataclass

import pandas as pd

Reference = tuple[int, int]


@dataclass
class PreparedData:
    df: pd.DataFrame
    df_weights: pd.DataFrame
    df_pct: pd.DataFrame


@dataclass
class PlanningParams:
    target_score: float = 75.0
    n_months: int = 6
    max_monthly_improve: float = 4.0
    priority_power: float = 1.0
    trajectory: str = "uniform"
    power: float = 2.0
    growth_factor: float = 0.5
