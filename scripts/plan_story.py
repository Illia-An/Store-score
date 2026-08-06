"""SWD-style chain trajectory slide for business presentation.

Demo data (not a live MetricPlanResult): naive linear 70→75 vs
StorePlanner path ending at 75.2% in month 6.

Run:
    uv run python scripts/plan_story.py

Output:
    scripts/plan_story.png
"""

from __future__ import annotations

from pathlib import Path

import matplotlib.pyplot as plt

# Demo series for the slide (fixed story numbers).
MONTHS = ["M1", "M2", "M3", "M4", "M5", "M6"]
X = list(range(1, 7))
TARGET = 75.0
# Naive baseline: straight-line growth from 70 to 75 over 6 months.
NAIVE = [70.0 + (TARGET - 70.0) * (i / 5) for i in range(6)]
# StorePlanner story path: reaches above target in month 6.
PLANNER = [70.0, 71.0, 72.0, 73.0, 74.0, 75.2]

OUT_PATH = Path(__file__).resolve().parent / "plan_story.png"


def build_figure() -> plt.Figure:
    fig, ax = plt.subplots(figsize=(10, 5.5), dpi=150)

    # Action title (SWD): left-aligned takeaway, not a chart caption.
    fig.text(
        0.06,
        0.94,
        "План сети выполним: целевой показатель 75% достигается на 6-й месяц",
        fontsize=14,
        fontweight="bold",
        color="#222222",
        ha="left",
        va="top",
    )

    ax.plot(
        X,
        NAIVE,
        color="#888888",
        linewidth=1.5,
        solid_capstyle="round",
        zorder=2,
    )
    ax.plot(
        X,
        PLANNER,
        color="#0055D4",
        linewidth=3,
        solid_capstyle="round",
        zorder=3,
    )

    # Target reference (subtle).
    ax.axhline(TARGET, color="#BBBBBB", linewidth=1, linestyle="--", zorder=1)

    # Emphasize final planner point.
    ax.scatter([6], [PLANNER[-1]], s=80, color="#0055D4", zorder=4)
    ax.annotate(
        "75.2% (Цель достигнута)",
        xy=(6, PLANNER[-1]),
        xytext=(5.15, 77.2),
        fontsize=10,
        color="#0055D4",
        fontweight="bold",
        arrowprops={
            "arrowstyle": "-",
            "color": "#0055D4",
            "lw": 1,
        },
        ha="right",
        va="bottom",
    )

    # Direct labels at month 6 (no legend).
    ax.text(
        6.08,
        NAIVE[-1] - 0.35,
        "Линейный рост без плана",
        fontsize=9,
        color="#888888",
        va="top",
        ha="left",
    )
    ax.text(
        6.08,
        PLANNER[-1] + 0.15,
        "План StorePlanner",
        fontsize=9,
        color="#0055D4",
        fontweight="bold",
        va="bottom",
        ha="left",
    )
    ax.text(
        6.08,
        TARGET,
        "Цель 75%",
        fontsize=8,
        color="#888888",
        va="center",
        ha="left",
    )

    ax.set_xlim(0.7, 7.2)
    ax.set_ylim(65, 80)
    ax.set_xticks(X, MONTHS)
    ax.set_yticks([65, 70, 75, 80])
    ax.set_xlabel("Месяц горизонта", fontsize=10, color="#444444")
    ax.set_ylabel("Chain KPI Score (%)", fontsize=10, color="#444444")

    # Declutter: keep only a thin bottom spine; faint grid optional.
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_visible(False)
    ax.spines["bottom"].set_color("#CCCCCC")
    ax.spines["bottom"].set_linewidth(0.8)
    ax.tick_params(axis="both", colors="#555555", length=0)
    ax.yaxis.grid(True, color="#DDDDDD", alpha=0.2, linewidth=0.8)
    ax.set_axisbelow(True)

    fig.subplots_adjust(left=0.08, right=0.88, top=0.82, bottom=0.12)
    return fig


def main() -> None:
    fig = build_figure()
    fig.savefig(OUT_PATH, facecolor="white", bbox_inches="tight")
    plt.close(fig)
    print(f"Saved {OUT_PATH}")


if __name__ == "__main__":
    main()
