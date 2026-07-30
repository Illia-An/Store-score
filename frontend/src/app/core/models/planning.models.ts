export interface ApiError {
  error: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ReferencePeriods {
  years: number[];
  months_by_year: Record<string, number[]>;
}

export interface StoreBaseline {
  store_id: number;
  weight: number;
  score: number;
}

export interface BaselineSummary {
  stores_with_score: number;
  stores_total: number;
}

export interface BaselineResponse {
  reference_year: number;
  reference_month: number;
  chain_score: number;
  weighting: string;
  stores: StoreBaseline[];
  summary: BaselineSummary;
}

export interface PlanRequest {
  reference_year: number;
  reference_month: number;
  target_score: number;
  n_months: number;
  max_monthly_improve: number;
  priority_power: number;
  trajectory: 'uniform' | 'front_loaded' | 'accelerated';
  power: number;
  growth_factor: number;
}

export interface PlanSummary {
  current_chain: number;
  target_score: number;
  required_weighted: number;
  achievable_weighted: number;
  final_weighted: number;
  feasible: boolean;
}

export interface MonthScore {
  year: number;
  month: number;
  score: number;
}

export interface StoreProjection {
  store_id: number;
  months: MonthScore[];
}

export interface PlanResponse {
  reference_year: number;
  reference_month: number;
  summary: PlanSummary;
  projections: StoreProjection[];
  chain_trajectory: MonthScore[];
}

export const DEFAULT_PLAN_REQUEST: PlanRequest = {
  reference_year: 2024,
  reference_month: 1,
  target_score: 75,
  n_months: 6,
  max_monthly_improve: 4,
  priority_power: 1,
  trajectory: 'uniform',
  power: 2,
  growth_factor: 0.5,
};
