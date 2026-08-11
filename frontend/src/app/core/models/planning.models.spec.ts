import {
  fivePercentPlanResult,
  ttsPlanResult,
} from '../../pages/planner/components/testing/visualization.fixtures';
import {
  BaselineResponse,
  buildChainDashboardTable,
  buildStoreComboChartPoints,
  buildStoreContributionWeightModel,
  buildStoreDashboardTable,
  buildStoreGapChartModel,
  buildStorePlanActualChartPoints,
  buildStorePlanLensPoints,
  buildStoreTargetBandPoints,
  buildStoreVsChainChartPoints,
  filterDashboardPeriodsAvailableInSource,
  getStoreDetail,
  StoreBaseline,
  storeGapToTarget,
  storeTargetBandTrend,
} from './planning.models';

describe('getStoreDetail (PR-C)', () => {
  const baselineStore1: StoreBaseline = {
    store_id: 1,
    weight: 0.42,
    score: 68,
  };

  it('returns null when plan is null', () => {
    expect(getStoreDetail(null, 1, baselineStore1)).toBeNull();
  });

  it('returns null when store is missing from plan and baseline', () => {
    expect(getStoreDetail(fivePercentPlanResult, 999)).toBeNull();
  });

  it('builds five_percent detail from baseline + projections', () => {
    const plan = {
      ...fivePercentPlanResult,
      monthly_change: { '1': { '1': 1.0, '2': 2.0 } },
    };
    const detail = getStoreDetail(plan, 1, baselineStore1);

    expect(detail).not.toBeNull();
    expect(detail!.storeId).toBe(1);
    expect(detail!.current).toBe(68);
    expect(detail!.weight).toBe(0.42);
    expect(detail!.target).toBe(75);
    expect(detail!.gap).toBeCloseTo(7);
    expect(detail!.gapRelation).toBe('worse');
    expect(detail!.gapLabel).toBe('7.0 % worse than chain target');
    expect(detail!.planStart).toBe(70);
    expect(detail!.planEnd).toBe(72);
    expect(detail!.months.length).toBe(2);
    expect(detail!.monthlyChanges).toEqual([1, 2]);
  });

  it('falls back to projection start when baseline is omitted', () => {
    const detail = getStoreDetail(fivePercentPlanResult, 2);

    expect(detail).not.toBeNull();
    expect(detail!.current).toBe(72);
    expect(detail!.weight).toBeNull();
    expect(detail!.planStart).toBe(72);
    expect(detail!.planEnd).toBe(74);
    expect(detail!.gapRelation).toBe('worse');
    expect(detail!.gap).toBeCloseTo(3);
  });

  it('builds TTS detail with lower-is-better gap', () => {
    const detail = getStoreDetail(ttsPlanResult, 1, {
      store_id: 1,
      weight: 0.5,
      score: 6.2,
    });

    expect(detail).not.toBeNull();
    expect(detail!.current).toBe(6.2);
    expect(detail!.target).toBe(4.5);
    expect(detail!.gap).toBeCloseTo(1.7);
    expect(detail!.gapRelation).toBe('worse');
    expect(detail!.gapLabel).toBe('1.7 min worse than chain target');
    expect(detail!.planStart).toBe(6.0);
    expect(detail!.planEnd).toBe(5.2);
  });

  it('labels store better than chain target (TTS)', () => {
    const detail = getStoreDetail(ttsPlanResult, 2, {
      store_id: 2,
      weight: 0.3,
      score: 4.0,
    });

    expect(detail).not.toBeNull();
    expect(detail!.gapRelation).toBe('better');
    expect(detail!.gap).toBeCloseTo(0.5);
    expect(detail!.gapLabel).toBe('0.5 min better than chain target');
  });

  it('labels store at chain target', () => {
    const detail = getStoreDetail(fivePercentPlanResult, 1, {
      store_id: 1,
      weight: 0.1,
      score: 75,
    });

    expect(detail!.gap).toBe(0);
    expect(detail!.gapRelation).toBe('at_target');
    expect(detail!.gapLabel).toBe('At chain target');
  });

  it('ignores baseline for a different store id', () => {
    const detail = getStoreDetail(fivePercentPlanResult, 1, {
      store_id: 99,
      weight: 0.9,
      score: 10,
    });

    expect(detail!.current).toBe(70);
    expect(detail!.weight).toBeNull();
  });
});

