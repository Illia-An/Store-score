/**
 * Frontend metric registry — single configuration layer for KPI metadata.
 *
 * Components must read labels, units, direction, and planning defaults from here.
 * Do not hardcode metric names or direction rules in templates.
 */

export type MetricDirection = 'higher_is_better' | 'lower_is_better';

export type MetricId = 'five_percent' | 'tts';

/** Core metric metadata plus UI/planning defaults (mirrors backend MetricSpec). */
export interface MetricConfig {
  id: MetricId;
  label: string;
  unit: string;
  direction: MetricDirection;
  defaultTarget: number;
  defaultMonthlyCap: number;
  floor: number;
  ceiling: number;
}

/** Registered metrics — add new KPIs here only. */
export const METRIC_CONFIG: MetricConfig[] = [
  {
    id: 'five_percent',
    label: '5% Score',
    unit: '%',
    direction: 'higher_is_better',
    defaultTarget: 75,
    defaultMonthlyCap: 4,
    floor: 0,
    ceiling: 100,
  },
  {
    id: 'tts',
    label: 'Time To Serve',
    unit: 'min',
    direction: 'lower_is_better',
    defaultTarget: 4,
    defaultMonthlyCap: 0.35,
    floor: 2,
    ceiling: 15,
  },
];

export const DEFAULT_METRIC_ID: MetricId = METRIC_CONFIG[0].id;

const METRIC_BY_ID = new Map<string, MetricConfig>(
  METRIC_CONFIG.map((metric) => [metric.id, metric]),
);

export function isMetricId(value: string): value is MetricId {
  return METRIC_BY_ID.has(value);
}

export function getMetricConfig(metricId: string): MetricConfig {
  return METRIC_BY_ID.get(metricId) ?? METRIC_CONFIG[0];
}

/** Human-readable improvement direction for badges and subtitles. */
export function directionLabel(metric: MetricConfig): string {
  return metric.direction === 'lower_is_better' ? 'Lower is better' : 'Higher is better';
}

/** Direction label with arrow indicator for the metric selector panel. */
export function directionLabelWithArrow(metric: MetricConfig): string {
  const arrow = metric.direction === 'lower_is_better' ? '↓' : '↑';
  return `${directionLabel(metric)} ${arrow}`;
}

/** Heatmap legend text derived from metric direction. */
export function heatmapLegend(metric: MetricConfig): string {
  return metric.direction === 'lower_is_better'
    ? 'Greener = lower (better) · Click store chips to filter'
    : 'Greener = higher (better) · Click store chips to filter';
}

/** Table column header for per-store scores. */
export function storeScoreColumnLabel(metric: MetricConfig): string {
  return `${metric.label} (${metric.unit})`;
}

/** Summary row labels — direction-aware, not hardcoded in components. */
export function requiredChangeLabel(metric: MetricConfig): string {
  return metric.direction === 'lower_is_better' ? 'Required Reduction' : 'Required Increase';
}

export function achievableChangeLabel(metric: MetricConfig): string {
  return metric.direction === 'lower_is_better' ? 'Achievable Reduction' : 'Achievable Increase';
}

/** Default decimal places per unit for display in cards, tables, and heatmap. */
export function metricValueDecimals(metric: MetricConfig): number {
  return metric.unit === '%' ? 1 : 1;
}

/** Format a numeric value with ``metric.unit`` (e.g. ``75 %``, ``4.5 min``). */
export function formatMetricValue(
  value: number | null | undefined,
  metric: MetricConfig,
  digits?: number,
): string {
  if (value == null || Number.isNaN(value)) {
    return '—';
  }
  const precision = digits ?? metricValueDecimals(metric);
  return `${value.toFixed(precision)} ${metric.unit}`;
}

/**
 * SVG chart hover label: ``period · series · value``.
 *
 * Pass a pre-formatted string as ``value`` when the metric unit does not apply
 * (e.g. weight percent, monthly delta already formatted).
 */
export function chartPointTooltip(
  periodLabel: string,
  seriesLabel: string,
  value: number | string | null | undefined,
  metric?: MetricConfig | null,
): string {
  let formatted: string;
  if (typeof value === 'string') {
    formatted = value;
  } else if (value == null || Number.isNaN(value)) {
    formatted = '—';
  } else if (metric) {
    formatted = formatMetricValue(value, metric);
  } else {
    formatted = String(value);
  }
  return `${periodLabel} · ${seriesLabel} · ${formatted}`;
}

/** Format required / achievable change for summary cards (direction-aware). */
export function formatChangeValue(value: number, metric: MetricConfig, digits?: number): string {
  const precision = digits ?? metricValueDecimals(metric);
  const magnitude = Math.abs(value).toFixed(precision);
  if (metric.direction === 'higher_is_better' && value > 0) {
    return `+${magnitude} ${metric.unit}`;
  }
  if (metric.direction === 'higher_is_better' && value < 0) {
    return `${value.toFixed(precision)} ${metric.unit}`;
  }
  return `${magnitude} ${metric.unit}`;
}

/** Display current chain score in the baseline summary panel. */
export function formatCurrentValue(value: number, metric: MetricConfig): string {
  return formatMetricValue(value, metric);
}

/** Numeric input step for target / cap fields. */
export function metricInputStep(metric: MetricConfig): number {
  return metric.unit === '%' ? 1 : 0.01;
}

/** CSS class token for direction badge styling. */
export function directionBadgeClass(metric: MetricConfig): string {
  return metric.direction === 'lower_is_better' ? 'lower' : 'higher';
}

/** Generic target validation message — do not metric-name hardcode. */
export const TARGET_MUST_IMPROVE_MESSAGE =
  'Target must improve in the selected metric direction.';

/** Whether ``target`` moves the chain in the metric's improvement direction. */
export function isTargetImprovingInDirection(
  target: number,
  current: number,
  metric: MetricConfig,
): boolean {
  if (!Number.isFinite(target) || !Number.isFinite(current)) {
    return true;
  }
  if (metric.direction === 'higher_is_better') {
    return target > current;
  }
  return target < current;
}
