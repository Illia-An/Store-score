import { MetricDirection } from './metric.config';
import {
  buildStorePlanActualChartPoints,
  MetricPlanResult,
  MultiMetricPlanResult,
  scoreForProjectionPeriod,
} from './planning.models';

export type MonitoringSignal =
  | 'on_plan'
  | 'ahead_of_plan'
  | 'behind_plan'
  | 'outside_band'
  | 'insufficient_history';

export interface MonitoringParams {
  trend_window?: number;
  band_k?: number;
  band_history_months?: number;
  rank_limit?: number;
}

export const DEFAULT_MONITORING_TREND_WINDOW = 3;
export const MONITORING_TREND_WINDOW_MIN = 1;
export const MONITORING_TREND_WINDOW_MAX = 24;

/** Clamp UI / request trend_window to API bounds 1–24. */
export function clampMonitoringTrendWindow(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_MONITORING_TREND_WINDOW;
  }
  return Math.min(
    MONITORING_TREND_WINDOW_MAX,
    Math.max(MONITORING_TREND_WINDOW_MIN, Math.round(value)),
  );
}

export interface MonitoringMetricRequestPayload {
  projections: MetricPlanResult['projections'];
  target: number;
  required_change: number;
  chain_trajectory?: MetricPlanResult['chain_trajectory'];
  monthly_change?: MetricPlanResult['monthly_change'];
}

export interface MonitoringInsightsRequest {
  reference_year: number;
  reference_month: number;
  n_months: number;
  as_of_year?: number;
  as_of_month?: number;
  metrics: Record<string, MonitoringMetricRequestPayload>;
  params?: MonitoringParams;
}

export interface BandStats {
  mean: number;
  std: number;
  low: number;
  high: number;
}

export interface StoreLatestMonitoring {
  planned: number;
  actual: number;
  deviation: number;
  trend_deviation: number | null;
  trend_months_used: number;
  outside_band: boolean;
  severity: number;
}

export interface StoreMeritMonitoring {
  value: number;
  share: number | null;
  planned_merit: number;
  gap_vs_plan: number;
}

export interface StoreMonitoringRow {
  store_id: number;
  latest: StoreLatestMonitoring | null;
  merit: StoreMeritMonitoring | null;
  signal: MonitoringSignal;
}

export interface ChainMonitoringSnapshot {
  planned_at_as_of: number | null;
  actual_at_as_of: number | null;
  gap_to_target: number | null;
  on_track: boolean | null;
}

export interface MonitoringRankings {
  best_on_plan: number[];
  worst_on_plan: number[];
  top_contributors: number[];
  top_detractors: number[];
}

export interface MonitoringSummary {
  stores_evaluated: number;
  stores_behind_plan: number;
  stores_ahead_of_plan: number;
  stores_outside_band: number;
  stores_insufficient_history: number;
}

export interface MetricMonitoringInsights {
  target: number;
  required_change: number;
  chain: ChainMonitoringSnapshot;
  band: BandStats | null;
  stores: StoreMonitoringRow[];
  rankings: MonitoringRankings;
  summary: MonitoringSummary;
}

export interface MonitoringInsightsResponse {
  reference_year: number;
  reference_month: number;
  as_of_year: number;
  as_of_month: number;
  plan_context: {
    n_months: number;
    months_with_actual: number;
  };
  metrics: Record<string, MetricMonitoringInsights>;
}

const SIGNAL_LABELS: Record<MonitoringSignal, string> = {
  on_plan: 'On plan',
  ahead_of_plan: 'Ahead of plan',
  behind_plan: 'Behind plan',
  outside_band: 'Outside band',
  insufficient_history: 'Insufficient history',
};

export function monitoringSignalLabel(signal: MonitoringSignal): string {
  return SIGNAL_LABELS[signal] ?? signal;
}

export function monitoringSignalClass(signal: MonitoringSignal): string {
  switch (signal) {
    case 'ahead_of_plan':
      return 'signal-ahead';
    case 'behind_plan':
      return 'signal-behind';
    case 'outside_band':
      return 'signal-outside';
    case 'insufficient_history':
      return 'signal-insufficient';
    default:
      return 'signal-on-plan';
  }
}

/** Build POST /monitoring/insights body from cached multi-metric plan. */
export function buildMonitoringInsightsRequest(
  cached: MultiMetricPlanResult,
  options?: { asOfYear?: number; asOfMonth?: number; params?: MonitoringParams },
): MonitoringInsightsRequest {
  return {
    reference_year: cached.reference_year,
    reference_month: cached.reference_month,
    n_months: cached.n_months,
    as_of_year: options?.asOfYear,
    as_of_month: options?.asOfMonth,
    params: options?.params,
    metrics: Object.fromEntries(
      Object.entries(cached.metrics).map(([metricId, plan]) => [
        metricId,
        {
          projections: plan.projections,
          target: plan.target,
          required_change: plan.required_change,
          chain_trajectory: plan.chain_trajectory,
          monthly_change: plan.monthly_change,
        },
      ]),
    ),
  };
}

