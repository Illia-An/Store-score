"""Regression + helper tests for direction-aware StorePlanner (five_percent only)."""

import pandas as pd
import pytest

from domain.planner import (
    StorePlanner,
    apply_change,
    chain_delta_needed,
    clip_values,
    distance_to_target,
    is_at_or_better_than_target,
    is_target_reached,
    is_worse_than_target,
    proximity_beyond_target,
    room_beyond_target,
)
from models.metrics import FIVE_PERCENT, MetricDirection, TTS


def _assert_frame_close(actual: pd.DataFrame, expected: dict, atol: float = 1e-9):
    expected_df = pd.DataFrame(expected)
    pd.testing.assert_frame_equal(
        actual.sort_index(axis=0).sort_index(axis=1),
        expected_df.sort_index(axis=0).sort_index(axis=1),
        rtol=0,
        atol=atol,
        check_dtype=False,
        check_names=False,
    )


# ---- Direction helpers (five_percent / HIGHER_IS_BETTER) ----

def test_distance_to_target_higher_is_better():
    values = pd.Series({1: 60.0, 2: 80.0, 3: 75.0})
    gap = distance_to_target(values, 75.0, FIVE_PERCENT)
    assert gap[1] == pytest.approx(15.0)
    assert gap[2] == pytest.approx(0.0)
    assert gap[3] == pytest.approx(0.0)


def test_worse_and_better_masks_higher_is_better():
    values = pd.Series({1: 60.0, 2: 80.0, 3: 75.0})
    assert list(is_worse_than_target(values, 75.0, FIVE_PERCENT)) == [True, False, False]
    assert list(is_at_or_better_than_target(values, 75.0, FIVE_PERCENT)) == [False, True, True]


def test_room_and_proximity_beyond_target_match_legacy_100_ceiling():
    values = pd.Series({1: 80.0, 2: 90.0})
    target = 75.0
    room = room_beyond_target(values, target, FIVE_PERCENT)
    proximity = proximity_beyond_target(values, target, FIVE_PERCENT)
    assert room[1] == pytest.approx(20.0)
    assert room[2] == pytest.approx(10.0)
    assert proximity[1] == pytest.approx(1.0 - (5.0 / 25.0))
    assert proximity[2] == pytest.approx(1.0 - (15.0 / 25.0))


def test_apply_change_and_clip_higher_is_better():
    values = pd.Series({1: 95.0, 2: 50.0})
    take = pd.Series({1: 10.0, 2: 4.0})
    moved = apply_change(values, take, FIVE_PERCENT)
    clipped = clip_values(moved, FIVE_PERCENT)
    assert moved[1] == pytest.approx(105.0)
    assert clipped[1] == pytest.approx(100.0)
    assert clipped[2] == pytest.approx(54.0)


def test_chain_delta_and_feasibility_higher_is_better():
    assert chain_delta_needed(61.0, 75.0, FIVE_PERCENT) == pytest.approx(14.0)
    assert is_target_reached(75.0, 75.0, FIVE_PERCENT) is True
    assert is_target_reached(74.9, 75.0, FIVE_PERCENT) is False


def test_helper_formulas_exist_for_lower_is_better_without_enabling_product():
    """Structural LOWER_IS_BETTER support — not used by planning_service for TTS yet."""
    assert TTS.direction is MetricDirection.LOWER_IS_BETTER
    values = pd.Series({1: 6.0, 2: 3.0})
    assert distance_to_target(values, 4.5, TTS)[1] == pytest.approx(1.5)
    assert distance_to_target(values, 4.5, TTS)[2] == pytest.approx(0.0)
    assert apply_change(values, pd.Series({1: 0.5, 2: 0.0}), TTS)[1] == pytest.approx(5.5)
    assert chain_delta_needed(5.2, 4.5, TTS) == pytest.approx(0.7)
    assert is_target_reached(4.5, 4.5, TTS) is True
    assert is_target_reached(4.6, 4.5, TTS) is False


# ---- Bit-for-bit five_percent regression (golden snapshots) ----

