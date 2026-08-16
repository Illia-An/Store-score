import { buildStorePlanActualChartPoints, MetricPlanResult, MultiMetricPlanResult } from './planning.models';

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
