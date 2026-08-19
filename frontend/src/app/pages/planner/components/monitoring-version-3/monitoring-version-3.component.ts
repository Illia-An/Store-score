import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';

import { formatMetricValue, getMetricConfig, metricInputStep, MetricConfig } from '../../../../core/models/metric.config';
import {
  applyDraftLastMonthToTable,
  buildDeviationViolin,
  buildMonitoringMeritScatterPoints,
  buildMonitoringSignalMix,
  buildStorePlanActualDifferenceTable,
  clampMonitoringTrendWindow,
  clipPlanScore,
  DEFAULT_MONITORING_TREND_WINDOW,
  dottedViolinDots,
  hasMonitoringEvaluation,
  lastEstimateIndex,
  MONITORING_TREND_WINDOW_MAX,
  MONITORING_TREND_WINDOW_MIN,
  MetricMonitoringInsights,
  MonitoringDeviationViolin,
  monitoringSignalClass,
  monitoringSignalFill,
  monitoringSignalLabel,
  MonitoringInsightsResponse,
  MonitoringScatterPoint,
  MonitoringSignal,
  MonitoringSignalMixSegment,
  MonitoringStorePlanActualTable,
  MonitoringStoreSortKey,
  previewWhatIfEvenSplit,
  sortMonitoringStoreRows,
  stackDotHill,
  storeScoresAtPeriod,
  StoreMonitoringRow,
  storesWithSignal,
  WhatIfEvenSplitPreview,
} from '../../../../core/models/monitoring.models';
import { MetricPlanResult, MultiMetricPlanResult } from '../../../../core/models/planning.models';
import { MonitoringPlanActualLensComponent } from '../monitoring-plan-actual-lens/monitoring-plan-actual-lens.component';

interface ChartLayout {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

interface PlottedStore {
  x: number;
  y: number;
  point: MonitoringScatterPoint;
}

interface AxisGuide {
  x: number;
  label: string;
  kind: string;
}

interface LegendItem {
  key: string;
  label: string;
  fill: string;
  mark: 'dot' | 'violin' | 'dash';
}

const STORE_RADIUS = 4.2;
const VIOLIN_GAP = 4.2;
const TABLE_LIMIT = 20;
const SIGNAL_LEGEND_ORDER: MonitoringSignal[] = [
  'ahead_of_plan',
  'on_plan',
  'behind_plan',
  'outside_band',
  'insufficient_history',
];

@Component({
  selector: 'app-monitoring-version-3',
  standalone: true,
  imports: [MatButtonModule, MatCardModule, MatProgressSpinnerModule, MonitoringPlanActualLensComponent],
  templateUrl: './monitoring-version-3.component.html',
  styleUrl: './monitoring-version-3.component.scss',
})
export class MonitoringVersion3Component {
  private readonly router = inject(Router);

  @Input() insights: MonitoringInsightsResponse | null = null;
  @Input() loading = false;
  @Input() hasPlan = false;
  @Input() multiMetricResult: MultiMetricPlanResult | null = null;
  @Input() storeActualByMetricPeriod: Record<string, Record<string, Record<number, number>>> | null =
    null;
  @Input() trendWindow = DEFAULT_MONITORING_TREND_WINDOW;
  @Output() trendWindowChange = new EventEmitter<number>();

  readonly formatMetricValue = formatMetricValue;
  readonly getMetricConfig = getMetricConfig;
  readonly metricInputStep = metricInputStep;
  readonly trendWindowMin = MONITORING_TREND_WINDOW_MIN;
  readonly trendWindowMax = MONITORING_TREND_WINDOW_MAX;
  readonly monitoringSignalFill = monitoringSignalFill;
  readonly monitoringSignalLabel = monitoringSignalLabel;
  readonly monitoringSignalClass = monitoringSignalClass;
  readonly hasMonitoringEvaluation = hasMonitoringEvaluation;
  readonly storeRadius = STORE_RADIUS;
  readonly violinDotRadius = 1.55;
  readonly tableLimit = TABLE_LIMIT;

  selectedSignalByMetric: Record<string, MonitoringSignal | null> = {};
  selectedStoreByMetric: Record<string, number | null> = {};
  /** Sandbox last-month estimates keyed metricId → storeId. Never written back to the plan. */
  draftLastByMetric: Record<string, Record<number, number>> = {};
  sortKey: MonitoringStoreSortKey = 'deviation';
  sortDir: 'asc' | 'desc' = 'asc';
  showAllRows = false;

