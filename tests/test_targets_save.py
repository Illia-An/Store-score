"""Unit tests for TargetsByMetrics save mapping / API."""

from __future__ import annotations

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from api.dependencies import prepared_data_dependency
from api.main import create_app
from api.serializers import serialize_multi_metric_plan_result
from services.data_service import _kpi_wide_to_prepared
from services.multi_metric_planning_service import run_multi_metric_planner
from services.targets_save_service import (
    CachedMetricProjections,
    build_target_rows,
    build_target_rows_from_projections,
    metric_id_from_type,
    metric_type_label,
    reconstruct_metric_payloads,
)
from models.types import SharedPlanningParams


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


def test_metric_type_labels():
    assert metric_type_label("five_percent") == "5%"
    assert metric_type_label("tts") == "tts"
    assert metric_id_from_type("5%") == "five_percent"
    assert metric_id_from_type("tts") == "tts"


def test_build_target_rows_order_and_shape(prepared_data):
    multi = run_multi_metric_planner(
        prepared_data=prepared_data,
        ref=(2024, 1),
        horizon=2,
        targets={"five_percent": 75.0, "tts": 4.5},
        params=SharedPlanningParams(max_monthly_improve=10.0),
    )
    rows = build_target_rows(multi, prepared_data)

    # 3 stores × 2 metrics × (baseline month 0 + 2 plan months)
    assert len(rows) == 18

    # Store → Metric → Year → Month
    keys = [(r["StoreID"], r["MetricType"], r["Year"], r["Month"]) for r in rows]
    assert keys == sorted(
        keys, key=lambda k: (k[0], 0 if k[1] == "5%" else 1, k[2], k[3])
    )
    assert keys[0][0] == 1 and keys[0][1] == "5%"
    assert any(r["MetricType"] == "tts" and r["StoreID"] == 1 for r in rows)

    for row in rows:
        assert row["StoreWeight"] is not None
        assert row["EstimateValue"] is not None
        assert 1 <= row["Month"] <= 12


def test_build_from_projections_matches_domain_rows(prepared_data):
    multi = run_multi_metric_planner(
        prepared_data=prepared_data,
        ref=(2024, 1),
        horizon=2,
        targets={"five_percent": 75.0, "tts": 4.5},
        params=SharedPlanningParams(max_monthly_improve=10.0),
    )
    serialized = serialize_multi_metric_plan_result(multi, prepared_data)
    cached = {
        metric_id: CachedMetricProjections(projections=metric.projections)
        for metric_id, metric in serialized.metrics.items()
    }
    from_cache = build_target_rows_from_projections(
        cached, prepared_data, multi.ref
    )
    from_domain = build_target_rows(multi, prepared_data)
    assert len(from_cache) == len(from_domain)
    assert [(r["StoreID"], r["MetricType"], r["Year"], r["Month"]) for r in from_cache] == [
        (r["StoreID"], r["MetricType"], r["Year"], r["Month"]) for r in from_domain
    ]


def _save_body_from_serialized(serialized) -> dict:
    return {
        "reference_year": serialized.reference_year,
        "reference_month": serialized.reference_month,
        "n_months": serialized.n_months,
        "params": {
            "priority_power": 1.0,
            "trajectory": "uniform",
            "power": 2.0,
            "growth_factor": 0.5,
            "max_monthly_improve": 10.0,
        },
        "metrics": {
            metric_id: {
                "projections": [
                    {
                        "store_id": projection.store_id,
                        "months": [
                            {"year": m.year, "month": m.month, "score": m.score}
                            for m in projection.months
                        ],
                    }
                    for projection in metric.projections
                ],
                "target": metric.target,
                "current_chain": metric.current_chain,
                "required_change": metric.required_change,
                "final_chain": metric.final_chain,
                "feasible": metric.feasible,
            }
            for metric_id, metric in serialized.metrics.items()
        },
    }


class _FakeTxn:
    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False


class _FakeEngine:
    def begin(self):
        return _FakeTxn()

    def connect(self):
        return _FakeTxn()


