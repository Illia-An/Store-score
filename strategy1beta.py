import numpy as np
import pandas as pd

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

# ---------------- Core Allocation Methods ----------------

def compute_capacity_enhanced(pct: pd.Series, target_score: float, max_monthly_improve: float, N_months: int, growth_factor: float = 0.5) -> pd.Series:
    """
    Enhanced capacity calculation that allows stores above target to grow.
    
    Calculates how much each store can improve based on the gap to target score
    and the maximum monthly improvement constraint over the planning period.
    For stores above target, allows growth toward 100% with proximity weighting.
    
    Parameters:
    -----------
    pct : pd.Series
        Current percentage scores for each store
    target_score : float
        Target score to achieve
    max_monthly_improve : float
        Maximum monthly improvement allowed
    N_months : int
        Number of months in planning period
    growth_factor : float, default=0.5
        Controls how much stores above target can grow (0.0 = no growth, 1.0 = full growth to 100%)
        
    Returns:
    --------
    pd.Series
        Maximum improvement capacity for each store
    """
    # For stores below target: use current logic
    below_target_mask = pct < target_score
    gap_below = (target_score - pct[below_target_mask]).clip(lower=0.0)
    capacity_below = np.minimum(gap_below, max_monthly_improve * N_months)
    
    # For stores above target: calculate growth potential
    above_target_mask = pct >= target_score
    room_to_grow = (100.0 - pct[above_target_mask]).clip(lower=0.0)
    
    # Proximity factor: stores closer to target get higher growth potential
    proximity_factor = 1.0 - ((pct[above_target_mask] - target_score) / (100.0 - target_score)).clip(upper=1.0)
    
    # Apply growth factor and proximity weighting
    growth_potential = room_to_grow * proximity_factor * growth_factor
    capacity_above = np.minimum(growth_potential, max_monthly_improve * N_months)
    
    # Combine capacities
    capacity = pd.Series(0.0, index=pct.index)
    capacity[below_target_mask] = capacity_below
    capacity[above_target_mask] = capacity_above
    
    return capacity

def compute_capacity(pct: pd.Series, target_score: float, max_monthly_improve: float, N_months: int) -> pd.Series:
    """
    Legacy capacity calculation for backward compatibility.
    """
    return compute_capacity_enhanced(pct, target_score, max_monthly_improve, N_months, 0.0)

def calculate_enhanced_priority(weights: pd.Series, pct: pd.Series, target_score: float, priority_power: float, above_target_penalty: float = 0.3) -> pd.Series:
    """
    Enhanced priority calculation that considers stores above target with proximity weighting.
    
    Parameters:
    -----------
    weights : pd.Series
        Store weights for weighted averaging
    pct : pd.Series
        Current percentage scores for each store
    target_score : float
        Target score to achieve
    priority_power : float
        Power to apply to gaps when calculating priority
    above_target_penalty : float, default=0.3
        Penalty factor for stores above target (reduces their priority)
        
    Returns:
    --------
    pd.Series
        Priority scores for each store
    """
    gap = (target_score - pct).clip(lower=0.0)
    
    # For stores below target: use current priority logic
    below_target_mask = gap > 0
    below_target_priority = weights[below_target_mask] * (gap[below_target_mask] ** priority_power)
    
    # For stores above target: calculate priority based on proximity and growth potential
    above_target_mask = gap <= 0
    room_to_grow = (100.0 - pct[above_target_mask]).clip(lower=0.0)
    proximity_factor = 1.0 - ((pct[above_target_mask] - target_score) / (100.0 - target_score)).clip(upper=1.0)
    
    # Above-target stores get priority based on proximity and growth potential, but with penalty
    above_target_priority = weights[above_target_mask] * proximity_factor * room_to_grow * above_target_penalty
    
    # Combine priorities
    priority = pd.Series(0.0, index=weights.index)
    priority[below_target_mask] = below_target_priority
    priority[above_target_mask] = above_target_priority
    
    return priority