export function findStoreMonitoringRow(
  insights: MonitoringInsightsResponse | null,
  metricId: string,
  storeId: number | null,
): StoreMonitoringRow | null {
  if (!insights || storeId == null) {
    return null;
  }
  const metric = insights.metrics[metricId];
  if (!metric) {
    return null;
  }
  return metric.stores.find((row) => row.store_id === storeId) ?? null;
}

export function hasMonitoringEvaluation(insights: MonitoringInsightsResponse | null): boolean {
  if (!insights) {
    return false;
  }
  return Object.values(insights.metrics).some((metric) => metric.summary.stores_evaluated > 0);
}

/** One store on the deviation × merit scatter. */
export interface MonitoringScatterPoint {
  storeId: number;
  deviation: number;
  merit: number | null;
  signal: MonitoringSignal;
}

/** Horizontal bar row for top worst / best by deviation. */
export interface MonitoringDeviationBar {
  storeId: number;
  deviation: number;
  signal: MonitoringSignal;
}

const SIGNAL_FILL: Record<MonitoringSignal, string> = {
  ahead_of_plan: '#2e7d32',
  behind_plan: '#c62828',
  on_plan: '#1565c0',
  outside_band: '#e65100',
  insufficient_history: '#90a4ae',
};

export function monitoringSignalFill(signal: MonitoringSignal): string {
  return SIGNAL_FILL[signal] ?? '#757575';
}

/**
 * Color for a signed deviation (positive = better than plan, any metric direction).
 * Matches signal fills: green / red / blue.
 */
export function monitoringDeviationFill(deviation: number | null | undefined): string {
  if (deviation == null || !Number.isFinite(deviation)) {
    return monitoringSignalFill('on_plan');
  }
  if (deviation > 1e-9) {
    return monitoringSignalFill('ahead_of_plan');
  }
  if (deviation < -1e-9) {
    return monitoringSignalFill('behind_plan');
  }
  return monitoringSignalFill('on_plan');
}

export function buildMonitoringScatterPoints(stores: StoreMonitoringRow[]): MonitoringScatterPoint[] {
  return stores
    .filter((row) => row.latest != null)
    .map((row) => ({
      storeId: row.store_id,
      deviation: row.latest!.deviation,
      merit: row.merit?.value ?? null,
      signal: row.signal,
    }));
}

/** Scatter / violin share this subset — Y=0 would be misleading without merit. */
export function buildMonitoringMeritScatterPoints(stores: StoreMonitoringRow[]): MonitoringScatterPoint[] {
  return buildMonitoringScatterPoints(stores).filter((point) => point.merit != null);
}

export function buildMonitoringDeviationBars(
  stores: StoreMonitoringRow[],
  storeIds: number[],
): MonitoringDeviationBar[] {
  const byId = new Map(stores.map((row) => [row.store_id, row]));
  return storeIds
    .map((id) => byId.get(id))
    .filter((row): row is StoreMonitoringRow => row != null && row.latest != null)
    .map((row) => ({
      storeId: row.store_id,
      deviation: row.latest!.deviation,
      signal: row.signal,
    }));
}

const SIGNAL_MIX_ORDER: MonitoringSignal[] = [
  'ahead_of_plan',
  'on_plan',
  'behind_plan',
  'outside_band',
  'insufficient_history',
];

export interface MonitoringSignalMixSegment {
  signal: MonitoringSignal;
  count: number;
  label: string;
  fill: string;
}

/** Stacked-bar segments from store signals (source of truth, not summary remainder). */
export function buildMonitoringSignalMix(stores: StoreMonitoringRow[]): MonitoringSignalMixSegment[] {
  const counts: Record<MonitoringSignal, number> = {
    on_plan: 0,
    ahead_of_plan: 0,
    behind_plan: 0,
    outside_band: 0,
    insufficient_history: 0,
  };
  for (const row of stores) {
    counts[row.signal] += 1;
  }
  return SIGNAL_MIX_ORDER.map((signal) => ({
    signal,
    count: counts[signal],
    label: monitoringSignalLabel(signal),
    fill: monitoringSignalFill(signal),
  }));
}

export function storesWithSignal(
  stores: StoreMonitoringRow[],
  signal: MonitoringSignal,
): StoreMonitoringRow[] {
  return stores.filter((row) => row.signal === signal);
}

export interface MonitoringHistogramBin {
  start: number;
  end: number;
  count: number;
}

export interface MonitoringDeviationHistogram {
  bins: MonitoringHistogramBin[];
  min: number;
  max: number;
  total: number;
}

