import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { MonitoringNetworkChartComponent } from './monitoring-network-chart.component';

describe('MonitoringNetworkChartComponent', () => {
  let fixture: ComponentFixture<MonitoringNetworkChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MonitoringNetworkChartComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(MonitoringNetworkChartComponent);
    fixture.componentInstance.metricId = 'five_percent';
    fixture.componentInstance.insights = {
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
            trend_deviation: -2,
            trend_months_used: 3,
            outside_band: true,
            severity: 2,
          },
          merit: { value: -0.09, share: -0.3, planned_merit: 0.01, gap_vs_plan: -0.1 },
          signal: 'behind_plan',
        },
      ],
      rankings: {
        best_on_plan: [10],
        worst_on_plan: [34],
        top_contributors: [10],
        top_detractors: [34],
      },
      summary: {
        stores_evaluated: 2,
        stores_behind_plan: 1,
        stores_ahead_of_plan: 1,
        stores_outside_band: 0,
        stores_insufficient_history: 0,
      },
    };
    fixture.detectChanges();
  });

  it('renders scatter and bar charts', () => {
    expect(fixture.nativeElement.querySelector('svg.scatter-chart')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('circle.scatter-point').length).toBe(2);
    expect(fixture.nativeElement.textContent).toContain('Deviation vs merit');
    expect(fixture.nativeElement.textContent).toContain('Worst on plan');
  });
});
