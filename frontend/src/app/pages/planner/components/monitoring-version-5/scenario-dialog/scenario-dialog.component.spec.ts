import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

import { MetricMonitoringInsights } from '../../../../../core/models/monitoring.models';
import { fivePercentPlanResult } from '../../testing/visualization.fixtures';
import { ScenarioDialogComponent, ScenarioDialogData } from './scenario-dialog.component';

describe('ScenarioDialogComponent', () => {
  let fixture: ComponentFixture<ScenarioDialogComponent>;
  let onPreview: jasmine.Spy<(draft: number | null) => void>;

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

  function buildData(overrides: Partial<ScenarioDialogData> = {}): ScenarioDialogData {
    onPreview = jasmine.createSpy('onPreview');
    return {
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
      initialDraft: null,
      scenario: {
        sourceDrafts: {},
        excludedStoreIds: [],
        sourceOnlyStoreIds: [],
        viewMode: 'preview',
        previewedSourceIds: [],
        previewShiftsByStore: {},
      },
      knobs: { floor: 0, ceiling: 100, maxMonthlyImprove: 5 },
      onScenarioPatch: jasmine.createSpy('onScenarioPatch'),
      onPreview,
      onRebuildScenarioPreview: jasmine.createSpy('onRebuildScenarioPreview'),
      onClearScenarioStore: jasmine.createSpy('onClearScenarioStore'),
      onResetScenario: jasmine.createSpy('onResetScenario'),
      ...overrides,
    };
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ScenarioDialogComponent, NoopAnimationsModule],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: buildData() },
        { provide: MatDialogRef, useValue: { close: jasmine.createSpy('close') } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ScenarioDialogComponent);
    fixture.detectChanges();
  });

  it('shows Level 1 with lens and estimate vs actual table in preview mode', () => {
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Recalculate');
    expect(text).toContain('Estimate vs actual');
    expect(text).toContain('View mode preview');
    expect(text).toContain('Last-month estimate uses the sandbox draft');
    expect(text).toContain('Plan vs actual');
    expect(fixture.nativeElement.querySelector('app-monitoring-plan-actual-lens')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('table.plan-actual-table')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.view-mode-toggle')).toBeNull();
    expect(fixture.nativeElement.querySelector('.list-scroll-panel')).toBeNull();
  });

  it('calls onPreview when Recalculate is clicked', () => {
    fixture.componentInstance.draftValue = 70;
    fixture.detectChanges();

    const btn = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((b) => b.textContent?.includes('Recalculate'));
    expect(btn).toBeDefined();
    btn!.click();

    expect(onPreview).toHaveBeenCalledWith(70);
  });

  it('shows excluded section with correct caption when stores are excluded', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [ScenarioDialogComponent, NoopAnimationsModule],
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: buildData({
            scenario: {
              sourceDrafts: {},
              excludedStoreIds: [11],
              sourceOnlyStoreIds: [],
              viewMode: 'preview',
              previewedSourceIds: [],
              previewShiftsByStore: {},
            },
          }),
        },
        { provide: MatDialogRef, useValue: { close: jasmine.createSpy('close') } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ScenarioDialogComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Excluded (1)');
    expect(text).toContain('Do not receive from the pool');
    expect(text).not.toContain('do not give or receive');
  });
});