/** Histogram of latest deviation, range padded with 0 and band edges. */
export function buildMonitoringDeviationHistogram(
  stores: StoreMonitoringRow[],
  band: BandStats | null,
  binCount = 16,
): MonitoringDeviationHistogram {
  const values = stores
    .map((row) => row.latest?.deviation)
    .filter((value): value is number => value != null && Number.isFinite(value));
  if (!values.length || binCount < 1) {
    return { bins: [], min: 0, max: 0, total: 0 };
  }

  const anchors = [0, ...values];
  if (band) {
    anchors.push(band.low, band.mean, band.high);
  }
  let min = Math.min(...anchors);
  let max = Math.max(...anchors);
  if (min === max) {
    min -= 1;
    max += 1;
  }

  const width = (max - min) / binCount;
  const bins: MonitoringHistogramBin[] = Array.from({ length: binCount }, (_, index) => ({
    start: min + index * width,
    end: min + (index + 1) * width,
    count: 0,
  }));
  for (const value of values) {
    let index = Math.floor((value - min) / width);
    if (index >= binCount) {
      index = binCount - 1;
    }
    if (index < 0) {
      index = 0;
    }
    bins[index].count += 1;
  }
  return { bins, min, max, total: values.length };
}

export interface MonitoringMeritBar {
  storeId: number;
  merit: number;
  share: number | null;
  gapVsPlan: number | null;
  signal: MonitoringSignal;
}

export function buildMonitoringMeritBars(
  stores: StoreMonitoringRow[],
  storeIds: number[],
): MonitoringMeritBar[] {
  const byId = new Map(stores.map((row) => [row.store_id, row]));
  return storeIds
    .map((id) => byId.get(id))
    .filter((row): row is StoreMonitoringRow => row != null && row.merit != null)
    .map((row) => ({
      storeId: row.store_id,
      merit: row.merit!.value,
      share: row.merit!.share,
      gapVsPlan: row.merit!.gap_vs_plan,
      signal: row.signal,
    }));
}

export function monitoringStoresHaveMerit(stores: StoreMonitoringRow[]): boolean {
  return stores.some((row) => row.merit != null);
}

export type MonitoringStoreSortKey = 'store_id' | 'deviation' | 'merit';

export function sortMonitoringStoreRows(
  stores: StoreMonitoringRow[],
  key: MonitoringStoreSortKey,
  direction: 'asc' | 'desc' = 'asc',
): StoreMonitoringRow[] {
  const sign = direction === 'asc' ? 1 : -1;
  return [...stores].sort((left, right) => {
    if (key === 'store_id') {
      return sign * (left.store_id - right.store_id);
    }
    if (key === 'deviation') {
      const leftValue = left.latest?.deviation;
      const rightValue = right.latest?.deviation;
      if (leftValue == null && rightValue == null) {
        return 0;
      }
      if (leftValue == null) {
        return 1;
      }
      if (rightValue == null) {
        return -1;
      }
      return sign * (leftValue - rightValue);
    }
    const leftMerit = left.merit?.value;
    const rightMerit = right.merit?.value;
    if (leftMerit == null && rightMerit == null) {
      return 0;
    }
    if (leftMerit == null) {
      return 1;
    }
    if (rightMerit == null) {
      return -1;
    }
    return sign * (leftMerit - rightMerit);
  });
}

export interface MonitoringGapStoreOption {
  storeId: number;
  role: 'worst' | 'best';
}

/** Picker ids: worst on plan first, then best, de-duplicated. */
export function buildMonitoringGapStoreOptions(
  data: MetricMonitoringInsights,
): MonitoringGapStoreOption[] {
  const seen = new Set<number>();
  const options: MonitoringGapStoreOption[] = [];
  for (const storeId of data.rankings.worst_on_plan) {
    if (!seen.has(storeId)) {
      seen.add(storeId);
      options.push({ storeId, role: 'worst' });
    }
  }
  for (const storeId of data.rankings.best_on_plan) {
    if (!seen.has(storeId)) {
      seen.add(storeId);
      options.push({ storeId, role: 'best' });
    }
  }
  return options;
}

export interface MonitoringPlanActualGapPoint {
  index: number;
  label: string;
  year: number;
  month: number;
  planned: number | null;
  actual: number | null;
  isAsOf: boolean;
}

export interface MonitoringPlanActualGapModel {
  storeId: number;
  points: MonitoringPlanActualGapPoint[];
  asOfIndex: number | null;
  plannedAtAsOf: number | null;
  actualAtAsOf: number | null;
  deviation: number | null;
}

/**
 * Plan curve from projections + actuals; as-of gap uses monitoring `latest`
 * so the labeled deviation matches the table even when extra actual months are missing.
 */
