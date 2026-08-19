import {
  applyDraftLastMonthToTable,
  buildDeviationViolin,
  buildMonitoringInsightsRequest,
  buildMonitoringDeviationBars,
  buildMonitoringDeviationHistogram,
  buildMonitoringGapStoreOptions,
  buildMonitoringMeritBars,
  buildMonitoringMeritScatterPoints,
  buildMonitoringPlanActualGapModel,
  buildMonitoringScatterPoints,
  buildMonitoringSignalMix,
  buildStorePlanActualDifferenceTable,
  clampMonitoringTrendWindow,
  clipPlanScore,
  closedRibbonPath,
  directionAwareDeviation,
  dottedViolinDots,
  kdeDensityAt,
  lastEstimateIndex,
  monitoringDeviationFill,
  monitoringStoresHaveMerit,
  previewScenarioEvenSplit,
  previewWhatIfEvenSplit,
  rebalanceCounterpartSignals,
  silvermanBandwidth,
  sortMonitoringStoreRows,
  stackDotHill,
  storeScoresAtPeriod,
  storesWithSignal,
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

  it('passes trend_window in params when provided', () => {
    const body = buildMonitoringInsightsRequest(cached, { params: { trend_window: 5 } });
    expect(body.params?.trend_window).toBe(5);
  });
});

describe('clampMonitoringTrendWindow', () => {
  it('clamps to 1–24 and rounds', () => {
    expect(clampMonitoringTrendWindow(3)).toBe(3);
    expect(clampMonitoringTrendWindow(0)).toBe(1);
    expect(clampMonitoringTrendWindow(40)).toBe(24);
    expect(clampMonitoringTrendWindow(4.6)).toBe(5);
    expect(clampMonitoringTrendWindow(Number.NaN)).toBe(3);
  });
});