def initial_allocation(weights: pd.Series, pct: pd.Series, target_score: float, 
                       capacity: pd.Series, priority_power: float, growth_factor: float = 0.5) -> tuple:
    """
    Enhanced initial allocation that allows stores above target to grow.
    
    Distributes the required improvement among stores based on their weights,
    current performance gaps, and improvement capacity. Uses a priority system
    that considers both store weights and performance gaps, including above-target stores.
    
    Parameters:
    -----------
    weights : pd.Series
        Store weights for weighted averaging
    pct : pd.Series
        Current percentage scores for each store
    target_score : float
        Target score to achieve
    capacity : pd.Series
        Maximum improvement capacity for each store
    priority_power : float
        Power to apply to gaps when calculating priority
    growth_factor : float, default=0.5
        Controls growth for stores above target
        
    Returns:
    --------
    tuple
        (totals, target_increase) where totals is the allocated improvements
        and target_increase is the total improvement needed
    """
    # Use enhanced priority calculation
    priority = calculate_enhanced_priority(weights, pct, target_score, priority_power)
    
    target_increase = target_score - (weights * pct).sum()

    if target_increase <= 0 or capacity.sum() <= 1e-12:
        return pd.Series(0.0, index=weights.index), target_increase

    denom = (weights * priority).sum()

    if denom <= 0:
        mask = capacity > 0
        totals = pd.Series(0.0, index=weights.index)
        totals.loc[mask] = (weights[mask] / weights[mask].sum()) * (target_increase / weights[mask].mean())
    else:
        totals = priority * (target_increase / denom)

    return totals.clip(upper=capacity), target_increase

