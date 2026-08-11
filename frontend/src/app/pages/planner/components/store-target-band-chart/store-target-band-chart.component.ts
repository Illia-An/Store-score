import { Component, Input } from '@angular/core';

import { chartPointTooltip, formatMetricValue } from '../../../../core/models/metric.config';
import {
  buildStoreTargetBandPoints,
  MetricPlanResult,
  metricConfigForPlan,
  StoreTargetBandPoint,
  StoreTargetBandTrend,
  storeTargetBandTrend,
} from '../../../../core/models/planning.models';

interface ChartLayout {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

interface PlottedPoint {
  x: number;
  yStore: number;
  yTarget: number;
  point: StoreTargetBandPoint;
}

@Component({
  selector: 'app-store-target-band-chart',
  standalone: true,
  templateUrl: './store-target-band-chart.component.html',
  styleUrl: './store-target-band-chart.component.scss',
})
export class StoreTargetBandChartComponent {
  @Input() planResult: MetricPlanResult | null = null;
  @Input() storeId: number | null = null;

  readonly formatMetricValue = formatMetricValue;
  readonly chartPointTooltip = chartPointTooltip;

  readonly layout: ChartLayout = {
    width: 520,
    height: 220,
    padding: { top: 20, right: 16, bottom: 36, left: 48 },
  };

  get metric() {
    return this.planResult ? metricConfigForPlan(this.planResult) : null;
  }

  get points(): StoreTargetBandPoint[] {
    if (this.storeId == null) {
      return [];
    }
    return buildStoreTargetBandPoints(this.planResult, this.storeId);
  }

  get hasData(): boolean {
    return this.points.length > 0;
  }

  get chartTitle(): string {
    const store = this.storeId != null ? `Store ${this.storeId}` : 'Store';
    return `Store vs Target Band — ${store}`;
  }

  get trend(): StoreTargetBandTrend | null {
    const metric = this.metric;
    if (!metric) {
      return null;
    }
    return storeTargetBandTrend(this.points, metric.direction);
  }

  get trendLabel(): string {
    switch (this.trend) {
      case 'closing':
        return 'Gap closing toward target';
      case 'widening':
        return 'Gap widening from target';
      case 'flat':
        return 'Gap unchanged';
      default:
        return '';
    }
  }

  get plotted(): PlottedPoint[] {
    const points = this.points;
    if (!points.length) {
      return [];
    }
    const { width, padding } = this.layout;
    const plotWidth = width - padding.left - padding.right;
    const xStep = points.length > 1 ? plotWidth / (points.length - 1) : 0;

    return points.map((point, index) => ({
      x: padding.left + index * xStep,
      yStore: this.yForValue(point.storeScore),
      yTarget: this.yForValue(point.target),
      point,
    }));
  }

  get bandPath(): string {
    const plotted = this.plotted;
    if (!plotted.length) {
      return '';
    }
    const forward = plotted.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.yStore}`);
    const back = [...plotted]
      .reverse()
      .map((p) => `L ${p.x} ${p.yTarget}`);
    return `${forward.join(' ')} ${back.join(' ')} Z`;
  }

  get storeLinePath(): string {
    const plotted = this.plotted;
    if (!plotted.length) {
      return '';
    }
    return plotted.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.yStore}`).join(' ');
  }

  get targetY(): number | null {
    if (!this.points.length) {
      return null;
    }
    return this.yForValue(this.points[0].target);
  }

  get yTicks(): { y: number; label: string }[] {
    const metric = this.metric;
    if (!metric) {
      return [];
    }
    const { min, max } = this.yRange;
    const mid = (min + max) / 2;
    return [max, mid, min].map((value) => ({
      y: this.yForValue(value),
      label: formatMetricValue(value, metric),
    }));
  }

  get xTicks(): { x: number; label: string }[] {
    return this.plotted.map((p) => ({ x: p.x, label: p.point.label }));
  }

  get svgViewBox(): string {
    return `0 0 ${this.layout.width} ${this.layout.height}`;
  }

  private yForValue(value: number): number {
    const { height, padding } = this.layout;
    const plotHeight = height - padding.top - padding.bottom;
    const { min, max } = this.yRange;
    if (max === min) {
      return padding.top + plotHeight / 2;
    }
    const normalized = (value - min) / (max - min);
    return padding.top + plotHeight * (1 - normalized);
  }

  private get yRange(): { min: number; max: number } {
    const metric = this.metric;
    const values: number[] = [];
    for (const point of this.points) {
      values.push(point.storeScore, point.target);
    }
    if (!values.length) {
      return { min: metric?.floor ?? 0, max: metric?.ceiling ?? 100 };
    }
    const min = Math.min(...values);
    const max = Math.max(...values);
    const pad = max === min ? 1 : (max - min) * 0.1;
    return { min: min - pad, max: max + pad };
  }
}
