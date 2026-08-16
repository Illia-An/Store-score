"""Unit tests for plan-centric monitoring domain logic."""

from __future__ import annotations

import pytest

from domain.monitoring import (
    classify_signal,
    compute_deviation_trend,
    compute_plan_band,
    direction_aware_deviation,
    direction_aware_improvement,
    evaluate_metric_monitoring,
    resolve_evaluate_months,
)
from domain.monitoring_types import MonitoringParams, MonitoringSignal
from models.metrics import FIVE_PERCENT, TTS


def test_direction_aware_deviation_five_percent():
    assert direction_aware_deviation(72.0, 70.0, FIVE_PERCENT) == pytest.approx(2.0)
    assert direction_aware_deviation(68.0, 70.0, FIVE_PERCENT) == pytest.approx(-2.0)


def test_direction_aware_deviation_tts():
    assert direction_aware_deviation(4.5, 5.0, TTS) == pytest.approx(0.5)
    assert direction_aware_deviation(5.5, 5.0, TTS) == pytest.approx(-0.5)


def test_direction_aware_improvement_tts():
    assert direction_aware_improvement(6.0, 5.0, TTS) == pytest.approx(1.0)
    assert direction_aware_improvement(5.0, 6.0, TTS) == pytest.approx(-1.0)


def test_resolve_evaluate_months_intersection():
    plan = [(2024, 1), (2024, 2), (2024, 3)]
    actual = {(2024, 1), (2024, 2)}
    months = resolve_evaluate_months(plan, actual, (2024, 2), history_months=6)
    assert months == [(2024, 1), (2024, 2)]


def test_compute_plan_band():
    band = compute_plan_band([-1.0, 0.0, 1.0, 2.0], band_k=2.0)
    assert band is not None
    assert band.mean == pytest.approx(0.5)
    assert band.low == pytest.approx(band.mean - 2 * band.std)


def test_compute_deviation_trend_requires_three_months():
    series = [((2024, 1), -1.0), ((2024, 2), 0.0)]
    slope, used = compute_deviation_trend(series, trend_window=3)
    assert slope is None
    assert used == 2


def test_compute_deviation_trend_with_three_months():
    series = [((2024, 1), -2.0), ((2024, 2), -1.0), ((2024, 3), 0.0)]
    slope, used = compute_deviation_trend(series, trend_window=3)
    assert used == 3
    assert slope == pytest.approx(1.0)


def test_classify_signal_insufficient_history():
    assert (
        classify_signal(-1.0, None, trend_months_used=1, trend_window=3, band=None)
        is MonitoringSignal.INSUFFICIENT_HISTORY
    )


def test_classify_signal_behind_and_ahead():
    band = compute_plan_band([0.0, 0.0, 0.0], band_k=2.0)
    assert (
        classify_signal(-0.5, 0.0, trend_months_used=3, trend_window=3, band=band)
        is MonitoringSignal.BEHIND_PLAN
    )
    assert (
        classify_signal(0.5, 0.0, trend_months_used=3, trend_window=3, band=band)
        is MonitoringSignal.AHEAD_OF_PLAN
    )


def _evaluate_fixture(*, metric_spec=FIVE_PERCENT, as_of=(2024, 2)):
    ref = (2024, 1)
    plan_months = [ref, (2024, 2), (2024, 3)]
    planned = {
        1: {ref: 70.0, (2024, 2): 72.0, (2024, 3): 74.0},
        2: {ref: 60.0, (2024, 2): 63.0, (2024, 3): 66.0},
    }
    actual = {
        1: {ref: 70.0, (2024, 2): 69.0},
        2: {ref: 60.0, (2024, 2): 65.0},
    }
    return evaluate_metric_monitoring(
        metric_spec=metric_spec,
        target=75.0,
        required_change=5.0,
        ref=ref,
        as_of=as_of,
        plan_months=plan_months,
        planned_by_store=planned,
        actual_by_store=actual,
        chain_planned={ref: 65.0, (2024, 2): 67.5},
        chain_actual={ref: 65.0, (2024, 2): 67.0},
        weights={1: 0.5, 2: 0.5},
        monthly_change={
            1: {1: 2.0, 2: 2.0},
            2: {1: 3.0, 2: 3.0},
        },
        params=MonitoringParams(trend_window=3, band_history_months=6, rank_limit=5),
    )


def test_store_ahead_and_behind_plan():
    result = _evaluate_fixture()
    by_id = {row.store_id: row for row in result.stores}
    assert by_id[1].latest is not None
    assert by_id[1].latest.deviation == pytest.approx(-3.0)
    assert by_id[1].signal is MonitoringSignal.INSUFFICIENT_HISTORY
    assert by_id[2].latest.deviation == pytest.approx(2.0)


def test_tts_monitoring_direction():
    ref = (2024, 1)
    result = evaluate_metric_monitoring(
        metric_spec=TTS,
        target=4.0,
        required_change=1.0,
        ref=ref,
        as_of=(2024, 2),
        plan_months=[ref, (2024, 2)],
        planned_by_store={1: {ref: 6.0, (2024, 2): 5.5}},
        actual_by_store={1: {ref: 6.0, (2024, 2): 5.0}},
        chain_planned={ref: 6.0, (2024, 2): 5.5},
        chain_actual={ref: 6.0, (2024, 2): 5.0},
        weights={1: 1.0},
        monthly_change={1: {1: 0.5}},
        params=MonitoringParams(trend_window=3, band_history_months=2),
    )
    row = result.stores[0]
    assert row.latest is not None
    assert row.latest.deviation == pytest.approx(0.5)
    assert row.merit is not None
    assert row.merit.value == pytest.approx(1.0)


def test_missing_actual_month_skipped():
    result = _evaluate_fixture(as_of=(2024, 2))
    assert (2024, 3) not in result.evaluate_months
    assert result.summary.stores_evaluated == 2


def test_rankings_populated():
    result = _evaluate_fixture()
    assert isinstance(result.rankings.worst_on_plan, list)
    assert isinstance(result.rankings.top_contributors, list)
