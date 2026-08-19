import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';

import { directionLabel, getMetricConfig } from '../../core/models/metric.config';
import {
  BaselineResponse,
  filterStoreProjections,
  getPlannedMetricResults,
  MetricPlanResult,
  MultiMetricPlanResult,
  PlanResponse,
  ReferencePeriods,
} from '../../core/models/planning.models';
import { PlanningApiService } from '../../core/services/planning-api.service';
import { PlannerSessionService } from '../../core/services/planner-session.service';
import { PlannerComponent } from './planner.component';
import { routes } from '../../app.routes';

describe('PlannerComponent', () => {
  let fixture: ComponentFixture<PlannerComponent>;
  let component: PlannerComponent;
  let session: PlannerSessionService;
  let api: jasmine.SpyObj<PlanningApiService>;

  const referencePeriods: ReferencePeriods = {
    years: [2024],
    months_by_year: { '2024': [1, 2] },
  };

  const fivePercentBaseline: BaselineResponse = {
    reference_year: 2024,
    reference_month: 1,
    metric_id: 'five_percent',
    unit: '%',
    direction: 'higher_is_better',
    chain_score: 70,
    weighting: 'equal',
    stores: [
      { store_id: 1, weight: 0.5, score: 68 },
      { store_id: 2, weight: 0.5, score: 72 },
    ],
    summary: { stores_with_score: 2, stores_total: 2 },
  };

  const ttsBaseline: BaselineResponse = {
    ...fivePercentBaseline,
    metric_id: 'tts',
    unit: 'min',
    direction: 'lower_is_better',
    chain_score: 6.2,
    stores: [
      { store_id: 1, weight: 0.5, score: 6.0 },
      { store_id: 2, weight: 0.5, score: 6.4 },
    ],
  };

  const fivePercentPlanResult: MetricPlanResult = {
    metric_id: 'five_percent',
    direction: 'higher_is_better',
    unit: '%',
    current_chain: 70,
    target: 75,
    required_change: 5,
    achievable_change: 4,
    final_chain: 74,
    feasible: false,
    store_end_of_period: { '1': { '1': 72 } },
    monthly_change: { '1': { '1': 1 } },
    projections: [
      {
        store_id: 1,
        months: [{ year: 2024, month: 2, score: 72 }],
      },
    ],
    chain_trajectory: [{ year: 2024, month: 2, score: 71 }],
  };

  const fivePercentPlanResponse: PlanResponse = {
    reference_year: 2024,
    reference_month: 1,
    n_months: 6,
    metrics: { five_percent: fivePercentPlanResult },
    metric_id: 'five_percent',
    unit: '%',
    direction: 'higher_is_better',
    summary: {
      current_chain: 70,
      target_score: 75,
      required_weighted: 5,
      achievable_weighted: 4,
      final_weighted: 74,
      feasible: false,
    },
    projections: fivePercentPlanResult.projections,
    chain_trajectory: fivePercentPlanResult.chain_trajectory,
  };

  beforeEach(async () => {
    api = jasmine.createSpyObj<PlanningApiService>('PlanningApiService', [
      'getReferencePeriods',
      'getBaseline',
      'getAllMetricsBaseline',
      'getLatestPlan',
      'runMultiMetricPlan',
      'exportMultiMetricPlan',
    ]);

    api.getReferencePeriods.and.returnValue(of(referencePeriods));
    api.getLatestPlan.and.returnValue(of({ plan: null }));
    api.getBaseline.and.returnValue(of(fivePercentBaseline));
    api.getAllMetricsBaseline.and.returnValue(
      of({
        reference_year: 2024,
        reference_month: 1,
        ref: [2024, 1],
        metrics: {
          five_percent: {
            value: 70,
            unit: '%',
            direction: 'higher_is_better',
            weighting: 'equal',
          },
          tts: {
            value: 6.2,
            unit: 'min',
            direction: 'lower_is_better',
            weighting: 'equal',
          },
        },
      }),
    );
    api.runMultiMetricPlan.and.returnValue(of(fivePercentPlanResponse));
    api.exportMultiMetricPlan.and.returnValue(
      of({ blob: new Blob(['xlsx']), filename: 'store_planning_results_2024_01.xlsx' }),
    );

    await TestBed.configureTestingModule({
      imports: [PlannerComponent, NoopAnimationsModule],
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PlanningApiService, useValue: api },
        PlannerSessionService,
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PlannerComponent);
    component = fixture.componentInstance;
    session = TestBed.inject(PlannerSessionService);
  });

  describe('baseline initialization', () => {
    it('loads baseline after periods load without manual period change', fakeAsync(() => {
      api.getBaseline.calls.reset();
      api.getAllMetricsBaseline.calls.reset();

      fixture.detectChanges();
      tick();

      expect(session.referenceForm.value).toEqual({ year: 2024, month: 2 });
      expect(api.getBaseline).toHaveBeenCalledWith(2024, 2, 'five_percent');
      expect(api.getAllMetricsBaseline).toHaveBeenCalledWith(2024, 2);
      expect(session.baseline).toEqual(fivePercentBaseline);
      expect(session.metricsOverview?.metrics['five_percent']?.value).toBe(70);
    }));

    it('hydrates last saved plan without clearing the snapshot on baseline load', fakeAsync(() => {
      api.getLatestPlan.and.returnValue(
        of({
          plan: {
            plan_run_id: 9,
            saved_at: '2026-08-17T12:00:00Z',
            reference_year: 2024,
            reference_month: 1,
            n_months: 6,
            params: {
              priority_power: 1.5,
              trajectory: 'uniform',
              power: 2,
              growth_factor: 0.5,
              max_monthly_improve: 4,
            },
            metrics: { five_percent: fivePercentPlanResult },
          },
        }),
      );
      api.getBaseline.calls.reset();
      fixture.detectChanges();
      tick();

      expect(session.hasPlannedMetrics).toBeTrue();
      expect(session.multiMetricResult?.metrics['five_percent'].target).toBe(75);
      expect(session.referenceForm.value).toEqual({ year: 2024, month: 1 });
      expect(session.plannerForm.value.priority_power).toBe(1.5);
      expect(session.plannerForm.value.n_months).toBe(6);
      expect(api.getBaseline).toHaveBeenCalledWith(2024, 1, 'five_percent');
    }));
  });

  describe('Test 1 — metric selector', () => {
    it('renders the KPI selector', () => {
      fixture.detectChanges();
      session.setKpiView('five_percent');
      fixture.detectChanges();
      const label = fixture.nativeElement.textContent as string;
      expect(label).toContain('Choose KPI');
      expect(fixture.debugElement.query(By.css('mat-select[formcontrolname="metricId"]'))).not.toBeNull();
    });
  });

  describe('Chain Dashboard landing', () => {
    it('shows Dashboard by default with metric structure', fakeAsync(() => {
      fixture.detectChanges();
      tick();
      fixture.detectChanges();

      expect(session.kpiView).toBe('all');
      expect(session.showChainDashboard).toBeTrue();
      expect(fixture.debugElement.query(By.css('app-chain-dashboard'))).not.toBeNull();

      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('Dashboard');
      expect(text).toContain('5% Score');
      expect(text).toContain('Time To Serve');
      expect(text).toContain('estimate');
      expect(text).toContain('actual');
      expect(fixture.debugElement.query(By.css('mat-select[formcontrolname="metricId"]'))).toBeNull();
    }));

    it('switches to planner when KPI view is five_percent', fakeAsync(() => {
      fixture.detectChanges();
      tick();
      session.setKpiView('five_percent');
      fixture.detectChanges();

      expect(session.showChainDashboard).toBeFalse();
      expect(session.showChainPlanner).toBeTrue();
      expect(fixture.debugElement.query(By.css('app-chain-dashboard'))).toBeNull();
      expect(fixture.nativeElement.textContent).toContain('Planner parameters');
    }));
  });

  describe('Test 2 — selecting TTS', () => {
    beforeEach(() => {
      api.getBaseline.and.returnValue(of(ttsBaseline));
      fixture.detectChanges();
      session.onMetricChange('tts');
      fixture.detectChanges();
    });

    it('updates label, unit, and direction', () => {
      const tts = getMetricConfig('tts');
      expect(session.selectedMetricId).toBe('tts');
      expect(session.selectedMetricConfig.label).toBe('Time To Serve');
      expect(session.selectedMetricConfig.unit).toBe('min');
      expect(directionLabel(tts)).toBe('Lower is better');
    });

    it('shows TTS unit in planner parameter labels', () => {
      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('Target (min)');
      expect(text).toContain('Max monthly improve (min)');
    });
  });

  describe('Test 3 — target validation (TTS)', () => {
    beforeEach(() => {
      api.getBaseline.and.returnValue(of(ttsBaseline));
      fixture.detectChanges();
      session.onMetricChange('tts');
      session.baseline = ttsBaseline;
      session.refreshTargetValidators();
      fixture.detectChanges();
    });

    it('accepts target 4.5 when current is 6.2', () => {
      session.plannerForm.controls.target_score.setValue(4.5);
      session.plannerForm.controls.target_score.markAsTouched();
      expect(session.plannerForm.controls.target_score.valid).toBeTrue();
    });

    it('rejects target 8 when current is 6.2', () => {
      session.plannerForm.controls.target_score.setValue(8);
      session.plannerForm.controls.target_score.markAsTouched();
      expect(session.plannerForm.controls.target_score.hasError('targetDirection')).toBeTrue();
      expect(session.plannerForm.invalid).toBeTrue();
    });
  });

  describe('Test 6 — five_percent regression', () => {
    beforeEach(() => {
      fixture.detectChanges();
      session.setKpiView('five_percent');
      fixture.detectChanges();
    });

    it('defaults to five_percent', () => {
      expect(session.selectedMetricId).toBe('five_percent');
      expect(session.selectedMetricConfig.label).toBe('5% Score');
      expect(session.selectedMetricConfig.unit).toBe('%');
    });

    it('runs the five_percent planner workflow', fakeAsync(() => {
      fixture.detectChanges();
      tick();
      session.baseline = fivePercentBaseline;
      session.selectedStoreIds = [1];
      fixture.detectChanges();

      session.plannerForm.patchValue({
        target_score: 75,
        n_months: 6,
        max_monthly_improve: 4,
      });
      session.runPlanner();
      fixture.detectChanges();

      expect(api.runMultiMetricPlan).toHaveBeenCalled();
      const plan = session.selectedMetricPlan;
      expect(plan).not.toBeNull();
      expect(plan!.metric_id).toBe('five_percent');
      expect(plan!.target).toBe(75);
      expect(plan!.current_chain).toBe(70);
      expect(plan!.final_chain).toBe(74);
      expect(plan!.feasible).toBeFalse();
      expect(filterStoreProjections(plan, [1]).length).toBeGreaterThan(0);
      expect(session.selectedStoreId).toBe(1);
      expect(session.chainView).toBe('chain-overall-view');

      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('Results — 5% Score');
      expect(text).toContain('Metrics overview');
      expect(text).toContain('Final');
      expect(text).toContain('Chain view');
      expect(fixture.debugElement.query(By.css('app-projection-heatmap'))).not.toBeNull();
    }));

    it('merges multi-metric cache while keeping five_percent accessible', () => {
      session.runPlanner();
      const cached: MultiMetricPlanResult = {
        reference_year: 2024,
        reference_month: 1,
        n_months: 6,
        metrics: { five_percent: fivePercentPlanResult },
      };
      expect(session.multiMetricResult).toEqual(cached);
      expect(session.selectedMetricPlan?.required_change).toBe(5);
    });

    it('renders all planned metrics from multiMetricResult.metrics', () => {
      const ttsPlan: MetricPlanResult = {
        ...fivePercentPlanResult,
        metric_id: 'tts',
        unit: 'min',
        direction: 'lower_is_better',
        current_chain: 6.2,
        target: 4.5,
        final_chain: 4.4,
      };
      session.multiMetricResult = {
        reference_year: 2024,
        reference_month: 1,
        n_months: 6,
        metrics: { five_percent: fivePercentPlanResult, tts: ttsPlan },
      };
      fixture.detectChanges();

      expect(getPlannedMetricResults(session.multiMetricResult).map((p) => p.metric_id)).toEqual([
        'five_percent',
        'tts',
      ]);

      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('Results — 5% Score');
      expect(text).toContain('Results — Time To Serve');
    });

    it('fills Chain Dashboard estimate rows after plan when KPI is All', fakeAsync(() => {
      tick();
      session.runPlanner();
      session.setKpiView('all');
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent as string;
      expect(fixture.debugElement.query(By.css('app-chain-dashboard'))).not.toBeNull();
      expect(text).toContain('71.0 %');
      expect(text).toContain('estimate');
    }));
  });

  describe('Chain page / Store route', () => {
    it('defaults to chain overall view and selects first store after baseline', fakeAsync(() => {
      fixture.detectChanges();
      tick();

      expect(session.chainView).toBe('chain-overall-view');
      expect(session.scopeKind).toBe('chain');
      expect(session.kpiView).toBe('all');
      expect(session.availableStoreIds).toEqual([1, 2]);
      expect(session.selectedStoreId).toBe(1);
    }));

    it('toolbar exposes Scope and KPI selectors', () => {
      fixture.detectChanges();
      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('Scope');
      expect(text).toContain('KPI');
      expect(fixture.debugElement.query(By.css('.scope-select'))).not.toBeNull();
      expect(fixture.debugElement.query(By.css('.kpi-select'))).not.toBeNull();
    });

    it('navigates to store page with plan state in session', fakeAsync(() => {
      const router = TestBed.inject(Router);
      fixture.detectChanges();
      tick();
      session.baseline = fivePercentBaseline;
      session.setKpiView('five_percent');
      session.runPlanner();
      tick();

      void router.navigateByUrl('/store');
      tick();
      fixture.detectChanges();

      expect(router.url).toContain('/store');
      expect(session.hasPlannedMetrics).toBeTrue();
      expect(session.selectedStoreId).toBe(1);
    }));

    it('resets plan and views on resetApp, then reselects store from baseline', fakeAsync(() => {
      fixture.detectChanges();
      tick();
      session.setKpiView('five_percent');
      session.runPlanner();
      session.setChainView('set-estimates');
      session.selectedStoreId = 2;

      session.resetApp();
      expect(session.chainView).toBe('chain-overall-view');
      expect(session.kpiView).toBe('all');
      expect(session.scopeKind).toBe('chain');
      expect(session.multiMetricResult).toBeNull();

      tick();
      expect(session.selectedStoreId).toBe(1);
    }));
  });

  describe('Deep-link storeId on /store', () => {
    it('applies storeId from query into session', fakeAsync(() => {
      fixture.detectChanges();
      tick();

      session.applyStoreIdFromQuery('2');
      session.ensureSelectedStoreId();

      expect(session.selectedStoreId).toBe(2);
    }));
  });

  describe('TopToolbar scope / KPI', () => {
    it('defaults to All KPI view (Dashboard)', () => {
      fixture.detectChanges();
      expect(session.kpiView).toBe('all');
      expect(fixture.nativeElement.textContent).toContain('Dashboard');
    });

    it('switches to Set estimates placeholder from planner view', fakeAsync(() => {
      fixture.detectChanges();
      tick();
      session.setKpiView('five_percent');
      session.setChainView('set-estimates');
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('Coming soon — Set estimates view');
    }));
  });
});
