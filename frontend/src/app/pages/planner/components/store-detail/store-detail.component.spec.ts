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

  it('renders five_percent store card with gap and monthly table', () => {
    fixture.componentInstance.planResult = {
      ...fivePercentPlanResult,
      monthly_change: { '1': { '1': 1, '2': 4 } },
    };
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.baseline = fivePercentBaseline;
    fixture.componentInstance.maxMonthlyImprove = 4;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Store 1');
    expect(text).toContain('5% Score');
    expect(text).toContain('68.0 %');
    expect(text).toContain('75.0 %');
    expect(text).toContain('7.0 % worse than chain target');
    expect(text).toContain('50.00%');
    expect(text).toContain('Monthly trajectory');
    expect(text).toContain('1/2024');
    expect(text).toContain('2/2024');
    expect(text).toContain('Worse than chain target, but improving');
    expect(text).toContain('Gap to Target — Store 1');
    expect(fixture.debugElement.query(By.css('app-store-gap-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('svg.gap-chart'))).not.toBeNull();
    expect(text).toContain('Improvement Pace — Store 1');
    expect(fixture.debugElement.query(By.css('app-store-improvement-pace-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('svg.pace-chart'))).not.toBeNull();
    expect(text).toContain('Monthly change vs Cap — Store 1');
    expect(text).toContain('1 month(s) at cap');
    expect(fixture.debugElement.query(By.css('app-store-monthly-cap-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('svg.cap-chart'))).not.toBeNull();
    expect(fixture.debugElement.queryAll(By.css('.change-bar.hit-cap')).length).toBe(1);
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
    expect(text).toContain('Projection heatmap');
    expect(fixture.debugElement.query(By.css('app-projection-heatmap'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('app-projection-heatmap .data-table'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('app-projection-heatmap .store-chips'))).toBeNull();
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
