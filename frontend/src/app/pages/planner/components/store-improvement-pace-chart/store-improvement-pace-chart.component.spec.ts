import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { fivePercentPlanResult, ttsPlanResult } from '../testing/visualization.fixtures';
import { StoreImprovementPaceChartComponent } from './store-improvement-pace-chart.component';

describe('StoreImprovementPaceChartComponent', () => {
  let fixture: ComponentFixture<StoreImprovementPaceChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StoreImprovementPaceChartComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(StoreImprovementPaceChartComponent);
  });

  it('renders step pace chart with total planned change', () => {
    fixture.componentInstance.planResult = {
      ...fivePercentPlanResult,
      monthly_change: { '1': { '1': 1.0, '2': 2.0 } },
    };
    fixture.componentInstance.storeId = 1;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Improvement Pace — Store 1');
    expect(text).toContain('Total planned Δ');
    expect(text).toContain('+3.0 %');
    expect(text).toContain('1/2024');

    expect(fixture.debugElement.query(By.css('svg.pace-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('.step-line')).attributes['d']).toMatch(/^M/);
    expect(fixture.debugElement.queryAll(By.css('.pace-point')).length).toBe(2);
  });

  it('renders TTS pace chart', () => {
    fixture.componentInstance.planResult = {
      ...ttsPlanResult,
      monthly_change: { '1': { '1': 0.3, '2': 0.5 } },
    };
    fixture.componentInstance.storeId = 1;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Improvement Pace — Store 1');
    expect(fixture.debugElement.queryAll(By.css('.pace-point')).length).toBe(2);
  });

  it('shows empty hint when no monthly change', () => {
    fixture.componentInstance.planResult = {
      ...fivePercentPlanResult,
      monthly_change: {},
    };
    fixture.componentInstance.storeId = 1;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No improvement pace data for this store.');
  });
});
