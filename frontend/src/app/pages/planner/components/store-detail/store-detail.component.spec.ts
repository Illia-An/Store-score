import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

import { BaselineResponse } from '../../../../core/models/planning.models';
import { StoreDetailComponent } from './store-detail.component';
import { fivePercentPlanResult, ttsPlanResult } from '../testing/visualization.fixtures';

describe('StoreDetailComponent', () => {
  let fixture: ComponentFixture<StoreDetailComponent>;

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
      imports: [StoreDetailComponent, NoopAnimationsModule],
    }).compileComponents();

    fixture = TestBed.createComponent(StoreDetailComponent);
  });

  it('renders five_percent store card with remaining charts', () => {
    fixture.componentInstance.planResult = {
      ...fivePercentPlanResult,
      monthly_change: { '1': { '1': 1, '2': 4 } },
    };
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.baseline = fivePercentBaseline;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Store 1');
    expect(text).toContain('5% Score');
    expect(text).toContain('68.0 %');
    expect(text).toContain('75.0 %');
    expect(text).toContain('7.0 % worse than chain target');
    expect(text).toContain('50.00%');
    expect(text).not.toContain('Monthly trajectory');
    expect(text).not.toContain('Improvement Pace');
    expect(text).not.toContain('Monthly change vs Cap');
    expect(text).toContain('Worse than chain target, but improving');
    expect(text).toContain('plan vs chain vs baseline');
    expect(fixture.debugElement.query(By.css('app-store-plan-lens'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('svg.plan-lens-chart'))).not.toBeNull();
    expect(text).toContain('plan vs actual vs chain');
    expect(fixture.debugElement.query(By.css('app-store-plan-actual-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('svg.plan-actual-chart'))).not.toBeNull();
    expect(text).toContain('Gap to Target — Store 1');
    expect(fixture.debugElement.query(By.css('app-store-gap-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('svg.gap-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('app-store-improvement-pace-chart'))).toBeNull();
    expect(fixture.debugElement.query(By.css('app-store-monthly-cap-chart'))).toBeNull();
    expect(text).toContain('Store vs Target Band — Store 1');
    expect(fixture.debugElement.query(By.css('app-store-target-band-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('svg.band-chart'))).not.toBeNull();
    expect(text).toContain('Contribution Weight — Store 1');
    expect(fixture.debugElement.query(By.css('app-store-contribution-weight-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('svg.weight-chart'))).not.toBeNull();
    expect(text).toContain('Store 1 vs chain (%)');
    expect(fixture.debugElement.query(By.css('app-store-vs-chain-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('svg.comparison-chart'))).not.toBeNull();
    expect(text).toContain('Store 1 vs chain + monthly change (%)');
    expect(fixture.debugElement.query(By.css('app-store-combo-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('svg.combo-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('app-projection-heatmap'))).toBeNull();
  });

  it('renders TTS store with lower-is-better gap label', () => {
    fixture.componentInstance.planResult = ttsPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.baseline = {
      ...fivePercentBaseline,
      metric_id: 'tts',
      unit: 'min',
      direction: 'lower_is_better',
      chain_score: 6.2,
      stores: [{ store_id: 1, weight: 0.5, score: 6.2 }],
    };
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Time To Serve');
    expect(text).toContain('1.7 min worse than chain target');
    expect(text).toContain('Worse than chain target, but improving');
  });

  it('shows empty hint when store has no detail', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 999;
    fixture.componentInstance.baseline = fivePercentBaseline;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No detail available for this store.');
  });
});
