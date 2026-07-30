import pandas as pd
import pytest

from models.errors import InsufficientDataError
from services.data_readiness import (
    validate_baseline,
    validate_loaded_kpis,
    validate_planning_input,
)
from services.data_service import _kpi_wide_to_prepared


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


def test_validate_loaded_kpis_rejects_empty():
    readiness = validate_loaded_kpis(pd.DataFrame())

    assert readiness.ready is False
    assert readiness.code == "DB_EMPTY"


def test_validate_loaded_kpis_accepts_populated_frame(sample_kpi_wide):
    readiness = validate_loaded_kpis(sample_kpi_wide)

    assert readiness.ready is True
    assert readiness.details["store_count"] == 3


def test_kpi_wide_to_prepared_uses_equal_weights(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    ref = (2024, 1)

    weights, pct = prepared.df_weights.loc[prepared.df_weights.index[:-1], ref], prepared.df_pct.loc[prepared.df_pct.index[:-1], ref]
    valid = pct.notna()

    assert pytest.approx(weights[valid].sum()) == 1.0
    assert pytest.approx(prepared.df_pct.loc["chain", ref]) == 70.0


def test_validate_baseline_rejects_missing_period(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)

    readiness = validate_baseline(prepared.df_pct, prepared.df_weights, (2025, 1))

    assert readiness.ready is False
    assert readiness.code == "NO_REFERENCE_PERIOD"


def test_validate_baseline_accepts_valid_period(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)

    readiness = validate_baseline(prepared.df_pct, prepared.df_weights, (2024, 1))

    assert readiness.ready is True
    assert readiness.details["stores_with_score"] == 3


def test_validate_planning_input_raises_via_helper(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    weights = prepared.df_weights.loc[:, (2024, 1)].iloc[:-1]
    pct = prepared.df_pct.loc[:, (2024, 1)].iloc[:-1]

    readiness = validate_planning_input(weights, pct, reference_year=2024, reference_month=1)

    assert readiness.ready is True


def test_validate_planning_input_not_ready():
    readiness = validate_planning_input(pd.Series(dtype=float), pd.Series(dtype=float))

    assert readiness.ready is False
    with pytest.raises(InsufficientDataError) as exc_info:
        readiness.raise_if_not_ready()

    assert exc_info.value.app_error.error == "NO_VALID_SCORES"
