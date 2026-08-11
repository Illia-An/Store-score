import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';

import { BaselineResponse } from '../../../../core/models/planning.models';
import { fivePercentPlanResult, ttsPlanResult } from '../testing/visualization.fixtures';
import { StorePlanLensComponent } from './store-plan-lens.component';

describe('StorePlanLensComponent', () => {
  let fixture: ComponentFixture<StorePlanLensComponent>;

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
      imports: [StorePlanLensComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(StorePlanLensComponent);
  });

  it('renders Store / Chain / Baseline lens with required colors metadata', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.baseline = fivePercentBaseline;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Store 1 — plan vs chain vs baseline');
    expect(text).toContain('Higher is better');
    expect(text).toContain('Store');
    expect(text).toContain('Chain');
    expect(text).toContain('Baseline (actual)');
    expect(fixture.debugElement.query(By.css('svg.plan-lens-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('path.store-line'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('path.chain-line'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('path.baseline-line'))).not.toBeNull();
  });

  it('does not draw baseline (actual) into future months beyond reference', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.baseline = fivePercentBaseline;
    fixture.detectChanges();

    // One baseline point for reference month only (3 aligned periods in fixture).
    expect(fixture.debugElement.queryAll(By.css('circle.baseline-point')).length).toBe(1);
  });

  it('draws baseline points for each source-backed month when actualByPeriod is set', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.baseline = fivePercentBaseline;
    fixture.componentInstance.actualByPeriod = {
      '2024-1': 67,
      '2024-2': 69,
    };
    fixture.detectChanges();

    expect(fixture.debugElement.queryAll(By.css('circle.baseline-point')).length).toBe(2);
  });

  it('shows empty state when planner has not been run', () => {
    fixture.componentInstance.planResult = null;
    fixture.componentInstance.storeId = 1;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Oops — try to run planner');
    expect(fixture.debugElement.query(By.css('a[routerLink="/"]'))).not.toBeNull();
  });

  it('shows TTS direction for lower-is-better metric', () => {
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
