import { Component, Input } from '@angular/core';

import { formatChangeValue } from '../../../../core/models/metric.config';
import {
  buildStoreImprovementPacePoints,
  MetricPlanResult,
  metricConfigForPlan,
  StoreImprovementPacePoint,
  sumStoreMonthlyChange,
} from '../../../../core/models/planning.models';

interface ChartLayout {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

interface PlottedMarker {
  x: number;
  y: number;
  value: number;
  label: string;
}

@Component({
  selector: 'app-store-improvement-pace-chart',
  standalone: true,
  templateUrl: './store-improvement-pace-chart.component.html',
  styleUrl: './store-improvement-pace-chart.component.scss',
})
export class StoreImprovementPaceChartComponent {
  @Input() planResult: MetricPlanResult | null = null;
  @Input() storeId: number | null = null;

  readonly formatChangeValue = formatChangeValue;

  readonly layout: ChartLayout = {
    width: 520,
    height: 180,
    padding: { top: 20, right: 16, bottom: 36, left: 48 },
  };

  get metric() {
    return this.planResult ? metricConfigForPlan(this.planResult) : null;
  }

  get points(): StoreImprovementPacePoint[] {
    if (this.storeId == null) {
      return [];
    }
    return buildStoreImprovementPacePoints(this.planResult, this.storeId);
  }

  get hasData(): boolean {
    return this.points.some((p) => p.monthlyChange != null);
  }

  get chartTitle(): string {
    const store = this.storeId != null ? `Store ${this.storeId}` : 'Store';
    return `Improvement Pace — ${store}`;
  }

  get totalChange(): number | null {
    return sumStoreMonthlyChange(this.points);
  }

  get markers(): PlottedMarker[] {
    return this.points
      .map((point, index) => {
        if (point.monthlyChange == null) {
          return null;
        }
        return {
          x: this.xForIndex(index),
          y: this.yForValue(point.monthlyChange),
          value: point.monthlyChange,
          label: point.label,
        };
      })
      .filter((m): m is PlottedMarker => m != null);
  }

  /** Step path: horizontal then vertical between consecutive markers. */
  get stepPath(): string {
    const markers = this.markers;
    if (!markers.length) {
      return '';
    }
    const parts: string[] = [`M ${markers[0].x} ${markers[0].y}`];
    for (let i = 1; i < markers.length; i++) {
      const prev = markers[i - 1];
      const curr = markers[i];
      const midX = (prev.x + curr.x) / 2;
      parts.push(`H ${midX}`);
      parts.push(`V ${curr.y}`);
      parts.push(`H ${curr.x}`);
    }
    return parts.join(' ');
  }

  get zeroY(): number {
    return this.yForValue(0);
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
      label: formatChangeValue(value, metric),
    }));
  }

  get xTicks(): { x: number; label: string }[] {
    return this.points.map((point, index) => ({
      x: this.xForIndex(index),
      label: point.label,
    }));
  }

  get svgViewBox(): string {
    return `0 0 ${this.layout.width} ${this.layout.height}`;
  }

  private xForIndex(index: number): number {
    const { width, padding } = this.layout;
    const plotWidth = width - padding.left - padding.right;
    const n = this.points.length;
    if (n <= 1) {
      return padding.left + plotWidth / 2;
    }
    return padding.left + (plotWidth * index) / (n - 1);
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
    const values = this.points
      .map((p) => p.monthlyChange)
      .filter((v): v is number => v != null);
    if (!values.length) {
      return { min: 0, max: 1 };
    }
    const min = Math.min(0, ...values);
    const max = Math.max(...values, 0);
    const pad = max === min ? 0.5 : (max - min) * 0.12;
    return { min: min - pad * 0.2, max: max + pad };
  }
}
