import pandas as pd
import pytest

from models.metrics import FIVE_PERCENT, TTS
from models.types import PlanningParams, PreparedMetricData
from services.data_readiness import validate_prepared_metric
from services.data_service import (
    _kpi_wide_to_prepared,
    get_chain_score_for_metric,
    get_prepared_metric,
    get_reference_series_for_metric,
)
from services.planning_service import run_planner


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
            "TTS": [3.1, 3.0, 3.2, 3.1, 2.9, 2.8],
            "CustIssueDelivery": [1.0, 1.1, 1.2, 1.0, 0.9, 0.8],
            "CustIssueCounter": [0.5, 0.6, 0.7, 0.6, 0.4, 0.5],
        }
    )


def test_prepared_metric_data_creation():
    values = pd.DataFrame({(2024, 1): [70.0, 60.0]}, index=[1, 2])
    weights = pd.DataFrame({(2024, 1): [0.5, 0.5]}, index=[1, 2])
    values.columns.names = ["TheYear", "TheMonth"]
    weights.columns.names = ["TheYear", "TheMonth"]
    values.loc["chain"] = values.mean()
    weights.loc["chain"] = 1.0

    metric_data = PreparedMetricData(
        metric_spec=FIVE_PERCENT,
        values=values,
        weights=weights,
        metadata={"note": "unit-test"},
    )

    assert metric_data.metric_id == "five_percent"
    assert metric_data.metric_spec is FIVE_PERCENT
    assert metric_data.metadata["note"] == "unit-test"


def test_kpi_wide_prepares_five_percent_and_tts(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    ref = (2024, 1)

    assert set(prepared.metrics.keys()) == {"five_percent", "tts"}

    five = prepared.get_metric("five_percent")
    assert five.metric_spec is FIVE_PERCENT
    assert pytest.approx(five.values.loc["chain", ref]) == 70.0
    assert pytest.approx(five.values.loc[1, ref]) == 70.0

    tts = prepared.get_metric("tts")
    assert tts.metric_spec is TTS
    # mean(3.1, 3.2, 2.9) = 3.0666...
    assert pytest.approx(tts.values.loc["chain", ref]) == pytest.approx((3.1 + 3.2 + 2.9) / 3)
    assert pytest.approx(tts.values.loc[1, ref]) == 3.1
    assert pytest.approx(tts.weights.loc[1, ref] + tts.weights.loc[2, ref] + tts.weights.loc[3, ref]) == 1.0


def test_backward_compatible_df_pct_aliases_five_percent(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)

    assert prepared.df_pct is prepared.metrics["five_percent"].values
    assert prepared.df_weights is prepared.metrics["five_percent"].weights
    assert prepared.df_pct is not prepared.metrics["tts"].values


def test_metric_aware_helpers_and_registry_integration(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    ref = (2024, 1)

    five = get_prepared_metric(prepared, FIVE_PERCENT.id)
    tts = get_prepared_metric(prepared, TTS.id)
    assert five.metric_spec.column == "5Percent"
    assert tts.metric_spec.column == "TTS"

    weights, values = get_reference_series_for_metric(prepared, ref, TTS.id)
    assert len(weights) == 3
    assert pytest.approx(values.loc[2]) == 3.2
    assert pytest.approx(get_chain_score_for_metric(prepared, ref, TTS.id)) == pytest.approx(
        (3.1 + 3.2 + 2.9) / 3
    )


def test_validate_prepared_metric_for_tts(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    readiness = validate_prepared_metric(prepared.get_metric(TTS.id), (2024, 1))

    assert readiness.ready is True
    assert readiness.details["metric_id"] == "tts"


def test_planner_still_uses_five_percent_only(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    ref = (2024, 1)
    weights, pct = get_reference_series_for_metric(prepared, ref, FIVE_PERCENT.id)

    results = run_planner(
        weights,
        pct,
        PlanningParams(target_score=75.0, n_months=2, max_monthly_improve=10.0),
        ref=ref,
        df_weights=prepared.df_weights,
        df_pct=prepared.df_pct,
    )

    # Equal-weight chain for Jan: mean(70, 60, 80) = 70
    assert pytest.approx(results["current_chain"]) == 70.0
    assert results["end_of_month_pct"].loc[1, 0] == pytest.approx(70.0)
    # TTS matrices exist but were not fed into the planner
    assert prepared.has_metric(TTS.id)