describe('storeGapToTarget', () => {
  it('higher_is_better: below target is worse', () => {
    expect(storeGapToTarget(70, 75, 'higher_is_better')).toEqual({
      gap: 5,
      relation: 'worse',
    });
  });

  it('higher_is_better: above target is better', () => {
    expect(storeGapToTarget(80, 75, 'higher_is_better')).toEqual({
      gap: 5,
      relation: 'better',
    });
  });

  it('lower_is_better: above target is worse', () => {
    const result = storeGapToTarget(6.2, 4.5, 'lower_is_better');
    expect(result.relation).toBe('worse');
    expect(result.gap).toBeCloseTo(1.7);
  });

  it('lower_is_better: below target is better', () => {
    const result = storeGapToTarget(4.0, 4.5, 'lower_is_better');
    expect(result.relation).toBe('better');
    expect(result.gap).toBeCloseTo(0.5);
  });
});

describe('buildStoreVsChainChartPoints (PR-E E1.1)', () => {
  it('returns empty when plan is null', () => {
    expect(buildStoreVsChainChartPoints(null, 1)).toEqual([]);
  });

  it('returns empty when store has no projection', () => {
    expect(buildStoreVsChainChartPoints(fivePercentPlanResult, 999)).toEqual([]);
  });

  it('aligns store and chain by calendar period with constant target', () => {
    const points = buildStoreVsChainChartPoints(fivePercentPlanResult, 1);

    expect(points).toEqual([
      {
        index: 0,
        label: '1/2024',
        year: 2024,
        month: 1,
        storeScore: 70,
        chainScore: 70,
        target: 75,
      },
      {
        index: 1,
        label: '2/2024',
        year: 2024,
        month: 2,
        storeScore: 72,
        chainScore: 71,
        target: 75,
      },
      {
        index: 2,
        label: '3/2024',
        year: 2024,
        month: 3,
        storeScore: null,
        chainScore: 74,
        target: 75,
      },
    ]);
  });

  it('builds TTS points with lower-is-better target', () => {
    const points = buildStoreVsChainChartPoints(ttsPlanResult, 1);

    expect(points.length).toBe(3);
    expect(points[0]).toEqual({
      index: 0,
      label: '1/2024',
      year: 2024,
      month: 1,
      storeScore: 6.0,
      chainScore: 6.2,
      target: 4.5,
    });
    expect(points[1].storeScore).toBe(5.2);
    expect(points[1].chainScore).toBe(5.8);
    expect(points[2].storeScore).toBeNull();
    expect(points[2].chainScore).toBe(4.5);
    expect(points.every((p) => p.target === 4.5)).toBeTrue();
  });

  it('includes store-only months when chain trajectory is shorter', () => {
    const plan = {
      ...fivePercentPlanResult,
      chain_trajectory: [{ year: 2024, month: 1, score: 70 }],
      projections: [
        {
          store_id: 1,
          months: [
            { year: 2024, month: 1, score: 70 },
            { year: 2024, month: 2, score: 72 },
          ],
        },
      ],
    };

    const points = buildStoreVsChainChartPoints(plan, 1);

    expect(points).toEqual([
      {
        index: 0,
        label: '1/2024',
        year: 2024,
        month: 1,
        storeScore: 70,
        chainScore: 70,
        target: 75,
      },
      {
        index: 1,
        label: '2/2024',
        year: 2024,
        month: 2,
        storeScore: 72,
        chainScore: null,
        target: 75,
      },
    ]);
  });

  it('returns empty when store projection months are empty', () => {
    const plan = {
      ...fivePercentPlanResult,
      projections: [{ store_id: 1, months: [] }],
    };
    expect(buildStoreVsChainChartPoints(plan, 1)).toEqual([]);
  });
});

