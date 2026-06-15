import pytest

from models.types import PlanningParams
from services.data_service import load_and_prepare
from services.export_service import build_excel_bytes, format_projection_columns
from services.planning_service import run_planner


def test_end_to_end_pipeline(sample_excel_bytes):
    """Full pipeline: load data -> plan -> export."""
    data = load_and_prepare(sample_excel_bytes)
    ref = (2024, 1)

    weights = data.df_weights.loc[:, ref].iloc[:-1]
    pct = data.df_pct.loc[:, ref].iloc[:-1]

    params = PlanningParams(target_score=75.0, n_months=3)
    results = run_planner(weights, pct, params)

    formatted = format_projection_columns(results["end_of_month_pct"], ref)
    excel_bytes = build_excel_bytes(formatted, results, target_score=75.0)

    assert results["current_chain"] > 0
    assert isinstance(excel_bytes, bytes)
    assert len(excel_bytes) > 0
