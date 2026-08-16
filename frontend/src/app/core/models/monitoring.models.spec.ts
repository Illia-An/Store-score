import {
  buildMonitoringInsightsRequest,
  buildMonitoringDeviationBars,
  buildMonitoringDeviationHistogram,
  buildMonitoringGapStoreOptions,
  buildMonitoringMeritBars,
  buildMonitoringPlanActualGapModel,
  buildMonitoringScatterPoints,
  buildMonitoringSignalMix,
  monitoringStoresHaveMerit,
  sortMonitoringStoreRows,
} from './monitoring.models';
import { MultiMetricPlanResult } from './planning.models';

describe('buildMonitoringInsightsRequest', () => {
  const cached: MultiMetricPlanResult = {
    reference_year: 2024,
    reference_month: 1,
    n_months: 2,
    metrics: {
      five_percent: {
        metric_id: 'five_percent',
        direction: 'higher_is_better',
        unit: '%',
        current_chain: 70,
        target: 75,
        required_change: 5,
        achievable_change: 4,
        final_chain: 74,
        feasible: false,
        store_end_of_period: {},
        monthly_change: { '1': { '1': 1 } },
        projections: [{ store_id: 1, months: [{ year: 2024, month: 1, score: 70 }] }],
        chain_trajectory: [{ year: 2024, month: 1, score: 70 }],
      },
    },
  };

  it('maps multiMetricResult to monitoring request body', () => {
    const body = buildMonitoringInsightsRequest(cached, { asOfYear: 2024, asOfMonth: 2 });
    expect(body.reference_year).toBe(2024);
    expect(body.as_of_year).toBe(2024);
    expect(body.metrics['five_percent'].target).toBe(75);
    expect(body.metrics['five_percent'].monthly_change).toEqual({ '1': { '1': 1 } });
  });
});

describe('monitoring chart helpers', () => {
  const stores = [
    {
      store_id: 1,
      latest: { planned: 70, actual: 71, deviation: 1, trend_deviation: 0, trend_months_used: 1, outside_band: false, severity: 0 },
      merit: { value: 0.01, share: 0.5, planned_merit: 0.005, gap_vs_plan: 0.005 },
      signal: 'ahead_of_plan' as const,
    },
    {
      store_id: 2,
      latest: { planned: 60, actual: 58, deviation: -2, trend_deviation: null, trend_months_used: 1, outside_band: false, severity: 0 },
      merit: null,
      signal: 'insufficient_history' as const,
    },
  ];

  it('buildMonitoringScatterPoints keeps rows with deviation', () => {
    const points = buildMonitoringScatterPoints(stores);
    expect(points.length).toBe(2);
    expect(points[0].storeId).toBe(1);
    expect(points[1].merit).toBeNull();
  });

  it('buildMonitoringDeviationBars resolves ranking ids', () => {
    const bars = buildMonitoringDeviationBars(stores, [2, 1]);
    expect(bars.map((bar) => bar.storeId)).toEqual([2, 1]);
  });

  it('buildMonitoringSignalMix counts each signal from store rows', () => {
    const mix = buildMonitoringSignalMix(stores);
    const bySignal = Object.fromEntries(mix.map((segment) => [segment.signal, segment.count]));
    expect(bySignal['ahead_of_plan']).toBe(1);
    expect(bySignal['insufficient_history']).toBe(1);
    expect(bySignal['on_plan']).toBe(0);
  });

  it('buildMonitoringDeviationHistogram bins latest deviation including short history', () => {
    const histogram = buildMonitoringDeviationHistogram(stores, { mean: 0, std: 1, low: -2, high: 2 }, 4);
    expect(histogram.total).toBe(2);
    expect(histogram.bins.length).toBe(4);
    expect(histogram.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(2);
    expect(histogram.min).toBeLessThanOrEqual(-2);
    expect(histogram.max).toBeGreaterThanOrEqual(2);
  });

  it('buildMonitoringMeritBars skips stores without merit', () => {
    const bars = buildMonitoringMeritBars(stores, [2, 1]);
    expect(bars.map((bar) => bar.storeId)).toEqual([1]);
    expect(bars[0].merit).toBe(0.01);
  });

  it('sortMonitoringStoreRows orders by deviation and keeps nulls last', () => {
    const sorted = sortMonitoringStoreRows(stores, 'deviation', 'asc');
    expect(sorted.map((row) => row.store_id)).toEqual([2, 1]);
  });

  it('monitoringStoresHaveMerit is true when any store has merit', () => {
    expect(monitoringStoresHaveMerit(stores)).toBeTrue();
    expect(monitoringStoresHaveMerit([stores[1]])).toBeFalse();
  });
});

describe('monitoring plan vs actual gap lens', () => {
  const plan: MultiMetricPlanResult['metrics'][string] = {
    metric_id: 'five_percent',
    direction: 'higher_is_better',
    unit: '%',
    current_chain: 70,
    target: 75,
    required_change: 5,
    achievable_change: 4,
    final_chain: 74,
    feasible: false,
    store_end_of_period: {},
    monthly_change: {},
    projections: [
      {
        store_id: 1,
        months: [
          { year: 2024, month: 1, score: 70 },
          { year: 2024, month: 2, score: 72 },
        ],
      },
    ],
    chain_trajectory: [
      { year: 2024, month: 1, score: 70 },
      { year: 2024, month: 2, score: 71 },
    ],
  };

  const insights = {
    reference_year: 2024,
    reference_month: 1,
    as_of_year: 2024,
    as_of_month: 1,
    plan_context: { n_months: 2, months_with_actual: 1 },
    metrics: {
      five_percent: {
        target: 75,
        required_change: 5,
        chain: { planned_at_as_of: 70, actual_at_as_of: 71, gap_to_target: 5, on_track: false },
        band: null,
        stores: [
          {
            store_id: 1,
            latest: {
              planned: 70,
              actual: 71,
              deviation: 1,
              trend_deviation: null,
              trend_months_used: 1,
              outside_band: false,
              severity: 0,
            },
            merit: null,
            signal: 'insufficient_history' as const,
          },
        ],
        rankings: {
          best_on_plan: [1],
          worst_on_plan: [1],
          top_contributors: [],
          top_detractors: [],
        },
        summary: {
          stores_evaluated: 1,
          stores_behind_plan: 0,
          stores_ahead_of_plan: 0,
          stores_outside_band: 0,
          stores_insufficient_history: 1,
        },
      },
    },
  };

  it('buildMonitoringGapStoreOptions lists worst then unique best', () => {
    const options = buildMonitoringGapStoreOptions({
      ...insights.metrics.five_percent,
      rankings: {
        best_on_plan: [10, 1],
        worst_on_plan: [34, 1],
        top_contributors: [],
        top_detractors: [],
      },
    });
    expect(options.map((option) => [option.storeId, option.role])).toEqual([
      [34, 'worst'],
      [1, 'worst'],
      [10, 'best'],
    ]);
  });

  it('buildMonitoringPlanActualGapModel labels as-of gap from monitoring latest', () => {
    const model = buildMonitoringPlanActualGapModel(plan, 1, insights, 'five_percent', null);
    expect(model).not.toBeNull();
    expect(model!.points.length).toBe(2);
    expect(model!.points[0].isAsOf).toBeTrue();
    expect(model!.points[0].planned).toBe(70);
    expect(model!.points[0].actual).toBe(71);
    expect(model!.deviation).toBe(1);
    expect(model!.points[1].actual).toBeNull();
  });
});
