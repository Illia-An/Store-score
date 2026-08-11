import { Component, Input } from '@angular/core';

import {
  directionBadgeClass,
  directionLabel,
  formatMetricValue,
  getMetricConfig,
} from '../../../../core/models/metric.config';
import {
  BaselineResponse,
  getStoreDetail,
  MetricPlanResult,
  metricConfigForPlan,
  StoreBaseline,
  StoreDetail,
} from '../../../../core/models/planning.models';
import { StoreComboChartComponent } from '../store-combo-chart/store-combo-chart.component';
import { StoreContributionWeightChartComponent } from '../store-contribution-weight-chart/store-contribution-weight-chart.component';
import { StoreGapChartComponent } from '../store-gap-chart/store-gap-chart.component';
import { StorePlanActualChartComponent } from '../store-plan-actual-chart/store-plan-actual-chart.component';
import { StorePlanLensComponent } from '../store-plan-lens/store-plan-lens.component';
import { StoreTargetBandChartComponent } from '../store-target-band-chart/store-target-band-chart.component';
import { StoreVsChainChartComponent } from '../store-vs-chain-chart/store-vs-chain-chart.component';

@Component({
  selector: 'app-store-detail',
  standalone: true,
  imports: [
    StorePlanLensComponent,
    StorePlanActualChartComponent,
    StoreGapChartComponent,
    StoreTargetBandChartComponent,
    StoreContributionWeightChartComponent,
    StoreVsChainChartComponent,
    StoreComboChartComponent,
  ],
  templateUrl: './store-detail.component.html',
  styleUrl: './store-detail.component.scss',
})
export class StoreDetailComponent {
  @Input() planResult: MetricPlanResult | null = null;
  @Input() storeId: number | null = null;
  /** Full baseline response — weight/current taken for the selected store. */
  @Input() baseline: BaselineResponse | null = null;
  /** Source-backed actuals for plan-lens + plan vs actual (``year-month`` → score). */
  @Input() actualByPeriod: Record<string, number> | null = null;

  readonly formatMetricValue = formatMetricValue;
  readonly directionLabel = directionLabel;
  readonly directionBadgeClass = directionBadgeClass;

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