describe('buildStorePlanLensPoints', () => {
  const baselineStore1: StoreBaseline = {
    store_id: 1,
    weight: 0.5,
    score: 68,
  };

  it('returns empty when store has no projection', () => {
    expect(
      buildStorePlanLensPoints(fivePercentPlanResult, 999, {
        baselineStore: baselineStore1,
        referenceYear: 2024,
        referenceMonth: 1,
      }),
    ).toEqual([]);
  });

  it('puts baselineScore only on the reference month, not on future plan months', () => {
    const points = buildStorePlanLensPoints(fivePercentPlanResult, 1, {
      baselineStore: baselineStore1,
      referenceYear: 2024,
      referenceMonth: 1,
    });

    expect(points.length).toBe(3);
    expect(points[0]).toEqual({
      index: 0,
      label: '1/2024',
      year: 2024,
      month: 1,
      storeScore: 70,
      chainScore: 70,
      baselineScore: 68,
    });
    expect(points[1].baselineScore).toBeNull();
    expect(points[1].storeScore).toBe(72);
    expect(points[1].chainScore).toBe(71);
    expect(points[2].baselineScore).toBeNull();
  });

  it('uses actualByPeriod for source-backed months including after reference', () => {
    const points = buildStorePlanLensPoints(fivePercentPlanResult, 1, {
      baselineStore: baselineStore1,
      referenceYear: 2024,
      referenceMonth: 1,
      actualByPeriod: {
        '2024-1': 67,
        '2024-2': 69,
      },
    });

    expect(points[0].baselineScore).toBe(67);
    expect(points[1].baselineScore).toBe(69);
    expect(points[2].baselineScore).toBeNull();
  });

  it('allows null baseline when baseline store and series are missing', () => {
    const points = buildStorePlanLensPoints(fivePercentPlanResult, 1, {
      referenceYear: 2024,
      referenceMonth: 1,
    });
    expect(points.length).toBeGreaterThan(0);
    expect(points.every((p) => p.baselineScore === null)).toBeTrue();
  });
});

describe('buildStorePlanActualChartPoints', () => {
  const baselineStore1: StoreBaseline = {
    store_id: 1,
    weight: 0.5,
    score: 68,
  };

  it('returns empty when plan is null', () => {
    expect(buildStorePlanActualChartPoints(null, 1)).toEqual([]);
  });

  it('puts actual only on the reference month, not on future plan months', () => {
    const points = buildStorePlanActualChartPoints(fivePercentPlanResult, 1, {
      baselineStore: baselineStore1,
      referenceYear: 2024,
      referenceMonth: 1,
    });

    expect(points.length).toBe(3);
    expect(points[0].actualScore).toBe(68);
    expect(points[0].storePlanScore).toBe(70);
    expect(points[0].chainScore).toBe(70);
    expect(points[1].actualScore).toBeNull();
    expect(points[1].storePlanScore).toBe(72);
    expect(points[2].actualScore).toBeNull();
  });

  it('prepends reference month when projections start later', () => {
    const plan = {
      ...fivePercentPlanResult,
      projections: [
        {
          store_id: 1,
          months: [
            { year: 2024, month: 2, score: 72 },
            { year: 2024, month: 3, score: 74 },
          ],
        },
      ],
      chain_trajectory: [
        { year: 2024, month: 2, score: 71 },
        { year: 2024, month: 3, score: 74 },
      ],
    };

    const points = buildStorePlanActualChartPoints(plan, 1, {
      baselineStore: baselineStore1,
      referenceYear: 2024,
      referenceMonth: 1,
    });

    expect(points[0]).toEqual(
      jasmine.objectContaining({
        year: 2024,
        month: 1,
        actualScore: 68,
        storePlanScore: null,
        chainScore: 70,
      }),
    );
    expect(points[1].actualScore).toBeNull();
    expect(points[1].storePlanScore).toBe(72);
  });

  it('uses actualByPeriod for source-backed months including after reference', () => {
    const points = buildStorePlanActualChartPoints(fivePercentPlanResult, 1, {
      baselineStore: baselineStore1,
      referenceYear: 2024,
      referenceMonth: 1,
      actualByPeriod: {
        '2024-1': 67,
        '2024-2': 69,
        '2024-3': 70.5,
      },
    });

    expect(points[0].actualScore).toBe(67);
    expect(points[1].actualScore).toBe(69);
    expect(points[2].actualScore).toBe(70.5);
    expect(points[0].storePlanScore).toBe(70);
    expect(points[1].storePlanScore).toBe(72);
  });
});

