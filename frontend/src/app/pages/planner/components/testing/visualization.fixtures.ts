import { MetricPlanResult, MultiMetricPlanResult } from '../../../../core/models/planning.models';

export const fivePercentPlanResult: MetricPlanResult = {
  metric_id: 'five_percent',
  direction: 'higher_is_better',
  unit: '%',
  current_chain: 70,
  target: 75,
  required_change: 5,
  achievable_change: 4,
  final_chain: 74,
  feasible: false,
  store_end_of_period: { '1': { '1': 72 } },
  monthly_change: { '1': { '1': 1 } },
  projections: [
    {
      store_id: 1,
      months: [
        { year: 2024, month: 1, score: 70 },
        { year: 2024, month: 2, score: 72 },
      ],
    },
    {
      store_id: 2,
      months: [
        { year: 2024, month: 1, score: 72 },
        { year: 2024, month: 2, score: 74 },
      ],
    },
  ],
  chain_trajectory: [
    { year: 2024, month: 1, score: 70 },
    { year: 2024, month: 2, score: 71 },
    { year: 2024, month: 3, score: 74 },
  ],
};

export const ttsPlanResult: MetricPlanResult = {
  metric_id: 'tts',
  direction: 'lower_is_better',
  unit: 'min',
  current_chain: 6.2,
  target: 4.5,
  required_change: 1.7,
  achievable_change: 1.6,
  final_chain: 4.4,
  feasible: true,
  store_end_of_period: { '1': { '1': 5.0 } },
  monthly_change: { '1': { '1': 0.3 } },
  projections: [
    {
      store_id: 1,
      months: [
        { year: 2024, month: 1, score: 6.0 },
        { year: 2024, month: 2, score: 5.2 },
      ],
    },
    {
      store_id: 2,
      months: [
        { year: 2024, month: 1, score: 6.5 },
        { year: 2024, month: 2, score: 4.4 },
      ],
    },
  ],
  chain_trajectory: [
    { year: 2024, month: 1, score: 6.2 },
    { year: 2024, month: 2, score: 5.8 },
    { year: 2024, month: 3, score: 4.5 },
  ],
};

export const multiMetricPlanResult: MultiMetricPlanResult = {
  reference_year: 2024,
  reference_month: 1,
  n_months: 6,
  metrics: {
    five_percent: fivePercentPlanResult,
    tts: ttsPlanResult,
  },
};