export function buildMonitoringPlanActualGapModel(
  plan: MetricPlanResult | null,
  storeId: number,
  insights: MonitoringInsightsResponse | null,
  metricId: string,
  actualByPeriod: Record<string, number> | null = null,
): MonitoringPlanActualGapModel | null {
  if (!plan || !insights) {
    return null;
  }

  const chartPoints = buildStorePlanActualChartPoints(plan, storeId, {
    referenceYear: insights.reference_year,
    referenceMonth: insights.reference_month,
    actualByPeriod,
  });
  if (!chartPoints.length) {
    return null;
  }

  const row = findStoreMonitoringRow(insights, metricId, storeId);
  const points: MonitoringPlanActualGapPoint[] = chartPoints.map((point, index) => ({
    index,
    label: point.label,
    year: point.year,
    month: point.month,
    planned: point.storePlanScore,
    actual: point.actualScore,
    isAsOf: point.year === insights.as_of_year && point.month === insights.as_of_month,
  }));

  const asOfIndex = points.findIndex((point) => point.isAsOf);
  if (asOfIndex >= 0 && row?.latest) {
    const asOf = points[asOfIndex];
    points[asOfIndex] = {
      ...asOf,
      planned: asOf.planned ?? row.latest.planned,
      actual: asOf.actual ?? row.latest.actual,
    };
  }

  const asOf = asOfIndex >= 0 ? points[asOfIndex] : null;
  return {
    storeId,
    points,
    asOfIndex: asOfIndex >= 0 ? asOfIndex : null,
    plannedAtAsOf: asOf?.planned ?? row?.latest?.planned ?? null,
    actualAtAsOf: asOf?.actual ?? row?.latest?.actual ?? null,
    deviation: row?.latest?.deviation ?? null,
  };
}

/** Overlay a sandbox last planned point without mutating the source gap model. */
export function applyDraftLastMonthToGapModel(
  model: MonitoringPlanActualGapModel,
  draftLast: number | null | undefined,
  direction: MetricDirection,
): MonitoringPlanActualGapModel {
  if (draftLast == null || !Number.isFinite(draftLast)) {
    return model;
  }
  let lastIndex = -1;
  for (let index = model.points.length - 1; index >= 0; index--) {
    if (model.points[index].planned != null && Number.isFinite(model.points[index].planned)) {
      lastIndex = index;
      break;
    }
  }
  if (lastIndex < 0) {
    return model;
  }

  const points = [...model.points];
  const updatedPoint = { ...points[lastIndex], planned: draftLast };
  points[lastIndex] = updatedPoint;
  const isAsOfPoint = model.asOfIndex === lastIndex;
  return {
    ...model,
    points,
    plannedAtAsOf: isAsOfPoint ? draftLast : model.plannedAtAsOf,
    deviation: isAsOfPoint
      ? directionAwareDeviation(model.actualAtAsOf, draftLast, direction)
      : model.deviation,
  };
}

/** Signed deviation from plan (positive = better than planned). Mirrors backend. */
export function directionAwareDeviation(
  actual: number | null | undefined,
  planned: number | null | undefined,
  direction: MetricDirection,
): number | null {
  if (actual == null || planned == null || !Number.isFinite(actual) || !Number.isFinite(planned)) {
    return null;
  }
  if (direction === 'higher_is_better') {
    return actual - planned;
  }
  return planned - actual;
}

export interface MonitoringStoreMonthColumn {
  label: string;
  year: number;
  month: number;
  isAsOf: boolean;
}

/** One selected store: plan estimate vs actual vs direction-aware difference. */
export interface MonitoringStorePlanActualTable {
  storeId: number;
  columns: MonitoringStoreMonthColumn[];
  estimate: Array<number | null>;
  actual: Array<number | null>;
  difference: Array<number | null>;
}

/**
 * Read-only table under Plan vs actual. Months and as-of values match the gap chart.
 * Does not mutate plan projections.
 */
export function buildStorePlanActualDifferenceTable(
  plan: MetricPlanResult | null,
  storeId: number,
  insights: MonitoringInsightsResponse | null,
  metricId: string,
  actualByPeriod: Record<string, number> | null = null,
): MonitoringStorePlanActualTable | null {
  const model = buildMonitoringPlanActualGapModel(plan, storeId, insights, metricId, actualByPeriod);
  if (!model) {
    return null;
  }
  const direction = plan?.direction ?? 'higher_is_better';
  return {
    storeId: model.storeId,
    columns: model.points.map((point) => ({
      label: point.label,
      year: point.year,
      month: point.month,
      isAsOf: point.isAsOf,
    })),
    estimate: model.points.map((point) => point.planned),
    actual: model.points.map((point) => point.actual),
    difference: model.points.map((point) =>
      directionAwareDeviation(point.actual, point.planned, direction),
    ),
  };
}

