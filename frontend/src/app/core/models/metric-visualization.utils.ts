import { MetricConfig, MetricDirection } from './metric.config';
import {
  chainScoreForPeriod,
  MetricPlanResult,
  MonthScore,
  scoreForProjectionPeriod,
  StoreProjection,
} from './planning.models';

const EMPTY_CELL_COLOR = '#f5f5f5';
const FLAT_RANGE_COLOR = 'hsl(120 70% 85%)';

/**
 * Heatmap cell color for a metric — greener = better per ``metricConfig.direction``.
 *
 * Single source for direction-aware coloring in projection heatmaps and tables.
 */
export function getMetricColor(
  value: number | null,
  metricConfig: MetricConfig,
  min: number,
  max: number,
): string {
  return heatmapColorForValue(value, metricConfig.direction, min, max);
}

/** Direction-aware heatmap color (used by {@link getMetricColor} and legacy {@link getColor}). */
export function heatmapColorForValue(
  value: number | null,
  direction: MetricDirection,
  min: number,
  max: number,
): string {
  if (value == null || Number.isNaN(value)) {
    return EMPTY_CELL_COLOR;
  }
  if (max === min) {
    return FLAT_RANGE_COLOR;
  }
  const normalized = (value - min) / (max - min);
  const goodness = direction === 'higher_is_better' ? normalized : 1 - normalized;
  const hue = Math.max(0, Math.min(120, goodness * 120));
  return `hsl(${hue} 70% 85%)`;
}

/** Min/max score range for heatmap color scale (direction-agnostic). */
export function computeHeatmapValueRange(
  result: MetricPlanResult | null,
  projections: StoreProjection[],
  periods: MonthScore[],
  metricConfig: MetricConfig,
): { min: number; max: number } {
  const scores: number[] = [];
  for (const projection of projections) {
    for (const period of periods) {
      const score = scoreForProjectionPeriod(projection, period);
      if (score != null) {
        scores.push(score);
      }
    }
  }
  for (const period of periods) {
    const chain = chainScoreForPeriod(result, period);
    if (chain != null) {
      scores.push(chain);
    }
  }
  if (!scores.length) {
    return { min: metricConfig.floor, max: metricConfig.ceiling };
  }
  return { min: Math.min(...scores), max: Math.max(...scores) };
}
