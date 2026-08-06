import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { fivePercentPlanResult, ttsPlanResult } from '../testing/visualization.fixtures';
import { StoreTargetBandChartComponent } from './store-target-band-chart.component';

describe('StoreTargetBandChartComponent', () => {
  let fixture: ComponentFixture<StoreTargetBandChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StoreTargetBandChartComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(StoreTargetBandChartComponent);
  });

  it('renders store line, target, gap band, and closing trend', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Store vs Target Band — Store 1');
    expect(text).toContain('Gap closing toward target');
    expect(text).toContain('Target 75.0 %');
    expect(text).toContain('70.0 %');
    expect(text).toContain('72.0 %');

    expect(fixture.debugElement.query(By.css('svg.band-chart'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('.gap-band')).attributes['d']).toMatch(/^M/);
    expect(fixture.debugElement.query(By.css('.store-line')).attributes['d']).toMatch(/^M/);
    expect(fixture.debugElement.query(By.css('.target-line'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('.chart-wrap.closing'))).not.toBeNull();
  });

  it('renders TTS band chart', () => {
    fixture.componentInstance.planResult = ttsPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Store vs Target Band — Store 1');
    expect(fixture.nativeElement.textContent).toContain('Target 4.5 min');
  });

  it('shows empty hint when store missing', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 999;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No target band data for this store.');
  });
});
