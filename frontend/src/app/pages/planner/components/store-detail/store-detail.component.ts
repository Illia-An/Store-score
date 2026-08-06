import { Component, Input } from '@angular/core';
import { MatTableModule } from '@angular/material/table';

import {
  directionBadgeClass,
  directionLabel,
  formatChangeValue,
  formatMetricValue,
  getMetricConfig,
} from '../../../../core/models/metric.config';
import {
  BaselineResponse,
  getStoreDetail,
  MetricPlanResult,
  metricConfigForPlan,
  periodLabel,
  StoreBaseline,
  StoreDetail,
} from '../../../../core/models/planning.models';
import { ProjectionHeatmapComponent } from '../projection-heatmap/projection-heatmap.component';
import { StoreComboChartComponent } from '../store-combo-chart/store-combo-chart.component';
import { StoreContributionWeightChartComponent } from '../store-contribution-weight-chart/store-contribution-weight-chart.component';
import { StoreGapChartComponent } from '../store-gap-chart/store-gap-chart.component';
import { StoreImprovementPaceChartComponent } from '../store-improvement-pace-chart/store-improvement-pace-chart.component';
import { StoreMonthlyCapChartComponent } from '../store-monthly-cap-chart/store-monthly-cap-chart.component';
import { StoreTargetBandChartComponent } from '../store-target-band-chart/store-target-band-chart.component';
import { StoreVsChainChartComponent } from '../store-vs-chain-chart/store-vs-chain-chart.component';

export interface StoreMonthRow {
  period: string;
  score: number;
  change: number | null;
}

@Component({
  selector: 'app-store-detail',
  standalone: true,
  imports: [
    MatTableModule,
    StoreGapChartComponent,
    StoreImprovementPaceChartComponent,
    StoreMonthlyCapChartComponent,
    StoreTargetBandChartComponent,
    StoreContributionWeightChartComponent,
    StoreVsChainChartComponent,
    StoreComboChartComponent,
    ProjectionHeatmapComponent,
  ],
  templateUrl: './store-detail.component.html',
  styleUrl: './store-detail.component.scss',
})
export class StoreDetailComponent {
  @Input() planResult: MetricPlanResult | null = null;
  @Input() storeId: number | null = null;
  /** Full baseline response — weight/current taken for the selected store. */
  @Input() baseline: BaselineResponse | null = null;
  /** Planner ``max_monthly_improve`` used for the Monthly change vs Cap chart. */
  @Input() maxMonthlyImprove: number | null = null;

  readonly formatMetricValue = formatMetricValue;
  readonly formatChangeValue = formatChangeValue;
  readonly directionLabel = directionLabel;
  readonly directionBadgeClass = directionBadgeClass;
  readonly periodLabel = periodLabel;

  readonly monthColumns = ['period', 'score', 'change'];

  /** Single-store filter for the embedded projection heatmap (no multi-select chips). */
  get heatmapStoreIds(): number[] {
    return this.storeId == null ? [] : [this.storeId];
  }

  get baselineStore(): StoreBaseline | null {
    if (this.storeId == null || !this.baseline?.stores?.length) {
      return null;
    }
    return this.baseline.stores.find((store) => store.store_id === this.storeId) ?? null;
  }

  get detail(): StoreDetail | null {
    if (this.storeId == null) {
      return null;
    }
    return getStoreDetail(this.planResult, this.storeId, this.baselineStore);
  }

  get metric() {
    return this.planResult ? metricConfigForPlan(this.planResult) : null;
  }

  get monthRows(): StoreMonthRow[] {
    const detail = this.detail;
    if (!detail) {
      return [];
    }
    return detail.months.map((month, index) => ({
      period: periodLabel(month),
      score: month.score,
      change: detail.monthlyChanges[index] ?? null,
    }));
  }

  get trajectoryStatus(): string {
    const detail = this.detail;
    const plan = this.planResult;
    if (!detail || !plan || detail.planStart == null || detail.planEnd == null) {
      return '—';
    }

    const metric = getMetricConfig(plan.metric_id);
    const improved =
      metric.direction === 'higher_is_better'
        ? detail.planEnd > detail.planStart
        : detail.planEnd < detail.planStart;
    const unchanged = Math.abs(detail.planEnd - detail.planStart) < 1e-9;

    if (detail.gapRelation === 'at_target' || detail.gapRelation === 'better') {
      return unchanged
        ? 'At or better than chain target'
        : improved
          ? 'At or better than chain target, improving'
          : 'At or better than chain target';
    }

    if (unchanged) {
      return 'Worse than chain target, flat';
    }
    return improved
      ? 'Worse than chain target, but improving'
      : 'Worse than chain target, not improving';
  }

  formatWeight(weight: number | null): string {
    if (weight == null || Number.isNaN(weight)) {
      return '—';
    }
    return `${(weight * 100).toFixed(2)}%`;
  }
}
