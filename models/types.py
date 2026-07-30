"""Shared planning data types.

Migration strategy for multi-metric data
---------------------------------------
Historically the app assumed a single score matrix (``df_pct``) plus weights.
PR #2 introduces :class:`PreparedMetricData` so each KPI has its own values and
weights matrices, stored under :attr:`PreparedData.metrics`.

* **Why PreparedMetricData exists** — isolates one metric's matrices and
  :class:`~models.metrics.MetricSpec` so TTS (and future KPIs) can sit beside
  five_percent without sharing a single ``df_pct`` name.
* **Why metrics are stored separately** — different metrics may have different
  NaN masks / store sets per month; keeping separate weight matrices avoids
  silently forcing one metric's coverage onto another.
* **Why ``df_pct`` / ``df_weights`` remain** — temporary backward-compatible
  accessors that always resolve to ``five_percent``. Call sites (API, Streamlit,
  tests) keep working unchanged. Once all consumers use
  :meth:`PreparedData.get_metric`, those properties can be removed.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import pandas as pd

from models.metrics import DEFAULT_METRIC_ID, FIVE_PERCENT, MetricSpec

Reference = tuple[int, int]


@dataclass
class PreparedMetricData:
    """Planner-ready matrices for a single KPI.

    ``values`` and ``weights`` share the same index/columns shape: store rows
    plus a synthetic ``\"chain\"`` row; columns are ``(year, month)`` MultiIndex
    named ``TheYear`` / ``TheMonth``.
    """

    metric_spec: MetricSpec
    values: pd.DataFrame
    weights: pd.DataFrame
    metadata: dict[str, Any] = field(default_factory=dict)

    @property
    def metric_id(self) -> str:
        return self.metric_spec.id

    def baseline_series(self, ref: Reference) -> tuple[pd.Series, pd.Series]:
        """Return ``(weights, values)`` for ``ref``, excluding the chain row and NaNs."""
        weights = self.weights.loc[:, ref].iloc[:-1]
        values = self.values.loc[:, ref].iloc[:-1]
        valid = values.notna() & weights.notna()
        return weights[valid], values[valid]


@dataclass
class PreparedData:
    """Container for the raw source frame plus per-metric prepared matrices.

    Prefer :meth:`get_metric` / :attr:`metrics` for new code. ``df_pct`` and
    ``df_weights`` are compatibility shims for five_percent only.
    """

    df: pd.DataFrame
    metrics: dict[str, PreparedMetricData]

    def get_metric(self, metric_id: str = DEFAULT_METRIC_ID) -> PreparedMetricData:
        """Return prepared matrices for ``metric_id``.

        Raises:
            KeyError: If the metric was not prepared for this dataset.
        """
        try:
            return self.metrics[metric_id]
        except KeyError as exc:
            known = ", ".join(sorted(self.metrics)) or "(none)"
            raise KeyError(
                f"Metric {metric_id!r} not prepared. Available: {known}"
            ) from exc

    def has_metric(self, metric_id: str) -> bool:
        return metric_id in self.metrics

    @property
    def df_pct(self) -> pd.DataFrame:
        """Backward-compatible alias for five_percent values matrix."""
        return self.get_metric(FIVE_PERCENT.id).values

    @property
    def df_weights(self) -> pd.DataFrame:
        """Backward-compatible alias for five_percent weights matrix."""
        return self.get_metric(FIVE_PERCENT.id).weights

    @classmethod
    def from_metric_map(
        cls,
        df: pd.DataFrame,
        metrics: dict[str, PreparedMetricData],
    ) -> PreparedData:
        """Build :class:`PreparedData`, requiring five_percent for compat accessors."""
        if FIVE_PERCENT.id not in metrics:
            raise ValueError(
                f"PreparedData requires {FIVE_PERCENT.id!r} in metrics "
                "for backward-compatible df_pct / df_weights accessors"
            )
        return cls(df=df, metrics=metrics)


@dataclass
class PlanningParams:
    """Parameters passed to :class:`~domain.planner.StorePlanner`.

    Numeric defaults follow :data:`~models.metrics.FIVE_PERCENT`. Use
    :meth:`for_metric` to seed defaults from any registered metric (e.g. TTS).
    ``metric_id`` selects which prepared matrices and :class:`~models.metrics.MetricSpec`
    the planning service feeds into the shared planner.
    """

    target_score: float = FIVE_PERCENT.default_target
    n_months: int = 6
    max_monthly_improve: float = FIVE_PERCENT.default_monthly_cap
    priority_power: float = 1.0
    trajectory: str = "uniform"
    power: float = 2.0
    growth_factor: float = 0.5
    metric_id: str = DEFAULT_METRIC_ID

    @classmethod
    def for_metric(cls, metric_id: str, **overrides: Any) -> PlanningParams:
        """Build params with target / monthly cap defaults from the metric registry."""
        from models.metrics import get_metric

        spec = get_metric(metric_id)
        base = {
            "metric_id": spec.id,
            "target_score": spec.default_target,
            "max_monthly_improve": spec.default_monthly_cap,
        }
        base.update(overrides)
        return cls(**base)


@dataclass
class SharedPlanningParams:
    """Planning knobs shared across metrics in a multi-metric run.

    Per-metric ``target`` values and ``MetricSpec`` defaults (e.g. monthly cap)
    are applied when building :class:`PlanningParams` for each KPI.
    """

    priority_power: float = 1.0
    trajectory: str = "uniform"
    power: float = 2.0
    growth_factor: float = 0.5
    max_monthly_improve: float | None = None


@dataclass
class MetricPlanResult:
    """Typed outcome of planning one KPI.

    Field names align with API semantics while preserving planner matrices for
    export and visualization layers (PR #6+).
    """

    metric_id: str
    direction: str
    unit: str
    current_chain: float
    target: float
    required_change: float
    achievable_change: float
    final_chain: float
    feasible: bool
    store_end_of_period: pd.DataFrame
    monthly_change: pd.DataFrame


@dataclass
class MultiMetricPlanResult:
    """Unified result of independent per-metric planning runs."""

    ref: Reference
    n_months: int
    metrics: dict[str, MetricPlanResult]
