import { Component, Input, inject } from '@angular/core';
import { Router } from '@angular/router';

import { formatMetricValue, getMetricConfig, MetricConfig } from '../../../../core/models/metric.config';
import {
  BandStats,
  buildMonitoringDeviationBars,
  buildMonitoringScatterPoints,
  MetricMonitoringInsights,
  monitoringSignalFill,
  monitoringSignalLabel,
  MonitoringScatterPoint,
} from '../../../../core/models/monitoring.models';

interface ChartLayout {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
}

interface PlottedScatter {
  x: number;
  y: number;
  point: MonitoringScatterPoint;
}

interface PlottedBar {
  y: number;
  width: number;
  bar: { storeId: number; deviation: number; signal: MonitoringScatterPoint['signal'] };
}

@Component({
  selector: 'app-monitoring-network-chart',
  standalone: true,
  templateUrl: './monitoring-network-chart.component.html',
  styleUrl: './monitoring-network-chart.component.scss',
})
export class MonitoringNetworkChartComponent {
  private readonly router = inject(Router);

  @Input() metricId = 'five_percent';
  @Input() insights: MetricMonitoringInsights | null = null;

  readonly formatMetricValue = formatMetricValue;
  readonly monitoringSignalLabel = monitoringSignalLabel;
  readonly monitoringSignalFill = monitoringSignalFill;

  readonly scatterLayout: ChartLayout = {
    width: 640,
    height: 300,
    padding: { top: 24, right: 20, bottom: 44, left: 52 },
  };

  readonly barLayout: ChartLayout = {
    width: 300,
    height: 280,
    padding: { top: 16, right: 16, bottom: 16, left: 40 },
  };

  get metric(): MetricConfig {
    return getMetricConfig(this.metricId);
  }

  get scatterPoints(): MonitoringScatterPoint[] {
    return buildMonitoringScatterPoints(this.insights?.stores ?? []);
  }

  get band(): BandStats | null {
    return this.insights?.band ?? null;
  }

  get worstBars() {
    return buildMonitoringDeviationBars(
      this.insights?.stores ?? [],
      this.insights?.rankings.worst_on_plan ?? [],
    );
  }

  get bestBars() {
    return buildMonitoringDeviationBars(
      this.insights?.stores ?? [],
      this.insights?.rankings.best_on_plan ?? [],
    );
  }

  get hasScatterData(): boolean {
    return this.scatterPoints.length > 0;
  }

  get scatterViewBox(): string {
    const { width, height } = this.scatterLayout;
    return `0 0 ${width} ${height}`;
  }

  get plottedScatter(): PlottedScatter[] {
    const points = this.scatterPoints;
    if (!points.length) {
      return [];
    }
    const xRange = this.scatterXRange;
    const yRange = this.scatterYRange;
    const { width, height, padding } = this.scatterLayout;
    const plotW = width - padding.left - padding.right;
    const plotH = height - padding.top - padding.bottom;

    return points.map((point) => ({
      point,
      x: padding.left + this.normalize(point.deviation, xRange.min, xRange.max) * plotW,
      y:
        padding.top +
        plotH * (1 - this.normalize(point.merit ?? 0, yRange.min, yRange.max)),
    }));
  }

  get scatterXTicks(): { x: number; label: string }[] {
    const { min, max } = this.scatterXRange;
    const mid = (min + max) / 2;
    return [min, mid, max].map((value) => ({
      x: this.scatterXForValue(value),
      label: formatMetricValue(value, this.metric),
    }));
  }

  get scatterYTicks(): { y: number; label: string }[] {
    const { min, max } = this.scatterYRange;
    const mid = (min + max) / 2;
    return [max, mid, min].map((value) => ({
      y: this.scatterYForValue(value),
      label: value.toFixed(3),
    }));
  }

  get bandLines(): { x: number; label: string; kind: string }[] {
    if (!this.band) {
      return [];
    }
    return [
      { x: this.scatterXForValue(this.band.low), label: 'band low', kind: 'low' },
      { x: this.scatterXForValue(this.band.mean), label: 'mean', kind: 'mean' },
      { x: this.scatterXForValue(this.band.high), label: 'band high', kind: 'high' },
    ];
  }

  get zeroLineX(): number | null {
    const { min, max } = this.scatterXRange;
    if (min > 0 || max < 0) {
      return null;
    }
    return this.scatterXForValue(0);
  }

  plottedBars(bars: ReturnType<typeof buildMonitoringDeviationBars>, negative: boolean): PlottedBar[] {
    if (!bars.length) {
      return [];
    }
    const { height, padding } = this.barLayout;
    const plotH = height - padding.top - padding.bottom;
    const rowH = plotH / bars.length;
    const maxAbs = Math.max(...bars.map((bar) => Math.abs(bar.deviation)), 0.01);
    const plotW = this.barLayout.width - padding.left - padding.right;

    return bars.map((bar, index) => {
      const barWidth = (Math.abs(bar.deviation) / maxAbs) * plotW;
      return {
        bar,
        y: padding.top + index * rowH + rowH * 0.15,
        width: barWidth,
      };
    });
  }

  barHeight(): number {
    const bars = Math.max(this.worstBars.length, this.bestBars.length, 1);
    const { height, padding } = this.barLayout;
    const plotH = height - padding.top - padding.bottom;
    return (plotH / bars) * 0.7;
  }

  formatDeviation(value: number): string {
    return formatMetricValue(value, this.metric);
  }

  navigateToStore(storeId: number): void {
    void this.router.navigate(['/store'], { queryParams: { storeId } });
  }

  scatterTooltip(point: MonitoringScatterPoint): string {
    const merit = point.merit == null ? 'n/a' : point.merit.toFixed(4);
    return (
      `Store ${point.storeId}\n` +
      `Deviation: ${formatMetricValue(point.deviation, this.metric)}\n` +
      `Merit: ${merit}\n` +
      monitoringSignalLabel(point.signal)
    );
  }

  private scatterXForValue(value: number): number {
    const { width, padding } = this.scatterLayout;
    const plotW = width - padding.left - padding.right;
    const { min, max } = this.scatterXRange;
    return padding.left + this.normalize(value, min, max) * plotW;
  }

  private scatterYForValue(value: number): number {
    const { height, padding } = this.scatterLayout;
    const plotH = height - padding.top - padding.bottom;
    const { min, max } = this.scatterYRange;
    return padding.top + plotH * (1 - this.normalize(value, min, max));
  }

  private normalize(value: number, min: number, max: number): number {
    if (max === min) {
      return 0.5;
    }
    return (value - min) / (max - min);
  }

  private get scatterXRange(): { min: number; max: number } {
    const values = this.scatterPoints.map((point) => point.deviation);
    if (this.band) {
      values.push(this.band.low, this.band.high);
    }
    values.push(0);
    return this.paddedRange(values);
  }

  private get scatterYRange(): { min: number; max: number } {
    const values = this.scatterPoints
      .map((point) => point.merit)
      .filter((value): value is number => value != null);
    if (!values.length) {
      return { min: -0.01, max: 0.01 };
    }
    return this.paddedRange(values);
  }

  private paddedRange(values: number[]): { min: number; max: number } {
    const min = Math.min(...values);
    const max = Math.max(...values);
    const pad = max === min ? Math.abs(max) * 0.1 || 1 : (max - min) * 0.08;
    return { min: min - pad, max: max + pad };
  }
}
