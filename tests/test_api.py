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
            "TTS": [6.0, 5.8, 5.0, 4.9, 3.5, 3.4],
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
    """Legacy single-metric body still returns BC top-level fields + metrics map."""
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
    assert payload["metric_id"] == "five_percent"
    assert payload["unit"] == "%"
    assert payload["direction"] == "higher_is_better"
    assert len(payload["projections"]) == 3
    assert len(payload["chain_trajectory"]) == 3  # baseline month + n_months
    assert "five_percent" in payload["metrics"]
    assert payload["metrics"]["five_percent"]["target"] == 75.0
    assert payload["n_months"] == 2


def test_baseline_tts(client):
    response = client.get(
        "/api/v1/baseline",
        params={"year": 2024, "month": 1, "metric_id": "tts"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["metric_id"] == "tts"
    assert payload["unit"] == "min"
    assert payload["direction"] == "lower_is_better"
    assert payload["summary"]["stores_with_score"] == 3


def test_create_plan_tts(client):
    response = client.post(
        "/api/v1/plans",
        json={
            "metric_id": "tts",
            "reference_year": 2024,
            "reference_month": 1,
            "target_score": 4.5,
            "n_months": 3,
            "max_monthly_improve": 0.35,
            "growth_factor": 0.0,
        },
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["metric_id"] == "tts"
    assert payload["unit"] == "min"
    assert payload["direction"] == "lower_is_better"
    assert payload["summary"]["current_chain"] == pytest.approx((6.0 + 5.0 + 3.5) / 3)
    assert payload["summary"]["final_weighted"] <= payload["summary"]["target_score"] + 1e-6
    assert "tts" in payload["metrics"]


def test_create_plan_tts_rejects_target_above_current(client):
    response = client.post(
        "/api/v1/plans",
        json={
            "metric_id": "tts",
            "reference_year": 2024,
            "reference_month": 1,
            "target_score": 10.0,
            "n_months": 2,
            "max_monthly_improve": 0.35,
        },
    )
    # 10.0 is within MetricSpec ceiling (15) but above current chain → INVALID_TARGET
    assert response.status_code == 422
    payload = response.json()
    assert payload["error"] == "INVALID_TARGET"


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
    assert 'store_planning_results_2024_01.xlsx' in response.headers.get(
        "content-disposition", ""
    )


def test_export_plan_multi_metric(client):
    import io

    import pandas as pd

    response = client.post(
        "/api/v1/plans/export",
        json={
            "reference_year": 2024,
            "reference_month": 1,
            "horizon": 2,
            "targets": {"five_percent": 75.0, "tts": 4.5},
            "params": {"growth_factor": 0.0},
        },
    )
    assert response.status_code == 200
    assert 'store_planning_multi_2024_01.xlsx' in response.headers.get(
        "content-disposition", ""
    )
    sheets = pd.read_excel(io.BytesIO(response.content), sheet_name=None)
    assert "Summary" in sheets
    assert len(sheets) >= 3


# ---- PR #6 multi-metric contract ----


def test_create_plan_targets_five_percent_matches_legacy(client):
    legacy = client.post(
        "/api/v1/plans",
        json={
            "reference_year": 2024,
            "reference_month": 1,
            "metric_id": "five_percent",
            "target_score": 75.0,
            "n_months": 2,
            "max_monthly_improve": 10.0,
        },
    )
    modern = client.post(
        "/api/v1/plans",
        json={
            "reference_year": 2024,
            "reference_month": 1,
            "horizon": 2,
            "targets": {"five_percent": 75.0},
            "params": {"max_monthly_improve": 10.0},
        },
    )
    assert legacy.status_code == 200
    assert modern.status_code == 200
    leg = legacy.json()
    mod = modern.json()
    assert leg["summary"]["current_chain"] == pytest.approx(mod["summary"]["current_chain"])
    assert leg["summary"]["final_weighted"] == pytest.approx(mod["summary"]["final_weighted"])
    assert leg["summary"]["feasible"] is mod["summary"]["feasible"]
    assert leg["metrics"]["five_percent"]["required_change"] == pytest.approx(
        mod["metrics"]["five_percent"]["required_change"]
    )


def test_create_plan_multi_metric(client):
    response = client.post(
        "/api/v1/plans",
        json={
            "reference_year": 2024,
            "reference_month": 1,
            "horizon": 3,
            "targets": {"five_percent": 75.0, "tts": 4.5},
            "params": {"trajectory": "uniform", "growth_factor": 0.0},
        },
    )
    assert response.status_code == 200
    payload = response.json()
    assert set(payload["metrics"].keys()) == {"five_percent", "tts"}
    assert payload["n_months"] == 3
    assert payload["metrics"]["five_percent"]["unit"] == "%"
    assert payload["metrics"]["tts"]["unit"] == "min"
    assert payload["metrics"]["tts"]["direction"] == "lower_is_better"
    assert payload["metrics"]["five_percent"]["current_chain"] == pytest.approx(70.0)
    assert payload["metrics"]["tts"]["current_chain"] == pytest.approx((6.0 + 5.0 + 3.5) / 3)
    # Multi-metric: legacy top-level summary omitted
    assert payload["summary"] is None
    assert payload["metric_id"] is None
    # Matrices are JSON-serializable
    assert "1" in payload["metrics"]["five_percent"]["store_end_of_period"]
    assert "1" in payload["metrics"]["tts"]["monthly_change"]


def test_create_plan_unknown_metric(client):
    response = client.post(
        "/api/v1/plans",
        json={
            "reference_year": 2024,
            "reference_month": 1,
            "targets": {"unknown_metric": 50.0},
            "horizon": 2,
        },
    )
    assert response.status_code == 422
    payload = response.json()
    assert payload["error"] == "UNKNOWN_METRIC"


def test_create_plan_empty_targets(client):
    response = client.post(
        "/api/v1/plans",
        json={
            "reference_year": 2024,
            "reference_month": 1,
            "targets": {},
            "horizon": 2,
        },
    )
    assert response.status_code == 422
    payload = response.json()
    assert payload["error"] == "MISSING_TARGET"


def test_create_plan_invalid_tts_target_via_targets(client):
    response = client.post(
        "/api/v1/plans",
        json={
            "reference_year": 2024,
            "reference_month": 1,
            "targets": {"tts": 10.0},
            "horizon": 2,
        },
    )
    assert response.status_code == 422
    assert response.json()["error"] == "INVALID_TARGET"


def test_baseline_all_metrics(client):
    response = client.get(
        "/api/v1/baseline",
        params={"year": 2024, "month": 1, "all_metrics": True},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["ref"] == [2024, 1]
    assert set(payload["metrics"].keys()) == {"five_percent", "tts"}
    assert payload["metrics"]["five_percent"]["unit"] == "%"
    assert payload["metrics"]["five_percent"]["direction"] == "higher_is_better"
    assert payload["metrics"]["five_percent"]["value"] == pytest.approx(70.0)
    assert payload["metrics"]["tts"]["unit"] == "min"
    assert payload["metrics"]["tts"]["direction"] == "lower_is_better"
    assert payload["metrics"]["tts"]["value"] == pytest.approx((6.0 + 5.0 + 3.5) / 3)


def _monitoring_body_from_plan(client) -> dict:
    plan = client.post(
        "/api/v1/plans",
        json={
            "reference_year": 2024,
            "reference_month": 1,
            "horizon": 2,
            "targets": {"five_percent": 75.0},
            "params": {"max_monthly_improve": 10.0},
        },
    ).json()
    metric = plan["metrics"]["five_percent"]
    return {
        "reference_year": plan["reference_year"],
        "reference_month": plan["reference_month"],
        "n_months": plan["n_months"],
        "as_of_year": 2024,
        "as_of_month": 2,
        "metrics": {
            "five_percent": {
                "projections": metric["projections"],
                "target": metric["target"],
                "required_change": metric["required_change"],
                "chain_trajectory": metric["chain_trajectory"],
                "monthly_change": metric["monthly_change"],
            }
        },
    }


def test_monitoring_insights(client):
    body = _monitoring_body_from_plan(client)
    response = client.post("/api/v1/monitoring/insights", json=body)
    assert response.status_code == 200
    payload = response.json()
    assert payload["as_of_year"] == 2024
    assert payload["as_of_month"] == 2
    assert "five_percent" in payload["metrics"]
    metric = payload["metrics"]["five_percent"]
    assert metric["target"] == 75.0
    assert metric["summary"]["stores_evaluated"] == 3
    assert len(metric["stores"]) == 3


def test_monitoring_insights_rejects_empty_projections(client):
    response = client.post(
        "/api/v1/monitoring/insights",
        json={
            "reference_year": 2024,
            "reference_month": 1,
            "n_months": 2,
            "metrics": {
                "five_percent": {
                    "projections": [],
                    "target": 75.0,
                    "required_change": 5.0,
                }
            },
        },
    )
    assert response.status_code == 422
