import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { fivePercentPlanResult, ttsPlanResult } from '../testing/visualization.fixtures';
import { StoreMonthlyCapChartComponent } from './store-monthly-cap-chart.component';

describe('StoreMonthlyCapChartComponent', () => {
  let fixture: ComponentFixture<StoreMonthlyCapChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StoreMonthlyCapChartComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(StoreMonthlyCapChartComponent);
  });

  it('renders bars with cap line and highlights months at cap', () => {
    fixture.componentInstance.planResult = {
      ...fivePercentPlanResult,
      monthly_change: { '1': { '1': 1.0, '2': 4.0 } },
    };
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.maxMonthlyImprove = 4;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Monthly change vs Cap — Store 1');
    expect(text).toContain('Cap +4.0 %');
    expect(text).toContain('1 month(s) at cap');
    expect(text).toContain('1/2024');

    expect(fixture.debugElement.query(By.css('svg.cap-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('.cap-line'))).not.toBeNull();
    expect(fixture.debugElement.queryAll(By.css('.change-bar')).length).toBe(2);
    expect(fixture.debugElement.queryAll(By.css('.change-bar.hit-cap')).length).toBe(1);
  });

  it('renders TTS cap chart', () => {
    fixture.componentInstance.planResult = {
      ...ttsPlanResult,
      monthly_change: { '1': { '1': 0.3, '2': 0.35 } },
    };
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.maxMonthlyImprove = 0.35;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Monthly change vs Cap — Store 1');
    expect(fixture.debugElement.queryAll(By.css('.change-bar.hit-cap')).length).toBe(1);
  });

  it('shows empty hint when cap is missing', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.componentInstance.maxMonthlyImprove = null;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'No monthly change vs cap data for this store.',
    );
  });
});
