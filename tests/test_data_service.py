import pytest

from services.data_service import (
    build_reference_display,
    get_available_months,
    get_available_years,
    get_chain_score,
    get_reference_series,
    load_and_prepare,
)


def test_load_and_prepare_computes_weights_and_scores(sample_excel_bytes):
    data = load_and_prepare(sample_excel_bytes)

    assert data.df_weights is not None
    assert data.df_pct is not None
    assert "chain" in data.df_weights.index
    assert pytest.approx(data.df_pct.loc[1, (2024, 1)]) == 70.0
    assert pytest.approx(data.df_weights.loc[1, (2024, 1)] + data.df_weights.loc[2, (2024, 1)] + data.df_weights.loc[3, (2024, 1)]) == 1.0


def test_get_available_years_and_months(sample_excel_bytes):
    data = load_and_prepare(sample_excel_bytes)

    assert get_available_years(data.df_weights) == [2024]
    assert get_available_months(data.df_weights, 2024) == [1, 2]


def test_build_reference_display(sample_excel_bytes):
    data = load_and_prepare(sample_excel_bytes)
    ref = (2024, 1)

    display = build_reference_display(data.df_weights, data.df_pct, ref)

    assert list(display.index) == [1, 2, 3]
    assert ("weights",) in display.columns.names or "weights" in display.columns.get_level_values(0)


def test_get_chain_score(sample_excel_bytes):
    data = load_and_prepare(sample_excel_bytes)
    ref = (2024, 1)

    score = get_chain_score(data.df_pct, ref)

    # store1=70%, store2=60%, store3=40% (80/200); weights 0.25, 0.25, 0.5 => 52.5
    assert pytest.approx(score) == 52.5


def test_get_reference_series_excludes_chain_row(sample_excel_bytes):
    data = load_and_prepare(sample_excel_bytes)
    ref = (2024, 1)

    weights, pct = get_reference_series(data.df_weights, data.df_pct, ref)

    assert "chain" not in weights.index
    assert len(weights) == 3
    assert pytest.approx(pct.loc[2]) == 60.0
