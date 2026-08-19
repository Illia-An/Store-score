import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

import { MetricMonitoringInsights } from '../../../../../core/models/monitoring.models';
import { fivePercentPlanResult } from '../../testing/visualization.fixtures';
import {
  StoreDetailDialogComponent,
  StoreDetailDialogData,
} from './store-detail-dialog.component';

describe('StoreDetailDialogComponent', () => {
  let fixture: ComponentFixture<StoreDetailDialogComponent>;
  let onScenarioPatch: jasmine.Spy<(patch: Partial<{ excludedStoreIds: number[]; sourceOnlyStoreIds: number[] }>) => void>;

  const metricData: MetricMonitoringInsights = {
    target: 75,
    required_change: 5,
    chain: { planned_at_as_of: 72, actual_at_as_of: 71, gap_to_target: 4, on_track: false },
    band: { mean: 0, std: 2, low: -4, high: 4 },
    stores: [
      {
        store_id: 10,
        latest: {
          planned: 70,
          actual: 76,
          deviation: 6,
          trend_deviation: 1,
          trend_months_used: 3,
          outside_band: false,
          severity: 0.5,
        },
        merit: { value: 0.03, share: 0.2, planned_merit: 0.01, gap_vs_plan: 0.02 },
        signal: 'ahead_of_plan',
      },
      {
        store_id: 11,
        latest: {
          planned: 72,
          actual: 69,
          deviation: -3,
          trend_deviation: -0.4,
          trend_months_used: 3,
          outside_band: false,
          severity: 0.2,
        },
        merit: { value: -0.01, share: null, planned_merit: 0.01, gap_vs_plan: -0.02 },
        signal: 'behind_plan',
      },
    ],
    rankings: {
      best_on_plan: [10],
      worst_on_plan: [11],
      top_contributors: [10],
      top_detractors: [11],
    },
    summary: {
      stores_evaluated: 2,
      stores_behind_plan: 1,
      stores_ahead_of_plan: 1,
      stores_outside_band: 0,
      stores_insufficient_history: 0,
    },
  };

  function openDialog(overrides: Partial<StoreDetailDialogData> = {}): StoreDetailDialogComponent {
    onScenarioPatch = jasmine.createSpy('onScenarioPatch');
    const data: StoreDetailDialogData = {
      metricId: 'five_percent',
      storeId: 10,
      insights: {
        reference_year: 2024,
        reference_month: 6,
        as_of_year: 2024,
        as_of_month: 6,
        plan_context: { n_months: 6, months_with_actual: 1 },
        metrics: { five_percent: metricData },
      },
      metricInsights: metricData,
      planResult: {
        ...fivePercentPlanResult,
        projections: [
          {
            store_id: 10,
            months: [
              { year: 2024, month: 6, score: 70 },
              { year: 2024, month: 7, score: 72 },
            ],
          },
          {
            store_id: 11,
            months: [
              { year: 2024, month: 6, score: 72 },
              { year: 2024, month: 7, score: 71 },
            ],
          },
        ],
      },
      storeActualByMetricPeriod: null,
      initialDraft: 70,
      initialPreviewDraft: null,
      scenario: {
        sourceDrafts: { 10: 70, 11: 73 },
        excludedStoreIds: [],
        sourceOnlyStoreIds: [],
        viewMode: 'preview',
        previewedSourceIds: [],
        previewShiftsByStore: {},
      },
      knobs: { floor: 0, ceiling: 100, maxMonthlyImprove: 5 },
      onScenarioPatch,
      onPreview: () => {},
      onRebuildScenarioPreview: () => {},
      onClearScenarioStore: () => {},
      onResetScenario: () => {},
      ...overrides,
    };

    TestBed.configureTestingModule({
      imports: [StoreDetailDialogComponent, NoopAnimationsModule],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close: () => {} } },
      ],
    });

    fixture = TestBed.createComponent(StoreDetailDialogComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  it('excludes all active scenario source stores even before preview redistribution', () => {
    const component = openDialog();

    expect(component.activeScenarioSourceStoreIds).toEqual([10, 11]);

    component.excludeSelectedSourcesFromPool();
    fixture.detectChanges();

    expect(onScenarioPatch).toHaveBeenCalledWith({
      sourceOnlyStoreIds: [10, 11],
      excludedStoreIds: [10, 11],
    });
    expect(component.excludedRows.map((row) => row.storeId)).toEqual([10, 11]);
  });
});
