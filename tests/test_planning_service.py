import pandas as pd
import pytest

from models.types import PlanningParams
from services.planning_service import run_planner


@pytest.fixture
def sample_weights_and_pct():
    weights = pd.Series({1: 0.6, 2: 0.4}, name="weight")
    pct = pd.Series({1: 65.0, 2: 55.0}, name="pct")
    return weights, pct


def test_run_planner_returns_expected_keys(sample_weights_and_pct):
    weights, pct = sample_weights_and_pct
    params = PlanningParams(target_score=75.0, n_months=3)

    results = run_planner(weights, pct, params)

    assert set(results.keys()) == {
        "monthly_improve",
        "end_of_month_pct",
        "totals",
        "current_chain",
        "final_weighted",
        "feasible",
        "achievable_weighted",
        "required_weighted",
    }


def test_run_planner_computes_current_chain(sample_weights_and_pct):
    weights, pct = sample_weights_and_pct
    params = PlanningParams(target_score=75.0, n_months=3)

    results = run_planner(weights, pct, params)

    # 65*0.6 + 55*0.4 = 39 + 22 = 61
    assert pytest.approx(results["current_chain"]) == 61.0
    assert pytest.approx(results["required_weighted"]) == 14.0


def test_run_planner_produces_monthly_projections(sample_weights_and_pct):
    weights, pct = sample_weights_and_pct
    params = PlanningParams(target_score=75.0, n_months=2, max_monthly_improve=10.0)

    results = run_planner(weights, pct, params)

    assert results["end_of_month_pct"].shape[0] == 2
    assert 0 in results["end_of_month_pct"].columns
    assert results["end_of_month_pct"].loc[1, 0] == pytest.approx(65.0)