def redistribute_remaining(weights: pd.Series, totals: pd.Series, capacity: pd.Series, 
                           target_increase: float, max_iter: int = 50, tol: float = 1e-8) -> pd.Series:
    """
    Redistribute remaining improvement needs after initial allocation.
    
    Iteratively redistributes any remaining improvement needs among stores
    that still have capacity, using a weighted priority system.
    
    Parameters:
    -----------
    weights : pd.Series
        Store weights for weighted averaging
    totals : pd.Series
        Current allocated improvements for each store
    capacity : pd.Series
        Maximum improvement capacity for each store
    target_increase : float
        Total improvement needed
    max_iter : int, default=50
        Maximum number of redistribution iterations
    tol : float, default=1e-8
        Tolerance for convergence
        
    Returns:
    --------
    pd.Series
        Final allocated improvements after redistribution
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

def compute_monthly_cap_enhanced(max_monthly_improve: float, remaining_gap: pd.Series, remaining_totals: pd.Series, 
                                current_pct: pd.Series, target_score: float, growth_factor: float = 0.5) -> pd.Series:
    """
    Enhanced monthly improvement caps that consider growth potential for above-target stores.
    
    Determines the maximum improvement allowed in a given month based on
    the overall monthly limit, remaining gap to target, remaining total allocation,
    and growth potential to 100% for above-target stores.
    
    Parameters:
    -----------
    max_monthly_improve : float
        Maximum monthly improvement allowed
    remaining_gap : pd.Series
        Remaining gap to target score for each store
    remaining_totals : pd.Series
        Remaining total allocation for each store
    current_pct : pd.Series
        Current percentage scores for each store
    target_score : float
        Target score to achieve
    growth_factor : float, default=0.5
        Controls growth for stores above target
        
    Returns:
    --------
    pd.Series
        Monthly improvement caps for each store
    """
    cap = pd.Series(max_monthly_improve, index=remaining_totals.index)
    
    # For stores below target: use current logic
    below_target_mask = remaining_gap > 0
    cap[below_target_mask] = cap[below_target_mask].clip(upper=remaining_gap[below_target_mask])
    
    # For stores above target: consider growth to 100% with proximity weighting
    above_target_mask = remaining_gap <= 0
    if above_target_mask.any():
        room_to_grow = (100.0 - current_pct[above_target_mask]).clip(lower=0.0)
        proximity_factor = 1.0 - ((current_pct[above_target_mask] - target_score) / (100.0 - target_score)).clip(upper=1.0)
        growth_potential = room_to_grow * proximity_factor * growth_factor
        
        cap[above_target_mask] = cap[above_target_mask].clip(upper=growth_potential)
    
    # Final constraint: don't exceed remaining totals
    cap = cap.clip(upper=remaining_totals)
    return cap

def compute_monthly_cap(max_monthly_improve: float, remaining_gap: pd.Series, remaining_totals: pd.Series) -> pd.Series:
    """
    Legacy monthly cap calculation for backward compatibility.
    """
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

def redistribute_monthly_enhanced(take: pd.Series, desired: pd.Series, weights: pd.Series, cap: pd.Series,
                                 current_pct: pd.Series, target_score: float, growth_factor: float = 0.5,
                                 max_iter: int = 20, tol: float = 1e-8) -> pd.Series:
    """
    Enhanced monthly redistribution that handles different growth motivations for above-target stores.
    
    Iteratively adjusts monthly allocations to minimize the difference between
    desired and actual weighted improvements while respecting capacity constraints
    and growth potential for above-target stores.
    
    Parameters:
    -----------
    take : pd.Series
        Current monthly allocation amounts
    desired : pd.Series
        Desired monthly improvement amounts
    weights : pd.Series
        Store weights for weighted averaging
    cap : pd.Series
        Monthly capacity limits for each store
    current_pct : pd.Series
        Current percentage scores for each store
    target_score : float
        Target score to achieve
    growth_factor : float, default=0.5
        Controls growth for stores above target
    max_iter : int, default=20
        Maximum number of redistribution iterations
    tol : float, default=1e-8
        Tolerance for convergence
        
    Returns:
    --------
    pd.Series
        Adjusted monthly allocation amounts
    """
    # Calculate enhanced desired amounts for above-target stores
    enhanced_desired = desired.copy()
    above_target_mask = current_pct >= target_score
    
    if above_target_mask.any():
        room_to_grow = (100.0 - current_pct[above_target_mask]).clip(lower=0.0)
        proximity_factor = 1.0 - ((current_pct[above_target_mask] - target_score) / (100.0 - target_score)).clip(upper=1.0)
        growth_potential = room_to_grow * proximity_factor * growth_factor
        
        # Set desired amounts for above-target stores based on their growth potential
        enhanced_desired[above_target_mask] = growth_potential * weights[above_target_mask]
    
    # Use enhanced desired amounts in redistribution
    return redistribute_monthly(take, enhanced_desired, weights, cap, max_iter, tol)

def redistribute_monthly(take: pd.Series, desired: pd.Series, weights: pd.Series, cap: pd.Series,
                         max_iter: int = 20, tol: float = 1e-8) -> pd.Series:
    """
    Redistribute monthly improvements to better match desired weighted distribution.
    
    Iteratively adjusts monthly allocations to minimize the difference between
    desired and actual weighted improvements while respecting capacity constraints.
    
    Parameters:
    -----------
    take : pd.Series
        Current monthly allocation amounts
    desired : pd.Series
        Desired monthly improvement amounts
    weights : pd.Series
        Store weights for weighted averaging
    cap : pd.Series
        Monthly capacity limits for each store
    max_iter : int, default=20
        Maximum number of redistribution iterations
    tol : float, default=1e-8
        Tolerance for convergence
        
    Returns:
    --------
    pd.Series
        Adjusted monthly allocation amounts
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