/** Last column with a numeric estimate (the plan-horizon end month). */
export function lastEstimateIndex(table: MonitoringStorePlanActualTable): number {
  for (let index = table.estimate.length - 1; index >= 0; index--) {
    if (table.estimate[index] != null && Number.isFinite(table.estimate[index])) {
      return index;
    }
  }
  return -1;
}

/** Overlay a sandbox last-month estimate without mutating the source table. */
export function applyDraftLastMonthToTable(
  table: MonitoringStorePlanActualTable,
  draftLast: number | null | undefined,
  direction: MetricDirection,
): MonitoringStorePlanActualTable {
  const lastIndex = lastEstimateIndex(table);
  if (lastIndex < 0 || draftLast == null || !Number.isFinite(draftLast)) {
    return table;
  }
  const estimate = [...table.estimate];
  estimate[lastIndex] = draftLast;
  const difference = [...table.difference];
  difference[lastIndex] = directionAwareDeviation(table.actual[lastIndex], draftLast, direction);
  return { ...table, estimate, difference };
}

export interface MetricBoundKnobs {
  floor: number;
  ceiling: number;
  maxMonthlyImprove: number;
}

/** Clip a planned score to metric floor/ceiling and the ±monthly cap vs the previous month. */
export function clipPlanScore(
  score: number,
  previous: number | null | undefined,
  knobs: MetricBoundKnobs,
): number {
  let min = knobs.floor;
  let max = knobs.ceiling;
  if (previous != null && Number.isFinite(previous) && knobs.maxMonthlyImprove >= 0) {
    min = Math.max(min, previous - knobs.maxMonthlyImprove);
    max = Math.min(max, previous + knobs.maxMonthlyImprove);
  }
  if (min > max) {
    return Math.min(Math.max(score, knobs.floor), knobs.ceiling);
  }
  return Math.min(Math.max(score, min), max);
}

/** Counterpart mix for even-split: behind ↔ performers. Never insufficient_history. */
export function rebalanceCounterpartSignals(
  signal: MonitoringSignal,
  deviation: number | null = null,
): MonitoringSignal[] {
  if (signal === 'insufficient_history') {
    return [];
  }
  if (signal === 'behind_plan') {
    return ['ahead_of_plan', 'on_plan'];
  }
  if (signal === 'ahead_of_plan' || signal === 'on_plan') {
    return ['behind_plan'];
  }
  if (deviation != null && deviation < 0) {
    return ['ahead_of_plan', 'on_plan'];
  }
  return ['behind_plan'];
}

export interface StorePeriodScores {
  last: number;
  previous: number | null;
}

/** Last-month (and previous-month) plan scores keyed by store, from projections. */
export function storeScoresAtPeriod(
  plan: MetricPlanResult,
  lastPeriod: { year: number; month: number },
  previousPeriod: { year: number; month: number } | null,
): Record<number, StorePeriodScores> {
  const scores: Record<number, StorePeriodScores> = {};
  const lastStub = { year: lastPeriod.year, month: lastPeriod.month, score: 0 };
  const previousStub = previousPeriod
    ? { year: previousPeriod.year, month: previousPeriod.month, score: 0 }
    : null;
  for (const projection of plan.projections) {
    const last = scoreForProjectionPeriod(projection, lastStub);
    if (last == null || !Number.isFinite(last)) {
      continue;
    }
    const previous = previousStub ? scoreForProjectionPeriod(projection, previousStub) : null;
    scores[projection.store_id] = {
      last,
      previous: previous != null && Number.isFinite(previous) ? previous : null,
    };
  }
  return scores;
}

export interface WhatIfStorePreview {
  storeId: number;
  signal: MonitoringSignal;
  original: number;
  draft: number;
  appliedDelta: number;
}

export interface WhatIfEvenSplitPreview {
  selectedStoreId: number;
  original: number;
  draft: number;
  rawDelta: number;
  poolSignals: MonitoringSignal[];
  pool: WhatIfStorePreview[];
  distributed: number;
  unplaced: number;
}

const WHAT_IF_EPS = 1e-9;

export type SandboxViewMode = 'base' | 'preview' | 'diff';

/** Frontend-only sandbox scenario state for one KPI (not persisted to backend). */
export interface MetricSandboxScenario {
  sourceDrafts: Record<number, number>;
  excludedStoreIds: number[];
  sourceOnlyStoreIds: number[];
  viewMode: SandboxViewMode;
  previewedSourceIds: number[];
  previewShiftsByStore: Record<number, number>;
}

export function emptyMetricSandboxScenario(): MetricSandboxScenario {
  return {
    sourceDrafts: {},
    excludedStoreIds: [],
    sourceOnlyStoreIds: [],
    viewMode: 'preview',
    previewedSourceIds: [],
    previewShiftsByStore: {},
  };
}

