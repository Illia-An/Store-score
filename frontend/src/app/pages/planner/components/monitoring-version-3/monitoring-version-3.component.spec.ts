import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';

import { MetricMonitoringInsights } from '../../../../core/models/monitoring.models';
import { fivePercentPlanResult } from '../testing/visualization.fixtures';
import { MonitoringVersion3Component } from './monitoring-version-3.component';

describe('MonitoringVersion3Component', () => {
  let fixture: ComponentFixture<MonitoringVersion3Component>;
  let router: Router;

  const metricData: MetricMonitoringInsights = {
    target: 75,
    required_change: 5,
    chain: { planned_at_as_of: 72, actual_at_as_of: 71, gap_to_target: 4, on_track: false },
    band: { mean: 0, std: 2, low: -4, high: 4 },
    stores: [
      {
        store_id: 10,
        latest: {
          planned: 70,
          actual: 76,
          deviation: 6,
          trend_deviation: 1,
          trend_months_used: 3,
          outside_band: false,
          severity: 0.5,
        },
        merit: { value: 0.03, share: 0.2, planned_merit: 0.01, gap_vs_plan: 0.02 },
        signal: 'ahead_of_plan',
      },
      {
        store_id: 11,
        latest: {
          planned: 72,
          actual: 69,
          deviation: -3,
          trend_deviation: -0.4,
          trend_months_used: 3,
          outside_band: false,
          severity: 0.2,
        },
        merit: { value: -0.01, share: null, planned_merit: 0.01, gap_vs_plan: -0.02 },
        signal: 'behind_plan',
      },
      {
        store_id: 34,
        latest: {
          planned: 80,
          actual: 57,
          deviation: -23,
          trend_deviation: null,
          trend_months_used: 1,
          outside_band: false,
          severity: 0,
        },
        merit: null,
        signal: 'insufficient_history',
      },
    ],
    rankings: {
      best_on_plan: [10],
      worst_on_plan: [11],
      top_contributors: [10],
      top_detractors: [11],
    },
    summary: {
      stores_evaluated: 3,
      stores_behind_plan: 1,
      stores_ahead_of_plan: 1,
      stores_outside_band: 0,
      stores_insufficient_history: 1,
    },
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MonitoringVersion3Component, NoopAnimationsModule],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(MonitoringVersion3Component);
    router = TestBed.inject(Router);
    fixture.componentInstance.hasPlan = true;
    fixture.componentInstance.insights = {
      reference_year: 2024,
      reference_month: 6,
      as_of_year: 2024,
      as_of_month: 6,
      plan_context: { n_months: 6, months_with_actual: 1 },
      metrics: { five_percent: metricData },
    };
    fixture.componentInstance.multiMetricResult = {
      reference_year: 2024,
      reference_month: 6,
      n_months: 6,
      metrics: {
        five_percent: {
          ...fivePercentPlanResult,
          projections: [
            {
              store_id: 10,
              months: [
                { year: 2024, month: 6, score: 70 },
                { year: 2024, month: 7, score: 72 },
              ],
            },
            {
              store_id: 11,
              months: [
                { year: 2024, month: 6, score: 72 },
                { year: 2024, month: 7, score: 71 },
              ],
            },
          ],
        },
      },
    };
    fixture.detectChanges();
  });

  it('renders version_3 copy without replacing existing monitoring cards', () => {
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Plan monitoring (version_3)');
    expect(text).toContain('Signal mix');
    expect(text).toContain('Deviation vs merit');
    expect(text).not.toContain('Deviation violin');
    expect(text).toContain('does not replace the cards below');
  });

  it('draws a dotted violin above a store-dot hill on one X axis', () => {
    const charts = fixture.nativeElement.querySelectorAll('svg.diagram-chart');
    expect(charts.length).toBe(1);
    expect(charts[0].querySelectorAll('path.violin-shape').length).toBe(0);
    expect(charts[0].querySelectorAll('circle.violin-dot').length).toBeGreaterThan(8);
    expect(charts[0].querySelectorAll('circle.store-point').length).toBe(2);
    expect(fixture.nativeElement.textContent).toContain('Deviation from plan');
    expect(fixture.nativeElement.textContent).not.toContain('Merit (weighted)');
    const legend = fixture.nativeElement.querySelector('[aria-label="Chart colors"]') as HTMLElement;
    expect(legend.textContent).toContain('Ahead of plan');
    expect(legend.textContent).toContain('Behind plan');
    expect(legend.textContent).toContain('Violin density');
    expect(legend.textContent).toContain('Plan (0)');
    expect(legend.textContent).toContain('Band');
    expect(legend.textContent).toContain('Band mean');
  });

  it('draws signal mix from all store rows, including short history', () => {
    const mix = fixture.nativeElement.querySelector('svg.mix-chart') as SVGElement | null;
    expect(mix).not.toBeNull();
    expect(mix!.querySelectorAll('rect').length).toBe(3);
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Ahead of plan (1)');
    expect(text).toContain('Behind plan (1)');
    expect(text).toContain('Insufficient history (1)');
  });

  it('navigates to the store page from a store point', () => {
    const navigate = spyOn(router, 'navigate');
    const points = fixture.nativeElement.querySelectorAll(
      'circle.store-point',
    ) as NodeListOf<SVGCircleElement>;
    const storeTen = Array.from(points).find((point) =>
      point.querySelector('title')?.textContent?.includes('Store 10'),
    );
    expect(storeTen).toBeDefined();
    storeTen!.dispatchEvent(new Event('click'));
    expect(navigate).toHaveBeenCalledWith(['/store'], { queryParams: { storeId: 10 } });
  });

  it('lists stores for a mix color, then shows plan vs actual and filtered store detail', () => {
    const ahead = Array.from(
      fixture.nativeElement.querySelectorAll('.legend-btn') as NodeListOf<HTMLButtonElement>,
    ).find((button) => button.textContent?.includes('Ahead of plan (1)'));
    expect(ahead).toBeDefined();
    ahead!.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('1 stores');
    expect(fixture.nativeElement.querySelector('app-monitoring-plan-actual-lens')).toBeNull();
    expect(fixture.nativeElement.querySelector('table.plan-actual-table')).toBeNull();

    const chip = Array.from(
      fixture.nativeElement.querySelectorAll('.store-chip') as NodeListOf<HTMLButtonElement>,
    ).find((button) => button.textContent?.trim() === '10');
    expect(chip).toBeDefined();
    chip!.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Plan vs actual (gap at as of)');
    expect(fixture.nativeElement.textContent).toContain('Estimate vs actual');
    expect(fixture.nativeElement.textContent).toContain('Store detail');
    const planActual = fixture.nativeElement.querySelector('table.plan-actual-table') as HTMLTableElement;
    expect(planActual).not.toBeNull();
    expect(planActual.textContent).toContain('estimate');
    expect(planActual.textContent).toContain('actual');
    expect(planActual.textContent).toContain('difference');
    expect(planActual.textContent).toContain('6/2024');
    expect(planActual.textContent).toContain('76.0 %');
    expect(planActual.textContent).toContain('6.0 %');
    const detailRows = fixture.nativeElement.querySelectorAll(
      'table.monitoring-table:not(.plan-actual-table) tbody tr',
    ) as NodeListOf<HTMLTableRowElement>;
    expect(detailRows.length).toBe(1);
    expect(detailRows[0].textContent).toContain('10');
    expect(detailRows[0].textContent).not.toContain('11');
    const detailHead = fixture.nativeElement.querySelector(
      'table.store-detail-table',
    ) as HTMLTableElement;
    expect(detailHead.textContent).toContain('Actual vs own plan at as-of. Positive = better than plan.');
    expect(detailHead.textContent).toContain('Not the signal.');
    expect(detailHead.textContent).toContain('Status vs own plan');
    expect(fixture.nativeElement.querySelector('select')).toBeNull();
  });

  it('collapses plan vs actual on a second click of the same store chip', () => {
    const ahead = Array.from(
      fixture.nativeElement.querySelectorAll('.legend-btn') as NodeListOf<HTMLButtonElement>,
    ).find((button) => button.textContent?.includes('Ahead of plan (1)'));
    ahead!.click();
    fixture.detectChanges();
    const chip = Array.from(
      fixture.nativeElement.querySelectorAll('.store-chip') as NodeListOf<HTMLButtonElement>,
    ).find((button) => button.textContent?.trim() === '10');
    chip!.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-monitoring-plan-actual-lens')).not.toBeNull();

    chip!.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-monitoring-plan-actual-lens')).toBeNull();
    expect(fixture.nativeElement.querySelector('table.plan-actual-table')).toBeNull();
    expect(fixture.nativeElement.querySelector('table.store-detail-table')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Ahead of plan');
    expect(fixture.nativeElement.textContent).toContain('1 stores');
  });

  it('edits last-month estimate in a sandbox and even-splits onto the counterpart pool', () => {
    const ahead = Array.from(
      fixture.nativeElement.querySelectorAll('.legend-btn') as NodeListOf<HTMLButtonElement>,
    ).find((button) => button.textContent?.includes('Ahead of plan (1)'));
    ahead!.click();
    fixture.detectChanges();
    const chip = Array.from(
      fixture.nativeElement.querySelectorAll('.store-chip') as NodeListOf<HTMLButtonElement>,
    ).find((button) => button.textContent?.trim() === '10');
    chip!.click();
    fixture.detectChanges();

    const originalLast =
      fixture.componentInstance.multiMetricResult!.metrics['five_percent'].projections[0].months[1]
        .score;
    expect(originalLast).toBe(72);

    const input = fixture.nativeElement.querySelector('input.draft-input') as HTMLInputElement;
    expect(input).not.toBeNull();
    input.value = '70';
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(
      fixture.componentInstance.multiMetricResult!.metrics['five_percent'].projections[0].months[1]
        .score,
    ).toBe(72);
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('What-if rebalance');
    expect(text).toContain('Distributed 2.0 %');
    expect(text).toContain('leftover 0.0 %');
    expect(text).toContain('Behind plan');
    const whatIf = fixture.nativeElement.querySelector('table.what-if-table') as HTMLTableElement;
    expect(whatIf.textContent).toContain('11');
    expect(whatIf.textContent).toContain('73.000 %');
    expect(whatIf.textContent).toContain('2.000 %');
  });

  it('emits a clamped trend_window from the header input', () => {
    const emitted: number[] = [];
    fixture.componentInstance.trendWindowChange.subscribe((value) => emitted.push(value));
    expect(fixture.nativeElement.textContent).toContain('Trend window (months)');
    const input = fixture.nativeElement.querySelector(
      'input.trend-window-input',
    ) as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe('3');
    input.value = '40';
    input.dispatchEvent(new Event('change'));
    expect(emitted).toEqual([24]);
    expect(input.value).toBe('24');
  });
});
