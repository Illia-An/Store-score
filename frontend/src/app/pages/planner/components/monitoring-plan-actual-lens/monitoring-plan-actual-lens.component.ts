import { Component, Input } from '@angular/core';

import { formatMetricValue, getMetricConfig } from '../../../../core/models/metric.config';
import {
  applyDraftLastMonthToGapModel,
  buildMonitoringGapStoreOptions,
  buildMonitoringPlanActualGapModel,
  MetricMonitoringInsights,
  monitoringDeviationFill,
  MonitoringGapStoreOption,
  MonitoringInsightsResponse,
  MonitoringPlanActualGapModel,
  MonitoringPlanActualGapPoint,
} from '../../../../core/models/monitoring.models';
import { MetricPlanResult } from '../../../../core/models/planning.models';

interface ChartLayout {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

interface PlottedPoint {
  x: number;
  y: number;
  point: MonitoringPlanActualGapPoint;
}

@Component({
  selector: 'app-monitoring-plan-actual-lens',
  standalone: true,
  templateUrl: './monitoring-plan-actual-lens.component.html',
  styleUrl: './monitoring-plan-actual-lens.component.scss',
})
export class MonitoringPlanActualLensComponent {
  @Input() metricId = 'five_percent';
  @Input() insights: MonitoringInsightsResponse | null = null;
  @Input() metricInsights: MetricMonitoringInsights | null = null;
  @Input() planResult: MetricPlanResult | null = null;
  /** metricId → "year-month" → storeId → score */
  @Input() storeActualByMetricPeriod: Record<string, Record<string, Record<number, number>>> | null =
    null;
  /** When set, shows this store instead of the ranking picker default. */
  @Input() storeId: number | null = null;
  @Input() hidePicker = false;
  @Input() draftLast: number | null = null;

  readonly formatMetricValue = formatMetricValue;
  readonly monitoringDeviationFill = monitoringDeviationFill;
  readonly layout: ChartLayout = {
    width: 640,
    height: 220,
    padding: { top: 20, right: 20, bottom: 40, left: 48 },
  };

  selectedStoreId: number | null = null;

  get metric() {
    return getMetricConfig(this.metricId);
  }

  get storeOptions(): MonitoringGapStoreOption[] {
    if (!this.metricInsights) {
      return [];
    }
    return buildMonitoringGapStoreOptions(this.metricInsights);
  }

  get activeStoreId(): number | null {
    if (this.storeId != null) {
      return this.storeId;
    }
    const options = this.storeOptions;
    if (
      this.selectedStoreId != null &&
      options.some((option) => option.storeId === this.selectedStoreId)
    ) {
      return this.selectedStoreId;
    }
    return options[0]?.storeId ?? null;
  }

  get model(): MonitoringPlanActualGapModel | null {
    if (this.activeStoreId == null) {
      return null;
    }
    const base = buildMonitoringPlanActualGapModel(
      this.planResult,
      this.activeStoreId,
      this.insights,
      this.metricId,
      this.actualByPeriod,
    );
    if (!base) {
      return null;
    }
    const direction = this.planResult?.direction ?? 'higher_is_better';
    return applyDraftLastMonthToGapModel(base, this.draftLast, direction);
  }

  onStoreChange(event: Event): void {
    const target = event.target as HTMLSelectElement;
    const parsed = Number(target.value);
    this.selectedStoreId = Number.isFinite(parsed) ? parsed : null;
  }

  get svgViewBox(): string {
    return `0 0 ${this.layout.width} ${this.layout.height}`;
  }

  get plottedPlan(): PlottedPoint[] {
    return this.plotSeries((point) => point.planned);
  }

  get plottedActual(): PlottedPoint[] {
    return this.plotSeries((point) => point.actual);
  }

  get planPath(): string {
    return this.linePath(this.plottedPlan);
  }

  get actualPath(): string {
    return this.linePath(this.plottedActual);
  }

  get asOfX(): number | null {
    const model = this.model;
    if (model?.asOfIndex == null || !model.points.length) {
      return null;
    }
    return this.xForIndex(model.asOfIndex, model.points.length);
  }

  get gapLine(): { x: number; y1: number; y2: number } | null {
    const model = this.model;
    if (model?.asOfIndex == null || model.plannedAtAsOf == null || model.actualAtAsOf == null) {
      return null;
    }
    return {
      x: this.xForIndex(model.asOfIndex, model.points.length),
      y1: this.yForScore(model.plannedAtAsOf),
      y2: this.yForScore(model.actualAtAsOf),
    };
  }

  get yTicks(): Array<{ y: number; label: string }> {
    const { min, max } = this.scoreRange;
    const mid = (min + max) / 2;
    return [max, mid, min].map((value) => ({
      y: this.yForScore(value),
      label: formatMetricValue(value, this.metric),
    }));
  }

  get xTicks(): Array<{ x: number; label: string }> {
    const model = this.model;
    if (!model?.points.length) {
      return [];
    }
    return model.points.map((point, index) => ({
      x: this.xForIndex(index, model.points.length),
      label: point.label,
    }));
  }

  private get actualByPeriod(): Record<string, number> {
    if (this.activeStoreId == null) {
      return {};
    }
    const byPeriod = this.storeActualByMetricPeriod?.[this.metricId];
    if (!byPeriod) {
      return {};
    }
    const series: Record<string, number> = {};
    for (const [key, byStore] of Object.entries(byPeriod)) {
      const score = byStore[this.activeStoreId];
      if (score != null && Number.isFinite(score)) {
        series[key] = score;
      }
    }
    return series;
  }

  private plotSeries(
    scoreOf: (point: MonitoringPlanActualGapPoint) => number | null,
  ): PlottedPoint[] {
    const model = this.model;
    if (!model?.points.length) {
      return [];
    }
    const plotted: PlottedPoint[] = [];
    for (const [index, point] of model.points.entries()) {
      const score = scoreOf(point);
      if (score == null) {
        continue;
      }
      plotted.push({
        x: this.xForIndex(index, model.points.length),
        y: this.yForScore(score),
        point,
      });
    }
    return plotted;
  }

  private linePath(points: PlottedPoint[]): string {
    if (points.length < 2) {
      return '';
    }
    return points
      .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
      .join(' ');
  }

  private xForIndex(index: number, count: number): number {
    const { width, padding } = this.layout;
    const plotW = width - padding.left - padding.right;
    if (count <= 1) {
      return padding.left + plotW / 2;
    }
    return padding.left + (index / (count - 1)) * plotW;
  }

  private yForScore(score: number): number {
    const { height, padding } = this.layout;
    const plotH = height - padding.top - padding.bottom;
    const { min, max } = this.scoreRange;
    return padding.top + plotH * (1 - this.normalize(score, min, max));
  }

  private get scoreRange(): { min: number; max: number } {
    const model = this.model;
    const values: number[] = [];
    for (const point of model?.points ?? []) {
      if (point.planned != null) {
        values.push(point.planned);
      }
      if (point.actual != null) {
        values.push(point.actual);
      }
    }
    if (!values.length) {
      return { min: 0, max: 1 };
    }
    const min = Math.min(...values);
    const max = Math.max(...values);
    const pad = max === min ? Math.abs(max) * 0.1 || 1 : (max - min) * 0.12;
    return { min: min - pad, max: max + pad };
  }

  private normalize(value: number, min: number, max: number): number {
    if (max === min) {
      return 0.5;
    }
    return (value - min) / (max - min);
  }
}