def compute_end_of_month_pct_enhanced(monthly_improve: pd.DataFrame, pct_start: pd.Series) -> pd.DataFrame:
    """
    Enhanced cumulative percentage calculation that ensures no store exceeds 100%.
    
    Calculates the running total of improvements to show how each store's
    performance progresses month by month, with a hard cap at 100%.
    
    Parameters:
    -----------
    monthly_improve : pd.DataFrame
        Monthly improvement amounts for each store (index: stores, columns: months)
    pct_start : pd.Series
        Starting percentage scores for each store
        
    Returns:
    --------
    pd.DataFrame
        Cumulative percentage scores at end of each month
    """
    stores = monthly_improve.index
    N_months = monthly_improve.shape[1]
    end_of_month_pct = pd.DataFrame(index=stores, columns=np.arange(1, N_months+1), dtype=float)
    running = pct_start.copy()
    
    for m in range(1, N_months + 1):
        running = running + monthly_improve[m]
        # Ensure no store exceeds 100%
        running = running.clip(upper=100.0)
        end_of_month_pct[m] = running.values
    
    return end_of_month_pct

def compute_end_of_month_pct(monthly_improve: pd.DataFrame, pct_start: pd.Series) -> pd.DataFrame:
    """
    Legacy cumulative percentage calculation for backward compatibility.
    """
    stores = monthly_improve.index
    N_months = monthly_improve.shape[1]
    end_of_month_pct = pd.DataFrame(index=stores, columns=np.arange(1, N_months+1), dtype=float)
    running = pct_start.copy()
    for m in range(1, N_months + 1):
        running = running + monthly_improve[m]
        end_of_month_pct[m] = running.values
    return end_of_month_pct

# ---------------- OOP Store Planner ----------------

