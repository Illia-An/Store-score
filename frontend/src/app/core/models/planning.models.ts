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
export function periodLabel(period: MonthScore): string {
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

/** One month on the Store Improvement Pace sparkline/step chart. */
export interface StoreImprovementPacePoint {
  index: number;
  label: string;
  year: number;
  month: number;
  monthlyChange: number | null;
}

/**
 * Monthly improvement magnitude for one store (Allocation pace view).
 * Reuses combo alignment; series is Δ/month only.
 */
export function buildStoreImprovementPacePoints(
  plan: MetricPlanResult | null,
  storeId: number,
): StoreImprovementPacePoint[] {
  return buildStoreComboChartPoints(plan, storeId).map((point) => ({
    index: point.index,
    label: point.label,
    year: point.year,
    month: point.month,
    monthlyChange: point.monthlyChange,
  }));
}

/** Sum of non-null monthly changes (total planned improvement magnitude). */
export function sumStoreMonthlyChange(points: StoreImprovementPacePoint[]): number | null {
  const values = points
    .map((p) => p.monthlyChange)
    .filter((v): v is number => v != null);
  if (!values.length) {
    return null;
  }
  return values.reduce((sum, value) => sum + value, 0);
}

/** Tolerance when deciding that a monthly change hit the monthly cap. */
const MONTHLY_CAP_HIT_TOLERANCE = 1e-6;

/** One month on the Monthly change vs Monthly cap bar chart. */
export interface StoreMonthlyCapPoint {
  index: number;
  label: string;
  year: number;
  month: number;
  /** Planned improvement magnitude (null when absent for this month). */
  monthlyChange: number | null;
  /** Planner monthly cap (`max_monthly_improve`) for this run. */
  monthlyCap: number;
  /** True when change is at/above the cap (within tolerance). */
  hitCap: boolean;
}

/**
 * Compare one store's monthly improvement magnitudes to the plan monthly cap.
 *
 * ``hitCap`` uses absolute magnitude vs ``maxMonthlyImprove`` (planner magnitudes
 * are always non-negative). Returns ``[]`` when the store series is empty or
 * ``maxMonthlyImprove`` is missing/non-positive.
 */
export function buildStoreMonthlyCapPoints(
  plan: MetricPlanResult | null,
  storeId: number,
  maxMonthlyImprove: number | null | undefined,
): StoreMonthlyCapPoint[] {
  if (maxMonthlyImprove == null || !(maxMonthlyImprove > 0)) {
    return [];
  }
  const cap = maxMonthlyImprove;
  return buildStoreImprovementPacePoints(plan, storeId).map((point) => {
    const change = point.monthlyChange;
    const hitCap =
      change != null && change + MONTHLY_CAP_HIT_TOLERANCE >= cap;
    return {
      index: point.index,
      label: point.label,
      year: point.year,
      month: point.month,
      monthlyChange: change,
      monthlyCap: cap,
      hitCap,
    };
  });
}

/** Count of months where the store improvement hit the monthly cap. */
export function countStoreMonthsAtCap(points: StoreMonthlyCapPoint[]): number {
  return points.filter((p) => p.hitCap).length;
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
