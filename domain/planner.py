"""Store improvement planning with metric-direction support.

Direction model
---------------
All allocation works in **positive improvement magnitudes** (how much to move a
store toward a better outcome). :class:`~models.metrics.MetricSpec.direction`
controls how those magnitudes relate to raw metric values:

HIGHER_IS_BETTER (five_percent today)
    * Worse than target: ``value < target``; gap = ``target - value``
    * Beyond-target room: toward ``ceiling`` (was hardcoded 100)
    * Apply change: ``value + magnitude``
    * Feasible: ``final_chain >= target``
    * ``required_weighted``: ``target - current_chain``

LOWER_IS_BETTER (TTS / Time To Serve)
    * Worse than target: ``value > target``; gap = ``value - target``
    * Beyond-target room: toward ``floor`` (further reductions for already-fast stores)
    * Apply change: ``value - magnitude`` (reductions)
    * Feasible: ``final_chain <= target``
    * ``required_weighted``: ``current_chain - target``
    * Capacity per store: ``min(gap, max_monthly_improve * N_months)`` using
      :class:`~models.metrics.MetricSpec` floor / ceiling / monthly cap — never
      hardcoded business constants in the algorithm

Capacity / priority / trajectory
--------------------------------
* **Capacity** — per-store max total magnitude over ``N_months``, from gap to
  target and optional beyond-target room (``growth_factor``).
* **Priority** — favors stores farther on the *worse* side of target
  (``weight * gap ** power``), with a reduced beyond-target share.
* **Trajectory** — splits each store's total magnitude across months
  (direction-agnostic weights summing to 1).
* **Floor / ceiling** — from :class:`~models.metrics.MetricSpec`; used for
  beyond-target room and clipping after each applied change.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from models.metrics import FIVE_PERCENT, MetricDirection, MetricSpec

# ---------------- Utility functions ----------------

def make_trajectory_weights(N_months, mode='uniform', power=2.0):
    """
    Generate monthly weight distribution for allocation strategies.

    Creates an array of length N_months that sums to 1, representing the fraction
    of total allocation to assign to each month based on the specified mode.

    Parameters:
    -----------
    N_months : int
        Number of months to generate weights for
    mode : str, default='uniform'
        Distribution strategy: 'uniform', 'front_loaded', or 'accelerated'
    power : float, default=2.0
        Power to use for front_loaded or accelerated modes

    Returns:
    --------
    numpy.ndarray
        Array of weights summing to 1.0

    Raises:
    -------
    ValueError
        If mode is not one of the allowed values
    """
    m = np.arange(1, N_months + 1)
    if mode == 'uniform':
        w = np.ones_like(m, dtype=float)
    elif mode == 'front_loaded':
        w = (N_months - m + 1) ** power
    elif mode == 'accelerated':
        w = m ** power
    else:
        raise ValueError("mode must be one of 'uniform','front_loaded','accelerated'")
    return w / w.sum()


def normalize_weights(weights: pd.Series) -> pd.Series:
    """
    Normalize a pandas Series of weights to sum to 1.0.

    Parameters:
    -----------
    weights : pd.Series
        Input weights to normalize

    Returns:
    --------
    pd.Series
        Normalized weights that sum to 1.0
    """
    w = weights.astype(float).copy()
    if not np.isclose(w.sum(), 1.0):
        w /= w.sum()
    return w


# ---------------- Direction helpers ----------------

def _is_higher_better(metric_spec: MetricSpec) -> bool:
    return metric_spec.direction is MetricDirection.HIGHER_IS_BETTER


def _bound_toward_better(metric_spec: MetricSpec) -> float:
    """Endpoint past the target that beyond-target stores may still move toward."""
    if _is_higher_better(metric_spec):
        if metric_spec.ceiling is None:
            raise ValueError(f"{metric_spec.id}: ceiling is required for HIGHER_IS_BETTER")
        return float(metric_spec.ceiling)
    return float(metric_spec.floor)


def distance_to_target(
    values: pd.Series,
    target: float,
    metric_spec: MetricSpec,
) -> pd.Series:
    """Positive distance when the store is *worse* than target (needs improvement)."""
    if _is_higher_better(metric_spec):
        return (target - values).clip(lower=0.0)
    return (values - target).clip(lower=0.0)


def is_worse_than_target(
    values: pd.Series,
    target: float,
    metric_spec: MetricSpec,
) -> pd.Series:
    if _is_higher_better(metric_spec):
        return values < target
    return values > target


def is_at_or_better_than_target(
    values: pd.Series,
    target: float,
    metric_spec: MetricSpec,
) -> pd.Series:
    if _is_higher_better(metric_spec):
        return values >= target
    return values <= target


def room_beyond_target(
    values: pd.Series,
    target: float,
    metric_spec: MetricSpec,
) -> pd.Series:
    """Remaining room to keep improving past target toward floor/ceiling."""
    bound = _bound_toward_better(metric_spec)
    if _is_higher_better(metric_spec):
        return (bound - values).clip(lower=0.0)
    return (values - bound).clip(lower=0.0)


def proximity_beyond_target(
    values: pd.Series,
    target: float,
    metric_spec: MetricSpec,
) -> pd.Series:
    """1.0 at target, falling toward 0.0 as values approach the far bound."""
    bound = _bound_toward_better(metric_spec)
    if _is_higher_better(metric_spec):
        denom = bound - target
        return (1.0 - ((values - target) / denom).clip(upper=1.0))
    denom = target - bound
    return (1.0 - ((target - values) / denom).clip(upper=1.0))


def chain_delta_needed(
    current_chain: float,
    target: float,
    metric_spec: MetricSpec,
) -> float:
    """Positive when the chain still needs improvement toward ``target``."""
    if _is_higher_better(metric_spec):
        return target - current_chain
    return current_chain - target


def apply_change(
    values: pd.Series,
    magnitude: pd.Series,
    metric_spec: MetricSpec,
) -> pd.Series:
    """Apply a positive improvement magnitude to raw metric values."""
    if _is_higher_better(metric_spec):
        return values + magnitude
    return values - magnitude


def clip_values(values: pd.Series, metric_spec: MetricSpec) -> pd.Series:
    """Clip store values to the metric floor/ceiling."""
    upper = metric_spec.ceiling
    if upper is None:
        return values.clip(lower=metric_spec.floor)
    return values.clip(lower=metric_spec.floor, upper=upper)


def is_target_reached(
    final_chain: float,
    target: float,
    metric_spec: MetricSpec,
    *,
    tol: float = 1e-8,
) -> bool:
    """Whether the projected chain meets the target for this direction."""
    if _is_higher_better(metric_spec):
        return final_chain + tol >= target
    return final_chain - tol <= target


# ---------------- Core Allocation Methods ----------------

def compute_capacity_enhanced(
    pct: pd.Series,
    target_score: float,
    max_monthly_improve: float,
    N_months: int,
    growth_factor: float = 0.5,
    metric_spec: MetricSpec | None = None,
) -> pd.Series:
    """
    Capacity as positive improvement magnitude per store over the horizon.

    Stores worse than target: limited by gap and ``max_monthly_improve * N``.
    Stores at/better than target: optional room toward floor/ceiling scaled by
    proximity and ``growth_factor``.
    """
    spec = metric_spec or FIVE_PERCENT
    worse_mask = is_worse_than_target(pct, target_score, spec)
    better_mask = is_at_or_better_than_target(pct, target_score, spec)

    gap_worse = distance_to_target(pct[worse_mask], target_score, spec)
    capacity_worse = np.minimum(gap_worse, max_monthly_improve * N_months)

    room = room_beyond_target(pct[better_mask], target_score, spec)
    proximity = proximity_beyond_target(pct[better_mask], target_score, spec)
    growth_potential = room * proximity * growth_factor
    capacity_better = np.minimum(growth_potential, max_monthly_improve * N_months)

    capacity = pd.Series(0.0, index=pct.index)
    capacity[worse_mask] = capacity_worse
    capacity[better_mask] = capacity_better
    return capacity


def compute_capacity(
    pct: pd.Series,
    target_score: float,
    max_monthly_improve: float,
    N_months: int,
    metric_spec: MetricSpec | None = None,
) -> pd.Series:
    """Legacy capacity calculation for backward compatibility."""
    return compute_capacity_enhanced(
        pct, target_score, max_monthly_improve, N_months, 0.0, metric_spec=metric_spec
    )


def calculate_enhanced_priority(
    weights: pd.Series,
    pct: pd.Series,
    target_score: float,
    priority_power: float,
    above_target_penalty: float = 0.3,
    metric_spec: MetricSpec | None = None,
) -> pd.Series:
    """
    Priority favors stores worse than target; beyond-target stores get a penalty.
    """
    spec = metric_spec or FIVE_PERCENT
    gap = distance_to_target(pct, target_score, spec)

    worse_mask = gap > 0
    worse_priority = weights[worse_mask] * (gap[worse_mask] ** priority_power)

    better_mask = ~worse_mask
    room = room_beyond_target(pct[better_mask], target_score, spec)
    proximity = proximity_beyond_target(pct[better_mask], target_score, spec)
    better_priority = weights[better_mask] * proximity * room * above_target_penalty

    priority = pd.Series(0.0, index=weights.index)
    priority[worse_mask] = worse_priority
    priority[better_mask] = better_priority
    return priority


def initial_allocation(
    weights: pd.Series,
    pct: pd.Series,
    target_score: float,
    capacity: pd.Series,
    priority_power: float,
    growth_factor: float = 0.5,
    metric_spec: MetricSpec | None = None,
) -> tuple:
    """
    Allocate positive improvement magnitudes toward the chain target.

    Returns:
        (totals, target_delta) where ``target_delta`` is the chain-level
        improvement still needed (same sign convention as ``required_weighted``).

    ``growth_factor`` is accepted for call-site compatibility; beyond-target
    behaviour is encoded in ``capacity`` / priority helpers instead.
    """
    _ = growth_factor
    spec = metric_spec or FIVE_PERCENT
    priority = calculate_enhanced_priority(
        weights, pct, target_score, priority_power, metric_spec=spec
    )

    current_chain = float((weights * pct).sum())
    target_delta = chain_delta_needed(current_chain, target_score, spec)

    if target_delta <= 0 or capacity.sum() <= 1e-12:
        return pd.Series(0.0, index=weights.index), target_delta

    denom = (weights * priority).sum()

    if denom <= 0:
        mask = capacity > 0
        totals = pd.Series(0.0, index=weights.index)
        totals.loc[mask] = (weights[mask] / weights[mask].sum()) * (
            target_delta / weights[mask].mean()
        )
    else:
        totals = priority * (target_delta / denom)

    return totals.clip(upper=capacity), target_delta


def redistribute_remaining(
    weights: pd.Series,
    totals: pd.Series,
    capacity: pd.Series,
    target_increase: float,
    max_iter: int = 50,
    tol: float = 1e-8,
) -> pd.Series:
    """
    Redistribute remaining improvement needs after initial allocation.

    Iteratively redistributes any remaining improvement needs among stores
    that still have capacity, using a weighted priority system.

    ``target_increase`` is the chain-level improvement magnitude still required
    (historically named for HIGHER_IS_BETTER).
    """
    remaining_needed = target_increase - (weights * totals).sum()
    iter_count = 0

    while remaining_needed > tol and iter_count < max_iter:
        iter_count += 1
        remaining_capacity = (capacity - totals).clip(lower=0.0)
        if remaining_capacity.sum() <= 1e-12:
            break

        alloc_priority = weights * remaining_capacity
        denom2 = (weights * alloc_priority).sum()
        if denom2 <= 0:
            break

        add = alloc_priority * (remaining_needed / denom2)
        add = add.clip(upper=remaining_capacity)
        totals += add
        remaining_needed = target_increase - (weights * totals).sum()

    return totals


# ---------------- Monthly Distribution Methods ----------------

def compute_monthly_cap_enhanced(
    max_monthly_improve: float,
    remaining_gap: pd.Series,
    remaining_totals: pd.Series,
    current_pct: pd.Series,
    target_score: float,
    growth_factor: float = 0.5,
    metric_spec: MetricSpec | None = None,
) -> pd.Series:
    """
    Monthly magnitude caps from monthly max, remaining gap / beyond-target room,
    and remaining totals.
    """
    spec = metric_spec or FIVE_PERCENT
    cap = pd.Series(max_monthly_improve, index=remaining_totals.index)

    worse_mask = remaining_gap > 0
    cap[worse_mask] = cap[worse_mask].clip(upper=remaining_gap[worse_mask])

    better_mask = remaining_gap <= 0
    if better_mask.any():
        room = room_beyond_target(current_pct[better_mask], target_score, spec)
        proximity = proximity_beyond_target(current_pct[better_mask], target_score, spec)
        growth_potential = room * proximity * growth_factor
        cap[better_mask] = cap[better_mask].clip(upper=growth_potential)

    return cap.clip(upper=remaining_totals)


def compute_monthly_cap(
    max_monthly_improve: float,
    remaining_gap: pd.Series,
    remaining_totals: pd.Series,
) -> pd.Series:
    """Legacy monthly cap calculation for backward compatibility."""
    cap = pd.Series(max_monthly_improve, index=remaining_totals.index)
    cap = cap.clip(upper=remaining_gap).clip(upper=remaining_totals)
    return cap


def first_pass_allocation(desired: pd.Series, cap: pd.Series) -> pd.Series:
    """
    Perform first pass allocation taking the minimum of desired and capacity.

    Parameters:
    -----------
    desired : pd.Series
        Desired improvement amounts for each store
    cap : pd.Series
        Capacity limits for each store

    Returns:
    --------
    pd.Series
        Initial allocation amounts (minimum of desired and capacity)
    """
    return pd.concat([desired, cap], axis=1).min(axis=1)


def redistribute_monthly_enhanced(
    take: pd.Series,
    desired: pd.Series,
    weights: pd.Series,
    cap: pd.Series,
    current_pct: pd.Series,
    target_score: float,
    growth_factor: float = 0.5,
    max_iter: int = 20,
    tol: float = 1e-8,
    metric_spec: MetricSpec | None = None,
) -> pd.Series:
    """
    Monthly redistribution with beyond-target desired magnitudes.
    """
    spec = metric_spec or FIVE_PERCENT
    enhanced_desired = desired.copy()
    better_mask = is_at_or_better_than_target(current_pct, target_score, spec)

    if better_mask.any():
        room = room_beyond_target(current_pct[better_mask], target_score, spec)
        proximity = proximity_beyond_target(current_pct[better_mask], target_score, spec)
        growth_potential = room * proximity * growth_factor
        enhanced_desired[better_mask] = growth_potential * weights[better_mask]

    return redistribute_monthly(take, enhanced_desired, weights, cap, max_iter, tol)


def redistribute_monthly(
    take: pd.Series,
    desired: pd.Series,
    weights: pd.Series,
    cap: pd.Series,
    max_iter: int = 20,
    tol: float = 1e-8,
) -> pd.Series:
    """
    Redistribute monthly improvements to better match desired weighted distribution.

    Iteratively adjusts monthly allocations to minimize the difference between
    desired and actual weighted improvements while respecting capacity constraints.
    """
    weighted_desired = (weights * desired).sum()
    weighted_assigned = (weights * take).sum()
    residual_weighted = weighted_desired - weighted_assigned
    iter_count = 0

    while residual_weighted > tol and iter_count < max_iter:
        iter_count += 1
        capacity_rem = (cap - take).clip(lower=0.0)
        if capacity_rem.sum() <= 1e-12:
            break

        alloc_priority = weights * capacity_rem
        denom = (weights * alloc_priority).sum()
        if denom <= 0:
            break

        add = alloc_priority * (residual_weighted / denom)
        add = add.clip(upper=capacity_rem)
        take += add

        weighted_assigned = (weights * take).sum()
        residual_weighted = weighted_desired - weighted_assigned

        if add.max() < tol:
            break

    return take


def compute_end_of_month_pct_enhanced(
    monthly_improve: pd.DataFrame,
    pct_start: pd.Series,
    metric_spec: MetricSpec | None = None,
) -> pd.DataFrame:
    """
    Cumulative metric values after applying monthly improvement magnitudes.
    """
    spec = metric_spec or FIVE_PERCENT
    stores = monthly_improve.index
    N_months = monthly_improve.shape[1]
    end_of_month_pct = pd.DataFrame(
        index=stores, columns=np.arange(1, N_months + 1), dtype=float
    )
    running = pct_start.copy()

    for m in range(1, N_months + 1):
        running = apply_change(running, monthly_improve[m], spec)
        running = clip_values(running, spec)
        end_of_month_pct[m] = running.values

    return end_of_month_pct


def compute_end_of_month_pct(
    monthly_improve: pd.DataFrame,
    pct_start: pd.Series,
) -> pd.DataFrame:
    """Legacy cumulative calculation without floor/ceiling clipping."""
    stores = monthly_improve.index
    N_months = monthly_improve.shape[1]
    end_of_month_pct = pd.DataFrame(
        index=stores, columns=np.arange(1, N_months + 1), dtype=float
    )
    running = pct_start.copy()
    for m in range(1, N_months + 1):
        running = running + monthly_improve[m]
        end_of_month_pct[m] = running.values
    return end_of_month_pct


# ---------------- OOP Store Planner ----------------

class StorePlanner:
    """
    Allocate store-level improvement magnitudes over a multi-month horizon.

    Behaviour is driven by ``metric_spec.direction``. Defaults to
    :data:`~models.metrics.FIVE_PERCENT` (HIGHER_IS_BETTER), preserving the
    historical five_percent algorithm.

    ``totals`` / ``monthly_improve`` are always **positive magnitudes**.
    Direction only affects gap/capacity/priority, how magnitudes are applied to
    values, clipping bounds, and feasibility.
    """

    def __init__(
        self,
        weights: pd.Series,
        pct: pd.Series,
        target_score: float,
        N_months: int,
        max_monthly_improve: float = 4.0,
        priority_power: float = 1.0,
        trajectory: str = "uniform",
        power: float = 2.0,
        growth_factor: float = 0.5,
        metric_spec: MetricSpec | None = None,
    ):
        self.metric_spec = metric_spec or FIVE_PERCENT
        self.weights = normalize_weights(weights)
        self.pct = pct.copy()
        self.target_score = target_score
        self.N_months = N_months
        self.max_monthly_improve = max_monthly_improve
        self.priority_power = priority_power
        self.trajectory = trajectory
        self.power = power
        self.growth_factor = growth_factor

        self.totals = None
        self.monthly_improve = None
        self.end_of_month_pct = None
        self.feasible = None
        self.current_chain = float((self.weights * self.pct).sum())
        self.required_weighted = chain_delta_needed(
            self.current_chain, target_score, self.metric_spec
        )
        self.achievable_weighted = None
        self.final_weighted = None

    def allocate_totals(self):
        """Phase A: total improvement magnitude per store."""
        capacity = compute_capacity_enhanced(
            self.pct,
            self.target_score,
            self.max_monthly_improve,
            self.N_months,
            self.growth_factor,
            metric_spec=self.metric_spec,
        )
        self.totals, target_delta = initial_allocation(
            self.weights,
            self.pct,
            self.target_score,
            capacity,
            self.priority_power,
            self.growth_factor,
            metric_spec=self.metric_spec,
        )
        self.totals = redistribute_remaining(
            self.weights,
            self.totals,
            capacity,
            target_delta,
        )
        self.achievable_weighted = float((self.weights * self.totals).sum())
        return self.totals

    def distribute_across_months_enhanced(self):
        """Phase B: spread magnitudes across months and project values."""
        spec = self.metric_spec
        f = make_trajectory_weights(self.N_months, mode=self.trajectory, power=self.power)
        desired_monthly = pd.DataFrame(
            {m + 1: self.totals * f[m] for m in range(self.N_months)},
            index=self.totals.index,
        )

        self.monthly_improve = pd.DataFrame(
            0.0, index=self.totals.index, columns=np.arange(1, self.N_months + 1)
        )
        remaining_totals = self.totals.copy()
        current_pct = self.pct.copy()
        remaining_gap = distance_to_target(current_pct, self.target_score, spec)

        for m in range(1, self.N_months + 1):
            want = desired_monthly[m]

            cap = compute_monthly_cap_enhanced(
                self.max_monthly_improve,
                remaining_gap,
                remaining_totals,
                current_pct,
                self.target_score,
                self.growth_factor,
                metric_spec=spec,
            )

            take = first_pass_allocation(want, cap)
            take = redistribute_monthly_enhanced(
                take,
                want,
                self.weights,
                cap,
                current_pct,
                self.target_score,
                self.growth_factor,
                metric_spec=spec,
            )

            self.monthly_improve[m] = take.values

            remaining_totals = (remaining_totals - take).clip(lower=0.0)
            current_pct = apply_change(current_pct, take, spec)
            remaining_gap = distance_to_target(current_pct, self.target_score, spec)
            current_pct = clip_values(current_pct, spec)

        self.end_of_month_pct = compute_end_of_month_pct_enhanced(
            self.monthly_improve, self.pct, metric_spec=spec
        )
        self.final_weighted = float(
            (self.weights * self.end_of_month_pct[self.N_months]).sum()
        )
        self.feasible = is_target_reached(
            self.final_weighted, self.target_score, spec
        )

        pct_at_start = pd.DataFrame(self.pct).copy()
        pct_at_start.columns = [0]
        self.end_of_month_pct = pd.concat([pct_at_start, self.end_of_month_pct], axis=1)

        return self.monthly_improve, self.end_of_month_pct

    def distribute_across_months(self):
        """Legacy monthly distribution method for backward compatibility."""
        return self.distribute_across_months_enhanced()

    def plan(self):
        """
        Execute the complete planning process.

        Returns:
            dict with monthly_improve, end_of_month_pct, totals, current_chain,
            final_weighted, feasible, achievable_weighted, required_weighted.
        """
        self.allocate_totals()
        self.distribute_across_months()
        return {
            "monthly_improve": self.monthly_improve,
            "end_of_month_pct": self.end_of_month_pct,
            "totals": self.totals,
            "current_chain": self.current_chain,
            "final_weighted": self.final_weighted,
            "feasible": self.feasible,
            "achievable_weighted": self.achievable_weighted,
            "required_weighted": self.required_weighted,
        }
