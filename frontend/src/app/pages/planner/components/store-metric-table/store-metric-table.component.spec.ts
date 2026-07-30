import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';

import { StoreMetricTableComponent } from '../store-metric-table/store-metric-table.component';
import { multiMetricPlanResult } from '../testing/visualization.fixtures';

describe('StoreMetricTableComponent', () => {
  let fixture: ComponentFixture<StoreMetricTableComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StoreMetricTableComponent, NoopAnimationsModule],
    }).compileComponents();

    fixture = TestBed.createComponent(StoreMetricTableComponent);
    fixture.componentInstance.planResult = multiMetricPlanResult;
    fixture.detectChanges();
  });

  describe('Test 4 — store table with multiple metrics', () => {
    it('renders each store with five_percent and tts trajectories', () => {
      const text = fixture.nativeElement.textContent as string;

      expect(text).toContain('Store');
      expect(text).toContain('Metric');
      expect(text).toContain('Current → Target → Final');

      expect(text).toContain('1');
      expect(text).toContain('2');

      expect(text).toContain('5% Score');
      expect(text).toContain('70.0 % → 75.0 % → 72.0 %');
      expect(text).toContain('6.0 min → 4.5 min → 5.2 min');

      expect(text).toContain('Time To Serve');
      expect(text).toContain('6.5 min → 4.5 min → 4.4 min');
    });
  });
});
