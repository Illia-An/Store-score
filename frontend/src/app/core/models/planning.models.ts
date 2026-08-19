import {
  DEFAULT_METRIC_ID,
  getMetricConfig,
  METRIC_CONFIG,
  MetricConfig,
  MetricDirection,
  MetricId,
} from './metric.config';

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
  metric_id: string;
  unit: string;
  direction: MetricDirection;
  chain_score: number;
  weighting: string;
  stores: StoreBaseline[];
  summary: BaselineSummary;
}

export interface MetricBaselineSummary {
  value: number;
  unit: string;
  direction: MetricDirection;
  weighting: string;
  stores_with_score?: number;
  stores_total?: number;
}

export interface MultiMetricBaselineResponse {
  reference_year: number;
  reference_month: number;
  ref: [number, number];
  metrics: Record<string, MetricBaselineSummary>;
}

export type TrajectoryMode = 'uniform' | 'front_loaded' | 'accelerated';

export interface SharedPlanParams {
  priority_power?: number;
  trajectory?: TrajectoryMode;
  power?: number;
  growth_factor?: number;
  max_monthly_improve?: number;
}

/** Preferred multi-metric planning request (PR #6). */
export interface MultiMetricPlanRequest {
  reference_year: number;
  reference_month: number;
  horizon: number;
  targets: Record<string, number>;
  params?: SharedPlanParams;
}

/** Build a multi-metric plan request for POST /plans. */
export function buildMultiMetricPlanRequest(
  referenceYear: number,
  referenceMonth: number,
  horizon: number,
  targets: Record<string, number>,
  params?: SharedPlanParams,
): MultiMetricPlanRequest {
  const body: MultiMetricPlanRequest = {
    reference_year: referenceYear,
    reference_month: referenceMonth,
    horizon,
    targets,
  };
  if (params && Object.keys(params).length > 0) {
    body.params = params;
  }
  return body;
}

/** Convert legacy single-metric PlanRequest to MultiMetricPlanRequest. */
export function legacyPlanRequestToMultiMetric(request: PlanRequest): MultiMetricPlanRequest {
  const metricId = request.metric_id ?? DEFAULT_METRIC_ID;
  return buildMultiMetricPlanRequest(
    request.reference_year,
    request.reference_month,
    request.n_months,
    { [metricId]: request.target_score },
    {
      max_monthly_improve: request.max_monthly_improve,
      priority_power: request.priority_power,
      trajectory: request.trajectory,
      power: request.power,
      growth_factor: request.growth_factor,
    },
  );
}

/**
 * Legacy single-metric request — still accepted by the API.
 * Prefer MultiMetricPlanRequest for new code.
 */
