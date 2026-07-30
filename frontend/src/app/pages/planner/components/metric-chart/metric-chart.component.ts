import { Component, Input } from '@angular/core';

import { formatMetricValue } from '../../../../core/models/metric.config';
import {
  buildChainTrajectoryChartPoints,
  MetricPlanResult,
  metricConfigForPlan,
  TrajectoryChartPoint,
} from '../../../../core/models/planning.models';

interface ChartLayout {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

interface PlottedPoint {
  x: number;
  y: number;
  point: TrajectoryChartPoint;
}

@Component({
  selector: 'app-metric-chart',
  standalone: true,
  templateUrl: './metric-chart.component.html',
  styleUrl: './metric-chart.component.scss',
})
export class MetricChartComponent {
  @Input() planResult: MetricPlanResult | null = null;

  readonly formatMetricValue = formatMetricValue;

  readonly layout: ChartLayout = {
    width: 520,
    height: 220,
    padding: { top: 16, right: 16, bottom: 36, left: 48 },
  };

  get metric() {
    return this.planResult ? metricConfigForPlan(this.planResult) : null;
  }

  get points(): TrajectoryChartPoint[] {
    return buildChainTrajectoryChartPoints(this.planResult);
  }

  get hasData(): boolean {
    return this.points.length > 0;
  }

  get chartTitle(): string {
    const metric = this.metric;
    if (!metric) {
      return 'Chain trajectory';
    }
    return `Chain trajectory (${metric.unit})`;
  }

  get yAxisLabel(): string {
    return this.metric?.unit ?? '';
  }

  get plottedPoints(): PlottedPoint[] {
    const points = this.points;
    if (!points.length) {
      return [];
    }
    const { width, height, padding } = this.layout;
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;
    const yRange = this.yRange;
    const xStep = points.length > 1 ? plotWidth / (points.length - 1) : 0;

    return points.map((point, index) => {
      const x = padding.left + index * xStep;
      const normalized =
        yRange.max === yRange.min ? 0.5 : (point.score - yRange.min) / (yRange.max - yRange.min);
      const y = padding.top + plotHeight * (1 - normalized);
      return { x, y, point };
    });
  }

  get linePath(): string {
    const plotted = this.plottedPoints;
    if (!plotted.length) {
      return '';
    }
    return plotted.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
  }

  get targetY(): number | null {
    if (!this.planResult) {
      return null;
    }
    const { height, padding } = this.layout;
    const plotHeight = height - padding.top - padding.bottom;
    const yRange = this.yRange;
    const target = this.planResult.target;
    if (yRange.max === yRange.min) {
      return padding.top + plotHeight / 2;
    }
    const normalized = (target - yRange.min) / (yRange.max - yRange.min);
    return padding.top + plotHeight * (1 - normalized);
  }

  get yTicks(): { y: number; label: string }[] {
    const metric = this.metric;
    if (!metric) {
      return [];
    }
    const { min, max } = this.yRange;
    const mid = (min + max) / 2;
    const ticks = [max, mid, min];
    const { height, padding } = this.layout;
    const plotHeight = height - padding.top - padding.bottom;

    return ticks.map((value) => {
      const normalized = max === min ? 0.5 : (value - min) / (max - min);
      const y = padding.top + plotHeight * (1 - normalized);
      return { y, label: formatMetricValue(value, metric) };
    });
  }

  private get yRange(): { min: number; max: number } {
    const metric = this.metric;
    const values = this.points.map((p) => p.score);
    if (this.planResult) {
      values.push(this.planResult.target);
    }
    if (!values.length) {
      return { min: metric?.floor ?? 0, max: metric?.ceiling ?? 100 };
    }
    const min = Math.min(...values);
    const max = Math.max(...values);
    const padding = max === min ? 1 : (max - min) * 0.08;
    return { min: min - padding, max: max + padding };
  }

  get svgViewBox(): string {
    return `0 0 ${this.layout.width} ${this.layout.height}`;
  }
}