def test_regression_scenario1_uniform_identical():
    weights = pd.Series({1: 0.6, 2: 0.4})
    pct = pd.Series({1: 65.0, 2: 55.0})
    default_planner = StorePlanner(
        weights, pct, target_score=75.0, N_months=3, max_monthly_improve=4.0
    )
    explicit = StorePlanner(
        weights,
        pct,
        target_score=75.0,
        N_months=3,
        max_monthly_improve=4.0,
        metric_spec=FIVE_PERCENT,
    )
    r = default_planner.plan()
    r2 = explicit.plan()

    assert r["current_chain"] == pytest.approx(61.0)
    assert r["required_weighted"] == pytest.approx(14.0)
    assert r["achievable_weighted"] == pytest.approx(10.8)
    assert r["final_weighted"] == pytest.approx(71.8)
    assert r["feasible"] is False
    assert r["totals"].to_dict() == pytest.approx({1: 10.0, 2: 12.0})

    expected_monthly = {
        1: {1: 3.333333333333333, 2: 4.0},
        2: {1: 3.333333333333333, 2: 4.0},
        3: {1: 3.333333333333333, 2: 4.0},
    }
    expected_eom = {
        0: {1: 65.0, 2: 55.0},
        1: {1: 68.33333333333333, 2: 59.0},
        2: {1: 71.66666666666666, 2: 63.0},
        3: {1: 74.99999999999999, 2: 67.0},
    }
    _assert_frame_close(r["monthly_improve"], expected_monthly)
    _assert_frame_close(r["end_of_month_pct"], expected_eom)

    pd.testing.assert_series_equal(r["totals"], r2["totals"])
    pd.testing.assert_frame_equal(r["monthly_improve"], r2["monthly_improve"])
    pd.testing.assert_frame_equal(r["end_of_month_pct"], r2["end_of_month_pct"])
    assert r["feasible"] == r2["feasible"]
    assert r["final_weighted"] == pytest.approx(r2["final_weighted"])


def test_regression_scenario2_front_loaded_identical():
    weights = pd.Series({1: 0.25, 2: 0.25, 3: 0.5})
    pct = pd.Series({1: 70.0, 2: 60.0, 3: 40.0})
    r = StorePlanner(
        weights,
        pct,
        75.0,
        3,
        max_monthly_improve=4.0,
        trajectory="front_loaded",
        power=2.0,
        growth_factor=0.5,
        metric_spec=FIVE_PERCENT,
    ).plan()

    assert r["current_chain"] == pytest.approx(52.5)
    assert r["required_weighted"] == pytest.approx(22.5)
    assert r["achievable_weighted"] == pytest.approx(10.25)
    assert r["final_weighted"] == pytest.approx(60.85267857142857)
    assert r["feasible"] is False
    assert r["totals"].to_dict() == pytest.approx({1: 5.0, 2: 12.0, 3: 12.0})

    expected_monthly = {
        1: {1: 4.0, 2: 4.0, 3: 4.0},
        2: {1: 1.0, 2: 3.5142857143, 3: 3.6},
        3: {1: 0.0, 2: 1.4821428571, 3: 2.1071428571},
    }
    expected_eom = {
        0: {1: 70.0, 2: 60.0, 3: 40.0},
        1: {1: 74.0, 2: 64.0, 3: 44.0},
        2: {1: 75.0, 2: 67.5142857143, 3: 47.6},
        3: {1: 75.0, 2: 68.9964285714, 3: 49.7071428571},
    }
    _assert_frame_close(r["monthly_improve"], expected_monthly, atol=1e-9)
    _assert_frame_close(r["end_of_month_pct"], expected_eom, atol=1e-9)


def test_regression_scenario3_accelerated_with_above_target_identical():
    weights = pd.Series({1: 0.5, 2: 0.5})
    pct = pd.Series({1: 80.0, 2: 50.0})
    r = StorePlanner(
        weights,
        pct,
        70.0,
        2,
        max_monthly_improve=5.0,
        trajectory="accelerated",
        power=2.0,
        growth_factor=0.5,
        metric_spec=FIVE_PERCENT,
    ).plan()

    assert r["current_chain"] == pytest.approx(65.0)
    assert r["required_weighted"] == pytest.approx(5.0)
    assert r["achievable_weighted"] == pytest.approx(5.000000000000001)
    assert r["final_weighted"] == pytest.approx(70.0)
    assert r["feasible"] is True
    assert r["totals"].to_dict() == pytest.approx(
        {1: 1.6666666666666672, 2: 8.333333333333334}
    )

    expected_monthly = {
        1: {1: 1.1904761905, 2: 3.8095238095},
        2: {1: 0.4761904762, 2: 4.5238095238},
    }
    expected_eom = {
        0: {1: 80.0, 2: 50.0},
        1: {1: 81.1904761905, 2: 53.8095238095},
        2: {1: 81.6666666667, 2: 58.3333333333},
    }
    _assert_frame_close(r["monthly_improve"], expected_monthly, atol=1e-9)
    _assert_frame_close(r["end_of_month_pct"], expected_eom, atol=1e-9)


def test_default_metric_spec_is_five_percent():
    weights = pd.Series({1: 1.0})
    pct = pd.Series({1: 50.0})
    planner = StorePlanner(weights, pct, target_score=60.0, N_months=1)
    assert planner.metric_spec is FIVE_PERCENT
    assert planner.metric_spec.direction is MetricDirection.HIGHER_IS_BETTER