  readonly layout: ChartLayout = {
    width: 640,
    height: 260,
    padding: { top: 14, right: 20, bottom: 40, left: 20 },
  };

  readonly mixLayout: ChartLayout = {
    width: 640,
    height: 36,
    padding: { top: 8, right: 0, bottom: 8, left: 0 },
  };

  metricBlocks(): Array<{ metricId: string; data: MetricMonitoringInsights }> {
    if (!this.insights) {
      return [];
    }
    return Object.entries(this.insights.metrics).map(([metricId, data]) => ({ metricId, data }));
  }

  scatterPoints(data: MetricMonitoringInsights): MonitoringScatterPoint[] {
    return buildMonitoringMeritScatterPoints(data.stores);
  }

  legendItems(data: MetricMonitoringInsights): LegendItem[] {
    const present = new Set(this.scatterPoints(data).map((point) => point.signal));
    const items: LegendItem[] = SIGNAL_LEGEND_ORDER.filter((signal) => present.has(signal)).map(
      (signal) => ({
        key: signal,
        label: monitoringSignalLabel(signal),
        fill: monitoringSignalFill(signal),
        mark: 'dot' as const,
      }),
    );
    items.push({
      key: 'violin',
      label: 'Violin density',
      fill: '#1565c0',
      mark: 'violin',
    });
    items.push(
      { key: 'plan', label: 'Plan (0)', fill: 'rgba(0, 0, 0, 0.4)', mark: 'dash' },
      { key: 'band', label: 'Band', fill: '#e65100', mark: 'dash' },
    );
    if (data.band) {
      items.push({ key: 'mean', label: 'Band mean', fill: '#6a1b9a', mark: 'dash' });
    }
    return items;
  }

  signalMix(data: MetricMonitoringInsights): MonitoringSignalMixSegment[] {
    return buildMonitoringSignalMix(data.stores);
  }

  mixSegments(
    data: MetricMonitoringInsights,
  ): Array<MonitoringSignalMixSegment & { x: number; width: number }> {
    const mix = this.signalMix(data);
    const total = Math.max(data.stores.length, 1);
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

  selectedSignal(metricId: string): MonitoringSignal | null {
    return this.selectedSignalByMetric[metricId] ?? null;
  }

  selectedStoreId(metricId: string): number | null {
    return this.selectedStoreByMetric[metricId] ?? null;
  }

  selectSignal(metricId: string, signal: MonitoringSignal, count: number): void {
    if (count < 1) {
      return;
    }
    this.selectedSignalByMetric[metricId] = signal;
    this.selectedStoreByMetric[metricId] = null;
    this.showAllRows = false;
  }

  selectStore(metricId: string, storeId: number): void {
    this.selectedStoreByMetric[metricId] =
      this.selectedStoreByMetric[metricId] === storeId ? null : storeId;
  }

  onTrendWindowInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const clamped = clampMonitoringTrendWindow(Number(input.value));
    input.value = String(clamped);
    this.trendWindowChange.emit(clamped);
  }

  signalStores(data: MetricMonitoringInsights, metricId: string): StoreMonitoringRow[] {
    const signal = this.selectedSignal(metricId);
    if (!signal) {
      return [];
    }
    return storesWithSignal(data.stores, signal);
  }

  visibleDetailRows(data: MetricMonitoringInsights, metricId: string): StoreMonitoringRow[] {
    const sorted = sortMonitoringStoreRows(this.signalStores(data, metricId), this.sortKey, this.sortDir);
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
    this.sortDir = 'asc';
  }

  sortMark(key: MonitoringStoreSortKey): string {
    if (this.sortKey !== key) {
      return '';
    }
    return this.sortDir === 'asc' ? ' ↑' : ' ↓';
  }

  planFor(metricId: string): MetricPlanResult | null {
    return this.multiMetricResult?.metrics[metricId] ?? null;
  }

