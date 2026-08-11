import { Component, Input } from '@angular/core';

import { chartPointTooltip, formatMetricValue } from '../../../../core/models/metric.config';
import {
  buildStoreVsChainChartPoints,
  MetricPlanResult,
  metricConfigForPlan,
  StoreVsChainChartPoint,
} from '../../../../core/models/planning.models';

interface ChartLayout {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

interface PlottedPoint {
  x: number;
  y: number | null;
  score: number | null;
  point: StoreVsChainChartPoint;
}

@Component({
  selector: 'app-store-vs-chain-chart',
  standalone: true,
  templateUrl: './store-vs-chain-chart.component.html',
  styleUrl: './store-vs-chain-chart.component.scss',
})
export class StoreVsChainChartComponent {
  @Input() planResult: MetricPlanResult | null = null;
  @Input() storeId: number | null = null;

  readonly formatMetricValue = formatMetricValue;
  readonly chartPointTooltip = chartPointTooltip;

  readonly layout: ChartLayout = {
    width: 520,
    height: 240,
    padding: { top: 20, right: 16, bottom: 40, left: 48 },
  };

  get metric() {
    return this.planResult ? metricConfigForPlan(this.planResult) : null;
  }

  get points(): StoreVsChainChartPoint[] {
    if (this.storeId == null) {
      return [];
    }
    return buildStoreVsChainChartPoints(this.planResult, this.storeId);
  }

  get hasData(): boolean {
    return this.points.length > 0;
  }

  get chartTitle(): string {
    const metric = this.metric;
    const store = this.storeId != null ? `Store ${this.storeId}` : 'Store';
    if (!metric) {
      return `${store} vs chain`;
    }
    return `${store} vs chain (${metric.unit})`;
  }

  get storeLinePath(): string {
    return this.linePathFrom(this.plottedStore);
  }

  get chainLinePath(): string {
    return this.linePathFrom(this.plottedChain);
  }

  get plottedStore(): PlottedPoint[] {
    return this.plotSeries((point) => point.storeScore);
  }

  get plottedChain(): PlottedPoint[] {
    return this.plotSeries((point) => point.chainScore);
  }

  get targetY(): number | null {
    if (!this.planResult || !this.points.length) {
      return null;
    }
    return this.yForValue(this.planResult.target);
  }

  get yTicks(): { y: number; label: string }[] {
    const metric = this.metric;
    if (!metric) {
      return [];
    }
    const { min, max } = this.yRange;
    const mid = (min + max) / 2;
    return [max, mid, min].map((value) => ({
      y: this.yForValue(value)!,
      label: formatMetricValue(value, metric),
    }));
  }

  get xTicks(): { x: number; label: string }[] {
    const points = this.points;
    if (!points.length) {
      return [];
    }
    const { width, padding } = this.layout;
    const plotWidth = width - padding.left - padding.right;
    const xStep = points.length > 1 ? plotWidth / (points.length - 1) : 0;
    return points.map((point, index) => ({
      x: padding.left + index * xStep,
      label: point.label,
    }));
  }

  get svgViewBox(): string {
    return `0 0 ${this.layout.width} ${this.layout.height}`;
  }

  private plotSeries(scoreOf: (point: StoreVsChainChartPoint) => number | null): PlottedPoint[] {
    const points = this.points;
    if (!points.length) {
      return [];
    }
    const { width, padding } = this.layout;
    const plotWidth = width - padding.left - padding.right;
    const xStep = points.length > 1 ? plotWidth / (points.length - 1) : 0;

    return points.map((point, index) => {
      const score = scoreOf(point);
      return {
        x: padding.left + index * xStep,
        y: score == null ? null : this.yForValue(score),
        score,
        point,
      };
    });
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

  private yForValue(value: number): number {
    const { height, padding } = this.layout;
    const plotHeight = height - padding.top - padding.bottom;
    const yRange = this.yRange;
    if (yRange.max === yRange.min) {
      return padding.top + plotHeight / 2;
    }
    const normalized = (value - yRange.min) / (yRange.max - yRange.min);
    return padding.top + plotHeight * (1 - normalized);
  }

  private get yRange(): { min: number; max: number } {
    const metric = this.metric;
    const values: number[] = [];
    for (const point of this.points) {
      if (point.storeScore != null) {
        values.push(point.storeScore);
      }
      if (point.chainScore != null) {
        values.push(point.chainScore);
      }
      values.push(point.target);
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
