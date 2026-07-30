import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

import { MetricOverviewComponent } from '../metric-overview/metric-overview.component';
import { multiMetricPlanResult } from '../testing/visualization.fixtures';

describe('MetricOverviewComponent', () => {
  let fixture: ComponentFixture<MetricOverviewComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MetricOverviewComponent, NoopAnimationsModule],
    }).compileComponents();

    fixture = TestBed.createComponent(MetricOverviewComponent);
    fixture.componentInstance.planResult = multiMetricPlanResult;
    fixture.detectChanges();
  });

  describe('Test 1 — metric overview renders both metrics', () => {
    it('shows labels, units, and values for five_percent and tts', () => {
      const text = fixture.nativeElement.textContent as string;

      expect(text).toContain('5% Score');
      expect(text).toContain('70.0 %');
      expect(text).toContain('75.0 %');
      expect(text).toContain('74.0 %');
      expect(text).toContain('Required Increase');
      expect(text).toContain('+5.0 %');

      expect(text).toContain('Time To Serve');
      expect(text).toContain('6.2 min');
      expect(text).toContain('4.5 min');
      expect(text).toContain('4.4 min');
      expect(text).toContain('Required Reduction');
      expect(text).toContain('1.7 min');
    });
  });
});
