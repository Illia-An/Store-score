import { Component, Input } from '@angular/core';
import { MatChipsModule } from '@angular/material/chips';

import { formatMetricValue } from '../../../../core/models/metric.config';
import {
  buildStoreMetricRows,
  MultiMetricPlanResult,
  StoreMetricRow,
} from '../../../../core/models/planning.models';

@Component({
  selector: 'app-store-metric-table',
  standalone: true,
  imports: [MatChipsModule],
  templateUrl: './store-metric-table.component.html',
  styleUrl: './store-metric-table.component.scss',
})
export class StoreMetricTableComponent {
  @Input() planResult: MultiMetricPlanResult | null = null;

  readonly formatMetricValue = formatMetricValue;

  get rows(): StoreMetricRow[] {
    return buildStoreMetricRows(this.planResult);
  }

  trajectoryLabel(
    current: number | null,
    target: number,
    final: number | null,
    metric: StoreMetricRow['metrics'][number]['metric'],
  ): string {
    const format = (value: number | null) => formatMetricValue(value, metric);
    return `${format(current)} → ${format(target)} → ${format(final)}`;
  }

  statusLabel(feasible: boolean): string {
    return feasible ? 'Feasible' : 'Not feasible';
  }
}
