import { Component, Input, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { Router } from '@angular/router';

import { formatMetricValue, getMetricConfig, MetricConfig } from '../../../../core/models/metric.config';
import {
  BandStats,
  buildMonitoringDeviationBars,
  buildMonitoringDeviationHistogram,
  buildMonitoringMeritBars,
  buildMonitoringScatterPoints,
  buildMonitoringSignalMix,
  hasMonitoringEvaluation,
  MetricMonitoringInsights,
  monitoringSignalClass,
  monitoringSignalFill,
  monitoringSignalLabel,
  monitoringStoresHaveMerit,
  MonitoringDeviationBar,
  MonitoringDeviationHistogram,
  MonitoringInsightsResponse,
  MonitoringMeritBar,
  MonitoringScatterPoint,
  MonitoringSignalMixSegment,
  MonitoringStoreSortKey,
  sortMonitoringStoreRows,
  StoreMonitoringRow,
} from '../../../../core/models/monitoring.models';
import { MetricPlanResult, MultiMetricPlanResult } from '../../../../core/models/planning.models';

import { MonitoringPlanActualLensComponent } from '../monitoring-plan-actual-lens/monitoring-plan-actual-lens.component';

interface ChartLayout {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

interface PlottedHistogramBar {
  x: number;
  y: number;
  width: number;
  height: number;
  count: number;
  start: number;
  end: number;
}

interface PlottedScatter {
  x: number;
  y: number;
  point: MonitoringScatterPoint;
}

interface PlottedDeviationBar {
  y: number;
  width: number;
  bar: MonitoringDeviationBar;
}

interface PlottedMeritBar {
  y: number;
  width: number;
  bar: MonitoringMeritBar;
}

interface ChainMarker {
  x: number;
  label: string;
  kind: 'planned' | 'actual' | 'target';
  value: number;
}

const TABLE_LIMIT = 20;

@Component({
  selector: 'app-monitoring-lens-preview',
  standalone: true,
  imports: [MatButtonModule, MatCardModule, MonitoringPlanActualLensComponent],
  templateUrl: './monitoring-lens-preview.component.html',
  styleUrl: './monitoring-lens-preview.component.scss',
})
export class MonitoringLensPreviewComponent {
  private readonly router = inject(Router);

  @Input() insights: MonitoringInsightsResponse | null = null;
  @Input() loading = false;
  @Input() hasPlan = false;
  @Input() multiMetricResult: MultiMetricPlanResult | null = null;
  @Input() storeActualByMetricPeriod: Record<string, Record<string, Record<number, number>>> | null =
    null;

  readonly formatMetricValue = formatMetricValue;
  readonly getMetricConfig = getMetricConfig;
  readonly monitoringSignalLabel = monitoringSignalLabel;
  readonly monitoringSignalClass = monitoringSignalClass;
  readonly monitoringSignalFill = monitoringSignalFill;
  readonly hasMonitoringEvaluation = hasMonitoringEvaluation;
  readonly tableLimit = TABLE_LIMIT;

  sortKey: MonitoringStoreSortKey = 'deviation';
  sortDir: 'asc' | 'desc' = 'asc';
  showAllRows = false;

  readonly mixLayout: ChartLayout = {
    width: 640,
    height: 36,
    padding: { top: 8, right: 0, bottom: 8, left: 0 },
  };

  readonly histogramLayout: ChartLayout = {
    width: 640,
    height: 180,
    padding: { top: 16, right: 16, bottom: 36, left: 36 },
  };

  readonly chainLayout: ChartLayout = {
    width: 640,
    height: 88,
    padding: { top: 28, right: 24, bottom: 28, left: 24 },
  };

  readonly scatterLayout: ChartLayout = {
    width: 640,
    height: 260,
    padding: { top: 20, right: 16, bottom: 40, left: 48 },
  };

  readonly barLayout: ChartLayout = {
    width: 280,
    height: 240,
    padding: { top: 12, right: 12, bottom: 12, left: 40 },
  };

  metricBlocks(): Array<{ metricId: string; data: MetricMonitoringInsights }> {
    if (!this.insights) {
      return [];
    }
    return Object.entries(this.insights.metrics).map(([metricId, data]) => ({ metricId, data }));
  }

  planFor(metricId: string): MetricPlanResult | null {
    return this.multiMetricResult?.metrics[metricId] ?? null;
  }

  signalMix(data: MetricMonitoringInsights): MonitoringSignalMixSegment[] {
    return buildMonitoringSignalMix(data.stores);
  }

  mixTotal(data: MetricMonitoringInsights): number {
    return data.stores.length;
  }

  mixSegments(
    data: MetricMonitoringInsights,
  ): Array<MonitoringSignalMixSegment & { x: number; width: number }> {
    const mix = this.signalMix(data);
    const total = Math.max(this.mixTotal(data), 1);
    const width = this.mixLayout.width;
    let x = 0;
    return mix
      .filter((segment) => segment.count > 0)
      .map((segment) => {
        const segmentWidth = (segment.count / total) * width;
        const plotted = { ...segment, x, width: segmentWidth };
        x += segmentWidth;
        return plotted;
      });
  }

  histogram(data: MetricMonitoringInsights): MonitoringDeviationHistogram {
    return buildMonitoringDeviationHistogram(data.stores, data.band);
  }

  plottedHistogram(data: MetricMonitoringInsights): PlottedHistogramBar[] {
    const histogram = this.histogram(data);
    if (!histogram.bins.length) {
      return [];
    }
    const { width, height, padding } = this.histogramLayout;
    const plotW = width - padding.left - padding.right;
    const plotH = height - padding.top - padding.bottom;
    const maxCount = Math.max(...histogram.bins.map((bin) => bin.count), 1);
    const span = histogram.max - histogram.min || 1;
    return histogram.bins.map((bin) => {
      const barWidth = Math.max(1, ((bin.end - bin.start) / span) * plotW - 1);
      const barHeight = (bin.count / maxCount) * plotH;
      return {
        x: padding.left + ((bin.start - histogram.min) / span) * plotW,
        y: padding.top + plotH - barHeight,
        width: barWidth,
        height: barHeight,
        count: bin.count,
        start: bin.start,
        end: bin.end,
      };
    });
  }

  histogramGuideLines(
    data: MetricMonitoringInsights,
    metric: MetricConfig,
  ): Array<{ x: number; label: string; kind: string }> {
    const histogram = this.histogram(data);
    if (!histogram.bins.length) {
      return [];
    }
    const lines: Array<{ value: number; label: string; kind: string }> = [
      { value: 0, label: 'plan (0)', kind: 'zero' },
    ];
    if (data.band) {
      lines.push(
        { value: data.band.low, label: `band low ${formatMetricValue(data.band.low, metric)}`, kind: 'low' },
        { value: data.band.mean, label: `mean ${formatMetricValue(data.band.mean, metric)}`, kind: 'mean' },
        { value: data.band.high, label: `band high ${formatMetricValue(data.band.high, metric)}`, kind: 'high' },
      );
    }
    return lines.map((line) => ({
      x: this.histogramXForValue(histogram, line.value),
      label: line.label,
      kind: line.kind,
    }));
  }

  histogramXTicks(data: MetricMonitoringInsights, metric: MetricConfig): Array<{ x: number; label: string }> {
    const histogram = this.histogram(data);
    if (!histogram.bins.length) {
      return [];
    }
    const values = [histogram.min, 0, histogram.max];
    return values.map((value) => ({
      x: this.histogramXForValue(histogram, value),
      label: formatMetricValue(value, metric),
    }));
  }

  chainMarkers(data: MetricMonitoringInsights, metric: MetricConfig): ChainMarker[] {
    const values: Array<{ value: number; label: string; kind: ChainMarker['kind'] }> = [];
    if (data.chain.planned_at_as_of != null) {
      values.push({
        value: data.chain.planned_at_as_of,
        label: `Plan ${formatMetricValue(data.chain.planned_at_as_of, metric)}`,
        kind: 'planned',
      });
    }
    if (data.chain.actual_at_as_of != null) {
      values.push({
        value: data.chain.actual_at_as_of,
        label: `Actual ${formatMetricValue(data.chain.actual_at_as_of, metric)}`,
        kind: 'actual',
      });
    }
    values.push({
      value: data.target,
      label: `Target ${formatMetricValue(data.target, metric)}`,
      kind: 'target',
    });
    const nums = values.map((item) => item.value);
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const pad = max === min ? Math.abs(max) * 0.1 || 1 : (max - min) * 0.12;
    const rangeMin = min - pad;
    const rangeMax = max + pad;
    const { width, padding } = this.chainLayout;
    const plotW = width - padding.left - padding.right;
    return values.map((item) => ({
      ...item,
      x: padding.left + this.normalize(item.value, rangeMin, rangeMax) * plotW,
    }));
  }

  worstBars(data: MetricMonitoringInsights): MonitoringDeviationBar[] {
    return buildMonitoringDeviationBars(data.stores, data.rankings.worst_on_plan);
  }

  bestBars(data: MetricMonitoringInsights): MonitoringDeviationBar[] {
    return buildMonitoringDeviationBars(data.stores, data.rankings.best_on_plan);
  }

  detractorBars(data: MetricMonitoringInsights): MonitoringMeritBar[] {
    return buildMonitoringMeritBars(data.stores, data.rankings.top_detractors);
  }

  contributorBars(data: MetricMonitoringInsights): MonitoringMeritBar[] {
    return buildMonitoringMeritBars(data.stores, data.rankings.top_contributors);
  }

  hasMerit(data: MetricMonitoringInsights): boolean {
    return monitoringStoresHaveMerit(data.stores);
  }

  scatterPoints(data: MetricMonitoringInsights): MonitoringScatterPoint[] {
    return buildMonitoringScatterPoints(data.stores).filter((point) => point.merit != null);
  }

  plottedScatter(data: MetricMonitoringInsights): PlottedScatter[] {
    const points = this.scatterPoints(data);
    if (!points.length) {
      return [];
    }
    const xRange = this.scatterRange(
      points.map((point) => point.deviation),
      data.band,
    );
    const yRange = this.paddedRange(points.map((point) => point.merit as number));
    const { width, height, padding } = this.scatterLayout;
    const plotW = width - padding.left - padding.right;
    const plotH = height - padding.top - padding.bottom;
    return points.map((point) => ({
      point,
      x: padding.left + this.normalize(point.deviation, xRange.min, xRange.max) * plotW,
      y: padding.top + plotH * (1 - this.normalize(point.merit as number, yRange.min, yRange.max)),
    }));
  }

  scatterXTicks(data: MetricMonitoringInsights, metric: MetricConfig): Array<{ x: number; label: string }> {
    const points = this.scatterPoints(data);
    if (!points.length) {
      return [];
    }
    const range = this.scatterRange(
      points.map((point) => point.deviation),
      data.band,
    );
    return [range.min, 0, range.max].map((value) => ({
      x: this.scatterXForValue(value, range),
      label: formatMetricValue(value, metric),
    }));
  }

  scatterZeroX(data: MetricMonitoringInsights): number | null {
    const points = this.scatterPoints(data);
    if (!points.length) {
      return null;
    }
    const range = this.scatterRange(
      points.map((point) => point.deviation),
      data.band,
    );
    if (range.min > 0 || range.max < 0) {
      return null;
    }
    return this.scatterXForValue(0, range);
  }

  plottedDeviationBars(bars: MonitoringDeviationBar[]): PlottedDeviationBar[] {
    return this.plotNumericBars(
      bars.map((bar) => ({ item: bar, value: bar.deviation })),
    ).map((plotted) => ({ y: plotted.y, width: plotted.width, bar: plotted.item }));
  }

  plottedMeritBars(bars: MonitoringMeritBar[]): PlottedMeritBar[] {
    return this.plotNumericBars(
      bars.map((bar) => ({ item: bar, value: bar.merit })),
    ).map((plotted) => ({ y: plotted.y, width: plotted.width, bar: plotted.item }));
  }

  barHeight(count: number): number {
    const rows = Math.max(count, 1);
    const { height, padding } = this.barLayout;
    const plotH = height - padding.top - padding.bottom;
    return (plotH / rows) * 0.7;
  }

  visibleRows(data: MetricMonitoringInsights): StoreMonitoringRow[] {
    const sorted = sortMonitoringStoreRows(data.stores, this.sortKey, this.sortDir);
    if (this.showAllRows) {
      return sorted;
    }
    return sorted.slice(0, TABLE_LIMIT);
  }

  toggleSort(key: MonitoringStoreSortKey): void {
    if (this.sortKey === key) {
      this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
      return;
    }
    this.sortKey = key;
    this.sortDir = key === 'store_id' ? 'asc' : 'asc';
  }

  sortMark(key: MonitoringStoreSortKey): string {
    if (this.sortKey !== key) {
      return '';
    }
    return this.sortDir === 'asc' ? ' ↑' : ' ↓';
  }

  navigateToStore(storeId: number): void {
    void this.router.navigate(['/store'], { queryParams: { storeId } });
  }

  scatterTooltip(point: MonitoringScatterPoint, metric: MetricConfig): string {
    const merit = point.merit == null ? 'n/a' : point.merit.toFixed(4);
    return (
      `Store ${point.storeId}\n` +
      `Deviation: ${formatMetricValue(point.deviation, metric)}\n` +
      `Merit: ${merit}\n` +
      monitoringSignalLabel(point.signal)
    );
  }

  histogramTooltip(bar: PlottedHistogramBar, metric: MetricConfig): string {
    return `${bar.count} stores · ${formatMetricValue(bar.start, metric)} to ${formatMetricValue(bar.end, metric)}`;
  }

  needsTrendHint(data: MetricMonitoringInsights): boolean {
    return data.summary.stores_insufficient_history > 0;
  }

  private histogramXForValue(histogram: MonitoringDeviationHistogram, value: number): number {
    const { width, padding } = this.histogramLayout;
    const plotW = width - padding.left - padding.right;
    return padding.left + this.normalize(value, histogram.min, histogram.max) * plotW;
  }

  private scatterXForValue(value: number, range: { min: number; max: number }): number {
    const { width, padding } = this.scatterLayout;
    const plotW = width - padding.left - padding.right;
    return padding.left + this.normalize(value, range.min, range.max) * plotW;
  }

  private scatterRange(values: number[], band: BandStats | null): { min: number; max: number } {
    const all = [...values, 0];
    if (band) {
      all.push(band.low, band.high);
    }
    return this.paddedRange(all);
  }

  private plotNumericBars<T>(
    rows: Array<{ item: T; value: number }>,
  ): Array<{ item: T; y: number; width: number }> {
    if (!rows.length) {
      return [];
    }
    const { height, padding } = this.barLayout;
    const plotH = height - padding.top - padding.bottom;
    const plotW = this.barLayout.width - padding.left - padding.right;
    const rowH = plotH / rows.length;
    const maxAbs = Math.max(...rows.map((row) => Math.abs(row.value)), 0.01);
    return rows.map((row, index) => ({
      item: row.item,
      y: padding.top + index * rowH + rowH * 0.15,
      width: (Math.abs(row.value) / maxAbs) * plotW,
    }));
  }

  private normalize(value: number, min: number, max: number): number {
    if (max === min) {
      return 0.5;
    }
    return (value - min) / (max - min);
  }

  private paddedRange(values: number[]): { min: number; max: number } {
    const min = Math.min(...values);
    const max = Math.max(...values);
    const pad = max === min ? Math.abs(max) * 0.1 || 1 : (max - min) * 0.08;
    return { min: min - pad, max: max + pad };
  }
}
