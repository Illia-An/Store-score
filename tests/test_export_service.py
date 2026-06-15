import io

import pandas as pd
import pytest

from services.export_service import build_excel_bytes, format_projection_columns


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
