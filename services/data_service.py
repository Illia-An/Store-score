from typing import BinaryIO

import pandas as pd

from adapters.excel_adapter import read_store_excel
from models.types import PreparedData, Reference


def load_and_prepare(source: BinaryIO | str) -> PreparedData:
    """Load Excel data and compute store weights and scores."""
    df = read_store_excel(source)

    df_top_answers = df["TopAnswers"].copy()
    df_top_answers.loc["chain", :] = df_top_answers.sum()

    df_n_answers = df["CustSutisfDailyQuant"].copy()
    df_n_answers.loc["chain", :] = df_n_answers.sum()

    df_weights = df_n_answers / df_n_answers.loc["chain", :]
    df_pct = 100 * df_top_answers / df_n_answers

    return PreparedData(df=df, df_weights=df_weights, df_pct=df_pct)


def get_available_years(df_weights: pd.DataFrame) -> list[int]:
    return sorted(set(df_weights.columns.get_level_values("TheYear")))


def get_available_months(df_weights: pd.DataFrame, year: int) -> list[int]:
    return sorted(set(df_weights[year].columns.get_level_values("TheMonth")))


def build_reference_display(
    df_weights: pd.DataFrame, df_pct: pd.DataFrame, ref: Reference
) -> pd.DataFrame:
    df_weights_ref = df_weights.loc[:, ref].iloc[:-1]
    df_pct_ref = df_pct.loc[:, ref].iloc[:-1]
    return pd.concat([df_weights_ref, df_pct_ref], axis=1, keys=["weights", "top_scores_pct"])


def get_chain_score(df_pct: pd.DataFrame, ref: Reference) -> float:
    return float(df_pct.loc["chain", ref])


def get_reference_series(
    df_weights: pd.DataFrame, df_pct: pd.DataFrame, ref: Reference
) -> tuple[pd.Series, pd.Series]:
    weights = df_weights.loc[:, ref].iloc[:-1]
    pct = df_pct.loc[:, ref].iloc[:-1]
    return weights, pct
