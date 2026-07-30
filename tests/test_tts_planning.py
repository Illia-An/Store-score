"""TTS planning tests — same StorePlanner, MetricSpec=TTS (LOWER_IS_BETTER)."""

import pandas as pd
import pytest

from domain.planner import StorePlanner
from models.errors import InsufficientDataError
from models.metrics import FIVE_PERCENT, TTS, MetricDirection
from models.types import PlanningParams
from services.data_readiness import validate_planning_target
from services.data_service import _kpi_wide_to_prepared
from services.planning_service import run_planner, run_planner_on_prepared


@pytest.fixture
def sample_kpi_wide() -> pd.DataFrame:
    return pd.DataFrame(
        {
            "StoreID": [1, 1, 2, 2, 3, 3],
            "Year": [2024, 2024, 2024, 2024, 2024, 2024],
            "Month": [1, 2, 1, 2, 1, 2],
            "YearMonth": pd.to_datetime(
                ["2024-01-01", "2024-02-01", "2024-01-01", "2024-02-01", "2024-01-01", "2024-02-01"]
            ),
            "5Percent": [70.0, 72.0, 60.0, 65.0, 80.0, 82.0],
            "TTS": [6.0, 5.8, 5.0, 4.9, 3.5, 3.4],
            "CustIssueDelivery": [1.0, 1.1, 1.2, 1.0, 0.9, 0.8],
            "CustIssueCounter": [0.5, 0.6, 0.7, 0.6, 0.4, 0.5],
        }
    )


def test_tts_allocation_prioritizes_slower_stores():
    weights = pd.Series({1: 0.5, 2: 0.5})
    values = pd.Series({1: 6.0, 2: 4.0})
    planner = StorePlanner(
        weights,
        values,
        target_score=TTS.default_target,
        N_months=3,
        max_monthly_improve=TTS.default_monthly_cap,
        metric_spec=TTS,
    )
    results = planner.plan()

    assert planner.metric_spec.direction is MetricDirection.LOWER_IS_BETTER
    assert results["required_weighted"] == pytest.approx(0.5)  # chain 5.0 → 4.5
    # Slower store (6.0) should receive more reduction than the already-better one
    assert results["totals"][1] > results["totals"][2]
    assert float(results["monthly_improve"].loc[1].max()) <= TTS.default_monthly_cap + 1e-9


def test_tts_feasibility_with_generous_caps():
    weights = pd.Series({1: 0.5, 2: 0.5})
    values = pd.Series({1: 5.2, 2: 5.2})
    results = StorePlanner(
        weights,
        values,
        target_score=4.5,
        N_months=4,
        max_monthly_improve=0.5,
        growth_factor=0.0,
        metric_spec=TTS,
    ).plan()

    assert results["feasible"] is True
    assert results["final_weighted"] <= 4.5 + 1e-8


def test_tts_feasibility_false_when_caps_too_tight():
    weights = pd.Series({1: 0.5, 2: 0.5})
    values = pd.Series({1: 5.2, 2: 5.2})
    results = StorePlanner(
        weights,
        values,
        target_score=3.0,
        N_months=2,
        max_monthly_improve=0.1,
        growth_factor=0.0,
        metric_spec=TTS,
    ).plan()

    assert results["feasible"] is False
    assert results["final_weighted"] > 3.0


def test_tts_floor_respected():
    weights = pd.Series({1: 1.0})
    values = pd.Series({1: 2.5})
    results = StorePlanner(
        weights,
        values,
        target_score=2.0,
        N_months=6,
        max_monthly_improve=1.0,
        growth_factor=1.0,
        metric_spec=TTS,
    ).plan()

    projected = results["end_of_month_pct"].loc[1]
    assert projected.min() >= TTS.floor - 1e-9
    assert (projected >= TTS.floor - 1e-9).all()


def test_tts_monthly_cap_from_metric_spec():
    weights = pd.Series({1: 1.0})
    values = pd.Series({1: 6.0})
    cap = TTS.default_monthly_cap
    results = StorePlanner(
        weights,
        values,
        target_score=4.5,
        N_months=6,
        max_monthly_improve=cap,
        growth_factor=0.0,
        metric_spec=TTS,
    ).plan()

    monthly = results["monthly_improve"].loc[1]
    assert float(monthly.max()) <= cap + 1e-9


