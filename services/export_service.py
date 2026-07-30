"""Excel export for single-metric (legacy) and multi-metric planning results."""

from __future__ import annotations

import io
import re

import pandas as pd

from helper_functions import add_months
from models.metrics import MetricDirection, get_metric
from models.types import MetricPlanResult, MultiMetricPlanResult, Reference

_SUMMARY_SHEET = "Summary"
_LEGACY_PERFORMANCE_SHEET = "Store_Performance"
_LEGACY_SUMMARY_SHEET = "Results_Summary"


def format_projection_columns(
    end_of_month_pct: pd.DataFrame, ref: Reference
) -> pd.DataFrame:
    """Rename month-index columns to (year, month) tuples for display/export."""
    return end_of_month_pct.rename(
        columns={i: add_months(ref[0], ref[1], i) for i in end_of_month_pct.columns}
    ).round(1)


def _change_labels(direction: str) -> tuple[str, str]:
    """Direction-aware summary labels for required / achievable chain change."""
    if direction == MetricDirection.LOWER_IS_BETTER.value:
        return "Required Weighted Reduction", "Achievable Weighted Reduction"
    return "Required Weighted Increase", "Achievable Weighted Increase"


def _format_with_unit(value: float, unit: str) -> str:
    if unit == "%":
        return f"{value:.1f}%"
    return f"{value:.2f} {unit}"


def _safe_sheet_name(name: str, used: set[str]) -> str:
    """Excel sheet names: max 31 chars, no []:*?/\\."""
    cleaned = re.sub(r"[\[\]:*?/\\]", "_", name).strip() or "Metric"
    cleaned = cleaned[:31]
    base = cleaned
    suffix = 1
    while cleaned in used:
        tag = f"_{suffix}"
        cleaned = f"{base[: 31 - len(tag)]}{tag}"
        suffix += 1
    used.add(cleaned)
    return cleaned


def _metric_summary_rows(result: MetricPlanResult) -> list[tuple[str, object]]:
    """Key-value rows for one metric (direction-aware labels, units on values)."""
    required_label, achievable_label = _change_labels(result.direction)
    unit = result.unit
    return [
        ("Metric", result.metric_id),
        ("Unit", unit),
        ("Direction", result.direction),
        ("Current Weighted Average", _format_with_unit(result.current_chain, unit)),
        ("Target Weighted Average", _format_with_unit(result.target, unit)),
        (required_label, _format_with_unit(result.required_change, unit)),
        (achievable_label, _format_with_unit(result.achievable_change, unit)),
        ("Feasible", result.feasible),
        ("Final Weighted Average", _format_with_unit(result.final_chain, unit)),
    ]


def _write_metric_detail_sheet(
    writer: pd.ExcelWriter,
    sheet_name: str,
    result: MetricPlanResult,
    ref: Reference,
) -> None:
    """One metric sheet: summary block + store trajectories + monthly magnitudes."""
    summary_df = pd.DataFrame(_metric_summary_rows(result), columns=["Metric", "Value"])
    projections = format_projection_columns(result.store_end_of_period, ref)
    projections.index.name = "Store"
    monthly = result.monthly_change.round(3)
    monthly.index.name = "Store"

    summary_df.to_excel(writer, sheet_name=sheet_name, index=False, startrow=0)
    proj_start = len(summary_df) + 2
    writer.sheets[sheet_name].cell(row=proj_start, column=1, value="Store Trajectories")
    projections.to_excel(writer, sheet_name=sheet_name, startrow=proj_start)
    monthly_start = proj_start + len(projections) + 2
    writer.sheets[sheet_name].cell(row=monthly_start, column=1, value="Monthly Change Magnitudes")
    monthly.to_excel(writer, sheet_name=sheet_name, startrow=monthly_start)


def build_excel_bytes(
    end_of_month_pct: pd.DataFrame,
    results: dict,
    target_score: float,
) -> bytes:
    """Build a legacy single-metric Excel export (backward compatible).

    Sheets: ``Store_Performance``, ``Results_Summary`` with five_percent-style labels.
    """
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        end_of_month_pct.to_excel(writer, sheet_name=_LEGACY_PERFORMANCE_SHEET)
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
        results_df.to_excel(writer, sheet_name=_LEGACY_SUMMARY_SHEET, index=False)

    output.seek(0)
    return output.getvalue()


def build_multi_metric_excel_bytes(multi: MultiMetricPlanResult) -> bytes:
    """Export :class:`~models.types.MultiMetricPlanResult` to a multi-sheet workbook.

    Structure:

    * **Summary** — one row per metric with direction-aware change labels.
    * **<metric display name>** — per-metric summary, store trajectories, monthly magnitudes.
    """
    output = io.BytesIO()
    used_sheet_names: set[str] = set()

    summary_rows: list[dict[str, object]] = []
    for metric_id, result in multi.metrics.items():
        spec = get_metric(metric_id)
        required_label, achievable_label = _change_labels(result.direction)
        summary_rows.append(
            {
                "Metric": spec.display_name,
                "Metric ID": metric_id,
                "Unit": result.unit,
                "Direction": result.direction,
                "Current": result.current_chain,
                "Target": result.target,
                required_label: result.required_change,
                achievable_label: result.achievable_change,
                "Final": result.final_chain,
                "Feasible": result.feasible,
            }
        )

    with pd.ExcelWriter(output, engine="openpyxl") as writer:
        pd.DataFrame(summary_rows).to_excel(
            writer, sheet_name=_SUMMARY_SHEET, index=False
        )
        used_sheet_names.add(_SUMMARY_SHEET)

        for metric_id, result in multi.metrics.items():
            spec = get_metric(metric_id)
            sheet_name = _safe_sheet_name(spec.display_name, used_sheet_names)
            _write_metric_detail_sheet(writer, sheet_name, result, multi.ref)

    output.seek(0)
    return output.getvalue()


def export_multi_filename(ref: Reference) -> str:
    """Filename for multi-metric workbook downloads."""
    return f"store_planning_multi_{ref[0]}_{ref[1]:02d}.xlsx"
