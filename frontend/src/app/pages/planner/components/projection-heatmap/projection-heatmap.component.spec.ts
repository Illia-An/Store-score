import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { getMetricConfig } from '../../../../core/models/metric.config';
import { fivePercentPlanResult } from '../testing/visualization.fixtures';
import { ProjectionHeatmapComponent } from './projection-heatmap.component';

describe('ProjectionHeatmapComponent (PR-E E2)', () => {
  let fixture: ComponentFixture<ProjectionHeatmapComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ProjectionHeatmapComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(ProjectionHeatmapComponent);
  });

  it('renders a single selected store row plus chain', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.metricConfig = getMetricConfig('five_percent');
    fixture.componentInstance.selectedStoreIds = [1];
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('.store-chips'))).toBeNull();

    const bodyRows = fixture.debugElement.queryAll(By.css('tbody tr'));
    expect(bodyRows[0].nativeElement.classList.contains('chain-row')).toBeTrue();
    expect((bodyRows[0].nativeElement.textContent as string).trim().startsWith('Chain')).toBeTrue();

    const storeHeaders = fixture.debugElement.queryAll(By.css('tbody tr:not(.chain-row) th'));
    expect(storeHeaders.map((h) => (h.nativeElement.textContent as string).trim())).toEqual(['1']);

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Chain');
    expect(text).toContain('70.0 %');
    expect(text).toContain('72.0 %');
  });

  it('does not render when metricConfig is missing', () => {
    fixture.componentInstance.planResult = fivePercentPlanResult;
    fixture.componentInstance.selectedStoreIds = [1];
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('.data-table'))).toBeNull();
  });
});