describe('buildStoreComboChartPoints (Chart #1)', () => {
  it('returns empty when plan is null', () => {
    expect(buildStoreComboChartPoints(null, 1)).toEqual([]);
  });

  it('attaches monthlyChange from API keys onto aligned periods', () => {
    const plan = {
      ...fivePercentPlanResult,
      monthly_change: { '1': { '1': 1.0, '2': 2.0 } },
    };
    const points = buildStoreComboChartPoints(plan, 1);

    expect(points.length).toBe(3);
    expect(points[0]).toEqual({
      index: 0,
      label: '1/2024',
      year: 2024,
      month: 1,
      storeScore: 70,
      chainScore: 70,
      target: 75,
      monthlyChange: 1,
    });
    expect(points[1].monthlyChange).toBe(2);
    expect(points[1].storeScore).toBe(72);
    // March exists on chain only — no planProjectionPeriods index → null change
    expect(points[2].monthlyChange).toBeNull();
    expect(points[2].storeScore).toBeNull();
    expect(points[2].chainScore).toBe(74);
  });

  it('returns empty for unknown store', () => {
    expect(buildStoreComboChartPoints(fivePercentPlanResult, 999)).toEqual([]);
  });
});

describe('buildStoreGapChartModel (Gap to Target)', () => {
  const baselineStore1: StoreBaseline = {
    store_id: 1,
    weight: 0.42,
    score: 68,
  };

  it('returns null when detail is null', () => {
    expect(buildStoreGapChartModel(null)).toBeNull();
  });

  it('builds five_percent worse-than-target model', () => {
    const detail = getStoreDetail(fivePercentPlanResult, 1, baselineStore1);
    const model = buildStoreGapChartModel(detail, 0, 100);

    expect(model).not.toBeNull();
    expect(model!.current).toBe(68);
    expect(model!.target).toBe(75);
    expect(model!.gap).toBeCloseTo(7);
    expect(model!.relation).toBe('worse');
    expect(model!.gapLabel).toBe('7.0 % worse than chain target');
    expect(model!.rangeMin).toBeLessThan(model!.current);
    expect(model!.rangeMax).toBeGreaterThan(model!.target);
  });

  it('builds TTS better-than-target model', () => {
    const detail = getStoreDetail(ttsPlanResult, 2, {
      store_id: 2,
      weight: 0.3,
      score: 4.0,
    });
    const model = buildStoreGapChartModel(detail, 2, 15);

    expect(model!.relation).toBe('better');
    expect(model!.gap).toBeCloseTo(0.5);
  });
});

describe('buildStoreTargetBandPoints (Store vs Target Band)', () => {
  it('returns empty when plan is null', () => {
    expect(buildStoreTargetBandPoints(null, 1)).toEqual([]);
  });

  it('builds store trajectory with constant target', () => {
    const points = buildStoreTargetBandPoints(fivePercentPlanResult, 1);

    expect(points).toEqual([
      {
        index: 0,
        label: '1/2024',
        year: 2024,
        month: 1,
        storeScore: 70,
        target: 75,
      },
      {
        index: 1,
        label: '2/2024',
        year: 2024,
        month: 2,
        storeScore: 72,
        target: 75,
      },
    ]);
    expect(storeTargetBandTrend(points, 'higher_is_better')).toBe('closing');
  });

  it('detects widening when store moves away from target (TTS)', () => {
    const points = [
      { index: 0, label: '1/2024', year: 2024, month: 1, storeScore: 5.0, target: 4.5 },
      { index: 1, label: '2/2024', year: 2024, month: 2, storeScore: 6.0, target: 4.5 },
    ];
    expect(storeTargetBandTrend(points, 'lower_is_better')).toBe('widening');
  });

  it('returns empty for unknown store', () => {
    expect(buildStoreTargetBandPoints(fivePercentPlanResult, 999)).toEqual([]);
  });
});