export interface ScenarioEvenSplitPreview {
  sources: WhatIfStorePreview[];
  poolSignals: MonitoringSignal[];
  pool: WhatIfStorePreview[];
  totalSourceDelta: number;
  distributed: number;
  unplaced: number;
}

function isStoreEligibleForPool(
  row: StoreMonitoringRow,
  args: {
    poolSignals: MonitoringSignal[];
    scores: Record<number, StorePeriodScores>;
    excludedStoreIds: number[];
    sourceOnlyStoreIds: number[];
    sourceStoreIds: number[];
  },
): boolean {
  if (row.signal === 'insufficient_history' || args.scores[row.store_id] == null) {
    return false;
  }
  if (!args.poolSignals.includes(row.signal)) {
    return false;
  }
  if (args.excludedStoreIds.includes(row.store_id)) {
    return false;
  }
  if (args.sourceOnlyStoreIds.includes(row.store_id)) {
    return false;
  }
  if (args.sourceStoreIds.includes(row.store_id)) {
    return false;
  }
  return true;
}

function distributeEvenSplitAcrossPool(
  remaining: number,
  poolRows: StoreMonitoringRow[],
  scores: Record<number, StorePeriodScores>,
  knobs: MetricBoundKnobs,
): { assigned: Map<number, number>; remaining: number } {
  const assigned = new Map<number, number>();
  let open = [...poolRows];

  for (let iter = 0; iter < 32 && open.length && Math.abs(remaining) > WHAT_IF_EPS; iter++) {
    const share = remaining / open.length;
    const nextOpen: StoreMonitoringRow[] = [];
    for (const row of open) {
      const series = scores[row.store_id];
      const already = assigned.get(row.store_id) ?? 0;
      const current = series.last + already;
      const target = current + share;
      const clipped = clipPlanScore(target, series.previous, knobs);
      const step = clipped - current;
      assigned.set(row.store_id, already + step);
      remaining -= step;
      if (Math.abs(clipped - target) <= WHAT_IF_EPS) {
        nextOpen.push(row);
      }
    }
    if (nextOpen.length === open.length) {
      break;
    }
    open = nextOpen;
  }

  return { assigned, remaining };
}

/** Counterpart pool rows for a focused source store and optional scenario exclusions. */
export function buildCounterpartPoolRows(args: {
  focusedStoreId: number;
  focusedSignal: MonitoringSignal;
  focusedDeviation: number | null;
  stores: StoreMonitoringRow[];
  scores: Record<number, StorePeriodScores>;
  excludedStoreIds?: number[];
  sourceOnlyStoreIds?: number[];
  sourceStoreIds?: number[];
}): { poolSignals: MonitoringSignal[]; rows: StoreMonitoringRow[] } {
  const poolSignals = rebalanceCounterpartSignals(args.focusedSignal, args.focusedDeviation);
  const sourceStoreIds = args.sourceStoreIds ?? [args.focusedStoreId];
  const rows = args.stores.filter((row) =>
    isStoreEligibleForPool(row, {
      poolSignals,
      scores: args.scores,
      excludedStoreIds: args.excludedStoreIds ?? [],
      sourceOnlyStoreIds: args.sourceOnlyStoreIds ?? [],
      sourceStoreIds,
    }),
  );
  return { poolSignals, rows };
}

/**
 * Sandbox even-split: keep chain last-month total by offsetting the selected
 * store's raw-score delta across the counterpart signal mix. Does not mutate plan.
 */
export function previewWhatIfEvenSplit(args: {
  selectedStoreId: number;
  selectedSignal: MonitoringSignal;
  selectedDeviation: number | null;
  proposedLast: number;
  stores: StoreMonitoringRow[];
  scores: Record<number, StorePeriodScores>;
  knobs: MetricBoundKnobs;
  excludedStoreIds?: number[];
  sourceOnlyStoreIds?: number[];
}): WhatIfEvenSplitPreview | null {
  const selectedScores = args.scores[args.selectedStoreId];
  if (!selectedScores) {
    return null;
  }

  const draft = clipPlanScore(args.proposedLast, selectedScores.previous, args.knobs);
  const original = selectedScores.last;
  const rawDelta = draft - original;
  const { poolSignals, rows: poolRows } = buildCounterpartPoolRows({
    focusedStoreId: args.selectedStoreId,
    focusedSignal: args.selectedSignal,
    focusedDeviation: args.selectedDeviation,
    stores: args.stores,
    scores: args.scores,
    excludedStoreIds: args.excludedStoreIds,
    sourceOnlyStoreIds: args.sourceOnlyStoreIds,
    sourceStoreIds: [args.selectedStoreId],
  });

  let remaining = -rawDelta;
  const { assigned, remaining: leftover } = distributeEvenSplitAcrossPool(
    remaining,
    poolRows,
    args.scores,
    args.knobs,
  );
  remaining = leftover;

  const pool: WhatIfStorePreview[] = poolRows.map((row) => {
    const originalLast = args.scores[row.store_id].last;
    const appliedDelta = assigned.get(row.store_id) ?? 0;
    return {
      storeId: row.store_id,
      signal: row.signal,
      original: originalLast,
      draft: originalLast + appliedDelta,
      appliedDelta,
    };
  });

  return {
    selectedStoreId: args.selectedStoreId,
    original,
    draft,
    rawDelta,
    poolSignals,
    pool,
    distributed: Math.abs(-rawDelta - remaining),
    unplaced: Math.abs(remaining),
  };
}

