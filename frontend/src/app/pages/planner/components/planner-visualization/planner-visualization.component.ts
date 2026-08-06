import { Component, EventEmitter, Input, Output } from '@angular/core';
import { MatCardModule } from '@angular/material/card';

import {
  getPlannedMetricResults,
  hasPlannedMetrics,
  metricConfigForPlan,
  MetricPlanResult,
  MultiMetricPlanResult,
  BaselineResponse,
} from '../../../../core/models/planning.models';
import { MetricChartComponent } from '../metric-chart/metric-chart.component';
import { MetricDetailComponent } from '../metric-detail/metric-detail.component';
import { MetricOverviewComponent } from '../metric-overview/metric-overview.component';
import { ProjectionHeatmapComponent } from '../projection-heatmap/projection-heatmap.component';
import { ChainViewMode } from '../../../../core/services/planner-session.service';

/** Chain-page results: overview, heatmap, per-metric detail/charts. */
@Component({
  selector: 'app-planner-visualization',
  standalone: true,
  imports: [
    MatCardModule,
    MetricOverviewComponent,
    MetricDetailComponent,
    MetricChartComponent,
    ProjectionHeatmapComponent,
  ],
  templateUrl: './planner-visualization.component.html',
  styleUrl: './planner-visualization.component.scss',
})
export class PlannerVisualizationComponent {
  @Input() multiMetricResult: MultiMetricPlanResult | null = null;
  @Input() chainView: ChainViewMode = 'chain-overall-view';
  @Input() referenceMonth: number | null | undefined = null;
  @Input() referenceYear: number | null | undefined = null;
  @Input() selectedMetricPlan: MetricPlanResult | null = null;
  @Input() baseline: BaselineResponse | null = null;
  @Input() selectedStoreIds: number[] = [];

  @Output() storeSelectionChange = new EventEmitter<number>();

  readonly metricConfigForPlan = metricConfigForPlan;

  get plannedMetricResults(): MetricPlanResult[] {
    return getPlannedMetricResults(this.multiMetricResult);
  }

  get hasPlannedMetrics(): boolean {
    return hasPlannedMetrics(this.multiMetricResult);
  }

  get referencePeriodLabel(): string {
    if (this.referenceMonth == null || this.referenceYear == null) {
      return '';
    }
    return `${this.referenceMonth}/${this.referenceYear}`;
  }

  get isSetEstimates(): boolean {
    return this.chainView === 'set-estimates';
  }

  onStoreSelectionChange(storeId: number): void {
    this.storeSelectionChange.emit(storeId);
  }
}
