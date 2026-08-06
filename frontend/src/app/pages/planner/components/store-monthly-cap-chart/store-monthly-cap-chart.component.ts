import { Component, Input } from '@angular/core';

import { formatChangeValue } from '../../../../core/models/metric.config';
import {
  buildStoreMonthlyCapPoints,
  countStoreMonthsAtCap,
  MetricPlanResult,
  metricConfigForPlan,
  StoreMonthlyCapPoint,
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
  hitCap: boolean;
}

@Component({
  selector: 'app-store-monthly-cap-chart',
  standalone: true,
  templateUrl: './store-monthly-cap-chart.component.html',
  styleUrl: './store-monthly-cap-chart.component.scss',
})
export class StoreMonthlyCapChartComponent {
  @Input() planResult: MetricPlanResult | null = null;
  @Input() storeId: number | null = null;
  /** Planner ``max_monthly_improve`` from the form used for this plan. */
  @Input() maxMonthlyImprove: number | null = null;

  readonly formatChangeValue = formatChangeValue;

  readonly layout: ChartLayout = {
    width: 520,
    height: 200,
    padding: { top: 24, right: 16, bottom: 36, left: 48 },
  };

  get metric() {
    return this.planResult ? metricConfigForPlan(this.planResult) : null;
  }

  get points(): StoreMonthlyCapPoint[] {
    if (this.storeId == null) {
      return [];
    }
    return buildStoreMonthlyCapPoints(this.planResult, this.storeId, this.maxMonthlyImprove);
  }

  get hasData(): boolean {
    return this.points.some((p) => p.monthlyChange != null);
  }

  get chartTitle(): string {
    const store = this.storeId != null ? `Store ${this.storeId}` : 'Store';
    return `Monthly change vs Cap — ${store}`;
  }

  get monthsAtCap(): number {
    return countStoreMonthsAtCap(this.points);
  }

  get monthlyCap(): number | null {
    return this.points[0]?.monthlyCap ?? this.maxMonthlyImprove;
  }

  get bars(): BarRect[] {
    const { padding } = this.layout;
    const plotWidth = this.layout.width - padding.left - padding.right;
    const n = this.points.length;
    if (!n) {
      return [];
    }
    const slot = plotWidth / n;
    const barWidth = Math.max(8, slot * 0.55);
    const zeroY = this.yForValue(0);

    return this.points
      .map((point, index) => {
        if (point.monthlyChange == null) {
          return null;
        }
        const value = point.monthlyChange;
        const centerX = padding.left + slot * index + slot / 2;
        const valueY = this.yForValue(value);
        const y = Math.min(zeroY, valueY);
        const height = Math.max(1, Math.abs(zeroY - valueY));
        return {
          x: centerX - barWidth / 2,
          y,
          width: barWidth,
          height,
          value,
          label: point.label,
          hitCap: point.hitCap,
        };
      })
      .filter((bar): bar is BarRect => bar != null);
  }

  get capY(): number | null {
    if (this.monthlyCap == null) {
      return null;
    }
    return this.yForValue(this.monthlyCap);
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
    const { padding } = this.layout;
    const plotWidth = this.layout.width - padding.left - padding.right;
    const n = this.points.length;
    if (!n) {
      return [];
    }
    const slot = plotWidth / n;
    return this.points.map((point, index) => ({
      x: padding.left + slot * index + slot / 2,
      label: point.label,
    }));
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
    const values = this.points
      .map((p) => p.monthlyChange)
      .filter((v): v is number => v != null);
    const cap = this.monthlyCap ?? 0;
    if (!values.length) {
      return { min: 0, max: Math.max(cap, 1) };
    }
    const min = Math.min(0, ...values);
    const max = Math.max(...values, cap, 0);
    const pad = max === min ? 0.5 : (max - min) * 0.12;
    return { min: min - pad * 0.2, max: max + pad };
  }
}