  storePlanActualTable(metricId: string): MonitoringStorePlanActualTable | null {
    const base = this.basePlanActualTable(metricId);
    if (!base) {
      return null;
    }
    const storeId = this.selectedStoreId(metricId);
    const draft = storeId == null ? null : (this.draftLastByMetric[metricId]?.[storeId] ?? null);
    const direction = this.planFor(metricId)?.direction ?? 'higher_is_better';
    return applyDraftLastMonthToTable(base, draft, direction);
  }

  lastEstimateColumnIndex(table: MonitoringStorePlanActualTable): number {
    return lastEstimateIndex(table);
  }

  onLastMonthDraft(metricId: string, event: Event): void {
    const storeId = this.selectedStoreId(metricId);
    const base = this.basePlanActualTable(metricId);
    if (storeId == null || !base) {
      return;
    }
    const lastIndex = lastEstimateIndex(base);
    const original = lastIndex >= 0 ? base.estimate[lastIndex] : null;
    if (lastIndex < 0 || original == null) {
      return;
    }
    const parsed = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(parsed)) {
      this.clearDraft(metricId, storeId);
      return;
    }
    const previous = lastIndex > 0 ? (base.estimate[lastIndex - 1] ?? null) : null;
    const clipped = clipPlanScore(parsed, previous, this.knobsFor(metricId));
    if (Math.abs(clipped - original) < 1e-9) {
      this.clearDraft(metricId, storeId);
      return;
    }
    this.draftLastByMetric = {
      ...this.draftLastByMetric,
      [metricId]: {
        ...(this.draftLastByMetric[metricId] ?? {}),
        [storeId]: clipped,
      },
    };
  }

  resetDraft(metricId: string): void {
    if (!this.draftLastByMetric[metricId]) {
      return;
    }
    const next = { ...this.draftLastByMetric };
    delete next[metricId];
    this.draftLastByMetric = next;
  }

  hasDraft(metricId: string): boolean {
    return Object.keys(this.draftLastByMetric[metricId] ?? {}).length > 0;
  }

  whatIfPreview(metricId: string, data: MetricMonitoringInsights): WhatIfEvenSplitPreview | null {
    const storeId = this.selectedStoreId(metricId);
    const plan = this.planFor(metricId);
    const base = this.basePlanActualTable(metricId);
    const draft = storeId == null ? undefined : this.draftLastByMetric[metricId]?.[storeId];
    if (storeId == null || plan == null || base == null || draft == null) {
      return null;
    }
    const lastIndex = lastEstimateIndex(base);
    const lastColumn = lastIndex >= 0 ? base.columns[lastIndex] : null;
    if (!lastColumn) {
      return null;
    }
    const previousColumn = lastIndex > 0 ? base.columns[lastIndex - 1] : null;
    const row = data.stores.find((item) => item.store_id === storeId);
    return previewWhatIfEvenSplit({
      selectedStoreId: storeId,
      selectedSignal: row?.signal ?? this.selectedSignal(metricId) ?? 'on_plan',
      selectedDeviation: row?.latest?.deviation ?? null,
      proposedLast: draft,
      stores: data.stores,
      scores: storeScoresAtPeriod(plan, lastColumn, previousColumn),
      knobs: this.knobsFor(metricId),
    });
  }

  poolSignalLabels(preview: WhatIfEvenSplitPreview): string {
    return preview.poolSignals.map((signal) => monitoringSignalLabel(signal)).join(', ');
  }

  violin(data: MetricMonitoringInsights): MonitoringDeviationViolin | null {
    return buildDeviationViolin(data.stores, data.band);
  }

  plotTop(): number {
    return this.layout.padding.top;
  }

  plotBottom(): number {
    return this.layout.height - this.layout.padding.bottom;
  }

  plotHeight(): number {
    return this.plotBottom() - this.plotTop();
  }

  violinCenterY(): number {
    return this.plotTop() + this.plotHeight() * 0.28;
  }

  violinMaxHalf(): number {
    return this.plotHeight() * 0.24;
  }

  hillBaselineY(): number {
    return this.plotBottom() - STORE_RADIUS;
  }

  violinDots(data: MetricMonitoringInsights): Array<{ x: number; y: number }> {
    const violin = this.violin(data);
    if (!violin) {
      return [];
    }
    const range = { min: violin.min, max: violin.max };
    return dottedViolinDots(
      violin.samples.map((sample) => ({
        x: this.xForValue(sample.value, range),
        density: sample.density,
      })),
      violin.peakDensity,
      this.violinCenterY(),
      this.violinMaxHalf(),
      VIOLIN_GAP,
    );
  }

