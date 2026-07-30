import { Component, EventEmitter, Input, Output } from '@angular/core';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';

import {
  getPlannedMetricResults,
  hasPlannedMetrics,
  metricConfigForPlan,
  MetricPlanResult,
  MultiMetricPlanResult,
} from '../../../../core/models/planning.models';
import { MetricChartComponent } from '../metric-chart/metric-chart.component';
import { MetricDetailComponent } from '../metric-detail/metric-detail.component';
import { MetricOverviewComponent } from '../metric-overview/metric-overview.component';
import { StoreMetricTableComponent } from '../store-metric-table/store-metric-table.component';

export type VisualizationMode = 'metric' | 'store';

@Component({
  selector: 'app-planner-visualization',
  standalone: true,
  imports: [
    MatCardModule,
    MatButtonToggleModule,
    MetricOverviewComponent,
    StoreMetricTableComponent,
    MetricDetailComponent,
    MetricChartComponent,
  ],
  templateUrl: './planner-visualization.component.html',
  styleUrl: './planner-visualization.component.scss',
})
export class PlannerVisualizationComponent {
  @Input() multiMetricResult: MultiMetricPlanResult | null = null;
  @Input() visualizationMode: VisualizationMode = 'metric';
  @Input() referenceMonth: number | null | undefined = null;
  @Input() referenceYear: number | null | undefined = null;

  @Output() visualizationModeChange = new EventEmitter<VisualizationMode>();

  readonly metricConfigForPlan = metricConfigForPlan;

  get plannedMetricResults(): MetricPlanResult[] {
    return getPlannedMetricResults(this.multiMetricResult);
  }

  get hasPlannedMetrics(): boolean {
    return hasPlannedMetrics(this.multiMetricResult);
  }

  get showModeSelector(): boolean {
    return this.hasPlannedMetrics;
  }

  get referencePeriodLabel(): string {
    if (this.referenceMonth == null || this.referenceYear == null) {
      return '';
    }
    return `${this.referenceMonth}/${this.referenceYear}`;
  }

  onModeChange(mode: VisualizationMode | null): void {
    if (mode === 'metric' || mode === 'store') {
      this.visualizationModeChange.emit(mode);
    }
  }
}
