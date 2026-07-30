import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { MetricChartComponent } from '../metric-chart/metric-chart.component';
import { fivePercentPlanResult } from '../testing/visualization.fixtures';

describe('MetricChartComponent', () => {
  let fixture: ComponentFixture<MetricChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MetricChartComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(MetricChartComponent);
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.detectChanges();
  });

  describe('Test 3 — metric chart trajectory', () => {
    it('renders trajectory with month indices displayed', () => {
      const svg = fixture.debugElement.query(By.css('svg.trajectory-chart'));
      expect(svg).not.toBeNull();

      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('Chain trajectory (%)');
      expect(text).toContain('0');
      expect(text).toContain('1');
      expect(text).toContain('2');
      expect(text).toContain('70.0 %');
      expect(text).toContain('71.0 %');
      expect(text).toContain('74.0 %');
      expect(text).toContain('Target 75.0 %');

      const path = fixture.debugElement.query(By.css('.trajectory-line'));
      expect(path).not.toBeNull();
      expect(path.attributes['d']).toMatch(/^M/);
    });
  });
});
