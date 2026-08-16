import { DecimalPipe } from '@angular/common';
import { Component, Input } from '@angular/core';

import { getMetricConfig } from '../../../../core/models/metric.config';
import {
  findStoreMonitoringRow,
  monitoringSignalClass,
  monitoringSignalLabel,
  MonitoringInsightsResponse,
} from '../../../../core/models/monitoring.models';

@Component({
  selector: 'app-monitoring-store-badge',
  standalone: true,
  imports: [DecimalPipe],
  templateUrl: './monitoring-store-badge.component.html',
  styleUrl: './monitoring-store-badge.component.scss',
})
export class MonitoringStoreBadgeComponent {
  @Input() insights: MonitoringInsightsResponse | null = null;
  @Input() metricId = 'five_percent';
  @Input() storeId: number | null = null;
  @Input() hasPlan = false;

  readonly monitoringSignalLabel = monitoringSignalLabel;
  readonly monitoringSignalClass = monitoringSignalClass;

  get row() {
    return findStoreMonitoringRow(this.insights, this.metricId, this.storeId);
  }

  get metricLabel(): string {
    return getMetricConfig(this.metricId).label;
  }
}
