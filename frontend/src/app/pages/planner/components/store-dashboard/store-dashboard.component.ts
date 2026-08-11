import { Component, Input } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { formatMetricValue } from '../../../../core/models/metric.config';
import {
  BaselineResponse,
  buildStoreDashboardTable,
  ChainDashboardTable,
  MultiMetricPlanResult,
  periodLabel,
  storeBaselineScore,
} from '../../../../core/models/planning.models';

@Component({
  selector: 'app-store-dashboard',
  standalone: true,
  imports: [MatCardModule, MatProgressSpinnerModule],
  templateUrl: './store-dashboard.component.html',
  styleUrl: './store-dashboard.component.scss',
})
export class StoreDashboardComponent {
  @Input() storeId: number | null = null;
  @Input() multiMetricResult: MultiMetricPlanResult | null = null;
  @Input() baseline: BaselineResponse | null = null;
  /** metricId → "year-month" → store score for source-backed months. */
  @Input() actualByMetricPeriod: Record<string, Record<string, number>> | null = null;
  @Input() loadingActuals = false;
  @Input() referenceYear: number | null | undefined = null;
  @Input() referenceMonth: number | null | undefined = null;
  @Input() nMonths = 6;

  readonly formatMetricValue = formatMetricValue;
  readonly periodLabel = periodLabel;

  get table(): ChainDashboardTable {
    if (this.storeId == null) {
      return { periods: [], blocks: [] };
    }
    return buildStoreDashboardTable(this.multiMetricResult, this.storeId, {
      referenceYear: this.referenceYear,
      referenceMonth: this.referenceMonth,
      nMonths: this.nMonths,
      baselineByMetric: storeBaselineByMetric(this.baseline, this.storeId),
      actualByMetricPeriod: this.actualByMetricPeriod,
    });
  }

  get hasPlanEstimates(): boolean {
    if (this.storeId == null || !this.multiMetricResult) {
      return false;
    }
    return Object.values(this.multiMetricResult.metrics).some((plan) =>
      plan.projections.some((row) => row.store_id === this.storeId),
    );
  }
}

function storeBaselineByMetric(
  baseline: BaselineResponse | null,
  storeId: number,
): Record<string, number | null> {
  if (!baseline?.metric_id) {
    return {};
  }
  return { [baseline.metric_id]: storeBaselineScore(baseline, storeId) };
}