def test_tts_target_validation_rejects_above_current():
    readiness = validate_planning_target(6.0, current_chain=5.0, metric=TTS)
    assert readiness.ready is False
    assert readiness.code == "INVALID_TARGET"


def test_tts_target_validation_rejects_below_floor():
    readiness = validate_planning_target(1.0, current_chain=5.0, metric=TTS)
    assert readiness.ready is False
    assert readiness.code == "INVALID_TARGET"


def test_tts_target_validation_rejects_above_ceiling():
    readiness = validate_planning_target(20.0, current_chain=5.0, metric=TTS)
    assert readiness.ready is False
    assert readiness.code == "INVALID_TARGET"


def test_tts_target_validation_accepts_default():
    readiness = validate_planning_target(4.5, current_chain=5.2, metric=TTS)
    assert readiness.ready is True


def test_planner_selection_via_metric_id(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    ref = (2024, 1)

    five_params = PlanningParams.for_metric(FIVE_PERCENT.id, n_months=2, max_monthly_improve=10.0)
    tts_params = PlanningParams.for_metric(TTS.id, n_months=3, growth_factor=0.0)

    five_results, _ = run_planner_on_prepared(prepared, five_params, ref)
    tts_results, _ = run_planner_on_prepared(prepared, tts_params, ref)

    # Same service / planner class path; different specs → different semantics
    assert five_results["current_chain"] == pytest.approx(70.0)
    assert five_results["required_weighted"] == pytest.approx(five_params.target_score - 70.0)

    # TTS Jan chain = mean(6.0, 5.0, 3.5) = 4.833...
    assert tts_results["current_chain"] == pytest.approx((6.0 + 5.0 + 3.5) / 3)
    assert tts_results["required_weighted"] == pytest.approx(
        tts_results["current_chain"] - TTS.default_target
    )
    # Projected TTS values must not rise above baseline (reductions only for worse stores)
    eom = tts_results["end_of_month_pct"]
    assert eom.loc[1, tts_params.n_months] <= eom.loc[1, 0] + 1e-9


def test_same_planner_different_metric_spec_integration():
    weights = pd.Series({1: 0.5, 2: 0.5})
    five_values = pd.Series({1: 60.0, 2: 70.0})
    tts_values = pd.Series({1: 6.0, 2: 5.0})

    five = StorePlanner(
        weights, five_values, 75.0, 2, max_monthly_improve=5.0, metric_spec=FIVE_PERCENT
    ).plan()
    tts = StorePlanner(
        weights,
        tts_values,
        4.5,
        2,
        max_monthly_improve=0.35,
        growth_factor=0.0,
        metric_spec=TTS,
    ).plan()

    assert five["end_of_month_pct"].loc[1, 2] >= five["end_of_month_pct"].loc[1, 0]
    assert tts["end_of_month_pct"].loc[1, 2] <= tts["end_of_month_pct"].loc[1, 0]
    assert five["feasible"] is (five["final_weighted"] + 1e-8 >= 75.0)
    assert tts["feasible"] is (tts["final_weighted"] - 1e-8 <= 4.5)


def test_run_planner_rejects_invalid_tts_target():
    weights = pd.Series({1: 1.0})
    values = pd.Series({1: 5.0})
    params = PlanningParams.for_metric(TTS.id, target_score=6.0)

    with pytest.raises(InsufficientDataError) as exc_info:
        run_planner(weights, values, params)

    assert exc_info.value.app_error.error == "INVALID_TARGET"


def test_five_percent_regression_via_prepared(sample_kpi_wide):
    """Enabling TTS must not change five_percent prepared planning results."""
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    ref = (2024, 1)
    params = PlanningParams(target_score=75.0, n_months=2, max_monthly_improve=10.0)

    results, weights = run_planner_on_prepared(prepared, params, ref)
    assert params.metric_id == FIVE_PERCENT.id
    assert results["current_chain"] == pytest.approx(70.0)
    assert set(weights.index) == {1, 2, 3}
