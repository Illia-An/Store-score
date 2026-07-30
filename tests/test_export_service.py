import io

import pandas as pd
import pytest

from models.metrics import FIVE_PERCENT, TTS
from models.types import MetricPlanResult
from services.data_service import _kpi_wide_to_prepared
from services.export_service import (
    build_excel_bytes,
    build_multi_metric_excel_bytes,
    export_multi_filename,
    format_projection_columns,
)
from services.multi_metric_planning_service import run_multi_metric_planner


@pytest.fixture
def sample_results():
    end_of_month_pct = pd.DataFrame(
        {0: [65.0, 55.0], 1: [67.0, 57.0]},
        index=[1, 2],
    )
    results = {
        "current_chain": 61.0,
        "required_weighted": 14.0,
        "achievable_weighted": 10.0,
        "feasible": False,
        "final_weighted": 71.0,
    }
    return end_of_month_pct, results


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


def test_format_projection_columns(sample_results):
    end_of_month_pct, _ = sample_results
    ref = (2024, 10)

    formatted = format_projection_columns(end_of_month_pct, ref)

    assert (2024, 10) in formatted.columns
    assert (2024, 11) in formatted.columns
    assert formatted[(2024, 10)].loc[1] == pytest.approx(65.0)


def test_build_excel_bytes_creates_valid_workbook(sample_results):
    end_of_month_pct, results = sample_results
    ref = (2024, 10)
    formatted = format_projection_columns(end_of_month_pct, ref)

    excel_bytes = build_excel_bytes(formatted, results, target_score=75.0)

    assert isinstance(excel_bytes, bytes)
    assert len(excel_bytes) > 0

    sheets = pd.read_excel(io.BytesIO(excel_bytes), sheet_name=None)
    assert "Store_Performance" in sheets
    assert "Results_Summary" in sheets
    assert len(sheets["Results_Summary"]) == 6
    assert sheets["Results_Summary"]["Metric"].iloc[2] == "Required Weighted Increase"


def test_build_multi_metric_excel_bytes_creates_summary_and_metric_sheets(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    ref = (2024, 1)
    multi = run_multi_metric_planner(
        prepared,
        ref,
        horizon=2,
        targets={FIVE_PERCENT.id: 75.0, TTS.id: 4.5},
    )

    excel_bytes = build_multi_metric_excel_bytes(multi)
    sheets = pd.read_excel(io.BytesIO(excel_bytes), sheet_name=None)

    assert "Summary" in sheets
    assert len(sheets) == 3  # Summary + 5% + TTS
    summary = sheets["Summary"]
    assert set(summary["Metric ID"]) == {FIVE_PERCENT.id, TTS.id}
    assert "Required Weighted Increase" in summary.columns
    assert "Required Weighted Reduction" in summary.columns


def test_multi_metric_detail_sheet_has_direction_aware_labels(sample_kpi_wide):
    prepared = _kpi_wide_to_prepared(sample_kpi_wide)
    multi = run_multi_metric_planner(
        prepared,
        (2024, 1),
        horizon=2,
        targets={TTS.id: 4.5},
    )
    excel_bytes = build_multi_metric_excel_bytes(multi)
    sheets = pd.read_excel(io.BytesIO(excel_bytes), sheet_name=None)

    # TTS display name sheet (sanitized from "TTS")
    tts_sheet = sheets["TTS"]
    metric_col = tts_sheet["Metric"].dropna().astype(str)
    assert any("Required Weighted Reduction" in v for v in metric_col)


def test_export_multi_filename():
    assert export_multi_filename((2024, 3)) == "store_planning_multi_2024_03.xlsx"


def test_metric_summary_rows_unit_formatting():
    from services.export_service import _metric_summary_rows

    result = MetricPlanResult(
        metric_id=TTS.id,
        direction=TTS.direction.value,
        unit=TTS.unit,
        current_chain=5.0,
        target=4.5,
        required_change=0.5,
        achievable_change=0.4,
        final_chain=4.6,
        feasible=False,
        store_end_of_period=pd.DataFrame({0: [5.0]}, index=[1]),
        monthly_change=pd.DataFrame({1: [0.1]}, index=[1]),
    )
    rows = dict(_metric_summary_rows(result))
    assert rows["Unit"] == "min"
    assert "min" in rows["Current Weighted Average"]
    assert "Required Weighted Reduction" in rows
