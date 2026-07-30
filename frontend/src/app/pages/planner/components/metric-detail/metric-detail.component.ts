import { Component, Input } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';

import {
  achievableChangeLabel,
  directionBadgeClass,
  directionLabel,
  formatChangeValue,
  formatMetricValue,
  requiredChangeLabel,
} from '../../../../core/models/metric.config';
import { MetricPlanResult, metricConfigForPlan } from '../../../../core/models/planning.models';

@Component({
  selector: 'app-metric-detail',
  standalone: true,
  imports: [MatCardModule, MatChipsModule],
  templateUrl: './metric-detail.component.html',
  styleUrl: './metric-detail.component.scss',
})
export class MetricDetailComponent {
  @Input() planResult: MetricPlanResult | null = null;

  readonly formatMetricValue = formatMetricValue;
  readonly formatChangeValue = formatChangeValue;
  readonly directionLabel = directionLabel;
  readonly directionBadgeClass = directionBadgeClass;
  readonly requiredChangeLabel = requiredChangeLabel;
  readonly achievableChangeLabel = achievableChangeLabel;

  get metric() {
    return this.planResult ? metricConfigForPlan(this.planResult) : null;
  }
}
