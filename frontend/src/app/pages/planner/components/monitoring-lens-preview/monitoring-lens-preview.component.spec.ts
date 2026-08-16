import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter, Router } from '@angular/router';

import { MetricMonitoringInsights } from '../../../../core/models/monitoring.models';
import { MonitoringLensPreviewComponent } from './monitoring-lens-preview.component';

describe('MonitoringLensPreviewComponent', () => {
  let fixture: ComponentFixture<MonitoringLensPreviewComponent>;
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
      worst_on_plan: [34],
      top_contributors: [10],
      top_detractors: [],
    },
    summary: {
      stores_evaluated: 2,
      stores_behind_plan: 0,
      stores_ahead_of_plan: 1,
      stores_outside_band: 0,
      stores_insufficient_history: 1,
    },
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MonitoringLensPreviewComponent, NoopAnimationsModule],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(MonitoringLensPreviewComponent);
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
    fixture.detectChanges();
  });

  it('renders the ordered lens titles without replacing the original card copy', () => {
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Plan monitoring (lens preview)');
    expect(text).toContain('Evaluation window');
    expect(text).toContain('Signal mix');
    expect(text).toContain('Chain vs plan');
    expect(text).toContain('Deviation distribution');
    expect(text).toContain('Off-plan stores');
    expect(text).toContain('Network movers');
    expect(text).toContain('Deviation vs merit');
    expect(text).toContain('Store detail');
    expect(text).toContain('Plan vs actual (gap at as of)');
    expect(text).toContain('1 of 6 months have actuals');
    expect(text).toContain('Short history is not missing data');
  });

  it('draws histogram and signal mix from the same insights payload', () => {
    expect(fixture.nativeElement.querySelector('svg.mix-chart')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('svg.histogram-chart')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('circle.scatter-point').length).toBe(1);
  });

  it('navigates to the store page from a table row', () => {
    const navigate = spyOn(router, 'navigate');
    const row = fixture.nativeElement.querySelector('tr.clickable-row') as HTMLTableRowElement;
    row.click();
    expect(navigate).toHaveBeenCalledWith(['/store'], { queryParams: { storeId: 34 } });
  });
});
