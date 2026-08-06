import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import {
  BaselineResponse,
  getPlannedMetricResults,
  hasPlannedMetrics,
  metricConfigForPlan,
  MetricPlanResult,
  MultiMetricPlanResult,
} from '../../../../core/models/planning.models';
import { MetricChartComponent } from '../metric-chart/metric-chart.component';
import { MetricDetailComponent } from '../metric-detail/metric-detail.component';
import { MetricOverviewComponent } from '../metric-overview/metric-overview.component';
import { StoreDetailComponent } from '../store-detail/store-detail.component';

/** Top-level result lens: chain-wide plan vs one selected store. */
export type VisualizationMode = 'chain' | 'store';

@Component({
  selector: 'app-planner-visualization',
  standalone: true,
  imports: [
    FormsModule,
    MatCardModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatSelectModule,
    MetricOverviewComponent,
    MetricDetailComponent,
    MetricChartComponent,
    StoreDetailComponent,
  ],
  templateUrl: './planner-visualization.component.html',
  styleUrl: './planner-visualization.component.scss',
})
export class PlannerVisualizationComponent {
  @Input() multiMetricResult: MultiMetricPlanResult | null = null;
  @Input() visualizationMode: VisualizationMode = 'chain';
  @Input() referenceMonth: number | null | undefined = null;
  @Input() referenceYear: number | null | undefined = null;
  /** Store IDs available for the Store tab dropdown. */
  @Input() storeIds: number[] = [];
  /** Currently inspected store (Store tab). */
  @Input() selectedStoreId: number | null = null;
  /** Selected metric plan for Store tab detail. */
  @Input() selectedMetricPlan: MetricPlanResult | null = null;
  /** Baseline for store weight / current on Store tab. */
  @Input() baseline: BaselineResponse | null = null;
  /** Planner monthly cap for Store-tab Monthly change vs Cap chart. */
  @Input() maxMonthlyImprove: number | null = null;

  @Output() visualizationModeChange = new EventEmitter<VisualizationMode>();
  @Output() selectedStoreIdChange = new EventEmitter<number | null>();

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
    if (mode === 'chain' || mode === 'store') {
      this.visualizationModeChange.emit(mode);
    }
  }

  onStoreIdChange(storeId: number | null): void {
    this.selectedStoreIdChange.emit(storeId);
  }
}
