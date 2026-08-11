import { Component, Input } from '@angular/core';

import {
  chartPointTooltip,
  formatChangeValue,
  formatMetricValue,
} from '../../../../core/models/metric.config';
import {
  buildStoreComboChartPoints,
  MetricPlanResult,
  metricConfigForPlan,
  StoreComboChartPoint,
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
  value: number;
  label: string;
}

interface ChangeMarker {
  x: number;
  y: number;
  value: number;
  label: string;
}

@Component({
  selector: 'app-store-combo-chart',
  standalone: true,
  templateUrl: './store-combo-chart.component.html',
  styleUrl: './store-combo-chart.component.scss',
})
export class StoreComboChartComponent {
  @Input() planResult: MetricPlanResult | null = null;
  @Input() storeId: number | null = null;

  readonly formatMetricValue = formatMetricValue;
  readonly formatChangeValue = formatChangeValue;
  readonly chartPointTooltip = chartPointTooltip;

  readonly layout: ChartLayout = {
    width: 560,
    height: 260,
    padding: { top: 24, right: 52, bottom: 44, left: 48 },
  };

  get metric() {
    return this.planResult ? metricConfigForPlan(this.planResult) : null;
  }

  get points(): StoreComboChartPoint[] {
    if (this.storeId == null) {
      return [];
    }
    return buildStoreComboChartPoints(this.planResult, this.storeId);
  }

  get hasData(): boolean {
    return this.points.length > 0;
  }

  get chartTitle(): string {
    const metric = this.metric;
    const store = this.storeId != null ? `Store ${this.storeId}` : 'Store';
    if (!metric) {
      return `${store} combo`;
    }
    return `${store} vs chain + monthly change (${metric.unit})`;
  }

  get storeBars(): BarRect[] {
    return this.buildBars((p) => p.storeScore, -1);
  }

  get chainBars(): BarRect[] {
    return this.buildBars((p) => p.chainScore, 1);
  }

  get targetY(): number | null {
    if (!this.planResult || !this.points.length) {
      return null;
    }
    return this.yForScore(this.planResult.target);
  }

  get changeMarkers(): ChangeMarker[] {
    const points = this.points;
    if (!points.length) {
      return [];
    }
    return points
      .map((point, index) => {
        if (point.monthlyChange == null) {
          return null;
        }
        return {
          x: this.groupCenterX(index),
          y: this.yForChange(point.monthlyChange),
          value: point.monthlyChange,
          label: point.label,
        };
      })
      .filter((marker): marker is ChangeMarker => marker != null);
  }

  get changeLinePath(): string {
    const markers = this.changeMarkers;
    if (!markers.length) {
      return '';
    }
    return markers.map((m, i) => `${i === 0 ? 'M' : 'L'} ${m.x} ${m.y}`).join(' ');
  }

  get scoreTicks(): { y: number; label: string }[] {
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

  get changeTicks(): { y: number; label: string }[] {
    const metric = this.metric;
    if (!metric) {
      return [];
    }
    const { min, max } = this.changeRange;
    const mid = (min + max) / 2;
    return [max, mid, min].map((value) => ({
      y: this.yForChange(value),
      label: formatChangeValue(value, metric),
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

  private buildBars(
    scoreOf: (point: StoreComboChartPoint) => number | null,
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
        const x =
          side < 0 ? center - barWidth - gap / 2 : center + gap / 2;
        const y = this.yForScore(value);
        return {
          x,
          y,
          width: barWidth,
          height: Math.max(0, bottom - y),
          value,
          label: point.label,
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

  private get barWidth(): number {
    const { width, padding } = this.layout;
    const plotWidth = width - padding.left - padding.right;
    const n = Math.max(this.points.length, 1);
    const groupWidth = plotWidth / n;
    return Math.max(6, Math.min(22, groupWidth * 0.32));
  }

  private yForScore(value: number): number {
    return this.yForRange(value, this.scoreRange);
  }

  private yForChange(value: number): number {
    return this.yForRange(value, this.changeRange);
  }

  private yForRange(value: number, range: { min: number; max: number }): number {
    const { height, padding } = this.layout;
    const plotHeight = height - padding.top - padding.bottom;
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

  private get changeRange(): { min: number; max: number } {
    const values = this.points
      .map((p) => p.monthlyChange)
      .filter((v): v is number => v != null);
    if (!values.length) {
      return { min: 0, max: 1 };
    }
    const min = Math.min(0, ...values);
    const max = Math.max(...values);
    const pad = max === min ? 0.5 : (max - min) * 0.12;
    return { min: min - pad * 0.25, max: max + pad };
  }
}
