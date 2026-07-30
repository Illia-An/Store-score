import pandas as pd
import pytest

from models.errors import InsufficientDataError
from services.data_service import load_and_prepare_from_db


@pytest.fixture
def sample_kpi_wide() -> pd.DataFrame:
    return pd.DataFrame(
        {
            "StoreID": [1, 1, 2, 2],
            "Year": [2024, 2024, 2024, 2024],
            "Month": [1, 2, 1, 2],
            "YearMonth": pd.to_datetime(["2024-01-01", "2024-02-01", "2024-01-01", "2024-02-01"]),
            "5Percent": [70.0, 72.0, 60.0, 65.0],
            "TTS": [3.1, 3.0, 3.2, 3.1],
            "CustIssueDelivery": [1.0, 1.1, 1.2, 1.0],
            "CustIssueCounter": [0.5, 0.6, 0.7, 0.6],
        }
    )


def test_load_and_prepare_from_db_uses_connection(monkeypatch, sample_kpi_wide):
    expected_connection = object()

    def fake_loader(*, engine=None, connection=None, store_id_max=None):
        assert connection is expected_connection
        return sample_kpi_wide.copy()

    monkeypatch.setattr("services.data_service.load_store_month_kpis", fake_loader)

    prepared = load_and_prepare_from_db(connection=expected_connection)  # type: ignore[arg-type]

    assert prepared.df_pct is not None
    assert "chain" in prepared.df_pct.index


def test_load_and_prepare_from_db_raises_on_empty(monkeypatch):
    monkeypatch.setattr(
        "services.data_service.load_store_month_kpis",
        lambda **kwargs: pd.DataFrame(),
    )

    with pytest.raises(InsufficientDataError) as exc_info:
        load_and_prepare_from_db(connection=object())  # type: ignore[arg-type]

    assert exc_info.value.app_error.error == "DB_EMPTY"