export interface PlanRequest {
  reference_year: number;
  reference_month: number;
  metric_id?: MetricId;
  target_score: number;
  n_months: number;
  max_monthly_improve: number;
  priority_power: number;
  trajectory: TrajectoryMode;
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

/** One store row for the monthly-change table (MetricPlanResult.monthly_change). */
export interface StoreMonthlyChangeRow {
  store_id: number;
  changes: (number | null)[];
}

export interface MetricPlanResult {
  metric_id: string;
  direction: MetricDirection;
  unit: string;
  current_chain: number;
  target: number;
  required_change: number;
  achievable_change: number;
  final_chain: number;
  feasible: boolean;
  store_end_of_period: Record<string, Record<string, number>>;
  monthly_change: Record<string, Record<string, number>>;
  projections: StoreProjection[];
  chain_trajectory: MonthScore[];
}

export interface MultiMetricPlanResult {
  reference_year: number;
  reference_month: number;
  n_months: number;
  metrics: Record<string, MetricPlanResult>;
}

export interface PlanSaveResponse {
  rows_written: number;
  metric_types: string[];
  store_count: number;
  reference_year: number;
  reference_month: number;
  n_months: number;
  plan_run_id?: number | null;
}

export interface PlanLatestSnapshot {
  plan_run_id: number;
  saved_at: string;
  reference_year: number;
  reference_month: number;
  n_months: number;
  params: SharedPlanParams;
  metrics: Record<string, MetricPlanResult>;
}

export interface PlanLatestResponse {
  plan: PlanLatestSnapshot | null;
}

/** Merge per-metric runs into one cached multi-metric result. */
export function mergeMultiMetricPlanResults(
  existing: MultiMetricPlanResult | null,
  incoming: MultiMetricPlanResult,
): MultiMetricPlanResult {
  return {
    reference_year: incoming.reference_year,
    reference_month: incoming.reference_month,
    n_months: incoming.n_months,
    metrics: {
      ...(existing?.metrics ?? {}),
      ...incoming.metrics,
    },
  };
}

/** Calendar periods for plan tables — from projections, then chain trajectory. */
export function planProjectionPeriods(result: MetricPlanResult | null): MonthScore[] {
  if (!result) {
    return [];
  }
  const fromProjections = result.projections[0]?.months;
  if (fromProjections?.length) {
    return fromProjections;
  }
  return result.chain_trajectory ?? [];
}

/** Filter store projections for heatmap display. */
export function filterStoreProjections(
  result: MetricPlanResult | null,
  storeIds: number[],
  limit = 10,
): StoreProjection[] {
  if (!result?.projections?.length) {
    return [];
  }
  if (storeIds.length) {
    return result.projections.filter((projection) => storeIds.includes(projection.store_id));
  }
  return result.projections.slice(0, limit);
}

/** Read one store's monthly improvement magnitude (1-based month keys from API). */
export function monthlyChangeAt(
  result: MetricPlanResult,
  storeId: number,
  periodIndex: number,
): number | null {
  const changes = result.monthly_change[String(storeId)];
  if (!changes) {
    return null;
  }
  const oneBased = String(periodIndex + 1);
  const raw = changes[oneBased] ?? changes[String(periodIndex)];
  return raw == null ? null : Number(raw);
}

/** Build monthly-change rows aligned with projection periods. */
export function buildMonthlyChangeRows(
  result: MetricPlanResult | null,
  storeIds: number[],
  limit = 10,
): StoreMonthlyChangeRow[] {
  const periods = planProjectionPeriods(result);
  if (!result || !periods.length) {
    return [];
  }
  const ids = storeIds.length
    ? storeIds
    : Object.keys(result.monthly_change)
        .map((id) => Number(id))
        .filter((id) => !Number.isNaN(id))
        .slice(0, limit);
  return ids.map((storeId) => ({
    store_id: storeId,
    changes: periods.map((_, index) => monthlyChangeAt(result, storeId, index)),
  }));
}

/** How a store score sits relative to the chain target. */
export type StoreGapRelation = 'worse' | 'better' | 'at_target';

/** Single-store lens over one MetricPlanResult (Store tab data). */
export interface StoreDetail {
  storeId: number;
  current: number | null;
  weight: number | null;
  target: number;
  /** Absolute distance from current to chain target (0 when at target). */
  gap: number | null;
  gapRelation: StoreGapRelation | null;
  gapLabel: string;
  planStart: number | null;
  planEnd: number | null;
  months: MonthScore[];
  monthlyChanges: (number | null)[];
}

const GAP_TOLERANCE = 1e-9;

/** Classify store current value vs chain target for a metric direction. */
export function storeGapToTarget(
  current: number,
  target: number,
  direction: MetricDirection,
): { gap: number; relation: StoreGapRelation } {
  if (direction === 'higher_is_better') {
    if (current + GAP_TOLERANCE < target) {
      return { gap: target - current, relation: 'worse' };
    }
    if (current - GAP_TOLERANCE > target) {
      return { gap: current - target, relation: 'better' };
    }
    return { gap: 0, relation: 'at_target' };
  }

  if (current - GAP_TOLERANCE > target) {
    return { gap: current - target, relation: 'worse' };
  }
  if (current + GAP_TOLERANCE < target) {
    return { gap: target - current, relation: 'better' };
  }
  return { gap: 0, relation: 'at_target' };
}

function formatGapLabel(
  gap: number,
  relation: StoreGapRelation,
  unit: string,
): string {
  if (relation === 'at_target') {
    return 'At chain target';
  }
  const magnitude = gap.toFixed(1);
  const side = relation === 'worse' ? 'worse than' : 'better than';
  return `${magnitude} ${unit} ${side} chain target`;
}

/**
 * Build Store-tab detail for one store from a single-metric plan.
 *
 * ``current`` / ``weight`` prefer ``baselineStore`` when provided; otherwise
 * ``current`` falls back to the first projection month.
 * Returns ``null`` when the store is absent from both baseline and projections.
 */
export function getStoreDetail(
  plan: MetricPlanResult | null,
  storeId: number,
  baselineStore?: StoreBaseline | null,
): StoreDetail | null {
  if (!plan) {
    return null;
  }

  const baseline =
    baselineStore && baselineStore.store_id === storeId ? baselineStore : null;
  const projection = plan.projections.find((row) => row.store_id === storeId) ?? null;

  if (!baseline && !projection) {
    return null;
  }

  const months = projection?.months ?? [];
  const planStart = months.length ? months[0].score : null;
  const planEnd = months.length ? months[months.length - 1].score : null;
  const current = baseline?.score ?? planStart;
  const weight = baseline?.weight ?? null;
  const periods = planProjectionPeriods(plan);
  const monthlyChanges = periods.map((_, index) => monthlyChangeAt(plan, storeId, index));

  if (current == null || Number.isNaN(current)) {
    return {
      storeId,
      current: null,
      weight,
      target: plan.target,
      gap: null,
      gapRelation: null,
      gapLabel: 'No current value',
      planStart,
      planEnd,
      months,
      monthlyChanges,
    };
  }

  const { gap, relation } = storeGapToTarget(current, plan.target, plan.direction);
  return {
    storeId,
    current,
    weight,
    target: plan.target,
    gap,
    gapRelation: relation,
    gapLabel: formatGapLabel(gap, relation, plan.unit),
    planStart,
    planEnd,
    months,
    monthlyChanges,
  };
}

/** View-model for the Store-tab Gap to Target bullet chart. */
export interface StoreGapChartModel {
  storeId: number;
  current: number;
  target: number;
  gap: number;
  relation: StoreGapRelation;
  gapLabel: string;
  rangeMin: number;
  rangeMax: number;
}

/**
 * Build a bullet-chart model from {@link StoreDetail}.
 * Returns ``null`` when current/gap are unavailable.
 */
export function buildStoreGapChartModel(
  detail: StoreDetail | null,
  floor = 0,
  ceiling = 100,
): StoreGapChartModel | null {
  if (
    detail == null ||
    detail.current == null ||
    detail.gap == null ||
    detail.gapRelation == null
  ) {
    return null;
  }

  const values = [detail.current, detail.target, floor, ceiling];
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = rawMax - rawMin;
  const pad = span < 1e-9 ? 1 : span * 0.08;

  return {
    storeId: detail.storeId,
    current: detail.current,
    target: detail.target,
    gap: detail.gap,
    relation: detail.gapRelation,
    gapLabel: detail.gapLabel,
    rangeMin: rawMin - pad,
    rangeMax: rawMax + pad,
  };
}

/** Score for a store in one projection period. */
export function scoreForProjectionPeriod(
  projection: StoreProjection,
  period: MonthScore,
): number | null {
  const match = projection.months.find(
    (month) => month.year === period.year && month.month === period.month,
  );
  return match?.score ?? null;
}

/** Chain score for a calendar period from MetricPlanResult.chain_trajectory. */
export function chainScoreForPeriod(
  result: MetricPlanResult | null,
  period: MonthScore,
): number | null {
  const match = result?.chain_trajectory.find(
    (month) => month.year === period.year && month.month === period.month,
  );
  return match?.score ?? null;
}

/** Display label for a projection period column (e.g. ``2/2024``). */
export function periodLabel(period: Pick<MonthScore, 'year' | 'month'>): string {
  return `${period.month}/${period.year}`;
}

/** Metric display config for a plan result (no hardcoded metric ids in components). */
export function metricConfigForPlan(result: MetricPlanResult): MetricConfig {
  return getMetricConfig(result.metric_id);
}

/** One metric row for the multi-metric overview panel. */
export interface MetricOverviewRow {
  metric: MetricConfig;
  plan: MetricPlanResult | null;
}

/** Build overview rows for all registered metrics (planned or not). */
export function buildMetricOverviewRows(result: MultiMetricPlanResult | null): MetricOverviewRow[] {
  return METRIC_CONFIG.map((metric) => ({
    metric,
    plan: result?.metrics[metric.id] ?? null,
  }));
}

/** Metric plan results from ``MultiMetricPlanResult.metrics`` in registry order. */
export function getPlannedMetricResults(result: MultiMetricPlanResult | null): MetricPlanResult[] {
  if (!result) {
    return [];
  }
  return METRIC_CONFIG
    .map((metric) => result.metrics[metric.id])
    .filter((plan): plan is MetricPlanResult => plan != null);
}

/** Whether any registered metric has plan data in a multi-metric result. */
export function hasPlannedMetrics(result: MultiMetricPlanResult | null): boolean {
  return getPlannedMetricResults(result).length > 0;
}

/** One point on a chain trajectory chart (month index + score). */
export interface TrajectoryChartPoint {
  index: number;
  label: string;
  score: number;
  period: MonthScore;
}

/** Chain trajectory points for SVG/line charts — order preserved from API. */
export function buildChainTrajectoryChartPoints(result: MetricPlanResult | null): TrajectoryChartPoint[] {
  if (!result?.chain_trajectory?.length) {
    return [];
  }
  return result.chain_trajectory.map((period, index) => ({
    index,
    label: String(index),
    score: period.score,
    period,
  }));
}

/** One point on a store-vs-chain comparison chart (Store tab). */
export interface StoreVsChainChartPoint {
  index: number;
  label: string;
  year: number;
  month: number;
  storeScore: number | null;
  chainScore: number | null;
  /** Chain target — constant across the series for a horizontal guide line. */
  target: number;
}

/**
 * Align store projection months with chain_trajectory by calendar period.
 *
 * Returns ``[]`` when plan is null or the store has no projection months.
 * Missing store/chain values for a period become ``null`` (gap in that series).
 */
export function buildStoreVsChainChartPoints(
  plan: MetricPlanResult | null,
  storeId: number,
): StoreVsChainChartPoint[] {
  if (!plan) {
    return [];
  }

  const projection = plan.projections.find((row) => row.store_id === storeId) ?? null;
  if (!projection?.months?.length) {
    return [];
  }

  const periodKeys = new Map<string, { year: number; month: number }>();
  for (const month of plan.chain_trajectory ?? []) {
    periodKeys.set(`${month.year}-${month.month}`, { year: month.year, month: month.month });
  }
  for (const month of projection.months) {
    periodKeys.set(`${month.year}-${month.month}`, { year: month.year, month: month.month });
  }

  const periods = [...periodKeys.values()].sort((a, b) =>
    a.year !== b.year ? a.year - b.year : a.month - b.month,
  );

  return periods.map((period, index) => {
    const stub: MonthScore = { year: period.year, month: period.month, score: 0 };
    return {
      index,
      label: periodLabel(stub),
      year: period.year,
      month: period.month,
      storeScore: scoreForProjectionPeriod(projection, stub),
      chainScore: chainScoreForPeriod(plan, stub),
      target: plan.target,
    };
  });
}

/**
 * Primary Store-page lens point: plan store, plan chain, and baseline (actual).
 *
 * ``baselineScore`` uses the same fact resolution as {@link buildStorePlanActualChartPoints}:
 * source-backed ``actualByPeriod`` when present, else baseline on the reference month only.
 * Later months without facts stay ``null`` (no invented line to year end).
 */
export interface StorePlanLensPoint {
  index: number;
  label: string;
  year: number;
  month: number;
  storeScore: number | null;
  chainScore: number | null;
  /** Observed store value — null when unknown / not on reference without series. */
  baselineScore: number | null;
}

export interface StorePlanLensOptions {
  baselineStore?: StoreBaseline | null;
  referenceYear?: number | null;
  referenceMonth?: number | null;
  /**
   * Optional historical actuals keyed ``${year}-${month}``.
   * When present, preferred for Baseline (actual) (including months after reference).
   */
  actualByPeriod?: Record<string, number> | null;
}

/**
 * Build Store / Chain / Baseline series for the primary store plan lens.
 *
 * Periods follow {@link buildStoreVsChainChartPoints}. Returns ``[]`` when the
 * store has no projection months (caller shows empty state).
 *
 * Baseline (actual) resolution matches plan vs actual:
 * 1. ``actualByPeriod`` for the calendar key when present
 * 2. else baseline score on the reference month only
 */
export function buildStorePlanLensPoints(
  plan: MetricPlanResult | null,
  storeId: number,
  options: StorePlanLensOptions | null | undefined = null,
): StorePlanLensPoint[] {
  const base = buildStoreVsChainChartPoints(plan, storeId);
  if (!base.length) {
    return [];
  }

  const baselineStore = options?.baselineStore ?? null;
  const referenceYear = options?.referenceYear ?? null;
  const referenceMonth = options?.referenceMonth ?? null;
  const actualByPeriod = options?.actualByPeriod ?? null;
  const baselineScore =
    baselineStore != null && Number.isFinite(baselineStore.score) ? baselineStore.score : null;

  return base.map((point) => {
    const key = `${point.year}-${point.month}`;
    let periodBaseline: number | null = null;
    const fromSeries = actualByPeriod?.[key];
    if (fromSeries != null && Number.isFinite(fromSeries)) {
      periodBaseline = Number(fromSeries);
    } else if (
      referenceYear != null &&
      referenceMonth != null &&
      point.year === referenceYear &&
      point.month === referenceMonth &&
      baselineScore != null
    ) {
      periodBaseline = baselineScore;
    }

    return {
      index: point.index,
      label: point.label,
      year: point.year,
      month: point.month,
      storeScore: point.storeScore,
      chainScore: point.chainScore,
      baselineScore: periodBaseline,
    };
  });
}

/**
 * Store-page bar+line chart point: store plan / actual / chain.
 *
 * ``actualScore`` is set only for periods that are not in the future relative to
 * the reference month (glossary: Baseline value). v1 typically has actual only
 * on the reference period; later months stay ``null`` (no bar into the future).
 */
export interface StorePlanActualChartPoint {
  index: number;
  label: string;
  year: number;
  month: number;
  /** Planned end-of-month store value (estimates). */
  storePlanScore: number | null;
  /** Observed store value — null when unknown or future vs reference. */
  actualScore: number | null;
  chainScore: number | null;
}

export interface StorePlanActualChartOptions {
  baselineStore?: StoreBaseline | null;
  referenceYear?: number | null;
  referenceMonth?: number | null;
  /**
   * Optional historical actuals keyed ``${year}-${month}``.
   * When present, these source-backed values are preferred for Actual bars
   * (including months after the plan reference). When omitted, only the
   * reference-month baseline score is used as actual.
   */
  actualByPeriod?: Record<string, number> | null;
}

function periodSortKey(year: number, month: number): number {
  return year * 12 + month;
}

function isFutureVsReference(
  year: number,
  month: number,
  referenceYear: number,
  referenceMonth: number,
): boolean {
  return periodSortKey(year, month) > periodSortKey(referenceYear, referenceMonth);
}

/**
 * Build Store (plan) / Actual / Chain series for the bar+line store chart.
 *
 * Ensures the reference month is on the X axis when known so the actual bar is
 * visible even if plan projections start after the reference.
 *
 * Actual resolution:
 * 1. ``actualByPeriod`` for the calendar key when present (source-backed fact)
 * 2. else baseline score on the reference month only (no invented future)
 */
export function buildStorePlanActualChartPoints(
  plan: MetricPlanResult | null,
  storeId: number,
  options: StorePlanActualChartOptions | null | undefined = null,
): StorePlanActualChartPoint[] {
  if (!plan) {
    return [];
  }

  const baselineStore = options?.baselineStore ?? null;
  const referenceYear = options?.referenceYear ?? null;
  const referenceMonth = options?.referenceMonth ?? null;
  const actualByPeriod = options?.actualByPeriod ?? null;

  const base = buildStoreVsChainChartPoints(plan, storeId);
  const periodMap = new Map<string, { year: number; month: number }>();
  for (const point of base) {
    periodMap.set(`${point.year}-${point.month}`, { year: point.year, month: point.month });
  }

  if (referenceYear != null && referenceMonth != null) {
    const refKey = `${referenceYear}-${referenceMonth}`;
    if (!periodMap.has(refKey)) {
      periodMap.set(refKey, { year: referenceYear, month: referenceMonth });
    }
  }

  if (actualByPeriod) {
    for (const key of Object.keys(actualByPeriod)) {
      const [yearRaw, monthRaw] = key.split('-');
      const year = Number(yearRaw);
      const month = Number(monthRaw);
      if (!Number.isFinite(year) || !Number.isFinite(month) || periodMap.has(key)) {
        continue;
      }
      periodMap.set(key, { year, month });
    }
  }

  if (!periodMap.size) {
    return [];
  }

  const periods = [...periodMap.values()].sort((a, b) =>
    a.year !== b.year ? a.year - b.year : a.month - b.month,
  );

  const byPeriod = new Map(base.map((point) => [`${point.year}-${point.month}`, point]));
  const baselineScore =
    baselineStore != null && Number.isFinite(baselineStore.score) ? baselineStore.score : null;
  const projection = plan.projections.find((row) => row.store_id === storeId) ?? null;

  return periods.map((period, index) => {
    const key = `${period.year}-${period.month}`;
    const aligned = byPeriod.get(key);
    const stub: MonthScore = { year: period.year, month: period.month, score: 0 };

    let actualScore: number | null = null;
    const fromSeries = actualByPeriod?.[key];
    if (fromSeries != null && Number.isFinite(fromSeries)) {
      actualScore = Number(fromSeries);
    } else if (
      referenceYear != null &&
      referenceMonth != null &&
      period.year === referenceYear &&
      period.month === referenceMonth &&
      baselineScore != null &&
      !isFutureVsReference(period.year, period.month, referenceYear, referenceMonth)
    ) {
      actualScore = baselineScore;
    }

    let chainScore = aligned?.chainScore ?? chainScoreForPeriod(plan, stub);
    if (
      chainScore == null &&
      referenceYear === period.year &&
      referenceMonth === period.month &&
      Number.isFinite(plan.current_chain)
    ) {
      chainScore = plan.current_chain;
    }

    const storePlanScore =
      aligned?.storeScore ??
      (projection ? scoreForProjectionPeriod(projection, stub) : null);

    return {
      index,
      label: periodLabel(stub),
      year: period.year,
      month: period.month,
      storePlanScore,
      actualScore,
      chainScore,
    };
  });
}

/** One month on the Store combo chart (paired bars + monthly change). */
export interface StoreComboChartPoint {
  index: number;
  label: string;
  year: number;
  month: number;
  storeScore: number | null;
  chainScore: number | null;
  target: number;
  /** Planned monthly improvement magnitude for this store (null when absent). */
  monthlyChange: number | null;
}

/**
 * Store-tab combo series: aligned store/chain scores, chain target, monthly change.
 *
 * Periods and score alignment match {@link buildStoreVsChainChartPoints}.
 * ``monthlyChange`` is looked up via {@link monthlyChangeAt} against
 * {@link planProjectionPeriods} (API 1-based month keys).
 */
export function buildStoreComboChartPoints(
  plan: MetricPlanResult | null,
  storeId: number,
): StoreComboChartPoint[] {
  const base = buildStoreVsChainChartPoints(plan, storeId);
  if (!plan || !base.length) {
    return [];
  }

  const planPeriods = planProjectionPeriods(plan);
  return base.map((point) => {
    const planIndex = planPeriods.findIndex(
      (period) => period.year === point.year && period.month === point.month,
    );
    return {
      ...point,
      monthlyChange:
        planIndex >= 0 ? monthlyChangeAt(plan, storeId, planIndex) : null,
    };
  });
}

/** One month on the Store vs Target Band area chart. */
export interface StoreTargetBandPoint {
  index: number;
  label: string;
  year: number;
  month: number;
  storeScore: number;
  target: number;
}

/** Whether the store gap to target shrinks, grows, or stays flat over the plan. */
export type StoreTargetBandTrend = 'closing' | 'widening' | 'flat';

/**
 * Store score trajectory vs constant chain target (band = gap area).
 * Uses the store projection months only (no chain series).
 */
export function buildStoreTargetBandPoints(
  plan: MetricPlanResult | null,
  storeId: number,
): StoreTargetBandPoint[] {
  if (!plan) {
    return [];
  }
  const projection = plan.projections.find((row) => row.store_id === storeId) ?? null;
  if (!projection?.months?.length) {
    return [];
  }
  return projection.months.map((month, index) => ({
    index,
    label: periodLabel(month),
    year: month.year,
    month: month.month,
    storeScore: month.score,
    target: plan.target,
  }));
}

/**
 * Compare gap at first vs last point (direction-aware via {@link storeGapToTarget}).
 * Returns ``null`` when fewer than two points.
 */
export function storeTargetBandTrend(
  points: StoreTargetBandPoint[],
  direction: MetricDirection,
): StoreTargetBandTrend | null {
  if (points.length < 2) {
    return null;
  }
  const first = storeGapToTarget(points[0].storeScore, points[0].target, direction);
  const last = storeGapToTarget(
    points[points.length - 1].storeScore,
    points[points.length - 1].target,
    direction,
  );
  const delta = last.gap - first.gap;
  if (Math.abs(delta) < GAP_TOLERANCE) {
    return 'flat';
  }
  return delta < 0 ? 'closing' : 'widening';
}

/** View-model for Contribution Weight (store share of chain). */
export interface StoreContributionWeightModel {
  storeId: number;
  weight: number;
  weightPercent: number;
  restWeight: number;
  restPercent: number;
  storesTotal: number;
  /** 1 = highest weight among baseline stores. */
  rankByWeight: number;
}

/**
 * Build contribution-weight model from baseline for one store.
 * Returns ``null`` when the store is missing or has no weight.
 */
export function buildStoreContributionWeightModel(
  baseline: BaselineResponse | null,
  storeId: number,
): StoreContributionWeightModel | null {
  if (!baseline?.stores?.length) {
    return null;
  }

  const store = baseline.stores.find((row) => row.store_id === storeId) ?? null;
  if (!store || store.weight == null || Number.isNaN(store.weight)) {
    return null;
  }

  const sorted = [...baseline.stores].sort((a, b) => b.weight - a.weight);
  const rankByWeight = sorted.findIndex((row) => row.store_id === storeId) + 1;
  const weight = store.weight;
  const restWeight = Math.max(0, 1 - weight);

  return {
    storeId,
    weight,
    weightPercent: weight * 100,
    restWeight,
    restPercent: restWeight * 100,
    storesTotal: baseline.stores.length,
    rankByWeight: rankByWeight > 0 ? rankByWeight : baseline.stores.length,
  };
}

/** Per-metric trajectory for one store in the store-centric table. */
export interface StoreMetricEntry {
  metric: MetricConfig;
  plan: MetricPlanResult;
  current: number | null;
  final: number | null;
}

/** One store row with all planned metrics. */
export interface StoreMetricRow {
  store_id: number;
  metrics: StoreMetricEntry[];
}

/** Collect sorted store IDs from all planned metric projections. */
export function collectStoreIdsFromPlan(result: MultiMetricPlanResult | null): number[] {
  if (!result) {
    return [];
  }
  const storeIds = new Set<number>();
  for (const plan of Object.values(result.metrics)) {
    for (const projection of plan.projections) {
      storeIds.add(projection.store_id);
    }
  }
  return Array.from(storeIds).sort((a, b) => a - b);
}

/** Collect store ids and per-metric current → target → final from projections. */
export function buildStoreMetricRows(result: MultiMetricPlanResult | null): StoreMetricRow[] {
  if (!result) {
    return [];
  }

  return collectStoreIdsFromPlan(result)
    .map((storeId) => {
      const metrics: StoreMetricEntry[] = METRIC_CONFIG
        .filter((metric) => result.metrics[metric.id])
        .map((metric) => {
          const plan = result.metrics[metric.id];
          const projection = plan.projections.find((row) => row.store_id === storeId);
          const months = projection?.months ?? [];
          const current = months[0]?.score ?? null;
          const final = months.length ? months[months.length - 1].score : null;
          return { metric, plan, current, final };
        })
        .filter((entry) => entry.current != null || entry.final != null);

      return { store_id: storeId, metrics };
    })
    .filter((row) => row.metrics.length > 0);
}

/**
 * API plan response — primary data in ``metrics``;
 * legacy top-level fields populated for single-metric plans.
 */
export interface PlanResponse extends MultiMetricPlanResult {
  metric_id?: MetricId;
  unit?: string;
  direction?: MetricDirection;
  summary?: PlanSummary | null;
  projections?: StoreProjection[] | null;
  chain_trajectory?: MonthScore[] | null;
}

/** Blob + filename from POST /plans/export (Excel built server-side). */
export interface PlanExportResponse {
  blob: Blob;
  filename: string;
}

/** Parse filename from Content-Disposition; use fallback when header is missing. */
export function parseContentDispositionFilename(header: string | null, fallback: string): string {
  if (!header) {
    return fallback;
  }
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    return decodeURIComponent(utf8Match[1]);
  }
  const quotedMatch = /filename="([^"]+)"/i.exec(header);
  if (quotedMatch?.[1]) {
    return quotedMatch[1];
  }
  const plainMatch = /filename=([^;]+)/i.exec(header);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return fallback;
}

