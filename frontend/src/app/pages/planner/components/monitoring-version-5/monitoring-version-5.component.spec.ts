import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';

import { MetricMonitoringInsights } from '../../../../core/models/monitoring.models';
import { fivePercentPlanResult } from '../testing/visualization.fixtures';
import { MonitoringVersion5Component } from './monitoring-version-5.component';

describe('MonitoringVersion5Component', () => {
  let fixture: ComponentFixture<MonitoringVersion5Component>;
  let dialog: MatDialog;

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
      imports: [MonitoringVersion5Component, NoopAnimationsModule],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(MonitoringVersion5Component);
    dialog = TestBed.inject(MatDialog);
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

  it('renders version_5 copy without replacing existing monitoring cards', () => {
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Plan monitoring (version_5)');
    expect(text).toContain('Signal mix');
    expect(text).toContain('Deviation vs merit');
    expect(text).not.toContain('Deviation violin');
    expect(text).toContain('does not replace the cards below');
  });

  it('draws a store-dot hill on one X axis without a violin', () => {
    const charts = fixture.nativeElement.querySelectorAll('svg.diagram-chart');
    expect(charts.length).toBe(1);
    expect(charts[0].querySelectorAll('path.violin-shape').length).toBe(0);
    expect(charts[0].querySelectorAll('circle.violin-dot').length).toBe(0);
    expect(charts[0].querySelectorAll('circle.store-point').length).toBe(2);
    expect(fixture.nativeElement.textContent).toContain('Deviation from plan');
    expect(fixture.nativeElement.textContent).not.toContain('Merit (weighted)');
    const legend = fixture.nativeElement.querySelector('[aria-label="Chart colors"]') as HTMLElement;
    expect(legend.textContent).toContain('Ahead of plan');
    expect(legend.textContent).toContain('Behind plan');
    expect(legend.textContent).not.toContain('Violin density');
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

  it('opens store detail dialog when chip is clicked', () => {
    const componentDialog = (fixture.componentInstance as unknown as { dialog: MatDialog }).dialog;
    const openSpy = spyOn(componentDialog, 'open').and.returnValue({
      afterClosed: () => ({ subscribe: (_cb: unknown) => {} }),
    } as never);

    const aheadBtn = Array.from(
      fixture.nativeElement.querySelectorAll('.legend-btn') as NodeListOf<HTMLButtonElement>,
    ).find((btn) => btn.textContent?.includes('Ahead of plan (1)'));
    expect(aheadBtn).toBeDefined();
    aheadBtn!.click();
    fixture.detectChanges();

    const chip = Array.from(
      fixture.nativeElement.querySelectorAll('.store-chip') as NodeListOf<HTMLButtonElement>,
    ).find((btn) => btn.textContent?.trim().startsWith('10'));
    expect(chip).toBeDefined();
    chip!.click();
    fixture.detectChanges();

    expect(openSpy).toHaveBeenCalledTimes(1);
    const callArgs = openSpy.calls.mostRecent().args as [unknown, { data: { metricId: string; storeId: number } }];
    expect(callArgs[1].data.metricId).toBe('five_percent');
    expect(callArgs[1].data.storeId).toBe(10);
  });

  it('opens store detail dialog when a store dot is clicked', () => {
    const componentDialog = (fixture.componentInstance as unknown as { dialog: MatDialog }).dialog;
    const openSpy = spyOn(componentDialog, 'open').and.returnValue({
      afterClosed: () => ({ subscribe: (_cb: unknown) => {} }),
    } as never);

    const points = fixture.nativeElement.querySelectorAll(
      'circle.store-point',
    ) as NodeListOf<SVGCircleElement>;
    const storeTen = Array.from(points).find((p) =>
      p.querySelector('title')?.textContent?.includes('Store 10'),
    );
    expect(storeTen).toBeDefined();
    storeTen!.dispatchEvent(new Event('click'));
    fixture.detectChanges();

    expect(openSpy).toHaveBeenCalledTimes(1);
    const callArgs = openSpy.calls.mostRecent().args as [unknown, { data: { metricId: string; storeId: number } }];
    expect(callArgs[1].data.metricId).toBe('five_percent');
    expect(callArgs[1].data.storeId).toBe(10);
  });

  it('reopens the dialog for another store when dialog requests scenario navigation', () => {
    const componentDialog = (fixture.componentInstance as unknown as { dialog: MatDialog }).dialog;
    const openSpy = spyOn(componentDialog, 'open').and.returnValues(
      {
        afterClosed: () => ({
          subscribe: (cb: (result: { draft: number | null; openStoreId?: number | null }) => void) =>
            cb({ draft: 70, openStoreId: 11 }),
        }),
      } as never,
      {
        afterClosed: () => ({ subscribe: (_cb: unknown) => {} }),
      } as never,
    );

    fixture.componentInstance.openStoreDialog('five_percent', 10, metricData);

    expect(openSpy).toHaveBeenCalledTimes(2);
    const firstConfig = openSpy.calls.argsFor(0)[1] as { data: { storeId: number } };
    const secondConfig = openSpy.calls.argsFor(1)[1] as { data: { storeId: number } };
    expect(firstConfig.data.storeId).toBe(10);
    expect(secondConfig.data.storeId).toBe(11);
    expect(fixture.componentInstance.scenarioFor('five_percent').sourceDrafts).toEqual({ 10: 70 });
  });

  it('does not render inline plan-actual table or store-detail table', () => {
    const aheadBtn = Array.from(
      fixture.nativeElement.querySelectorAll('.legend-btn') as NodeListOf<HTMLButtonElement>,
    ).find((btn) => btn.textContent?.includes('Ahead of plan (1)'));
    aheadBtn!.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-monitoring-plan-actual-lens')).toBeNull();
    expect(fixture.nativeElement.querySelector('table.plan-actual-table')).toBeNull();
  });

  it('shows before and after deviation in tooltip when sandbox preview shifts a dot', () => {
    const component = fixture.componentInstance as any;

    component.applyPreview('five_percent', 10, metricData, 70);
    fixture.detectChanges();

    const storeTen = Array.from(
      fixture.nativeElement.querySelectorAll('circle.store-point:not(.store-point-ghost)') as NodeListOf<SVGCircleElement>,
    ).find((point) => point.querySelector('title')?.textContent?.includes('Store 10'));
    expect(storeTen).toBeDefined();

    const tooltip = storeTen!.querySelector('title')?.textContent as string;
    expect(tooltip).toContain('Deviation: 6.0 % → 4.0 %');
    expect(tooltip).toContain('Sandbox shift: -2.0 %');
    expect(tooltip).toContain('Merit: 0.0300');
  });

  it('renders ghost base dot alongside preview dot when sandbox preview shifts a store', () => {
    const component = fixture.componentInstance as any;

    component.applyPreview('five_percent', 10, metricData, 70);
    fixture.detectChanges();

    const previewDot = Array.from(
      fixture.nativeElement.querySelectorAll('circle.store-point:not(.store-point-ghost)') as NodeListOf<SVGCircleElement>,
    ).find((point) => point.querySelector('title')?.textContent?.includes('Store 10'));
    const ghostDot = Array.from(
      fixture.nativeElement.querySelectorAll('circle.store-point-ghost') as NodeListOf<SVGCircleElement>,
    ).find((point) => point.querySelector('title')?.textContent?.includes('Store 10'));
    expect(previewDot).toBeDefined();
    expect(ghostDot).toBeDefined();
    expect(Number(ghostDot!.getAttribute('cx'))).not.toBe(Number(previewDot!.getAttribute('cx')));
    expect(Number(ghostDot!.getAttribute('cy'))).toBe(Number(previewDot!.getAttribute('cy')));
    expect(ghostDot!.getAttribute('fill')).toBe('none');

    const ghostTooltip = ghostDot!.querySelector('title')?.textContent as string;
    expect(ghostTooltip).toContain('Deviation: 6.0 %');
    expect(ghostTooltip).not.toContain('→');
    expect(ghostTooltip).toContain('(base position)');

    const link = Array.from(
      fixture.nativeElement.querySelectorAll('line.ghost-link') as NodeListOf<SVGLineElement>,
    ).find(
      (item) =>
        item.getAttribute('x1') === ghostDot!.getAttribute('cx') &&
        item.getAttribute('x2') === previewDot!.getAttribute('cx'),
    );
    expect(link).toBeDefined();

    const legend = fixture.nativeElement.querySelector('[aria-label="Chart colors"]') as HTMLElement;
    expect(legend.textContent).toContain('Base (ghost)');
    expect(legend.querySelector('.mark-ghost')).not.toBeNull();
  });

  it('rings every store that received a sandbox shift, including counterpart receivers', () => {
    const component = fixture.componentInstance as any;

    component.applyPreview('five_percent', 10, metricData, 70);
    fixture.detectChanges();

    const previewDots = Array.from(
      fixture.nativeElement.querySelectorAll('circle.store-point') as NodeListOf<SVGCircleElement>,
    );
    const storeTen = previewDots.find((point) =>
      point.querySelector('title')?.textContent?.includes('Store 10'),
    );
    const storeEleven = previewDots.find((point) =>
      point.querySelector('title')?.textContent?.includes('Store 11'),
    );
    expect(storeTen?.classList.contains('is-preview-affected')).toBeTrue();
    expect(storeEleven?.classList.contains('is-preview-affected')).toBeTrue();
  });

  it('rebuilds one group preview from multiple source stores in one metric', () => {
    const component = fixture.componentInstance as any;

    component.applyPreview('five_percent', 10, metricData, 70);
    component.applyPreview('five_percent', 11, metricData, 73);

    expect(component.previewSourceStoreIds('five_percent')).toEqual([10, 11]);

    const points = component.scatterPoints('five_percent', metricData) as Array<{
      storeId: number;
      deviation: number;
    }>;
    const byId = new Map(points.map((point) => [point.storeId, point]));
    expect(byId.get(10)?.deviation).toBeCloseTo(4, 6);
    expect(byId.get(11)?.deviation).toBeCloseTo(-1, 6);
  });

  it('resets all sandbox changes back to the initial state', () => {
    const component = fixture.componentInstance as any;

    component.applyPreview('five_percent', 10, metricData, 70);
    component.patchScenario('five_percent', {
      sourceDrafts: { 10: 70, 11: 73 },
    });

    expect(component.hasSandboxChanges('five_percent')).toBeTrue();

    component.resetAllSandbox();

    expect(component.hasSandboxChanges('five_percent')).toBeFalse();
    expect(component.previewSourceStoreIds('five_percent')).toEqual([]);

    const points = component.scatterPoints('five_percent', metricData) as Array<{
      storeId: number;
      deviation: number;
    }>;
    const byId = new Map(points.map((point) => [point.storeId, point]));
    expect(byId.get(10)?.deviation).toBeCloseTo(6, 6);
    expect(byId.get(11)?.deviation).toBeCloseTo(-3, 6);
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
