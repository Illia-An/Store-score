import { Component, Input } from '@angular/core';
import { RouterLink } from '@angular/router';

import {
  chartPointTooltip,
  directionLabelWithArrow,
  formatMetricValue,
} from '../../../../core/models/metric.config';
import {
  BaselineResponse,
  buildStorePlanActualChartPoints,
  MetricPlanResult,
  metricConfigForPlan,
  StoreBaseline,
  StorePlanActualChartPoint,
} from '../../../../core/models/planning.models';

interface ChartLayout {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

interface BarRect {
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  value: number;
}

interface PlottedPoint {
  x: number;
  y: number | null;
  score: number | null;
  point: StorePlanActualChartPoint;
}

/** Store page bar+line: Store plan + Actual (no future) + Chain line. */
@Component({
  selector: 'app-store-plan-actual-chart',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './store-plan-actual-chart.component.html',
  styleUrl: './store-plan-actual-chart.component.scss',
})
export class StorePlanActualChartComponent {
  @Input() planResult: MetricPlanResult | null = null;
  @Input() storeId: number | null = null;
  @Input() baseline: BaselineResponse | null = null;
  /** Source-backed store actuals keyed ``year-month`` for this store + metric. */
  @Input() actualByPeriod: Record<string, number> | null = null;

  readonly formatMetricValue = formatMetricValue;
  readonly directionLabelWithArrow = directionLabelWithArrow;
  readonly chartPointTooltip = chartPointTooltip;

  readonly layout: ChartLayout = {
    width: 560,
    height: 260,
    padding: { top: 24, right: 16, bottom: 44, left: 48 },
  };

  get metric() {
    return this.planResult ? metricConfigForPlan(this.planResult) : null;
  }

  get baselineStore(): StoreBaseline | null {
    if (this.storeId == null || !this.baseline?.stores?.length) {
      return null;
    }
    return this.baseline.stores.find((store) => store.store_id === this.storeId) ?? null;
  }

  get points(): StorePlanActualChartPoint[] {
    if (this.storeId == null) {
      return [];
    }
    return buildStorePlanActualChartPoints(this.planResult, this.storeId, {
      baselineStore: this.baselineStore,
      referenceYear: this.baseline?.reference_year ?? null,
      referenceMonth: this.baseline?.reference_month ?? null,
      actualByPeriod: this.actualByPeriod,
    });
  }

  get hasData(): boolean {
    return this.points.length > 0;
  }

  get chartTitle(): string {
    const store = this.storeId != null ? `Store ${this.storeId}` : 'Store';
    const metric = this.metric;
    if (!metric) {
      return `${store} — plan vs actual vs chain`;
    }
    return `${store} — plan vs actual vs chain (${metric.unit})`;
  }

  get storePlanBars(): BarRect[] {
    return this.buildBars((point) => point.storePlanScore, -1);
  }

  get actualBars(): BarRect[] {
    return this.buildBars((point) => point.actualScore, 1);
  }

  get chainLinePath(): string {
    return this.linePathFrom(this.plottedChain);
  }

  get plottedChain(): PlottedPoint[] {
    const points = this.points;
    if (!points.length) {
      return [];
    }
    return points.map((point, index) => {
      const score = point.chainScore;
      return {
        x: this.groupCenterX(index),
        y: score == null ? null : this.yForScore(score),
        score,
        point,
      };
    });
  }

  get yTicks(): { y: number; label: string }[] {
    const metric = this.metric;
    if (!metric) {
      return [];
    }
    const { min, max } = this.scoreRange;
    const mid = (min + max) / 2;
    return [max, mid, min].map((value) => ({
      y: this.yForScore(value),
      label: formatMetricValue(value, metric),
    }));
  }

  get xTicks(): { x: number; label: string }[] {
    return this.points.map((point, index) => ({
      x: this.groupCenterX(index),
      label: point.label,
    }));
  }

  get plotBottom(): number {
    const { height, padding } = this.layout;
    return height - padding.bottom;
  }

  get svgViewBox(): string {
    return `0 0 ${this.layout.width} ${this.layout.height}`;
  }

  private get barWidth(): number {
    const { width, padding } = this.layout;
    const plotWidth = width - padding.left - padding.right;
    const groupWidth = plotWidth / Math.max(this.points.length, 1);
    return Math.max(6, Math.min(18, groupWidth * 0.28));
  }

  private buildBars(
    scoreOf: (point: StorePlanActualChartPoint) => number | null,
    side: -1 | 1,
  ): BarRect[] {
    const points = this.points;
    if (!points.length) {
      return [];
    }
    const barWidth = this.barWidth;
    const gap = 2;
    const bottom = this.plotBottom;

    return points
      .map((point, index) => {
        const value = scoreOf(point);
        if (value == null) {
          return null;
        }
        const center = this.groupCenterX(index);
        const x = side < 0 ? center - barWidth - gap / 2 : center + gap / 2;
        const y = this.yForScore(value);
        return {
          x,
          y,
          width: barWidth,
          height: Math.max(0, bottom - y),
          label: point.label,
          value,
        };
      })
      .filter((bar): bar is BarRect => bar != null);
  }

  private groupCenterX(index: number): number {
    const { width, padding } = this.layout;
    const plotWidth = width - padding.left - padding.right;
    const n = this.points.length;
    const groupWidth = plotWidth / Math.max(n, 1);
    return padding.left + groupWidth * (index + 0.5);
  }

  private linePathFrom(plotted: PlottedPoint[]): string {
    const parts: string[] = [];
    let started = false;
    for (const p of plotted) {
      if (p.y == null) {
        started = false;
        continue;
      }
      parts.push(`${started ? 'L' : 'M'} ${p.x} ${p.y}`);
      started = true;
    }
    return parts.join(' ');
  }

  private yForScore(value: number): number {
    const { height, padding } = this.layout;
    const plotHeight = height - padding.top - padding.bottom;
    const range = this.scoreRange;
    if (range.max === range.min) {
      return padding.top + plotHeight / 2;
    }
    const normalized = (value - range.min) / (range.max - range.min);
    return padding.top + plotHeight * (1 - normalized);
  }

  private get scoreRange(): { min: number; max: number } {
    const metric = this.metric;
    const values: number[] = [];
    for (const point of this.points) {
      if (point.storePlanScore != null) {
        values.push(point.storePlanScore);
      }
      if (point.actualScore != null) {
        values.push(point.actualScore);
      }
      if (point.chainScore != null) {
        values.push(point.chainScore);
      }
    }
    if (!values.length) {
      return { min: metric?.floor ?? 0, max: metric?.ceiling ?? 100 };
    }
    const min = Math.min(...values);
    const max = Math.max(...values);
    const pad = max === min ? 1 : (max - min) * 0.08;
    return { min: min - pad, max: max + pad };
  }
}