/** Client-side fallback when the API omits Content-Disposition. */
export function fallbackPlanExportFilename(request: MultiMetricPlanRequest): string {
  const month = String(request.reference_month).padStart(2, '0');
  const targetIds = Object.keys(request.targets);
  if (targetIds.length > 1) {
    return `store_planning_multi_${request.reference_year}_${month}.xlsx`;
  }
  const metricId = targetIds[0];
  if (metricId === DEFAULT_METRIC_ID) {
    return `store_planning_results_${request.reference_year}_${month}.xlsx`;
  }
  return `store_planning_results_${metricId}_${request.reference_year}_${month}.xlsx`;
}

/** Trigger a browser download for an exported workbook blob. */
export function downloadPlanExport(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Calendar month offset from a reference period (matches backend ``add_months``). */
export function addMonths(year: number, month: number, n: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + n;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

/**
 * Horizon columns for Chain Dashboard.
 * Offsets ``0..nMonths`` so column 0 is the reference month (planner month index 0).
 */
export function buildDashboardHorizonPeriods(
  referenceYear: number,
  referenceMonth: number,
  nMonths: number,
): Array<Pick<MonthScore, 'year' | 'month'>> {
  const count = Math.max(0, Math.floor(nMonths));
  const periods: Array<Pick<MonthScore, 'year' | 'month'>> = [];
  for (let offset = 0; offset <= count; offset++) {
    periods.push(addMonths(referenceYear, referenceMonth, offset));
  }
  return periods;
}

/** One metric block in the Chain Dashboard (estimate + actual rows). */
export interface ChainDashboardMetricBlock {
  metric: MetricConfig;
  estimate: (number | null)[];
  actual: (number | null)[];
}

export interface ChainDashboardTable {
  periods: Array<Pick<MonthScore, 'year' | 'month'>>;
  blocks: ChainDashboardMetricBlock[];
}

export interface BuildChainDashboardOptions {
  referenceYear: number | null | undefined;
  referenceMonth: number | null | undefined;
  /** Planner ``n_months`` — used when no plan periods exist yet. */
  nMonths: number;
  /** Baseline chain score per metric at the reference month (actual fallback). */
  baselineByMetric?: Record<string, number | null | undefined> | null;
  /**
   * Observed chain scores keyed ``metricId → "year-month" → score``.
   * Prefer this for any horizon month present in the source.
   */
  actualByMetricPeriod?: Record<string, Record<string, number>> | null;
}

/**
 * Build Chain Dashboard rows: estimate = plan ``chain_trajectory``; actual =
 * observed chain scores for horizon months that exist in the source
 * (``actualByMetricPeriod``), falling back to reference ``baselineByMetric``.
 *
 * Before any plan: metric structure + horizon columns from ``nMonths``; estimate empty.
 */
export function buildChainDashboardTable(
  planResult: MultiMetricPlanResult | null,
  options: BuildChainDashboardOptions,
): ChainDashboardTable {
  const refYear = options.referenceYear ?? planResult?.reference_year ?? null;
  const refMonth = options.referenceMonth ?? planResult?.reference_month ?? null;
  const nMonths = planResult?.n_months ?? options.nMonths;
  const periods = resolveDashboardPeriods(planResult, refYear, refMonth, nMonths);
  const baselineByMetric = options.baselineByMetric ?? {};
  const actualByMetricPeriod = options.actualByMetricPeriod ?? {};

  const blocks: ChainDashboardMetricBlock[] = METRIC_CONFIG.map((metric) => {
    const plan = planResult?.metrics[metric.id] ?? null;
    const estimate = periods.map((period) =>
      plan ? chainScoreForPeriod(plan, period as MonthScore) : null,
    );
    const series = actualByMetricPeriod[metric.id] ?? {};
    const baseline = baselineByMetric[metric.id];
    const actual = periods.map((period) => {
      const key = dashboardPeriodKey(period.year, period.month);
      const fromSeries = series[key];
      if (fromSeries != null && Number.isFinite(fromSeries)) {
        return Number(fromSeries);
      }
      if (
        refYear != null &&
        refMonth != null &&
        period.year === refYear &&
        period.month === refMonth &&
        baseline != null &&
        Number.isFinite(baseline)
      ) {
        return Number(baseline);
      }
      return null;
    });
    return { metric, estimate, actual };
  });

  return { periods, blocks };
}

export interface BuildStoreDashboardOptions {
  referenceYear: number | null | undefined;
  referenceMonth: number | null | undefined;
  nMonths: number;
  /**
   * Per-metric store baseline at the reference month (actual fallback).
   * Prefer ``actualByMetricPeriod`` when multi-month source facts are loaded.
   */
  baselineByMetric?: Record<string, number | null | undefined> | null;
  /**
   * Observed store scores keyed ``metricId → "year-month" → score``.
   * Used for any horizon month present in the source.
   */
  actualByMetricPeriod?: Record<string, Record<string, number>> | null;
}

/**
 * Build Store Dashboard rows for one StoreID: estimate = store ``projections``;
 * actual = source facts per period when available (else reference baseline /
 * plan start at reference).
 */
export function buildStoreDashboardTable(
  planResult: MultiMetricPlanResult | null,
  storeId: number,
  options: BuildStoreDashboardOptions,
): ChainDashboardTable {
  const refYear = options.referenceYear ?? planResult?.reference_year ?? null;
  const refMonth = options.referenceMonth ?? planResult?.reference_month ?? null;
  const nMonths = planResult?.n_months ?? options.nMonths;
  const periods = resolveDashboardStorePeriods(planResult, storeId, refYear, refMonth, nMonths);
  const baselineByMetric = options.baselineByMetric ?? {};
  const actualByMetricPeriod = options.actualByMetricPeriod ?? {};

  const blocks: ChainDashboardMetricBlock[] = METRIC_CONFIG.map((metric) => {
    const plan = planResult?.metrics[metric.id] ?? null;
    const projection = plan?.projections.find((row) => row.store_id === storeId) ?? null;
    const estimate = periods.map((period) =>
      projection ? scoreForProjectionPeriod(projection, period as MonthScore) : null,
    );

    let baseline = baselineByMetric[metric.id];
    if ((baseline == null || !Number.isFinite(baseline)) && projection && refYear != null && refMonth != null) {
      baseline = scoreForProjectionPeriod(projection, {
        year: refYear,
        month: refMonth,
        score: 0,
      });
    }

    const series = actualByMetricPeriod[metric.id] ?? {};
    const actual = periods.map((period) => {
      const key = dashboardPeriodKey(period.year, period.month);
      const fromSeries = series[key];
      if (fromSeries != null && Number.isFinite(fromSeries)) {
        return Number(fromSeries);
      }
      if (
        refYear != null &&
        refMonth != null &&
        period.year === refYear &&
        period.month === refMonth &&
        baseline != null &&
        Number.isFinite(baseline)
      ) {
        return Number(baseline);
      }
      return null;
    });
    return { metric, estimate, actual };
  });

  return { periods, blocks };
}

/** ``year-month`` key for dashboard actual maps. */
export function dashboardPeriodKey(year: number, month: number): string {
  return `${year}-${month}`;
}

/** Whether a calendar month exists in loaded reference periods (source data). */
export function isPeriodAvailableInSource(
  periods: ReferencePeriods | null | undefined,
  year: number,
  month: number,
): boolean {
  const months = periods?.months_by_year?.[String(year)];
  return Array.isArray(months) && months.includes(month);
}

/** Horizon columns for dashboards (plan periods, else ref..ref+nMonths). */
export function resolveDashboardPeriods(
  planResult: MultiMetricPlanResult | null,
  referenceYear: number | null,
  referenceMonth: number | null,
  nMonths: number,
): Array<Pick<MonthScore, 'year' | 'month'>> {
  if (planResult) {
    for (const metric of METRIC_CONFIG) {
      const plan = planResult.metrics[metric.id];
      const fromPlan = planProjectionPeriods(plan ?? null);
      if (fromPlan.length) {
        return fromPlan.map(({ year, month }) => ({ year, month }));
      }
    }
  }
  if (referenceYear != null && referenceMonth != null) {
    return buildDashboardHorizonPeriods(referenceYear, referenceMonth, nMonths);
  }
  return [];
}

function resolveDashboardStorePeriods(
  planResult: MultiMetricPlanResult | null,
  storeId: number,
  referenceYear: number | null,
  referenceMonth: number | null,
  nMonths: number,
): Array<Pick<MonthScore, 'year' | 'month'>> {
  if (planResult) {
    for (const metric of METRIC_CONFIG) {
      const plan = planResult.metrics[metric.id];
      const projection = plan?.projections.find((row) => row.store_id === storeId);
      if (projection?.months?.length) {
        return projection.months.map(({ year, month }) => ({ year, month }));
      }
      const fromPlan = planProjectionPeriods(plan ?? null);
      if (fromPlan.length) {
        return fromPlan.map(({ year, month }) => ({ year, month }));
      }
    }
  }
  if (referenceYear != null && referenceMonth != null) {
    return buildDashboardHorizonPeriods(referenceYear, referenceMonth, nMonths);
  }
  return [];
}

/**
 * Horizon months that exist in the source ``reference-periods`` response.
 * Future / missing months are excluded (Dashboard actual stays empty there).
 */
export function filterDashboardPeriodsAvailableInSource(
  periods: Array<Pick<MonthScore, 'year' | 'month'>>,
  referencePeriods: ReferencePeriods | null | undefined,
): Array<Pick<MonthScore, 'year' | 'month'>> {
  return periods.filter((period) =>
    isPeriodAvailableInSource(referencePeriods, period.year, period.month),
  );
}

/** Store score from a baseline response, if present. */
export function storeBaselineScore(
  baseline: BaselineResponse | null | undefined,
  storeId: number,
): number | null {
  const row = baseline?.stores.find((store) => store.store_id === storeId);
  if (row == null || !Number.isFinite(row.score)) {
    return null;
  }
  return row.score;
}

export const DEFAULT_SHARED_PARAMS: Required<SharedPlanParams> = {
  priority_power: 1,
  trajectory: 'uniform',
  power: 2,
  growth_factor: 0.5,
  max_monthly_improve: 4,
};

/** @deprecated Use metric-specific defaults via metric.config.ts */
export const DEFAULT_PLAN_REQUEST: PlanRequest = {
  reference_year: 2024,
  reference_month: 1,
  metric_id: DEFAULT_METRIC_ID,
  target_score: 75,
  n_months: 6,
  max_monthly_improve: 4,
  priority_power: DEFAULT_SHARED_PARAMS.priority_power,
  trajectory: DEFAULT_SHARED_PARAMS.trajectory,
  power: DEFAULT_SHARED_PARAMS.power,
  growth_factor: DEFAULT_SHARED_PARAMS.growth_factor,
};
