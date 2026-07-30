import { Component, EventEmitter, Input, Output } from '@angular/core';
import { MatChipsModule } from '@angular/material/chips';

import { formatMetricValue, heatmapLegend, MetricConfig } from '../../../../core/models/metric.config';
import {
  computeHeatmapValueRange,
  getMetricColor,
} from '../../../../core/models/metric-visualization.utils';
import {
  BaselineResponse,
  chainScoreForPeriod,
  filterStoreProjections,
  MetricPlanResult,
  periodLabel,
  planProjectionPeriods,
  scoreForProjectionPeriod,
  StoreProjection,
  MonthScore,
} from '../../../../core/models/planning.models';

@Component({
  selector: 'app-projection-heatmap',
  standalone: true,
  imports: [MatChipsModule],
  templateUrl: './projection-heatmap.component.html',
  styleUrl: './projection-heatmap.component.scss',
})
export class ProjectionHeatmapComponent {
  @Input() planResult: MetricPlanResult | null = null;
  @Input() metricConfig: MetricConfig | null = null;
  @Input() baseline: BaselineResponse | null = null;
  @Input() selectedStoreIds: number[] = [];

  @Output() storeSelectionChange = new EventEmitter<number>();

  readonly formatMetricValue = formatMetricValue;
  readonly periodLabel = periodLabel;
  readonly heatmapLegend = heatmapLegend;

  get periods(): MonthScore[] {
    return planProjectionPeriods(this.planResult);
  }

  get projections(): StoreProjection[] {
    return filterStoreProjections(this.planResult, this.selectedStoreIds);
  }

  scoreForStore(projection: StoreProjection, period: MonthScore): number | null {
    return scoreForProjectionPeriod(projection, period);
  }

  chainScoreForPeriod(period: MonthScore): number | null {
    return chainScoreForPeriod(this.planResult, period);
  }

  cellColor(score: number | null): string {
    const metric = this.metricConfig;
    if (!metric) {
      return '#f5f5f5';
    }
    const { min, max } = computeHeatmapValueRange(
      this.planResult,
      this.projections,
      this.periods,
      metric,
    );
    return getMetricColor(score, metric, min, max);
  }

  toggleStore(storeId: number): void {
    this.storeSelectionChange.emit(storeId);
  }

  isStoreSelected(storeId: number): boolean {
    return this.selectedStoreIds.includes(storeId);
  }
}
