import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

import { fivePercentPlanResult } from '../testing/visualization.fixtures';
import { StoreDashboardComponent } from './store-dashboard.component';

describe('StoreDashboardComponent', () => {
  let fixture: ComponentFixture<StoreDashboardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StoreDashboardComponent, NoopAnimationsModule],
    }).compileComponents();

    fixture = TestBed.createComponent(StoreDashboardComponent);
  });

  it('renders metric rows for a store before plan', () => {
    fixture.componentInstance.storeId = 108;
    fixture.componentInstance.referenceYear = 2024;
    fixture.componentInstance.referenceMonth = 1;
    fixture.componentInstance.nMonths = 2;
    fixture.componentInstance.baseline = {
      reference_year: 2024,
      reference_month: 1,
      metric_id: 'five_percent',
      unit: '%',
      direction: 'higher_is_better',
      chain_score: 70,
      weighting: 'equal',
      stores: [{ store_id: 108, weight: 0.5, score: 68 }],
      summary: { stores_with_score: 1, stores_total: 1 },
    };
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Store 108');
    expect(text).toContain('5% Score');
    expect(text).toContain('Time To Serve');
    expect(text).toContain('68.0 %');
  });

  it('renders store projection estimates', () => {
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.referenceYear = 2024;
    fixture.componentInstance.referenceMonth = 1;
    fixture.componentInstance.multiMetricResult = {
      reference_year: 2024,
      reference_month: 1,
      n_months: 1,
      metrics: {
        five_percent: {
          ...fivePercentPlanResult,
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
    expect(text).toContain('72.0 %');
    expect(text).not.toContain('Metric structure is ready');
  });
});
