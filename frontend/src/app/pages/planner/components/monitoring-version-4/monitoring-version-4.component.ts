import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { MetricDirection, getMetricConfig, MetricConfig, formatMetricValue } from '../../../../core/models/metric.config';
import {
  buildDeviationViolin,
  buildMonitoringMeritScatterPoints,
  buildMonitoringSignalMix,
  clampMonitoringTrendWindow,
  DEFAULT_MONITORING_TREND_WINDOW,
  hasMonitoringEvaluation,
  MONITORING_TREND_WINDOW_MAX,
  MONITORING_TREND_WINDOW_MIN,
  MetricMonitoringInsights,
  monitoringDeviationAxisRange,
  MonitoringDeviationViolin,
  monitoringSignalClass,
  monitoringSignalFill,
  monitoringSignalLabel,
  MonitoringInsightsResponse,
  MonitoringScatterPoint,
  MonitoringSignal,
  MonitoringSignalMixSegment,
  MonitoringStoreSortKey,
  previewScenarioEvenSplit,
  emptyMetricSandboxScenario,
  MetricSandboxScenario,
  sortMonitoringStoreRows,
  stackDotHill,
  StoreMonitoringRow,
  storeScoresAtPeriod,
  storesWithSignal,
} from '../../../../core/models/monitoring.models';
import { MetricPlanResult, MultiMetricPlanResult } from '../../../../core/models/planning.models';
import {
  StoreDetailDialogComponent,
  StoreDetailDialogResult,
} from './store-detail-dialog/store-detail-dialog.component';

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

interface GhostPreviewLink {
  storeId: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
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
  mark: 'dot' | 'dash' | 'ghost';
}


const STORE_RADIUS = 4.2;
const GHOST_RADIUS = 5.4;
const GHOST_MIN_PIXEL_GAP = STORE_RADIUS * 2.5;
const HILL_TOP_PADDING = 8;
const TABLE_LIMIT = 20;
const SIGNAL_LEGEND_ORDER: MonitoringSignal[] = [
  'ahead_of_plan',
  'on_plan',
  'behind_plan',
  'outside_band',
  'insufficient_history',
];

@Component({
  selector: 'app-monitoring-version-4',
  standalone: true,
  imports: [MatButtonModule, MatCardModule, MatDialogModule, MatProgressSpinnerModule],
  templateUrl: './monitoring-version-4.component.html',
  styleUrl: './monitoring-version-4.component.scss',
})
export class MonitoringVersion4Component {
  private readonly dialog = inject(MatDialog);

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
  readonly trendWindowMin = MONITORING_TREND_WINDOW_MIN;
  readonly trendWindowMax = MONITORING_TREND_WINDOW_MAX;
  readonly monitoringSignalFill = monitoringSignalFill;
  readonly monitoringSignalLabel = monitoringSignalLabel;
  readonly monitoringSignalClass = monitoringSignalClass;
  readonly hasMonitoringEvaluation = hasMonitoringEvaluation;
  readonly storeRadius = STORE_RADIUS;
  readonly ghostRadius = GHOST_RADIUS;
  readonly tableLimit = TABLE_LIMIT;

  selectedSignalByMetric: Record<string, MonitoringSignal | null> = {};
  /** Frontend-only sandbox scenario per KPI. */
  scenarioByMetric: Record<string, MetricSandboxScenario> = {};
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

  baseScatterPoints(metricId: string, data: MetricMonitoringInsights): MonitoringScatterPoint[] {
    return buildMonitoringMeritScatterPoints(data.stores);
  }

  scatterPoints(metricId: string, data: MetricMonitoringInsights): MonitoringScatterPoint[] {
    const shifts = this.previewShifts(metricId);
    return this.baseScatterPoints(metricId, data).map((point) => ({
      ...point,
      deviation: point.deviation + (shifts[point.storeId] ?? 0),
    }));
  }