/**
 * Group sandbox even-split across multiple source stores for one KPI scenario.
 * Sums source deltas, distributes across the union counterpart pool.
 */
export function previewScenarioEvenSplit(args: {
  sourceDrafts: Record<number, number>;
  previewedSourceIds: number[];
  stores: StoreMonitoringRow[];
  scores: Record<number, StorePeriodScores>;
  knobs: MetricBoundKnobs;
  excludedStoreIds?: number[];
  sourceOnlyStoreIds?: number[];
}): ScenarioEvenSplitPreview | null {
  const sourceStoreIds = args.previewedSourceIds.filter((storeId) => args.sourceDrafts[storeId] != null);
  if (!sourceStoreIds.length) {
    return null;
  }

  const sources: WhatIfStorePreview[] = [];
  const poolSignalSet = new Set<MonitoringSignal>();
  let totalSourceDelta = 0;

  for (const storeId of sourceStoreIds) {
    const row = args.stores.find((item) => item.store_id === storeId);
    const series = args.scores[storeId];
    const proposedLast = args.sourceDrafts[storeId];
    if (!row || !series || proposedLast == null) {
      continue;
    }
    const draft = clipPlanScore(proposedLast, series.previous, args.knobs);
    const original = series.last;
    const appliedDelta = draft - original;
    totalSourceDelta += appliedDelta;
    sources.push({
      storeId,
      signal: row.signal,
      original,
      draft,
      appliedDelta,
    });
    for (const signal of rebalanceCounterpartSignals(row.signal, row.latest?.deviation ?? null)) {
      poolSignalSet.add(signal);
    }
  }

  if (!sources.length) {
    return null;
  }

  const poolSignals = [...poolSignalSet];
  const poolRows = args.stores.filter((row) =>
    isStoreEligibleForPool(row, {
      poolSignals,
      scores: args.scores,
      excludedStoreIds: args.excludedStoreIds ?? [],
      sourceOnlyStoreIds: args.sourceOnlyStoreIds ?? [],
      sourceStoreIds,
    }),
  );

  let remaining = -totalSourceDelta;
  const { assigned, remaining: leftover } = distributeEvenSplitAcrossPool(
    remaining,
    poolRows,
    args.scores,
    args.knobs,
  );
  remaining = leftover;

  const pool: WhatIfStorePreview[] = poolRows.map((row) => {
    const originalLast = args.scores[row.store_id].last;
    const appliedDelta = assigned.get(row.store_id) ?? 0;
    return {
      storeId: row.store_id,
      signal: row.signal,
      original: originalLast,
      draft: originalLast + appliedDelta,
      appliedDelta,
    };
  });

  return {
    sources,
    poolSignals,
    pool,
    totalSourceDelta,
    distributed: Math.abs(-totalSourceDelta - remaining),
    unplaced: Math.abs(remaining),
  };
}

export interface MonitoringAxisRange {
  min: number;
  max: number;
}

export interface MonitoringViolinSample {
  value: number;
  density: number;
}

export interface MonitoringDeviationViolin {
  values: number[];
  bandwidth: number;
  min: number;
  max: number;
  samples: MonitoringViolinSample[];
  peakDensity: number;
}

/** Inclusive range used by the Deviation vs merit diagram (violin + store dots). */
export function monitoringDeviationAxisRange(
  deviations: number[],
  band: BandStats | null,
  padRatio = 0.08,
): MonitoringAxisRange {
  const anchors = [...deviations, 0];
  if (band) {
    anchors.push(band.low, band.mean, band.high);
  }
  return paddedNumericRange(anchors, padRatio);
}

