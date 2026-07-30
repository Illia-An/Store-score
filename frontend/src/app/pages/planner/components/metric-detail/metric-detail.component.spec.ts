import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

import { MetricDetailComponent } from '../metric-detail/metric-detail.component';
import { fivePercentPlanResult, ttsPlanResult } from '../testing/visualization.fixtures';

describe('MetricDetailComponent', () => {
  describe('Test 2 — metric detail direction labels', () => {
    it('five_percent shows Required Increase', async () => {
      await TestBed.configureTestingModule({
        imports: [MetricDetailComponent, NoopAnimationsModule],
      }).compileComponents();

      const fixture = TestBed.createComponent(MetricDetailComponent);
      fixture.componentInstance.planResult = fivePercentPlanResult;
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('5% Score');
      expect(text).toContain('Required Increase');
      expect(text).toContain('+5.0 %');
      expect(text).not.toContain('Required Reduction');
    });

    it('tts shows Required Reduction', async () => {
      await TestBed.configureTestingModule({
        imports: [MetricDetailComponent, NoopAnimationsModule],
      }).compileComponents();

      const fixture = TestBed.createComponent(MetricDetailComponent);
      fixture.componentInstance.planResult = ttsPlanResult;
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('Time To Serve');
      expect(text).toContain('Required Reduction');
      expect(text).toContain('1.7 min');
      expect(text).not.toContain('Required Increase');
    });
  });
});
