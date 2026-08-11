import { Component, Input } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { formatMetricValue } from '../../../../core/models/metric.config';
import {
  buildChainDashboardTable,
  ChainDashboardTable,
  MetricBaselineSummary,
  MultiMetricBaselineResponse,
  MultiMetricPlanResult,
  periodLabel,
} from '../../../../core/models/planning.models';

@Component({
  selector: 'app-chain-dashboard',
  standalone: true,
  imports: [MatCardModule, MatProgressSpinnerModule],
  templateUrl: './chain-dashboard.component.html',
  styleUrl: './chain-dashboard.component.scss',
})
export class ChainDashboardComponent {
  @Input() multiMetricResult: MultiMetricPlanResult | null = null;
  @Input() metricsOverview: MultiMetricBaselineResponse | null = null;
  /** metricId → "year-month" → chain score for source-backed months. */
  @Input() actualByMetricPeriod: Record<string, Record<string, number>> | null = null;
  @Input() loadingActuals = false;
  @Input() referenceYear: number | null | undefined = null;
  @Input() referenceMonth: number | null | undefined = null;
  @Input() nMonths = 6;

  readonly formatMetricValue = formatMetricValue;
  readonly periodLabel = periodLabel;

  get table(): ChainDashboardTable {
    return buildChainDashboardTable(this.multiMetricResult, {
      referenceYear: this.referenceYear,
      referenceMonth: this.referenceMonth,
      nMonths: this.nMonths,
      baselineByMetric: baselineValuesByMetric(this.metricsOverview),
      actualByMetricPeriod: this.actualByMetricPeriod,
    });
  }

  get hasPlanEstimates(): boolean {
    return this.multiMetricResult != null && Object.keys(this.multiMetricResult.metrics).length > 0;
  }
}

function baselineValuesByMetric(
  overview: MultiMetricBaselineResponse | null,
): Record<string, number | null> {
  if (!overview?.metrics) {
    return {};
  }
  const out: Record<string, number | null> = {};
  for (const [metricId, entry] of Object.entries(overview.metrics) as Array<
    [string, MetricBaselineSummary]
  >) {
    out[metricId] = Number.isFinite(entry.value) ? entry.value : null;
  }
  return out;
}
