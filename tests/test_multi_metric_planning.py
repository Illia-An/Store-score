"""Tests for multi-metric planning orchestration (PR #5)."""

from __future__ import annotations

import pandas as pd
import pytest

from domain.planner import StorePlanner
from models.errors import InsufficientDataError
from models.metrics import FIVE_PERCENT, TTS
from models.types import PlanningParams, PreparedData, PreparedMetricData, SharedPlanningParams
from services.data_service import _kpi_wide_to_prepared
from services.multi_metric_planning_service import run_multi_metric_planner
from services.planning_service import run_planner, run_planner_on_prepared


def _build_prepared_from_series(
    values: pd.Series,
    *,
    weights: pd.Series | None = None,
    metric_spec=FIVE_PERCENT,
    ref: tuple[int, int] = (2024, 1),
) -> PreparedData:
    if weights is None:
        weights = pd.Series(1.0 / len(values), index=values.index)
    values_df = pd.DataFrame({ref: values.astype(float)})
    weights_df = pd.DataFrame({ref: weights.astype(float)})
    values_df.columns = pd.MultiIndex.from_tuples([ref], names=["TheYear", "TheMonth"])
    weights_df.columns = pd.MultiIndex.from_tuples([ref], names=["TheYear", "TheMonth"])
    values_df.loc["chain"] = float((weights * values).sum())
    weights_df.loc["chain"] = 1.0

    metric_data = PreparedMetricData(
        metric_spec=metric_spec,
        values=values_df,
        weights=weights_df,
    )
    return PreparedData.from_metric_map(df=pd.DataFrame(), metrics={metric_spec.id: metric_data})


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


def _assert_planner_dict_matches_metric_result(results: dict, metric_result) -> None:
    assert metric_result.current_chain == pytest.approx(results["current_chain"])
    assert metric_result.required_change == pytest.approx(results["required_weighted"])
    assert metric_result.achievable_change == pytest.approx(results["achievable_weighted"])
    assert metric_result.final_chain == pytest.approx(results["final_weighted"])
    assert metric_result.feasible is results["feasible"]
    pd.testing.assert_frame_equal(
        metric_result.monthly_change,
        results["monthly_improve"],
        check_names=False,
        check_dtype=False,
        check_index_type=False,
    )
    pd.testing.assert_frame_equal(
        metric_result.store_end_of_period,
        results["end_of_month_pct"],
        check_names=False,
        check_dtype=False,
        check_index_type=False,
    )


