import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { fivePercentPlanResult, ttsPlanResult } from '../testing/visualization.fixtures';
import { StoreComboChartComponent } from './store-combo-chart.component';

describe('StoreComboChartComponent', () => {
  let fixture: ComponentFixture<StoreComboChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StoreComboChartComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(StoreComboChartComponent);
  });

  it('renders paired bars, target line, and monthly-change markers', () => {
    fixture.componentInstance.planResult = {
      ...fivePercentPlanResult,
      monthly_change: { '1': { '1': 1.0, '2': 2.0 } },
    };
    fixture.componentInstance.storeId = 1;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Store 1 vs chain + monthly change (%)');
    expect(text).toContain('Store');
    expect(text).toContain('Chain');
    expect(text).toContain('Target');
    expect(text).toContain('Monthly change');
    expect(text).toContain('Target 75.0 %');
    expect(text).toContain('1/2024');

    expect(fixture.debugElement.query(By.css('svg.combo-chart'))).not.toBeNull();
    expect(fixture.debugElement.queryAll(By.css('.store-bar')).length).toBe(2);
    expect(fixture.debugElement.queryAll(By.css('.chain-bar')).length).toBe(3);
    expect(fixture.debugElement.query(By.css('.target-line'))).not.toBeNull();
    expect(fixture.debugElement.queryAll(By.css('.change-point')).length).toBe(2);
    expect(fixture.debugElement.query(By.css('.change-line')).attributes['d']).toMatch(/^M/);
  });

  it('renders TTS combo chart', () => {
    fixture.componentInstance.planResult = {
      ...ttsPlanResult,
      monthly_change: { '1': { '1': 0.3, '2': 0.5 } },
    };
    fixture.componentInstance.storeId = 1;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Store 1 vs chain + monthly change (min)');
    expect(text).toContain('Target 4.5 min');
  });

  it('shows empty hint when store missing', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 999;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No combo chart data.');
  });
});
