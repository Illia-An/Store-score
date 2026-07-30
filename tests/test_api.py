import os

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from api.dependencies import prepared_data_dependency
from api.main import create_app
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


@pytest.fixture
def prepared_data(sample_kpi_wide):
    return _kpi_wide_to_prepared(sample_kpi_wide)


@pytest.fixture
def client(prepared_data, monkeypatch):
    monkeypatch.setenv("API_PRELOAD_ON_STARTUP", "false")
    app = create_app()
    app.dependency_overrides[prepared_data_dependency] = lambda: prepared_data
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_health(client):
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_reference_periods(client):
    response = client.get("/api/v1/baseline/reference-periods")
    assert response.status_code == 200
    payload = response.json()
    assert payload["years"] == [2024]
    assert payload["months_by_year"]["2024"] == [1, 2]


def test_baseline(client):
    response = client.get("/api/v1/baseline", params={"year": 2024, "month": 1})
    assert response.status_code == 200
    payload = response.json()
    assert payload["reference_year"] == 2024
    assert payload["reference_month"] == 1
    assert payload["summary"]["stores_with_score"] == 3
    assert len(payload["stores"]) == 3


def test_baseline_returns_422_for_missing_period(client):
    response = client.get("/api/v1/baseline", params={"year": 2099, "month": 1})
    assert response.status_code == 422
    payload = response.json()
    assert payload["error"] == "NO_REFERENCE_PERIOD"


def test_create_plan(client):
    response = client.post(
        "/api/v1/plans",
        json={
            "reference_year": 2024,
            "reference_month": 1,
            "target_score": 75.0,
            "n_months": 2,
            "max_monthly_improve": 10.0,
        },
    )
    assert response.status_code == 200
    payload = response.json()
    assert "summary" in payload
    assert len(payload["projections"]) == 3
    assert len(payload["chain_trajectory"]) == 3  # baseline month + n_months


def test_export_plan(client):
    response = client.post(
        "/api/v1/plans/export",
        json={
            "reference_year": 2024,
            "reference_month": 1,
            "target_score": 75.0,
            "n_months": 2,
        },
    )
    assert response.status_code == 200
    assert (
        response.headers["content-type"]
        == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert len(response.content) > 0
