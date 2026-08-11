import { Component, Input } from '@angular/core';

import { chartPointTooltip, formatMetricValue } from '../../../../core/models/metric.config';
import {
  BaselineResponse,
  buildStoreGapChartModel,
  getStoreDetail,
  MetricPlanResult,
  metricConfigForPlan,
  StoreBaseline,
  StoreGapChartModel,
} from '../../../../core/models/planning.models';

interface ChartLayout {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

@Component({
  selector: 'app-store-gap-chart',
  standalone: true,
  templateUrl: './store-gap-chart.component.html',
  styleUrl: './store-gap-chart.component.scss',
})
export class StoreGapChartComponent {
  @Input() planResult: MetricPlanResult | null = null;
  @Input() storeId: number | null = null;
  @Input() baseline: BaselineResponse | null = null;

  readonly formatMetricValue = formatMetricValue;
  readonly chartPointTooltip = chartPointTooltip;

  readonly layout: ChartLayout = {
    width: 520,
    height: 96,
    padding: { top: 28, right: 16, bottom: 28, left: 16 },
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

  get model(): StoreGapChartModel | null {
    if (this.storeId == null) {
      return null;
    }
    const detail = getStoreDetail(this.planResult, this.storeId, this.baselineStore);
    const metric = this.metric;
    return buildStoreGapChartModel(detail, metric?.floor ?? 0, metric?.ceiling ?? 100);
  }

  get hasData(): boolean {
    return this.model != null;
  }

  get chartTitle(): string {
    const store = this.storeId != null ? `Store ${this.storeId}` : 'Store';
    return `Gap to Target — ${store}`;
  }

  get trackY(): number {
    return this.layout.padding.top + 18;
  }

  get trackX(): number {
    return this.layout.padding.left;
  }

  get trackWidth(): number {
    return this.layout.width - this.layout.padding.left - this.layout.padding.right;
  }

  get currentX(): number | null {
    return this.model ? this.xForValue(this.model.current) : null;
  }

  get targetX(): number | null {
    return this.model ? this.xForValue(this.model.target) : null;
  }

  get gapBar(): { x: number; width: number } | null {
    if (this.currentX == null || this.targetX == null) {
      return null;
    }
    const x = Math.min(this.currentX, this.targetX);
    const width = Math.abs(this.targetX - this.currentX);
    return { x, width: Math.max(width, 1) };
  }

  get relationClass(): string {
    return this.model?.relation ?? 'unknown';
  }

  get svgViewBox(): string {
    return `0 0 ${this.layout.width} ${this.layout.height}`;
  }

  private xForValue(value: number): number {
    const model = this.model!;
    const { rangeMin, rangeMax } = model;
    if (rangeMax === rangeMin) {
      return this.trackX + this.trackWidth / 2;
    }
    const normalized = (value - rangeMin) / (rangeMax - rangeMin);
    return this.trackX + this.trackWidth * normalized;
  }
}