def test_single_metric_matches_run_planner_on_prepared(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    ref = (2024, 1)
    horizon = 2
    target = 75.0
    shared = SharedPlanningParams(max_monthly_improve=10.0)

    params = PlanningParams.for_metric(
        FIVE_PERCENT.id,
        target_score=target,
        n_months=horizon,
        max_monthly_improve=10.0,
    )
    single_results, _ = run_planner_on_prepared(prepared, params, ref)

    multi = run_multi_metric_planner(
        prepared,
        ref,
        horizon,
        {FIVE_PERCENT.id: target},
        shared,
    )

    assert set(multi.metrics.keys()) == {FIVE_PERCENT.id}
    _assert_planner_dict_matches_metric_result(single_results, multi.metrics[FIVE_PERCENT.id])
    assert multi.metrics[FIVE_PERCENT.id].unit == "%"
    assert multi.metrics[FIVE_PERCENT.id].direction == FIVE_PERCENT.direction.value


def test_two_metrics_run_independently(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    ref = (2024, 1)
    horizon = 3
    targets = {FIVE_PERCENT.id: 75.0, TTS.id: 4.5}
    shared = SharedPlanningParams(growth_factor=0.0)

    multi = run_multi_metric_planner(prepared, ref, horizon, targets, shared)

    five_params = PlanningParams.for_metric(
        FIVE_PERCENT.id,
        target_score=75.0,
        n_months=horizon,
        growth_factor=0.0,
    )
    tts_params = PlanningParams.for_metric(
        TTS.id,
        target_score=4.5,
        n_months=horizon,
        growth_factor=0.0,
    )
    five_single, _ = run_planner_on_prepared(prepared, five_params, ref)
    tts_single, _ = run_planner_on_prepared(prepared, tts_params, ref)

    assert set(multi.metrics.keys()) == {FIVE_PERCENT.id, TTS.id}
    _assert_planner_dict_matches_metric_result(five_single, multi.metrics[FIVE_PERCENT.id])
    _assert_planner_dict_matches_metric_result(tts_single, multi.metrics[TTS.id])
    assert multi.metrics[TTS.id].unit == "min"
    assert multi.metrics[TTS.id].direction == TTS.direction.value


def test_unknown_metric_rejected(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)

    with pytest.raises(InsufficientDataError) as exc_info:
        run_multi_metric_planner(
            prepared,
            (2024, 1),
            6,
            {"unknown_metric": 50.0},
        )

    assert exc_info.value.app_error.error == "UNKNOWN_METRIC"


def test_missing_target_rejected(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)

    with pytest.raises(InsufficientDataError) as exc_info:
        run_multi_metric_planner(prepared, (2024, 1), 6, {})

    assert exc_info.value.app_error.error == "MISSING_TARGET"


def test_result_contains_correct_metric_keys(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    targets = {FIVE_PERCENT.id: 75.0, TTS.id: 4.5}

    multi = run_multi_metric_planner(prepared, (2024, 1), 2, targets)

    assert multi.ref == (2024, 1)
    assert multi.n_months == 2
    assert set(multi.metrics) == set(targets)
    for metric_id, result in multi.metrics.items():
        assert result.metric_id == metric_id
        assert result.target == targets[metric_id]


def test_metric_results_do_not_affect_each_other(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    ref = (2024, 1)
    shared = SharedPlanningParams(growth_factor=0.0)

    only_five = run_multi_metric_planner(
        prepared, ref, 2, {FIVE_PERCENT.id: 75.0}, shared
    ).metrics[FIVE_PERCENT.id]
    both = run_multi_metric_planner(
        prepared,
        ref,
        2,
        {FIVE_PERCENT.id: 75.0, TTS.id: 4.5},
        shared,
    ).metrics[FIVE_PERCENT.id]

    assert only_five.current_chain == pytest.approx(both.current_chain)
    assert only_five.final_chain == pytest.approx(both.final_chain)
    assert only_five.feasible is both.feasible
    pd.testing.assert_frame_equal(only_five.monthly_change, both.monthly_change)
    pd.testing.assert_frame_equal(only_five.store_end_of_period, both.store_end_of_period)


def test_single_metric_matches_run_planner_direct():
    weights = pd.Series({1: 0.6, 2: 0.4})
    pct = pd.Series({1: 65.0, 2: 55.0})
    params = PlanningParams(
        target_score=75.0,
        n_months=3,
        max_monthly_improve=4.0,
    )
    single = run_planner(weights, pct, params)

    prepared = _build_prepared_from_series(pct, weights=weights)
    multi = run_multi_metric_planner(
        prepared,
        (2024, 1),
        3,
        {FIVE_PERCENT.id: 75.0},
        SharedPlanningParams(max_monthly_improve=4.0),
    )

    _assert_planner_dict_matches_metric_result(single, multi.metrics[FIVE_PERCENT.id])


@pytest.mark.parametrize(
    "weights,pct,target,horizon,kwargs,expected",
    [
        (
            pd.Series({1: 0.6, 2: 0.4}),
            pd.Series({1: 65.0, 2: 55.0}),
            75.0,
            3,
            {"max_monthly_improve": 4.0, "trajectory": "uniform"},
            {
                "current_chain": 61.0,
                "required_weighted": 14.0,
                "achievable_weighted": 10.8,
                "final_weighted": 71.8,
                "feasible": False,
            },
        ),
        (
            pd.Series({1: 0.25, 2: 0.25, 3: 0.5}),
            pd.Series({1: 70.0, 2: 60.0, 3: 40.0}),
            75.0,
            3,
            {
                "max_monthly_improve": 4.0,
                "trajectory": "front_loaded",
                "power": 2.0,
                "growth_factor": 0.5,
            },
            {
                "current_chain": 52.5,
                "required_weighted": 22.5,
                "achievable_weighted": 10.25,
                "final_weighted": 60.85267857142857,
                "feasible": False,
            },
        ),
        (
            pd.Series({1: 0.5, 2: 0.5}),
            pd.Series({1: 80.0, 2: 50.0}),
            70.0,
            2,
            {
                "max_monthly_improve": 5.0,
                "trajectory": "accelerated",
                "power": 2.0,
                "growth_factor": 0.5,
            },
            {
                "current_chain": 65.0,
                "required_weighted": 5.0,
                "achievable_weighted": 5.000000000000001,
                "final_weighted": 70.0,
                "feasible": True,
            },
        ),
    ],
)
def test_five_percent_golden_regression_via_orchestrator(
    weights, pct, target, horizon, kwargs, expected
):
    """Golden scenarios from test_planner_direction must match via orchestrator."""
    direct = StorePlanner(
        weights,
        pct,
        target_score=target,
        N_months=horizon,
        metric_spec=FIVE_PERCENT,
        **kwargs,
    ).plan()

    shared = SharedPlanningParams(
        trajectory=kwargs.get("trajectory", "uniform"),
        power=kwargs.get("power", 2.0),
        growth_factor=kwargs.get("growth_factor", 0.5),
        max_monthly_improve=kwargs.get("max_monthly_improve"),
    )
    prepared = _build_prepared_from_series(pct, weights=weights)
    multi = run_multi_metric_planner(
        prepared,
        (2024, 1),
        horizon,
        {FIVE_PERCENT.id: target},
        shared,
    )
    result = multi.metrics[FIVE_PERCENT.id]

    assert result.current_chain == pytest.approx(expected["current_chain"])
    assert result.required_change == pytest.approx(expected["required_weighted"])
    assert result.achievable_change == pytest.approx(expected["achievable_weighted"])
    assert result.final_chain == pytest.approx(expected["final_weighted"])
    assert result.feasible is expected["feasible"]

    pd.testing.assert_frame_equal(
        result.monthly_change,
        direct["monthly_improve"],
        check_dtype=False,
        check_index_type=False,
    )
    pd.testing.assert_frame_equal(
        result.store_end_of_period,
        direct["end_of_month_pct"],
        check_dtype=False,
        check_index_type=False,
    )


def test_invalid_tts_target_propagates(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)

    with pytest.raises(InsufficientDataError) as exc_info:
        run_multi_metric_planner(
            prepared,
            (2024, 1),
            3,
            {TTS.id: 6.0},
        )

    assert exc_info.value.app_error.error == "INVALID_TARGET"


def test_accepts_planning_params_as_shared_template(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    params = PlanningParams.for_metric(FIVE_PERCENT.id, n_months=2, max_monthly_improve=10.0)

    multi = run_multi_metric_planner(
        prepared,
        (2024, 1),
        2,
        {FIVE_PERCENT.id: params.target_score},
        params,
    )

    single, _ = run_planner_on_prepared(prepared, params, (2024, 1))
    _assert_planner_dict_matches_metric_result(single, multi.metrics[FIVE_PERCENT.id])
