import { Component, Input } from '@angular/core';

import { formatMetricValue, MetricConfig } from '../../../../core/models/metric.config';
import {
  buildMonthlyChangeRows,
  MetricPlanResult,
  periodLabel,
  planProjectionPeriods,
} from '../../../../core/models/planning.models';

@Component({
  selector: 'app-monthly-change-table',
  standalone: true,
  templateUrl: './monthly-change-table.component.html',
  styleUrl: './monthly-change-table.component.scss',
})
export class MonthlyChangeTableComponent {
  @Input() planResult: MetricPlanResult | null = null;
  @Input() metricConfig: MetricConfig | null = null;
  @Input() selectedStoreIds: number[] = [];

  readonly formatMetricValue = formatMetricValue;
  readonly periodLabel = periodLabel;

  get periods() {
    return planProjectionPeriods(this.planResult);
  }

  get rows() {
    return buildMonthlyChangeRows(this.planResult, this.selectedStoreIds);
  }

  get hasData(): boolean {
    return this.rows.length > 0;
  }
}
