import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';

import { BaselineResponse } from '../../../../core/models/planning.models';
import { fivePercentPlanResult, ttsPlanResult } from '../testing/visualization.fixtures';
import { StorePlanActualChartComponent } from './store-plan-actual-chart.component';

describe('StorePlanActualChartComponent', () => {
  let fixture: ComponentFixture<StorePlanActualChartComponent>;

  const fivePercentBaseline: BaselineResponse = {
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
      imports: [StorePlanActualChartComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(StorePlanActualChartComponent);
  });

  it('renders plan bars, actual bars, and chain line', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.baseline = fivePercentBaseline;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Store 1 — plan vs actual vs chain');
    expect(text).toContain('Higher is better');
    expect(text).toContain('Store (plan)');
    expect(text).toContain('Actual');
    expect(text).toContain('Chain');
    expect(fixture.debugElement.query(By.css('svg.plan-actual-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('rect.store-bar'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('rect.actual-bar'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('path.chain-line'))).not.toBeNull();
  });

  it('does not draw actual into future months beyond reference', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.baseline = fivePercentBaseline;
    fixture.detectChanges();

    // One actual bar for reference month only (3 aligned periods in fixture).
    expect(fixture.debugElement.queryAll(By.css('rect.actual-bar')).length).toBe(1);
  });

  it('draws actual bars for each source-backed month when actualByPeriod is set', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.baseline = fivePercentBaseline;
    fixture.componentInstance.actualByPeriod = {
      '2024-1': 67,
      '2024-2': 69,
    };
    fixture.detectChanges();

    expect(fixture.debugElement.queryAll(By.css('rect.actual-bar')).length).toBe(2);
  });

  it('shows empty state without plan', () => {
    fixture.componentInstance.planResult = null;
    fixture.componentInstance.storeId = 1;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Oops — try to run planner');
  });

  it('shows TTS direction', () => {
    fixture.componentInstance.planResult = ttsPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.baseline = {
      ...fivePercentBaseline,
      metric_id: 'tts',
      unit: 'min',
      direction: 'lower_is_better',
      chain_score: 6.2,
      stores: [{ store_id: 1, weight: 0.5, score: 6.0 }],
    };
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Lower is better');
    expect(text).toContain('(min)');
  });
});
