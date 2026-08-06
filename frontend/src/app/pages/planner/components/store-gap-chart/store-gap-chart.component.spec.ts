import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { BaselineResponse } from '../../../../core/models/planning.models';
import { fivePercentPlanResult, ttsPlanResult } from '../testing/visualization.fixtures';
import { StoreGapChartComponent } from './store-gap-chart.component';

describe('StoreGapChartComponent', () => {
  let fixture: ComponentFixture<StoreGapChartComponent>;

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
      imports: [StoreGapChartComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(StoreGapChartComponent);
  });

  it('renders gap bullet for five_percent worse-than-target', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.baseline = baseline;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Gap to Target — Store 1');
    expect(text).toContain('7.0 % worse than chain target');
    expect(text).toContain('Current 68.0 %');
    expect(text).toContain('Target 75.0 %');

    expect(fixture.debugElement.query(By.css('svg.gap-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('.current-marker'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('.target-marker'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('.chart-wrap.worse'))).not.toBeNull();
  });

  it('renders TTS better-than-target state', () => {
    fixture.componentInstance.planResult = ttsPlanResult;
    fixture.componentInstance.storeId = 2;
    fixture.componentInstance.baseline = {
      ...baseline,
      metric_id: 'tts',
      unit: 'min',
      direction: 'lower_is_better',
      stores: [{ store_id: 2, weight: 0.3, score: 4.0 }],
    };
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('0.5 min better than chain target');
    expect(fixture.debugElement.query(By.css('.chart-wrap.better'))).not.toBeNull();
  });

  it('shows empty hint when store missing', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 999;
    fixture.componentInstance.baseline = baseline;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No gap data for this store.');
  });
});