describe('buildStoreContributionWeightModel (Contribution Weight)', () => {
  const baseline: BaselineResponse = {
    reference_year: 2024,
    reference_month: 1,
    metric_id: 'five_percent',
    unit: '%',
    direction: 'higher_is_better',
    chain_score: 70,
    weighting: 'equal',
    stores: [
      { store_id: 1, weight: 0.5, score: 68 },
      { store_id: 2, weight: 0.3, score: 72 },
      { store_id: 3, weight: 0.2, score: 70 },
    ],
    summary: { stores_with_score: 3, stores_total: 3 },
  };

  it('returns null when baseline is null', () => {
    expect(buildStoreContributionWeightModel(null, 1)).toBeNull();
  });

  it('builds weight share and rank for a store', () => {
    const model = buildStoreContributionWeightModel(baseline, 2);

    expect(model).toEqual({
      storeId: 2,
      weight: 0.3,
      weightPercent: 30,
      restWeight: 0.7,
      restPercent: 70,
      storesTotal: 3,
      rankByWeight: 2,
    });
  });

  it('ranks heaviest store as 1', () => {
    const model = buildStoreContributionWeightModel(baseline, 1);
    expect(model!.rankByWeight).toBe(1);
    expect(model!.weightPercent).toBe(50);
  });

  it('returns null for unknown store', () => {
    expect(buildStoreContributionWeightModel(baseline, 999)).toBeNull();
  });
});

describe('buildChainDashboardTable', () => {
  it('shows metric structure with empty estimates before a plan', () => {
    const table = buildChainDashboardTable(null, {
      referenceYear: 2024,
      referenceMonth: 1,
      nMonths: 2,
      baselineByMetric: { five_percent: 70, tts: 6.2 },
    });

    expect(table.periods).toEqual([
      { year: 2024, month: 1 },
      { year: 2024, month: 2 },
      { year: 2024, month: 3 },
    ]);
    expect(table.blocks.map((block) => block.metric.id)).toEqual(['five_percent', 'tts']);
    expect(table.blocks[0].estimate).toEqual([null, null, null]);
    expect(table.blocks[0].actual).toEqual([70, null, null]);
    expect(table.blocks[1].actual).toEqual([6.2, null, null]);
  });

  it('fills estimate from chain_trajectory when plan exists', () => {
    const table = buildChainDashboardTable(
      {
        reference_year: 2024,
        reference_month: 1,
        n_months: 1,
        metrics: {
          five_percent: {
            ...fivePercentPlanResult,
            chain_trajectory: [
              { year: 2024, month: 1, score: 70 },
              { year: 2024, month: 2, score: 71 },
            ],
            projections: [
              {
                store_id: 1,
                months: [
                  { year: 2024, month: 1, score: 68 },
                  { year: 2024, month: 2, score: 72 },
                ],
              },
            ],
          },
        },
      },
      {
        referenceYear: 2024,
        referenceMonth: 1,
        nMonths: 1,
        baselineByMetric: { five_percent: 70 },
      },
    );

    expect(table.blocks[0].estimate).toEqual([70, 71]);
    expect(table.blocks[0].actual).toEqual([70, null]);
    expect(table.blocks[1].estimate).toEqual([null, null]);
  });
  it('fills actual from multi-month source series when provided', () => {
    const table = buildChainDashboardTable(null, {
      referenceYear: 2025,
      referenceMonth: 6,
      nMonths: 2,
      baselineByMetric: { five_percent: 70 },
      actualByMetricPeriod: {
        five_percent: {
          '2025-6': 70,
          '2025-7': 71.2,
        },
      },
    });

    expect(table.blocks[0].actual).toEqual([70, 71.2, null]);
  });
});