export function paddedNumericRange(values: number[], padRatio = 0.08): MonitoringAxisRange {
  if (!values.length) {
    return { min: -1, max: 1 };
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = max === min ? Math.abs(max) * 0.1 || 1 : (max - min) * padRatio;
  return { min: min - pad, max: max + pad };
}

const SQRT_2PI = Math.sqrt(2 * Math.PI);

function gaussianKernel(u: number): number {
  return Math.exp(-0.5 * u * u) / SQRT_2PI;
}

function sampleStd(values: number[]): number {
  const n = values.length;
  if (n < 2) {
    return 0;
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / n;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / n;
  return Math.sqrt(variance);
}

/** Silverman's rule of thumb; never zero so a single point still has a shape. */
export function silvermanBandwidth(values: number[]): number {
  const n = values.length;
  if (n === 0) {
    return 1;
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / n;
  const std = sampleStd(values);
  const fallback = Math.max(Math.abs(mean) * 0.1, 0.25);
  if (std === 0) {
    return fallback;
  }
  return Math.max(1.06 * std * n ** -0.2, fallback * 0.25);
}

export function kdeDensityAt(x: number, values: number[], bandwidth: number): number {
  if (!values.length || bandwidth <= 0) {
    return 0;
  }
  let sum = 0;
  for (const value of values) {
    sum += gaussianKernel((x - value) / bandwidth);
  }
  return sum / (values.length * bandwidth);
}

/**
 * Horizontal violin of latest deviation for stores that also have merit.
 * Sampled on the same X axis as the combined Deviation vs merit diagram.
 */
export function buildDeviationViolin(
  stores: StoreMonitoringRow[],
  band: BandStats | null,
  sampleCount = 80,
): MonitoringDeviationViolin | null {
  const points = buildMonitoringMeritScatterPoints(stores);
  const values = points.map((point) => point.deviation);
  if (!values.length || sampleCount < 2) {
    return null;
  }

  const range = monitoringDeviationAxisRange(values, band);
  const bandwidth = silvermanBandwidth(values);
  const span = range.max - range.min || 1;
  const samples: MonitoringViolinSample[] = [];
  for (let index = 0; index < sampleCount; index++) {
    const value = range.min + (index / (sampleCount - 1)) * span;
    samples.push({ value, density: kdeDensityAt(value, values, bandwidth) });
  }
  const peakDensity = Math.max(...samples.map((sample) => sample.density), 0);
  return {
    values,
    bandwidth,
    min: range.min,
    max: range.max,
    samples,
    peakDensity,
  };
}

/** Closed violin / ribbon: top edge left→right, bottom edge right→left. */
export function closedRibbonPath(points: Array<{ x: number; top: number; bottom: number }>): string {
  if (points.length < 2) {
    return '';
  }
  const top = points.map((point) => `${point.x},${point.top}`).join(' L ');
  const bottom = [...points]
    .reverse()
    .map((point) => `${point.x},${point.bottom}`)
    .join(' L ');
  return `M ${top} L ${bottom} Z`;
}

export interface StackedDot {
  index: number;
  x: number;
  y: number;
}

/**
 * One-sided beeswarm: raw points keep their X and stack into a density hill.
 * ``y`` is offset from a baseline (0 = on the axis), increasing away from it.
 */
export function stackDotHill(xs: number[], radius: number): StackedDot[] {
  if (radius <= 0) {
    return xs.map((x, index) => ({ index, x, y: 0 }));
  }
  const minDist = radius * 2;
  const order = xs
    .map((x, index) => ({ x, index }))
    .sort((left, right) => left.x - right.x || left.index - right.index);
  const placed: StackedDot[] = [];
  for (const item of order) {
    let y = 0;
    while (
      placed.some((dot) => {
        const dx = dot.x - item.x;
        const dy = dot.y - y;
        return dx * dx + dy * dy < minDist * minDist - 1e-6;
      })
    ) {
      y += minDist;
    }
    placed.push({ index: item.index, x: item.x, y });
  }
  return placed;
}

export interface DottedViolinInput {
  x: number;
  density: number;
}

/**
 * Fill a violin outline with dots (no area path). Columns of dots follow KDE width.
 */
export function dottedViolinDots(
  samples: DottedViolinInput[],
  peakDensity: number,
  centerY: number,
  maxHalf: number,
  gap: number,
): Array<{ x: number; y: number }> {
  if (peakDensity <= 0 || gap <= 0 || maxHalf <= 0) {
    return [];
  }
  const dots: Array<{ x: number; y: number }> = [];
  let lastX = Number.NEGATIVE_INFINITY;
  for (const sample of samples) {
    if (sample.x - lastX < gap * 0.85) {
      continue;
    }
    const half = (sample.density / peakDensity) * maxHalf;
    if (half < gap * 0.35) {
      continue;
    }
    lastX = sample.x;
    const steps = Math.max(2, Math.round((2 * half) / gap));
    for (let step = 0; step <= steps; step++) {
      dots.push({
        x: sample.x,
        y: centerY - half + (step / steps) * (2 * half),
      });
    }
  }
  return dots;
}