  plottedStores(data: MetricMonitoringInsights): PlottedStore[] {
    const violin = this.violin(data);
    const points = this.scatterPoints(data);
    if (!violin || !points.length) {
      return [];
    }
    const range = { min: violin.min, max: violin.max };
    const xs = points.map((point) => this.xForValue(point.deviation, range));
    const stacked = stackDotHill(xs, STORE_RADIUS);
    const baseline = this.hillBaselineY();
    const hillTop = this.violinCenterY() + this.violinMaxHalf() + 10;
    const available = Math.max(baseline - hillTop, STORE_RADIUS);
    const maxOffset = Math.max(...stacked.map((dot) => dot.y), 0);
    const scale = maxOffset > available ? available / maxOffset : 1;
    return stacked.map((dot) => ({
      point: points[dot.index],
      x: dot.x,
      y: baseline - dot.y * scale,
    }));
  }

  guides(data: MetricMonitoringInsights, metric: MetricConfig): AxisGuide[] {
    const violin = this.violin(data);
    if (!violin) {
      return [];
    }
    const range = { min: violin.min, max: violin.max };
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
      x: this.xForValue(line.value, range),
      label: line.label,
      kind: line.kind,
    }));
  }

  xTicks(data: MetricMonitoringInsights, metric: MetricConfig): Array<{ x: number; label: string }> {
    const violin = this.violin(data);
    if (!violin) {
      return [];
    }
    const range = { min: violin.min, max: violin.max };
    return [violin.min, 0, violin.max].map((value) => ({
      x: this.xForValue(value, range),
      label: formatMetricValue(value, metric),
    }));
  }

  storeTooltip(point: MonitoringScatterPoint, metric: MetricConfig): string {
    const merit = point.merit == null ? 'n/a' : point.merit.toFixed(4);
    return (
      `Store ${point.storeId}\n` +
      `Deviation: ${formatMetricValue(point.deviation, metric)}\n` +
      `Merit: ${merit}\n` +
      monitoringSignalLabel(point.signal)
    );
  }

  navigateToStore(storeId: number): void {
    void this.router.navigate(['/store'], { queryParams: { storeId } });
  }

  private knobsFor(metricId: string): { floor: number; ceiling: number; maxMonthlyImprove: number } {
    const metric = getMetricConfig(metricId);
    return {
      floor: metric.floor,
      ceiling: metric.ceiling,
      maxMonthlyImprove: metric.defaultMonthlyCap,
    };
  }

  private basePlanActualTable(metricId: string): MonitoringStorePlanActualTable | null {
    const storeId = this.selectedStoreId(metricId);
    if (storeId == null) {
      return null;
    }
    return buildStorePlanActualDifferenceTable(
      this.planFor(metricId),
      storeId,
      this.insights,
      metricId,
      this.actualByPeriod(metricId, storeId),
    );
  }

  private clearDraft(metricId: string, storeId: number): void {
    const byStore = this.draftLastByMetric[metricId];
    if (!byStore || byStore[storeId] == null) {
      return;
    }
    const nextStores = { ...byStore };
    delete nextStores[storeId];
    const next = { ...this.draftLastByMetric };
    if (Object.keys(nextStores).length) {
      next[metricId] = nextStores;
    } else {
      delete next[metricId];
    }
    this.draftLastByMetric = next;
  }

  private actualByPeriod(metricId: string, storeId: number): Record<string, number> {
    const byPeriod = this.storeActualByMetricPeriod?.[metricId];
    if (!byPeriod) {
      return {};
    }
    const series: Record<string, number> = {};
    for (const [key, byStore] of Object.entries(byPeriod)) {
      const score = byStore[storeId];
      if (score != null && Number.isFinite(score)) {
        series[key] = score;
      }
    }
    return series;
  }

  private xForValue(value: number, range: { min: number; max: number }): number {
    const { width, padding } = this.layout;
    const plotW = width - padding.left - padding.right;
    if (range.max === range.min) {
      return padding.left + plotW / 2;
    }
    return padding.left + ((value - range.min) / (range.max - range.min)) * plotW;
  }
}
