import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { BaselineResponse } from '../../../../core/models/planning.models';
import { StoreContributionWeightChartComponent } from './store-contribution-weight-chart.component';

describe('StoreContributionWeightChartComponent', () => {
  let fixture: ComponentFixture<StoreContributionWeightChartComponent>;

  const baseline: BaselineResponse = {
    reference_year: 2024,
    reference_month: 1,
    metric_id: 'five_percent',
    unit: '%',
    direction: 'higher_is_better',
    chain_score: 70,
    weighting: 'equal',
    stores: [
      { store_id: 1, weight: 0.5, score: 68 },
      { store_id: 2, weight: 0.5, score: 72 },
    ],
    summary: { stores_with_score: 2, stores_total: 2 },
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StoreContributionWeightChartComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(StoreContributionWeightChartComponent);
  });

  it('renders weight KPI and stacked share bar', () => {
    fixture.componentInstance.baseline = baseline;
    fixture.componentInstance.storeId = 1;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Contribution Weight — Store 1');
    expect(text).toContain('50.00% of chain');
    expect(text).toContain('Rank 1 of 2 by weight');
    expect(text).toContain('This store');
    expect(text).toContain('Rest of chain');

    expect(fixture.debugElement.query(By.css('svg.weight-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('.store-share'))).not.toBeNull();
  });

  it('shows empty hint when store missing', () => {
    fixture.componentInstance.baseline = baseline;
    fixture.componentInstance.storeId = 999;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No contribution weight for this store.');
  });
});
