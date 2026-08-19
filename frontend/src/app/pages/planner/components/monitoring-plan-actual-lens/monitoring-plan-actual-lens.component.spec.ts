import { ComponentFixture, TestBed } from '@angular/core/testing';

import { fivePercentPlanResult, ttsPlanResult } from '../testing/visualization.fixtures';
import { MonitoringPlanActualLensComponent } from './monitoring-plan-actual-lens.component';

describe('MonitoringPlanActualLensComponent', () => {
  let fixture: ComponentFixture<MonitoringPlanActualLensComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MonitoringPlanActualLensComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(MonitoringPlanActualLensComponent);
    fixture.componentInstance.metricId = 'five_percent';
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.metricInsights = {
      target: 75,
      required_change: 5,
      chain: { planned_at_as_of: 70, actual_at_as_of: 67, gap_to_target: 5, on_track: false },
      band: null,
      stores: [
        {
          store_id: 1,
          latest: {
            planned: 70,
            actual: 67,
            deviation: -3,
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
        best_on_plan: [2],
        worst_on_plan: [1],
        top_contributors: [],
        top_detractors: [],
      },
      summary: {
        stores_evaluated: 1,
        stores_behind_plan: 0,
        stores_ahead_of_plan: 0,
        stores_outside_band: 0,
        stores_insufficient_history: 1,
      },
    };
    fixture.componentInstance.insights = {
      reference_year: 2024,
      reference_month: 1,
      as_of_year: 2024,
      as_of_month: 1,
      plan_context: { n_months: 2, months_with_actual: 1 },
      metrics: { five_percent: fixture.componentInstance.metricInsights },
    };
    fixture.detectChanges();
  });

  it('defaults to worst-on-plan store and draws plan vs actual gap', () => {
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Plan vs actual (gap at as of)');
    expect(text).toContain('Store 1');
    expect(text).toContain('as of gap');
    expect(fixture.nativeElement.querySelector('svg.gap-chart')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('circle.plan-point').length).toBeGreaterThan(0);
    expect(fixture.nativeElement.querySelector('line.gap-connector')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('line.gap-connector').style.stroke).toBe('rgb(198, 40, 40)');
    expect(fixture.componentInstance.activeStoreId).toBe(1);
  });

  it('colors a TTS gap green when actual minutes are below plan', () => {
    fixture.componentInstance.metricId = 'tts';
    fixture.componentInstance.planResult = ttsPlanResult;
    fixture.componentInstance.metricInsights = {
      ...fixture.componentInstance.metricInsights!,
      stores: [
        {
          store_id: 1,
          latest: {
            planned: 6.0,
            actual: 5.0,
            deviation: 1.0,
            trend_deviation: 0,
            trend_months_used: 3,
            outside_band: false,
            severity: 0,
          },
          merit: null,
          signal: 'ahead_of_plan',
        },
      ],
      rankings: {
        best_on_plan: [1],
        worst_on_plan: [],
        top_contributors: [],
        top_detractors: [],
      },
    };
    fixture.componentInstance.insights = {
      ...fixture.componentInstance.insights!,
      metrics: { tts: fixture.componentInstance.metricInsights },
    };
    fixture.detectChanges();

    const connector = fixture.nativeElement.querySelector('line.gap-connector') as SVGLineElement;
    expect(connector).not.toBeNull();
    expect(connector.style.stroke).toBe('rgb(46, 125, 50)');
  });

  it('uses storeId input and hides the picker', () => {
    fixture.componentInstance.storeId = 2;
    fixture.componentInstance.hidePicker = true;
    fixture.detectChanges();
    expect(fixture.componentInstance.activeStoreId).toBe(2);
    expect(fixture.nativeElement.querySelector('select')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Store 2');
  });

  it('switches store from the picker', () => {
    const select = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    select.value = '2';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedStoreId).toBe(2);
    expect(fixture.nativeElement.textContent).toContain('Store 2');
  });
});