describe('buildStoreDashboardTable', () => {
  it('shows metric structure with empty estimates before a plan', () => {
    const table = buildStoreDashboardTable(null, 108, {
      referenceYear: 2024,
      referenceMonth: 1,
      nMonths: 2,
      baselineByMetric: { five_percent: 68 },
    });

    expect(table.periods).toEqual([
      { year: 2024, month: 1 },
      { year: 2024, month: 2 },
      { year: 2024, month: 3 },
    ]);
    expect(table.blocks.map((block) => block.metric.id)).toEqual(['five_percent', 'tts']);
    expect(table.blocks[0].estimate).toEqual([null, null, null]);
    expect(table.blocks[0].actual).toEqual([68, null, null]);
    expect(table.blocks[1].estimate).toEqual([null, null, null]);
  });

  it('fills estimate from store projections for the selected store', () => {
    const table = buildStoreDashboardTable(
      {
        reference_year: 2024,
        reference_month: 1,
        n_months: 1,
        metrics: {
          five_percent: {
            ...fivePercentPlanResult,
            projections: [
              {
                store_id: 108,
                months: [
                  { year: 2024, month: 1, score: 68 },
                  { year: 2024, month: 2, score: 72 },
                ],
              },
              {
                store_id: 99,
                months: [
                  { year: 2024, month: 1, score: 50 },
                  { year: 2024, month: 2, score: 55 },
                ],
              },
            ],
          },
        },
      },
      108,
      {
        referenceYear: 2024,
        referenceMonth: 1,
        nMonths: 1,
        baselineByMetric: { five_percent: 68 },
      },
    );

    expect(table.blocks[0].estimate).toEqual([68, 72]);
    expect(table.blocks[0].actual).toEqual([68, null]);
    expect(table.blocks[1].estimate).toEqual([null, null]);
  });

  it('falls back to projection at reference when baseline for that metric is missing', () => {
    const table = buildStoreDashboardTable(
      {
        reference_year: 2024,
        reference_month: 1,
        n_months: 1,
        metrics: {
          tts: {
            ...ttsPlanResult,
            projections: [
              {
                store_id: 1,
                months: [
                  { year: 2024, month: 1, score: 6.0 },
                  { year: 2024, month: 2, score: 5.5 },
                ],
              },
            ],
          },
        },
      },
      1,
      {
        referenceYear: 2024,
        referenceMonth: 1,
        nMonths: 1,
        baselineByMetric: {},
      },
    );

    const ttsBlock = table.blocks.find((block) => block.metric.id === 'tts')!;
    expect(ttsBlock.estimate).toEqual([6.0, 5.5]);
    expect(ttsBlock.actual).toEqual([6.0, null]);
  });

  it('fills store actual from multi-month source series when provided', () => {
    const table = buildStoreDashboardTable(null, 108, {
      referenceYear: 2025,
      referenceMonth: 6,
      nMonths: 2,
      baselineByMetric: { five_percent: 68 },
      actualByMetricPeriod: {
        five_percent: {
          '2025-6': 68,
          '2025-7': 69.5,
        },
      },
    });

    expect(table.blocks[0].actual).toEqual([68, 69.5, null]);
  });
});

describe('filterDashboardPeriodsAvailableInSource', () => {
  it('keeps only months listed in reference periods', () => {
    const filtered = filterDashboardPeriodsAvailableInSource(
      [
        { year: 2025, month: 6 },
        { year: 2025, month: 7 },
        { year: 2025, month: 8 },
      ],
      {
        years: [2025],
        months_by_year: { '2025': [6, 7] },
      },
    );
    expect(filtered).toEqual([
      { year: 2025, month: 6 },
      { year: 2025, month: 7 },
    ]);
  });
});
