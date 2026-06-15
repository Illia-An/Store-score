import io

import pandas as pd

from helper_functions import add_months
from models.types import Reference


def format_projection_columns(
    end_of_month_pct: pd.DataFrame, ref: Reference
) -> pd.DataFrame:
    """Rename month-index columns to (year, month) tuples for display/export."""
    return end_of_month_pct.rename(
        columns={i: add_months(ref[0], ref[1], i) for i in end_of_month_pct.columns}
    ).round(1)


def build_excel_bytes(
    end_of_month_pct: pd.DataFrame,
    results: dict,
    target_score: float,
) -> bytes:
    """Build an Excel export with store projections and summary metrics."""
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        end_of_month_pct.to_excel(writer, sheet_name="Store_Performance")
        results_df = pd.DataFrame(
            {
                "Metric": [
                    "Current Weighted Average",
                    "Target Weighted Average",
                    "Required Weighted Increase",
                    "Achievable Weighted Increase",
                    "Feasible",
                    "Final Weighted Average",
                ],
                "Value": [
                    results["current_chain"],
                    target_score,
                    results["required_weighted"],
                    results["achievable_weighted"],
                    results["feasible"],
                    results["final_weighted"],
                ],
            }
        )
        results_df.to_excel(writer, sheet_name="Results_Summary", index=False)

    output.seek(0)
    return output.getvalue()