class StorePlanner:
    """
    A class for planning store improvement strategies over multiple months.
    
    This class implements a comprehensive approach to allocating improvement targets
    across stores and distributing them across months while respecting various
    constraints like maximum monthly improvements and store priorities.
    Enhanced to allow stores above target score to grow toward 100%.
    
    Attributes:
    -----------
    weights : pd.Series
        Normalized store weights for weighted averaging
    pct : pd.Series
        Current percentage scores for each store
    target_score : float
        Target score to achieve
    N_months : int
        Number of months in planning period
    max_monthly_improve : float
        Maximum monthly improvement allowed
    priority_power : float
        Power to apply to gaps when calculating priority
    trajectory : str
        Monthly distribution strategy ('uniform', 'front_loaded', 'accelerated')
    power : float
        Power parameter for trajectory calculations
    growth_factor : float
        Controls growth for stores above target score
    """
    
    def __init__(self, weights: pd.Series, pct: pd.Series, target_score: float, N_months: int,
                 max_monthly_improve: float = 4.0, priority_power: float = 1.0,
                 trajectory: str = 'uniform', power: float = 2.0, growth_factor: float = 0.5):
        """
        Initialize the StorePlanner with store data and planning parameters.
        
        Parameters:
        -----------
        weights : pd.Series
            Store weights for weighted averaging
        pct : pd.Series
            Current percentage scores for each store
        target_score : float
            Target score to achieve
        N_months : int
            Number of months in planning period
        max_monthly_improve : float, default=4.0
            Maximum monthly improvement allowed
        priority_power : float, default=1.0
            Power to apply to gaps when calculating priority
        trajectory : str, default='uniform'
            Monthly distribution strategy
        power : float, default=2.0
            Power parameter for trajectory calculations
        growth_factor : float, default=0.5
            Controls growth for stores above target score (0.0 = no growth, 1.0 = full growth to 100%)
        """
        self.weights = normalize_weights(weights)
        self.pct = pct.copy()
        self.target_score = target_score
        self.N_months = N_months
        self.max_monthly_improve = max_monthly_improve
        self.priority_power = priority_power
        self.trajectory = trajectory
        self.power = power
        self.growth_factor = growth_factor

        # Results placeholders
        self.totals = None
        self.monthly_improve = None
        self.end_of_month_pct = None
        self.feasible = None
        self.current_chain = (self.weights * self.pct).sum()
        self.required_weighted = target_score - self.current_chain
        self.achievable_weighted = None
        self.final_weighted = None

    def allocate_totals(self):
        """
        Enhanced allocation that allows stores above target to grow.
        
        Performs the initial allocation and redistribution to determine
        how much each store should improve in total over the planning period.
        
        Returns:
        --------
        pd.Series
            Total improvement allocation for each store
        """
        self.totals, target_increase = initial_allocation(
            self.weights, self.pct, self.target_score,
            compute_capacity_enhanced(self.pct, self.target_score, self.max_monthly_improve, self.N_months, self.growth_factor),
            self.priority_power, self.growth_factor
        )
        self.totals = redistribute_remaining(
            self.weights, self.totals,
            compute_capacity_enhanced(self.pct, self.target_score, self.max_monthly_improve, self.N_months, self.growth_factor),
            target_increase
        )
        self.achievable_weighted = (self.weights * self.totals).sum()
        return self.totals

    def distribute_across_months_enhanced(self):
        """
        Enhanced monthly distribution that considers growth potential for above-target stores.
        
        Takes the total improvement allocation and distributes it month by month
        according to the specified trajectory strategy while respecting monthly
        constraints and growth potential for above-target stores.
        
        Returns:
        --------
        tuple
            (monthly_improve, end_of_month_pct) containing the monthly
            improvement amounts and cumulative percentages
        """
        f = make_trajectory_weights(self.N_months, mode=self.trajectory, power=self.power)
        desired_monthly = pd.DataFrame({m + 1: self.totals * f[m] for m in range(self.N_months)}, index=self.totals.index)

        self.monthly_improve = pd.DataFrame(0.0, index=self.totals.index, columns=np.arange(1, self.N_months+1))
        remaining_totals = self.totals.copy()
        current_pct = self.pct.copy()
        remaining_gap = (self.target_score - current_pct).clip(lower=0.0)

        for m in range(1, self.N_months + 1):
            want = desired_monthly[m]
            
            # Enhanced monthly cap calculation
            cap = compute_monthly_cap_enhanced(
                self.max_monthly_improve, 
                remaining_gap, 
                remaining_totals, 
                current_pct, 
                self.target_score, 
                self.growth_factor
            )
            
            take = first_pass_allocation(want, cap)
            
            # Enhanced redistribution
            take = redistribute_monthly_enhanced(
                take, want, self.weights, cap, 
                current_pct, self.target_score, self.growth_factor
            )
            
            self.monthly_improve[m] = take.values
            
            # Update remaining totals and current percentages
            remaining_totals = (remaining_totals - take).clip(lower=0.0)
            current_pct = current_pct + take
            
            # Update remaining gap (but don't let it go negative for above-target stores)
            remaining_gap = (self.target_score - current_pct).clip(lower=0.0)
            
            # Additional constraint: don't exceed 100% for any store
            current_pct = current_pct.clip(upper=100.0)

        self.end_of_month_pct = compute_end_of_month_pct_enhanced(self.monthly_improve, self.pct)
        self.final_weighted = (self.weights * self.end_of_month_pct[self.N_months]).sum()
        self.feasible = self.final_weighted + 1e-8 >= self.target_score
        # Include starting pct column
        pct_at_start = pd.DataFrame(self.pct).copy()
        pct_at_start.columns = [0]
        self.end_of_month_pct = pd.concat([pct_at_start, self.end_of_month_pct], axis=1)

        return self.monthly_improve, self.end_of_month_pct

    def distribute_across_months(self):
        """
        Legacy monthly distribution method for backward compatibility.
        """
        return self.distribute_across_months_enhanced()

    def plan(self):
        """
        Execute the complete planning process.
        
        Runs both the total allocation and monthly distribution steps
        to create a complete improvement plan.
        
        Returns:
        --------
        dict
            Dictionary containing all planning results including:
            - monthly_improve: Monthly improvement amounts
            - end_of_month_pct: Cumulative percentages at end of each month
            - totals: Total improvement allocation
            - current_chain: Current weighted average score
            - final_weighted: Final weighted average score
            - feasible: Whether target is achievable
            - achievable_weighted: Weighted improvement that can be achieved
            - required_weighted: Weighted improvement required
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
            "required_weighted": self.required_weighted
        }
