import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { fivePercentPlanResult, ttsPlanResult } from '../testing/visualization.fixtures';
import { StoreVsChainChartComponent } from './store-vs-chain-chart.component';

describe('StoreVsChainChartComponent', () => {
  let fixture: ComponentFixture<StoreVsChainChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StoreVsChainChartComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(StoreVsChainChartComponent);
  });

  it('renders store, chain, and target series for five_percent', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.detectChanges();

    const svg = fixture.debugElement.query(By.css('svg.comparison-chart'));
    expect(svg).not.toBeNull();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Store 1 vs chain (%)');
    expect(text).toContain('1/2024');
    expect(text).toContain('2/2024');
    expect(text).toContain('3/2024');
    expect(text).toContain('Target 75.0 %');
    expect(text).toContain('Store');
    expect(text).toContain('Chain');

    const storePath = fixture.debugElement.query(By.css('.store-line'));
    const chainPath = fixture.debugElement.query(By.css('.chain-line'));
    expect(storePath.attributes['d']).toMatch(/^M/);
    expect(chainPath.attributes['d']).toMatch(/^M/);

    // Store has 2 months → one segment; chain has 3 → continuous path.
    expect(storePath.attributes['d']).toContain('L');
    expect(fixture.debugElement.queryAll(By.css('.store-point')).length).toBe(2);
    expect(fixture.debugElement.queryAll(By.css('.chain-point')).length).toBe(3);
    expect(fixture.debugElement.query(By.css('.target-line'))).not.toBeNull();
  });

  it('renders TTS chart with lower-is-better target', () => {
    fixture.componentInstance.planResult = ttsPlanResult;
    fixture.componentInstance.storeId = 1;
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Store 1 vs chain (min)');
    expect(text).toContain('Target 4.5 min');
  });

  it('shows empty hint when store is missing', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.storeId = 999;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No store vs chain chart data.');
  });
});
