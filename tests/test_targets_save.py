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
    metric_type_label,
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


def test_save_plan_endpoint_saves_all_cached_metrics(prepared_data, monkeypatch):
    monkeypatch.setenv("API_PRELOAD_ON_STARTUP", "false")
    captured: list = []

    def fake_upsert(rows, **_kwargs):
        captured.extend(rows)
        return len(rows)

    monkeypatch.setattr(
        "services.targets_save_service.upsert_target_rows", fake_upsert
    )

    multi = run_multi_metric_planner(
        prepared_data=prepared_data,
        ref=(2024, 1),
        horizon=2,
        targets={"five_percent": 75.0, "tts": 4.5},
        params=SharedPlanningParams(max_monthly_improve=10.0),
    )
    serialized = serialize_multi_metric_plan_result(multi, prepared_data)
    body = {
        "reference_year": serialized.reference_year,
        "reference_month": serialized.reference_month,
        "n_months": serialized.n_months,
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
                ]
            }
            for metric_id, metric in serialized.metrics.items()
        },
    }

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
    assert {r["MetricType"] for r in captured} == {"5%", "tts"}
