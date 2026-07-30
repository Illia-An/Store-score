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

/** Collect store ids and per-metric current → target → final from projections. */
export function buildStoreMetricRows(result: MultiMetricPlanResult | null): StoreMetricRow[] {
  if (!result) {
    return [];
  }

  const storeIds = new Set<number>();
  for (const plan of Object.values(result.metrics)) {
    for (const projection of plan.projections) {
      storeIds.add(projection.store_id);
    }
  }

  return Array.from(storeIds)
    .sort((a, b) => a - b)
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