describe('monitoringDeviationFill', () => {
  it('maps signed deviation to better/worse/on-plan colors', () => {
    expect(monitoringDeviationFill(0.5)).toBe('#2e7d32');
    expect(monitoringDeviationFill(-0.5)).toBe('#c62828');
    expect(monitoringDeviationFill(0)).toBe('#1565c0');
    expect(monitoringDeviationFill(null)).toBe('#1565c0');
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

  it('buildMonitoringMeritScatterPoints drops stores without merit', () => {
    const points = buildMonitoringMeritScatterPoints(stores);
    expect(points.map((point) => point.storeId)).toEqual([1]);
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

  it('storesWithSignal keeps only the chosen signal', () => {
    expect(storesWithSignal(stores, 'ahead_of_plan').map((row) => row.store_id)).toEqual([1]);
    expect(storesWithSignal(stores, 'on_plan')).toEqual([]);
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

  it('buildStorePlanActualDifferenceTable is direction-aware and leaves future months empty', () => {
    const table = buildStorePlanActualDifferenceTable(plan, 1, insights, 'five_percent', null);
    expect(table).not.toBeNull();
    expect(table!.storeId).toBe(1);
    expect(table!.columns.map((column) => column.label)).toEqual(['1/2024', '2/2024']);
    expect(table!.columns[0].isAsOf).toBeTrue();
    expect(table!.estimate).toEqual([70, 72]);
    expect(table!.actual).toEqual([71, null]);
    expect(table!.difference).toEqual([1, null]);
  });

  it('TTS difference is planned minus actual (lower is better)', () => {
    const ttsPlan = { ...plan, metric_id: 'tts' as const, direction: 'lower_is_better' as const };
    const table = buildStorePlanActualDifferenceTable(ttsPlan, 1, insights, 'five_percent', {
      '2024-1': 68,
    });
    expect(table).not.toBeNull();
    expect(table!.actual[0]).toBe(68);
    expect(table!.difference[0]).toBe(2);
    expect(table!.difference[1]).toBeNull();
  });
});

describe('directionAwareDeviation', () => {
  it('is positive when the store is better than plan', () => {
    expect(directionAwareDeviation(72, 70, 'higher_is_better')).toBe(2);
    expect(directionAwareDeviation(68, 70, 'higher_is_better')).toBe(-2);
    expect(directionAwareDeviation(4.5, 5.0, 'lower_is_better')).toBe(0.5);
    expect(directionAwareDeviation(5.5, 5.0, 'lower_is_better')).toBe(-0.5);
  });

  it('is null when actual or planned is missing', () => {
    expect(directionAwareDeviation(null, 70, 'higher_is_better')).toBeNull();
    expect(directionAwareDeviation(71, null, 'higher_is_better')).toBeNull();
  });
});

describe('what-if even split', () => {
  const knobs = { floor: 0, ceiling: 100, maxMonthlyImprove: 4 };
  const row = (
    storeId: number,
    signal: 'ahead_of_plan' | 'on_plan' | 'behind_plan' | 'insufficient_history',
    deviation: number,
  ) => ({
    store_id: storeId,
    latest: {
      planned: 70,
      actual: 70 + deviation,
      deviation,
      trend_deviation: 0,
      trend_months_used: 3,
      outside_band: false,
      severity: 0,
    },
    merit: { value: 0.01, share: 0.2, planned_merit: 0.01, gap_vs_plan: 0 },
    signal,
  });

  it('maps behind stores to performers and performers to behind', () => {
    expect(rebalanceCounterpartSignals('behind_plan')).toEqual(['ahead_of_plan', 'on_plan']);
    expect(rebalanceCounterpartSignals('ahead_of_plan')).toEqual(['behind_plan']);
    expect(rebalanceCounterpartSignals('on_plan')).toEqual(['behind_plan']);
    expect(rebalanceCounterpartSignals('insufficient_history')).toEqual([]);
    expect(rebalanceCounterpartSignals('outside_band', -2)).toEqual(['ahead_of_plan', 'on_plan']);
    expect(rebalanceCounterpartSignals('outside_band', 2)).toEqual(['behind_plan']);
  });

  it('clips to floor/ceiling and monthly cap vs previous month', () => {
    expect(clipPlanScore(90, 70, knobs)).toBe(74);
    expect(clipPlanScore(50, 70, knobs)).toBe(66);
    expect(clipPlanScore(-5, null, knobs)).toBe(0);
    expect(clipPlanScore(120, null, knobs)).toBe(100);
  });

  it('easing a behind store puts the deficit on ahead/on_plan, not insufficient_history', () => {
    const preview = previewWhatIfEvenSplit({
      selectedStoreId: 11,
      selectedSignal: 'behind_plan',
      selectedDeviation: -3,
      proposedLast: 69,
      stores: [
        row(10, 'ahead_of_plan', 6),
        row(11, 'behind_plan', -3),
        row(12, 'on_plan', 0),
        row(34, 'insufficient_history', -23),
      ],
      scores: {
        10: { last: 72, previous: 70 },
        11: { last: 71, previous: 72 },
        12: { last: 70, previous: 70 },
        34: { last: 80, previous: 80 },
      },
      knobs,
    });
    expect(preview).not.toBeNull();
    expect(preview!.rawDelta).toBe(-2);
    expect(preview!.pool.map((item) => item.storeId)).toEqual([10, 12]);
    expect(preview!.pool.map((item) => item.appliedDelta)).toEqual([1, 1]);
    expect(preview!.distributed).toBe(2);
    expect(preview!.unplaced).toBe(0);
  });

  it('taking slack from an ahead store gives the surplus to behind_plan', () => {
    const preview = previewWhatIfEvenSplit({
      selectedStoreId: 10,
      selectedSignal: 'ahead_of_plan',
      selectedDeviation: 6,
      proposedLast: 70,
      stores: [
        row(10, 'ahead_of_plan', 6),
        row(11, 'behind_plan', -3),
        row(34, 'insufficient_history', -23),
      ],
      scores: {
        10: { last: 72, previous: 70 },
        11: { last: 71, previous: 72 },
        34: { last: 80, previous: 80 },
      },
      knobs,
    });
    expect(preview).not.toBeNull();
    expect(preview!.pool.map((item) => item.storeId)).toEqual([11]);
    expect(preview!.pool[0].draft).toBe(73);
    expect(preview!.distributed).toBe(2);
    expect(preview!.unplaced).toBe(0);
  });

  it('reports leftover when monthly cap blocks the pool', () => {
    const preview = previewWhatIfEvenSplit({
      selectedStoreId: 10,
      selectedSignal: 'ahead_of_plan',
      selectedDeviation: 6,
      proposedLast: 66,
      stores: [row(10, 'ahead_of_plan', 6), row(11, 'behind_plan', -3)],
      scores: {
        10: { last: 72, previous: 70 },
        11: { last: 71, previous: 72 },
      },
      knobs,
    });
    expect(preview).not.toBeNull();
    // selected 72 → 66 (cap vs previous 70 keeps 66). Pool 11 can rise to 76.
    expect(preview!.draft).toBe(66);
    expect(preview!.pool[0].draft).toBe(76);
    expect(preview!.distributed).toBeCloseTo(5);
    expect(preview!.unplaced).toBeCloseTo(1);
  });

  it('honours excluded counterpart stores in even-split preview', () => {
    const preview = previewWhatIfEvenSplit({
      selectedStoreId: 10,
      selectedSignal: 'ahead_of_plan',
      selectedDeviation: 6,
      proposedLast: 70,
      stores: [
        row(10, 'ahead_of_plan', 6),
        row(11, 'behind_plan', -3),
        row(12, 'behind_plan', -1),
      ],
      scores: {
        10: { last: 72, previous: 70 },
        11: { last: 71, previous: 72 },
        12: { last: 70, previous: 70 },
      },
      knobs,
      excludedStoreIds: [12],
    });
    expect(preview).not.toBeNull();
    expect(preview!.pool.map((item) => item.storeId)).toEqual([11]);
  });

  it('previewScenarioEvenSplit distributes multiple source deltas across one pool', () => {
    const preview = previewScenarioEvenSplit({
      sourceDrafts: { 10: 70, 11: 73 },
      previewedSourceIds: [10, 11],
      stores: [
        row(10, 'ahead_of_plan', 6),
        row(11, 'behind_plan', -3),
        row(12, 'on_plan', 0),
      ],
      scores: {
        10: { last: 72, previous: 70 },
        11: { last: 71, previous: 72 },
        12: { last: 70, previous: 70 },
      },
      knobs,
    });
    expect(preview).not.toBeNull();
    expect(preview!.sources.map((item) => item.storeId)).toEqual([10, 11]);
    expect(preview!.totalSourceDelta).toBe(0);
    expect(preview!.pool.length).toBeGreaterThan(0);
  });

  it('applyDraftLastMonthToTable overlays last estimate and difference', () => {
    const table = {
      storeId: 1,
      columns: [
        { label: '1/2024', year: 2024, month: 1, isAsOf: true },
        { label: '2/2024', year: 2024, month: 2, isAsOf: false },
      ],
      estimate: [70, 72],
      actual: [71, null],
      difference: [1, null],
    };
    expect(lastEstimateIndex(table)).toBe(1);
    const drafted = applyDraftLastMonthToTable(table, 70, 'higher_is_better');
    expect(drafted.estimate).toEqual([70, 70]);
    expect(drafted.difference).toEqual([1, null]);
    expect(table.estimate[1]).toBe(72);
  });

  it('storeScoresAtPeriod reads last and previous months from projections', () => {
    const scores = storeScoresAtPeriod(
      {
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
        chain_trajectory: [],
      },
      { year: 2024, month: 2 },
      { year: 2024, month: 1 },
    );
    expect(scores[1]).toEqual({ last: 72, previous: 70 });
  });
});

describe('deviation violin', () => {
  const stores = [
    {
      store_id: 1,
      latest: {
        planned: 70,
        actual: 71,
        deviation: 1,
        trend_deviation: 0,
        trend_months_used: 3,
        outside_band: false,
        severity: 0,
      },
      merit: { value: 0.01, share: 0.5, planned_merit: 0.005, gap_vs_plan: 0.005 },
      signal: 'ahead_of_plan' as const,
    },
    {
      store_id: 2,
      latest: {
        planned: 60,
        actual: 61,
        deviation: 1.2,
        trend_deviation: 0,
        trend_months_used: 3,
        outside_band: false,
        severity: 0,
      },
      merit: { value: 0.02, share: 0.5, planned_merit: 0.005, gap_vs_plan: 0.015 },
      signal: 'ahead_of_plan' as const,
    },
    {
      store_id: 3,
      latest: {
        planned: 80,
        actual: 50,
        deviation: -30,
        trend_deviation: null,
        trend_months_used: 1,
        outside_band: false,
        severity: 0,
      },
      merit: null,
      signal: 'insufficient_history' as const,
    },
  ];

  it('returns null when no store has merit', () => {
    expect(buildDeviationViolin([stores[2]], null)).toBeNull();
  });

  it('uses only merit stores and peaks near the cluster, not the dropped outlier', () => {
    const violin = buildDeviationViolin(stores, { mean: 0, std: 2, low: -4, high: 4 });
    expect(violin).not.toBeNull();
    expect(violin!.values).toEqual([1, 1.2]);
    expect(violin!.min).toBeLessThanOrEqual(-4);
    expect(violin!.max).toBeGreaterThanOrEqual(0);
    const nearCluster = kdeDensityAt(1.1, violin!.values, violin!.bandwidth);
    const farAway = kdeDensityAt(-30, violin!.values, violin!.bandwidth);
    expect(nearCluster).toBeGreaterThan(farAway);
    expect(silvermanBandwidth(violin!.values)).toBeGreaterThan(0);
  });

  it('closedRibbonPath traces top then bottom', () => {
    const path = closedRibbonPath([
      { x: 0, top: 1, bottom: 3 },
      { x: 2, top: 1, bottom: 3 },
    ]);
    expect(path).toBe('M 0,1 L 2,1 L 2,3 L 0,3 Z');
  });

  it('stackDotHill piles overlapping X values into a hill', () => {
    const stacked = stackDotHill([10, 10, 10, 40], 4);
    const atTen = stacked.filter((dot) => dot.x === 10).map((dot) => dot.y).sort((a, b) => a - b);
    expect(atTen).toEqual([0, 8, 16]);
    expect(stacked.find((dot) => dot.x === 40)?.y).toBe(0);
  });

  it('dottedViolinDots is taller at the density peak than in the tails', () => {
    const samples = [
      { x: 0, density: 0.1 },
      { x: 20, density: 1 },
      { x: 40, density: 0.1 },
    ];
    const dots = dottedViolinDots(samples, 1, 50, 40, 8);
    const spanAt = (x: number) => {
      const ys = dots.filter((dot) => dot.x === x).map((dot) => dot.y);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(dots.length).toBeGreaterThan(0);
    expect(spanAt(20)).toBeGreaterThan(spanAt(0));
  });
});
