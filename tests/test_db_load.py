import pandas as pd

from db.load import _pivot_kpi_long_to_wide


def test_pivot_kpi_long_to_wide_maps_columns():
    raw = pd.DataFrame(
        {
            "StoreID": [1, 1, 1, 1],
            "Year": [2024, 2024, 2024, 2024],
            "Month": [1, 1, 1, 1],
            "KPI": ["%5", "avg_serve_time_minutes", "svc_accuracy_dlvry", "svc_accuracy_wo_dlvry"],
            "KPI_Score": [71.5, 3.2, 1.1, 0.4],
        }
    )

    wide = _pivot_kpi_long_to_wide(raw)

    assert wide.loc[0, "5Percent"] == 71.5
    assert wide.loc[0, "TTS"] == 3.2
    assert wide.loc[0, "CustIssueDelivery"] == 1.1
    assert wide.loc[0, "CustIssueCounter"] == 0.4