def test_save_plan_endpoint_saves_all_cached_metrics(prepared_data, monkeypatch):
    monkeypatch.setenv("API_PRELOAD_ON_STARTUP", "false")
    captured: list = []
    snapshot: dict = {}

    def fake_upsert(rows, **_kwargs):
        captured.extend(rows)
        return len(rows)

    def fake_insert(_conn, header, metrics, estimates):
        snapshot["header"] = header
        snapshot["metrics"] = list(metrics)
        snapshot["estimates"] = list(estimates)
        return 42

    monkeypatch.setattr("services.targets_save_service.upsert_target_rows", fake_upsert)
    monkeypatch.setattr(
        "services.targets_save_service.insert_plan_run_snapshot", fake_insert
    )
    monkeypatch.setattr(
        "services.targets_save_service.get_targets_engine", lambda: _FakeEngine()
    )

    multi = run_multi_metric_planner(
        prepared_data=prepared_data,
        ref=(2024, 1),
        horizon=2,
        targets={"five_percent": 75.0, "tts": 4.5},
        params=SharedPlanningParams(max_monthly_improve=10.0),
    )
    serialized = serialize_multi_metric_plan_result(multi, prepared_data)
    body = _save_body_from_serialized(serialized)

    app = create_app()
    app.dependency_overrides[prepared_data_dependency] = lambda: prepared_data
    with TestClient(app) as client:
        response = client.post("/api/v1/plans/save", json=body)
    app.dependency_overrides.clear()

    assert response.status_code == 200
    payload = response.json()
    assert payload["rows_written"] == 18
    assert payload["metric_types"] == ["5%", "tts"]
    assert payload["store_count"] == 3
    assert payload["plan_run_id"] == 42
    assert {r["MetricType"] for r in captured} == {"5%", "tts"}
    assert snapshot["header"]["ReferenceYear"] == 2024
    assert snapshot["header"]["NMonths"] == 2
    assert snapshot["header"]["Trajectory"] == "uniform"
    assert snapshot["header"]["TrajectoryPower"] == 2.0
    assert {row["MetricType"] for row in snapshot["metrics"]} == {"5%", "tts"}
    assert len(snapshot["estimates"]) == 18


def test_latest_plan_endpoint_empty(monkeypatch):
    monkeypatch.setenv("API_PRELOAD_ON_STARTUP", "false")
    monkeypatch.setattr(
        "api.routers.plans.load_latest_plan_snapshot", lambda: None
    )
    app = create_app()
    with TestClient(app) as client:
        response = client.get("/api/v1/plans/latest")
    assert response.status_code == 200
    assert response.json() == {"plan": None}


def test_latest_plan_endpoint_reconstructs_cache(prepared_data, monkeypatch):
    monkeypatch.setenv("API_PRELOAD_ON_STARTUP", "false")
    from datetime import datetime

    from db.plan_runs import PlanRunSnapshot
    from db.targets import TargetRow

    snapshot = PlanRunSnapshot(
        plan_run_id=7,
        saved_at=datetime(2026, 8, 17, 12, 0, 0),
        reference_year=2024,
        reference_month=1,
        n_months=2,
        priority_power=1.5,
        trajectory="uniform",
        power=2.0,
        growth_factor=0.5,
        max_monthly_improve=10.0,
        metrics=(
            {
                "MetricType": "5%",
                "TargetValue": 75.0,
                "CurrentChain": 70.0,
                "RequiredChange": 5.0,
                "FinalChain": 74.0,
                "Feasible": False,
            },
        ),
        estimates=(
            TargetRow(
                MetricType="5%",
                StoreID=1,
                Year=2024,
                Month=1,
                StoreWeight=0.5,
                EstimateValue=70.0,
            ),
            TargetRow(
                MetricType="5%",
                StoreID=1,
                Year=2024,
                Month=2,
                StoreWeight=0.5,
                EstimateValue=72.0,
            ),
        ),
    )
    monkeypatch.setattr(
        "api.routers.plans.load_latest_plan_snapshot", lambda: snapshot
    )
    app = create_app()
    with TestClient(app) as client:
        response = client.get("/api/v1/plans/latest")
    assert response.status_code == 200
    body = response.json()
    plan = body["plan"]
    assert plan["plan_run_id"] == 7
    assert plan["n_months"] == 2
    assert plan["params"]["priority_power"] == 1.5
    five = plan["metrics"]["five_percent"]
    assert five["target"] == 75.0
    assert five["required_change"] == 5.0
    assert five["projections"][0]["months"][1]["score"] == 72.0
    assert five["store_end_of_period"]["1"]["0"] == 70.0
    assert five["store_end_of_period"]["1"]["1"] == 72.0
    assert five["monthly_change"]["1"]["1"] == 2.0


def test_reconstruct_metric_payloads_maps_tts():
    from datetime import datetime

    from db.plan_runs import PlanRunSnapshot
    from db.targets import TargetRow

    snapshot = PlanRunSnapshot(
        plan_run_id=1,
        saved_at=datetime(2026, 8, 17, 12, 0, 0),
        reference_year=2024,
        reference_month=1,
        n_months=1,
        priority_power=1.0,
        trajectory="uniform",
        power=2.0,
        growth_factor=0.5,
        max_monthly_improve=None,
        metrics=(
            {
                "MetricType": "tts",
                "TargetValue": 4.0,
                "CurrentChain": 5.0,
                "RequiredChange": 1.0,
                "FinalChain": 4.2,
                "Feasible": False,
            },
        ),
        estimates=(
            TargetRow(
                MetricType="tts",
                StoreID=2,
                Year=2024,
                Month=1,
                StoreWeight=None,
                EstimateValue=5.0,
            ),
        ),
    )
    payloads = reconstruct_metric_payloads(snapshot)
    assert set(payloads) == {"tts"}
    assert payloads["tts"]["direction"] == "lower_is_better"
    assert payloads["tts"]["unit"] == "min"
    assert payloads["tts"]["achievable_change"] == pytest.approx(0.8)
