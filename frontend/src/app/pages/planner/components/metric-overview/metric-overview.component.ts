import { Component, Input } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';

import {
  achievableChangeLabel,
  formatChangeValue,
  formatMetricValue,
  requiredChangeLabel,
} from '../../../../core/models/metric.config';
import {
  buildMetricOverviewRows,
  MetricOverviewRow,
  MetricPlanResult,
  MultiMetricPlanResult,
} from '../../../../core/models/planning.models';

@Component({
  selector: 'app-metric-overview',
  standalone: true,
  imports: [MatCardModule, MatChipsModule],
  templateUrl: './metric-overview.component.html',
  styleUrl: './metric-overview.component.scss',
})
export class MetricOverviewComponent {
  @Input() planResult: MultiMetricPlanResult | null = null;

  readonly formatMetricValue = formatMetricValue;
  readonly formatChangeValue = formatChangeValue;
  readonly requiredChangeLabel = requiredChangeLabel;
  readonly achievableChangeLabel = achievableChangeLabel;

  get rows(): MetricOverviewRow[] {
    return buildMetricOverviewRows(this.planResult);
  }

  statusLabel(plan: MetricPlanResult): string {
    return plan.feasible ? 'Feasible' : 'Not feasible';
  }

  statusHighlighted(plan: MetricPlanResult): boolean {
    return plan.feasible;
  }
}
