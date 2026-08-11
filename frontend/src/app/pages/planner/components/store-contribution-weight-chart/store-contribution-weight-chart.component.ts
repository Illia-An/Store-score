import { Component, Input } from '@angular/core';

import { chartPointTooltip } from '../../../../core/models/metric.config';
import {
  BaselineResponse,
  buildStoreContributionWeightModel,
  StoreContributionWeightModel,
} from '../../../../core/models/planning.models';

interface ChartLayout {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

@Component({
  selector: 'app-store-contribution-weight-chart',
  standalone: true,
  templateUrl: './store-contribution-weight-chart.component.html',
  styleUrl: './store-contribution-weight-chart.component.scss',
})
export class StoreContributionWeightChartComponent {
  @Input() baseline: BaselineResponse | null = null;
  @Input() storeId: number | null = null;

  readonly chartPointTooltip = chartPointTooltip;
  readonly layout: ChartLayout = {
    width: 520,
    height: 88,
    padding: { top: 12, right: 16, bottom: 28, left: 16 },
  };

  get model(): StoreContributionWeightModel | null {
    if (this.storeId == null) {
      return null;
    }
    return buildStoreContributionWeightModel(this.baseline, this.storeId);
  }

  get hasData(): boolean {
    return this.model != null;
  }

  get chartTitle(): string {
    const store = this.storeId != null ? `Store ${this.storeId}` : 'Store';
    return `Contribution Weight — ${store}`;
  }

  get trackX(): number {
    return this.layout.padding.left;
  }

  get trackY(): number {
    return 36;
  }

  get trackWidth(): number {
    return this.layout.width - this.layout.padding.left - this.layout.padding.right;
  }

  get storeBarWidth(): number {
    if (!this.model) {
      return 0;
    }
    return Math.max(2, this.trackWidth * this.model.weight);
  }

  get svgViewBox(): string {
    return `0 0 ${this.layout.width} ${this.layout.height}`;
  }

  formatPercent(value: number): string {
    return `${value.toFixed(2)}%`;
  }
}
