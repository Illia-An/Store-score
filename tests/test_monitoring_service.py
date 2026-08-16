"""Service-layer tests for plan-centric monitoring."""

from __future__ import annotations

import pandas as pd
import pytest

from domain.monitoring_types import MonitoringParams
from models.errors import InsufficientDataError
from models.metrics import FIVE_PERCENT
from models.types import PreparedData, PreparedMetricData
from services.monitoring_service import MetricPlanPayload, MonitoringRequestPayload, evaluate_plan_monitoring


def _month_score(year: int, month: int, score: float):
    from types import SimpleNamespace

    return SimpleNamespace(year=year, month=month, score=score)


def _projection(store_id: int, months: list):
    from types import SimpleNamespace

    return SimpleNamespace(store_id=store_id, months=months)


def _build_prepared(ref=(2024, 1)) -> PreparedData:
    values = pd.DataFrame(
        {
            (2024, 1): [70.0, 60.0, 80.0, 70.0],
            (2024, 2): [72.0, 65.0, 82.0, 73.0],
        },
        index=[1, 2, 3, "chain"],
    )
    values.columns = pd.MultiIndex.from_tuples(values.columns, names=["TheYear", "TheMonth"])
    weights = pd.DataFrame(
        {
            ref: [1 / 3, 1 / 3, 1 / 3, 1.0],
            (2024, 2): [1 / 3, 1 / 3, 1 / 3, 1.0],
        },
        index=[1, 2, 3, "chain"],
    )
    weights.columns = pd.MultiIndex.from_tuples(weights.columns, names=["TheYear", "TheMonth"])
    metric_data = PreparedMetricData(metric_spec=FIVE_PERCENT, values=values, weights=weights)
    return PreparedData.from_metric_map(df=pd.DataFrame(), metrics={FIVE_PERCENT.id: metric_data})


def test_evaluate_plan_monitoring_happy_path():
    prepared = _build_prepared()
    payload = MonitoringRequestPayload(
        reference_year=2024,
        reference_month=1,
        n_months=2,
        as_of_year=2024,
        as_of_month=2,
        metrics={
            FIVE_PERCENT.id: MetricPlanPayload(
                projections=[
                    _projection(
                        1,
                        [
                            _month_score(2024, 1, 70.0),
                            _month_score(2024, 2, 71.0),
                        ],
                    ),
                    _projection(
                        2,
                        [
                            _month_score(2024, 1, 60.0),
                            _month_score(2024, 2, 62.0),
                        ],
                    ),
                ],
                target=75.0,
                required_change=5.0,
                chain_trajectory=[
                    _month_score(2024, 1, 70.0),
                    _month_score(2024, 2, 71.0),
                ],
                monthly_change={"1": {"1": 1.0}, "2": {"1": 2.0}},
            )
        },
        params=MonitoringParams(trend_window=3, band_history_months=6),
    )
    result = evaluate_plan_monitoring(prepared, payload)
    assert result.as_of == (2024, 2)
    metric = result.metrics[FIVE_PERCENT.id]
    assert metric.summary.stores_evaluated >= 2
    assert metric.chain.actual_at_as_of == pytest.approx(73.0)


def test_evaluate_plan_monitoring_missing_projections():
    prepared = _build_prepared()
    payload = MonitoringRequestPayload(
        reference_year=2024,
        reference_month=1,
        n_months=2,
        as_of_year=None,
        as_of_month=None,
        metrics={
            FIVE_PERCENT.id: MetricPlanPayload(
                projections=[],
                target=75.0,
                required_change=5.0,
            )
        },
    )
    with pytest.raises(InsufficientDataError) as exc:
        evaluate_plan_monitoring(prepared, payload)
    assert exc.value.app_error.error == "MISSING_PLAN"
