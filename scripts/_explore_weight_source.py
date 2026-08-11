"""Diagnose report StoreId coverage and best McWeb_Survey question vs AP."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import text

from db.connection import get_engine


def main() -> None:
    engine = get_engine()
    with engine.connect() as conn:
        print("=== Report rows for StoreId=1 / TheYear=2025 ===")
        rows = conn.execute(
            text(
                """
                SELECT TOP 5
                    SaleDate, StoreId, TheYear, TheMonth, IsLastDayInMonth,
                    CustSurveyAnswersCountDaily, CustSurveyTopAnswersCountDaily,
                    CustSurveyAnswersCountMonthly, CustSurveyTopAnswersCountMonthly
                FROM MC.dbo.Tbl_DailySalesReport_20260609
                WHERE StoreId = 1 AND TheYear = 2025
                ORDER BY SaleDate DESC
                """
            )
        ).mappings().fetchall()
        for row in rows:
            print(dict(row))

        print("=== Report: any survey counts > 0? ===")
        stats = conn.execute(
            text(
                """
                SELECT
                    COUNT_BIG(*) AS rows_total,
                    SUM(CASE WHEN CustSurveyAnswersCountDaily > 0 THEN 1 ELSE 0 END) AS daily_pos,
                    SUM(CASE WHEN CustSurveyAnswersCountMonthly > 0 THEN 1 ELSE 0 END) AS monthly_pos,
                    MAX(SaleDate) AS max_with_any
                FROM MC.dbo.Tbl_DailySalesReport_20260609
                WHERE CustSurveyAnswersCountDaily > 0
                   OR CustSurveyAnswersCountMonthly > 0
                """
            )
        ).mappings().first()
        print(dict(stats) if stats else None)

        print("=== Distinct StoreId sample ===")
        stores = conn.execute(
            text(
                """
                SELECT TOP 20 StoreId, COUNT_BIG(*) AS c
                FROM MC.dbo.Tbl_DailySalesReport_20260609
                GROUP BY StoreId
                ORDER BY StoreId
                """
            )
        ).fetchall()
        print(stores)

        print("=== Match McWeb question pct to AP store1 2025-8 ===")
        # Already close: Q10012 ~72.59 vs 73.09. Try filters: unique surveys by Code
        for qid in [10012, 10009, 10008, 10007, 10005, 10010]:
            for store, year, month in [(1, 2025, 8), (2, 2025, 8), (108, 2025, 8)]:
                survey = conn.execute(
                    text(
                        """
                        SELECT
                            COUNT_BIG(*) AS n,
                            SUM(CASE WHEN Answer_Value = 5 THEN 1 ELSE 0 END) AS top5,
                            100.0 * SUM(CASE WHEN Answer_Value = 5 THEN 1 ELSE 0 END)
                                / NULLIF(COUNT_BIG(*), 0) AS pct
                        FROM AP.dbo.McWeb_Survey
                        WHERE PrintStore = :store
                          AND Question_ID = :qid
                          AND YEAR(PrintDate) = :y
                          AND MONTH(PrintDate) = :m
                        """
                    ),
                    {"store": store, "qid": qid, "y": year, "m": month},
                ).mappings().first()
                ap = conn.execute(
                    text(
                        """
                        SELECT KPI_Score
                        FROM AP.dbo.T_KPITrendAlerts
                        WHERE KPI = :kpi AND StoreID_external = :store
                          AND [year] = :y AND [month] = :m
                        """
                    ),
                    {"kpi": "%5", "store": store, "y": year, "m": month},
                ).scalar()
                s = dict(survey) if survey else {}
                diff = None
                if ap is not None and s.get("pct") is not None:
                    diff = float(s["pct"]) - float(ap)
                if store == 1:
                    print(f"Q{qid} store{store} {year}-{month}: survey={s} AP={ap} diff={diff}")
            # summary MAD across 3 stores for this question
            mad = []
            for store, year, month in [(1, 2025, 8), (2, 2025, 8), (108, 2025, 8)]:
                survey = conn.execute(
                    text(
                        """
                        SELECT 100.0 * SUM(CASE WHEN Answer_Value = 5 THEN 1 ELSE 0 END)
                                   / NULLIF(COUNT_BIG(*), 0) AS pct
                        FROM AP.dbo.McWeb_Survey
                        WHERE PrintStore = :store AND Question_ID = :qid
                          AND YEAR(PrintDate) = :y AND MONTH(PrintDate) = :m
                        """
                    ),
                    {"store": store, "qid": qid, "y": year, "m": month},
                ).scalar()
                ap = conn.execute(
                    text(
                        """
                        SELECT KPI_Score FROM AP.dbo.T_KPITrendAlerts
                        WHERE KPI = :kpi AND StoreID_external = :store
                          AND [year] = :y AND [month] = :m
                        """
                    ),
                    {"kpi": "%5", "store": store, "y": year, "m": month},
                ).scalar()
                if survey is not None and ap is not None:
                    mad.append(abs(float(survey) - float(ap)))
            if mad:
                print(f"  Q{qid} mean abs diff over 3 stores: {sum(mad)/len(mad):.3f}")


if __name__ == "__main__":
    main()