  legendItems(metricId: string, data: MetricMonitoringInsights): LegendItem[] {
    const present = new Set(this.scatterPoints(metricId, data).map((point) => point.signal));
    const items: LegendItem[] = SIGNAL_LEGEND_ORDER.filter((signal) => present.has(signal)).map(
      (signal) => ({
        key: signal,
        label: monitoringSignalLabel(signal),
        fill: monitoringSignalFill(signal),
        mark: 'dot' as const,
      }),
    );
    items.push(
      { key: 'plan', label: 'Plan (0)', fill: 'rgba(0, 0, 0, 0.4)', mark: 'dash' },
      { key: 'band', label: 'Band', fill: '#e65100', mark: 'dash' },
    );
    if (data.band) {
      items.push({ key: 'mean', label: 'Band mean', fill: '#6a1b9a', mark: 'dash' });
    }
    if (this.hasAnyVisibleGhosts(metricId, data)) {
      items.push({
        key: 'ghost',
        label: 'Base (ghost)',
        fill: '#424242',
        mark: 'ghost',
      });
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

  hasDraftForStore(metricId: string, storeId: number): boolean {
    return this.scenarioFor(metricId).sourceDrafts[storeId] != null;
  }

  hasPreviewForStore(metricId: string, storeId: number): boolean {
    return Math.abs(this.previewShiftForStore(metricId, storeId)) > 1e-9;
  }

  hasVisiblePreviewMark(
    metricId: string,
    storeId: number,
    data: MetricMonitoringInsights,
  ): boolean {
    return this.previewPixelGap(metricId, storeId, data) >= GHOST_MIN_PIXEL_GAP;
  }

  previewShiftForStore(metricId: string, storeId: number): number {
    return this.scenarioFor(metricId).previewShiftsByStore[storeId] ?? 0;
  }

  hasSandboxChanges(metricId: string): boolean {
    const scenario = this.scenarioFor(metricId);
    return (
      scenario.previewedSourceIds.length > 0 ||
      Object.keys(scenario.sourceDrafts).length > 0
    );
  }

  resetMetricSandbox(metricId: string): void {
    const next = { ...this.scenarioByMetric };
    delete next[metricId];
    this.scenarioByMetric = next;
  }

  resetAllSandbox(): void {
    this.scenarioByMetric = {};
  }

  hasAnySandboxChanges(): boolean {
    return this.metricBlocks().some((block) => this.hasSandboxChanges(block.metricId));
  }

  previewSourceStoreIds(metricId: string): number[] {
    return [...this.scenarioFor(metricId).previewedSourceIds].sort((a, b) => a - b);
  }

  scenarioFor(metricId: string): MetricSandboxScenario {
    return this.scenarioByMetric[metricId] ?? emptyMetricSandboxScenario();
  }

  patchScenario(metricId: string, patch: Partial<MetricSandboxScenario>): void {
    this.scenarioByMetric = {
      ...this.scenarioByMetric,
      [metricId]: {
        ...this.scenarioFor(metricId),
        ...patch,
      },
    };
  }

  selectSignal(metricId: string, signal: MonitoringSignal, count: number): void {
    if (count < 1) {
      return;
    }
    this.selectedSignalByMetric[metricId] = signal;
    this.showAllRows = false;
  }

  openStoreDialog(metricId: string, storeId: number, data: MetricMonitoringInsights): void {
    const insights = this.insights;
    if (!insights) {
      return;
    }
    const metric = getMetricConfig(metricId);
    const scenario = this.scenarioFor(metricId);
    const currentDraft = scenario.sourceDrafts[storeId] ?? null;
    const currentPreviewDraft = scenario.previewedSourceIds.includes(storeId)
      ? scenario.sourceDrafts[storeId] ?? null
      : null;

    const ref = this.dialog.open<StoreDetailDialogComponent, unknown, StoreDetailDialogResult>(
      StoreDetailDialogComponent,
      {
        data: {
          metricId,
          storeId,
          insights,
          metricInsights: data,
          planResult: this.planFor(metricId),
          storeActualByMetricPeriod: this.storeActualByMetricPeriod,
          initialDraft: currentDraft,
          initialPreviewDraft: currentPreviewDraft,
          scenario: { ...scenario },
          knobs: {
            floor: metric.floor,
            ceiling: metric.ceiling,
            maxMonthlyImprove: metric.defaultMonthlyCap,
          },
          onScenarioPatch: (patch: Partial<MetricSandboxScenario>) => this.patchScenario(metricId, patch),
          onPreview: (draft: number | null) => this.applyPreview(metricId, storeId, data, draft),
          onRebuildScenarioPreview: () => this.rebuildScenarioPreview(metricId, data),
          onClearScenarioStore: (scenarioStoreId: number) =>
            this.clearStoreFromScenario(metricId, scenarioStoreId, data),
          onResetScenario: () => this.resetMetricSandbox(metricId),
        },
        maxWidth: '92vw',
        autoFocus: false,
      },
    );

    ref.afterClosed().subscribe((result) => {
      if (result === undefined) {
        return;
      }
      const nextDrafts = { ...this.scenarioFor(metricId).sourceDrafts };
      if (result.draft == null) {
        delete nextDrafts[storeId];
      } else {
        nextDrafts[storeId] = result.draft;
      }
      this.patchScenario(metricId, { sourceDrafts: nextDrafts });
      if (result.viewMode != null) {
        this.patchScenario(metricId, { viewMode: result.viewMode });
      }
      if (result.excludedStoreIds != null) {
        this.patchScenario(metricId, { excludedStoreIds: result.excludedStoreIds });
      }
      if (result.sourceOnlyStoreIds != null) {
        this.patchScenario(metricId, { sourceOnlyStoreIds: result.sourceOnlyStoreIds });
      }
      if (result.draft == null) {
        this.clearStoreFromScenario(metricId, storeId, data);
      }
      if (result.openStoreId != null && result.openStoreId !== storeId) {
        this.openStoreDialog(metricId, result.openStoreId, data);
      }
    });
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

  hillBaselineY(): number {
    return this.plotBottom() - STORE_RADIUS;
  }

  guidesForMetric(metricId: string, data: MetricMonitoringInsights, metric: MetricConfig): AxisGuide[] {
    const points = this.scatterPoints(metricId, data);
    if (!points.length) {
      return [];
    }
    const range = this.axisRange(metricId, data);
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

  storeTooltip(point: MonitoringScatterPoint, metric: MetricConfig, previewShift = 0): string {
    const merit = point.merit == null ? 'n/a' : point.merit.toFixed(4);
    let deviationLine: string;
    if (Math.abs(previewShift) > 1e-9) {
      const baseDeviation = point.deviation - previewShift;
      deviationLine =
        `Deviation: ${formatMetricValue(baseDeviation, metric)} → ${formatMetricValue(point.deviation, metric)}\n` +
        `Sandbox shift: ${formatMetricValue(previewShift, metric)}\n`;
    } else {
      deviationLine = `Deviation: ${formatMetricValue(point.deviation, metric)}\n`;
    }
    return (
      `Store ${point.storeId}\n` +
      deviationLine +
      `Merit: ${merit}\n` +
      monitoringSignalLabel(point.signal)
    );
  }

  private xForValue(value: number, range: { min: number; max: number }): number {
    const { width, padding } = this.layout;
    const plotW = width - padding.left - padding.right;
    if (range.max === range.min) {
      return padding.left + plotW / 2;
    }
    return padding.left + ((value - range.min) / (range.max - range.min)) * plotW;
  }

  plottedStoresByMetric(metricId: string, data: MetricMonitoringInsights): PlottedStore[] {
    return this.plotPointsOnHill(this.scatterPoints(metricId, data), metricId, data);
  }

  plottedGhostStoresByMetric(metricId: string, data: MetricMonitoringInsights): PlottedStore[] {
    return this.sandboxChartOverlay(metricId, data).ghosts;
  }

  ghostPreviewLinks(metricId: string, data: MetricMonitoringInsights): GhostPreviewLink[] {
    return this.sandboxChartOverlay(metricId, data).links;
  }

  ghostTooltip(point: MonitoringScatterPoint, metric: MetricConfig): string {
    return `${this.storeTooltip(point, metric, 0)}\n(base position)`;
  }

  xTicksForMetric(
    metricId: string,
    data: MetricMonitoringInsights,
    metric: MetricConfig,
  ): Array<{ x: number; label: string }> {
    const points = this.scatterPoints(metricId, data);
    if (!points.length) {
      return [];
    }
    const range = this.axisRange(metricId, data);
    return [range.min, 0, range.max].map((value) => ({
      x: this.xForValue(value, range),
      label: formatMetricValue(value, metric),
    }));
  }

  private previewShifts(metricId: string): Record<number, number> {
    return this.scenarioFor(metricId).previewShiftsByStore;
  }

  rebuildScenarioPreview(metricId: string, data: MetricMonitoringInsights): void {
    const plan = this.planFor(metricId);
    if (!plan) {
      return;
    }
    const scenario = this.scenarioFor(metricId);
    if (!scenario.previewedSourceIds.length) {
      this.patchScenario(metricId, { previewShiftsByStore: {} });
      return;
    }
    const lastPeriod = plan.projections[0]?.months[plan.projections[0].months.length - 1];
    if (!lastPeriod) {
      return;
    }
    const previousPeriod =
      plan.projections[0].months.length > 1
        ? plan.projections[0].months[plan.projections[0].months.length - 2]
        : null;
    const metric = getMetricConfig(metricId);
    const preview = previewScenarioEvenSplit({
      sourceDrafts: scenario.sourceDrafts,
      previewedSourceIds: scenario.previewedSourceIds,
      stores: data.stores,
      scores: storeScoresAtPeriod(plan, lastPeriod, previousPeriod),
      knobs: {
        floor: metric.floor,
        ceiling: metric.ceiling,
        maxMonthlyImprove: metric.defaultMonthlyCap,
      },
      excludedStoreIds: scenario.excludedStoreIds,
      sourceOnlyStoreIds: scenario.sourceOnlyStoreIds,
    });
    const direction = plan.direction ?? 'higher_is_better';
    const previewShiftsByStore: Record<number, number> = {};
    if (preview) {
      for (const row of [...preview.sources, ...preview.pool]) {
        previewShiftsByStore[row.storeId] = this.toPreviewShift(row.appliedDelta, direction);
      }
    }
    this.patchScenario(metricId, { previewShiftsByStore });
  }

  private applyPreview(
    metricId: string,
    storeId: number,
    data: MetricMonitoringInsights,
    draftLast: number | null,
  ): void {
    const scenario = this.scenarioFor(metricId);
    const nextDrafts = { ...scenario.sourceDrafts };
    const nextPreviewed = new Set(scenario.previewedSourceIds);

    if (draftLast == null) {
      delete nextDrafts[storeId];
      nextPreviewed.delete(storeId);
    } else {
      nextDrafts[storeId] = draftLast;
      nextPreviewed.add(storeId);
    }

    this.patchScenario(metricId, {
      sourceDrafts: nextDrafts,
      previewedSourceIds: [...nextPreviewed].sort((a, b) => a - b),
    });
    this.rebuildScenarioPreview(metricId, data);
  }

  clearStoreFromScenario(metricId: string, storeId: number, data: MetricMonitoringInsights): void {
    const scenario = this.scenarioFor(metricId);
    const nextDrafts = { ...scenario.sourceDrafts };
    delete nextDrafts[storeId];
    const nextPreviewed = scenario.previewedSourceIds.filter((id) => id !== storeId);
    const nextSourceOnly = scenario.sourceOnlyStoreIds.filter((id) => id !== storeId);
    this.patchScenario(metricId, {
      sourceDrafts: nextDrafts,
      previewedSourceIds: nextPreviewed,
      sourceOnlyStoreIds: nextSourceOnly,
    });
    this.rebuildScenarioPreview(metricId, data);
  }

  private plotPointsOnHill(
    points: MonitoringScatterPoint[],
    metricId: string,
    data: MetricMonitoringInsights,
  ): PlottedStore[] {
    if (!points.length) {
      return [];
    }
    const range = this.axisRange(metricId, data);
    const xs = points.map((point) => this.xForValue(point.deviation, range));
    const stacked = stackDotHill(xs, STORE_RADIUS);
    const baseline = this.hillBaselineY();
    const hillTop = this.plotTop() + HILL_TOP_PADDING;
    const available = Math.max(baseline - hillTop, STORE_RADIUS);
    const maxOffset = Math.max(...stacked.map((dot) => dot.y), 0);
    const scale = maxOffset > available ? available / maxOffset : 1;
    return stacked.map((dot) => ({
      point: points[dot.index],
      x: dot.x,
      y: baseline - dot.y * scale,
    }));
  }

  private sandboxChartOverlay(
    metricId: string,
    data: MetricMonitoringInsights,
  ): { ghosts: PlottedStore[]; links: GhostPreviewLink[] } {
    const previews = this.plottedStoresByMetric(metricId, data);
    const previewById = new Map(previews.map((item) => [item.point.storeId, item]));
    const range = this.axisRange(metricId, data);
    const ghosts: PlottedStore[] = [];
    const links: GhostPreviewLink[] = [];

    for (const base of this.baseScatterPoints(metricId, data)) {
      if (!this.hasVisiblePreviewMark(metricId, base.storeId, data)) {
        continue;
      }
      const preview = previewById.get(base.storeId);
      if (!preview) {
        continue;
      }
      const ghost: PlottedStore = {
        point: base,
        x: this.xForValue(base.deviation, range),
        y: preview.y,
      };
      ghosts.push(ghost);
      links.push({
        storeId: base.storeId,
        x1: ghost.x,
        y1: ghost.y,
        x2: preview.x,
        y2: preview.y,
      });
    }

    return { ghosts, links };
  }

  private previewPixelGap(
    metricId: string,
    storeId: number,
    data: MetricMonitoringInsights,
  ): number {
    const shift = this.previewShiftForStore(metricId, storeId);
    if (Math.abs(shift) <= 1e-9) {
      return 0;
    }
    const base = this.baseScatterPoints(metricId, data).find((point) => point.storeId === storeId);
    if (!base) {
      return 0;
    }
    const range = this.axisRange(metricId, data);
    return Math.abs(
      this.xForValue(base.deviation + shift, range) - this.xForValue(base.deviation, range),
    );
  }

  private hasAnyVisibleGhosts(metricId: string, data: MetricMonitoringInsights): boolean {
    return this.baseScatterPoints(metricId, data).some((point) =>
      this.hasVisiblePreviewMark(metricId, point.storeId, data),
    );
  }

  private axisRange(metricId: string, data: MetricMonitoringInsights): { min: number; max: number } {
    const deviations = [
      ...this.baseScatterPoints(metricId, data).map((point) => point.deviation),
      ...this.scatterPoints(metricId, data).map((point) => point.deviation),
    ];
    return monitoringDeviationAxisRange(deviations, data.band);
  }

  private toPreviewShift(delta: number, direction: MetricDirection): number {
    return direction === 'higher_is_better' ? delta : -delta;
  }
}
