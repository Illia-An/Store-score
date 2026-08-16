import { Component, Input } from '@angular/core';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { formatMetricValue, getMetricConfig, METRIC_CONFIG } from '../../../../core/models/metric.config';
import {
  hasMonitoringEvaluation,
  MetricMonitoringInsights,
  monitoringSignalClass,
  monitoringSignalLabel,
  MonitoringInsightsResponse,
} from '../../../../core/models/monitoring.models';

import { MonitoringNetworkChartComponent } from '../monitoring-network-chart/monitoring-network-chart.component';

@Component({
  selector: 'app-monitoring-summary',
  standalone: true,
  imports: [
    MatCardModule,
    MatChipsModule,
    MatExpansionModule,
    MatProgressSpinnerModule,
    MonitoringNetworkChartComponent,
  ],
  templateUrl: './monitoring-summary.component.html',
  styleUrl: './monitoring-summary.component.scss',
})
export class MonitoringSummaryComponent {
  @Input() insights: MonitoringInsightsResponse | null = null;
  @Input() loading = false;
  @Input() hasPlan = false;

  readonly metricConfigs = METRIC_CONFIG;
  readonly formatMetricValue = formatMetricValue;
  readonly getMetricConfig = getMetricConfig;
  readonly monitoringSignalLabel = monitoringSignalLabel;
  readonly monitoringSignalClass = monitoringSignalClass;
  readonly hasMonitoringEvaluation = hasMonitoringEvaluation;

  metricBlocks(): Array<{ metricId: string; data: MetricMonitoringInsights }> {
    if (!this.insights) {
      return [];
    }
    return Object.entries(this.insights.metrics).map(([metricId, data]) => ({ metricId, data }));
  }
}
