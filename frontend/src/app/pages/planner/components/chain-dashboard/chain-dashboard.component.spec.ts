import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

import { fivePercentPlanResult } from '../testing/visualization.fixtures';
import { ChainDashboardComponent } from './chain-dashboard.component';

describe('ChainDashboardComponent', () => {
  let fixture: ComponentFixture<ChainDashboardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ChainDashboardComponent, NoopAnimationsModule],
    }).compileComponents();

    fixture = TestBed.createComponent(ChainDashboardComponent);
  });

  it('renders metric rows and empty estimates before plan', () => {
    fixture.componentInstance.referenceYear = 2024;
    fixture.componentInstance.referenceMonth = 1;
    fixture.componentInstance.nMonths = 2;
    fixture.componentInstance.metricsOverview = {
      reference_year: 2024,
      reference_month: 1,
      ref: [2024, 1],
      metrics: {
        five_percent: {
          value: 70,
          unit: '%',
          direction: 'higher_is_better',
          weighting: 'equal',
        },
      },
    };
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Dashboard');
    expect(text).toContain('5% Score');
    expect(text).toContain('Time To Serve');
    expect(text).toContain('estimate');
    expect(text).toContain('actual');
    expect(text).toContain('70.0 %');
  });

  it('renders plan estimates from chain_trajectory', () => {
    fixture.componentInstance.referenceYear = 2024;
    fixture.componentInstance.referenceMonth = 1;
    fixture.componentInstance.multiMetricResult = {
      reference_year: 2024,
      reference_month: 1,
      n_months: 1,
      metrics: {
        five_percent: {
          ...fivePercentPlanResult,
          chain_trajectory: [
            { year: 2024, month: 1, score: 70 },
            { year: 2024, month: 2, score: 71 },
          ],
          projections: [
            {
              store_id: 1,
              months: [
                { year: 2024, month: 1, score: 68 },
                { year: 2024, month: 2, score: 72 },
              ],
            },
          ],
        },
      },
    };
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('71.0 %');
    expect(text).not.toContain('Metric structure is ready');
  });
});
