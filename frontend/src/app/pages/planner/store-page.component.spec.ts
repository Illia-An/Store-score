import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { BaselineResponse, ReferencePeriods } from '../../core/models/planning.models';
import { PlanningApiService } from '../../core/services/planning-api.service';
import { PlannerSessionService } from '../../core/services/planner-session.service';
import { routes } from '../../app.routes';
import { StorePageComponent } from './store-page.component';

describe('StorePageComponent', () => {
  let fixture: ComponentFixture<StorePageComponent>;
  let session: PlannerSessionService;
  let api: jasmine.SpyObj<PlanningApiService>;

  const referencePeriods: ReferencePeriods = {
    years: [2024],
    months_by_year: { '2024': [1, 2] },
  };

  const baseline: BaselineResponse = {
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
    api.getBaseline.and.returnValue(of(baseline));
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
        },
      }),
    );

    await TestBed.configureTestingModule({
      imports: [StorePageComponent, NoopAnimationsModule],
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: PlanningApiService, useValue: api },
        PlannerSessionService,
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(StorePageComponent);
    session = TestBed.inject(PlannerSessionService);
  });

  it('shows Store Dashboard when Scope=store and KPI=All', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    session.kpiView = 'all';
    session.scopeKind = 'store';
    session.selectedStoreId = 1;
    session.baseline = baseline;
    fixture.detectChanges();

    expect(session.showStoreDashboard).toBeTrue();
    expect(fixture.debugElement.query(By.css('app-store-dashboard'))).not.toBeNull();
    expect(fixture.debugElement.query(By.css('app-store-detail'))).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Store dashboard');
  }));

  it('shows store detail when a single KPI is selected', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    session.setKpiView('five_percent');
    session.baseline = baseline;
    session.multiMetricResult = {
      reference_year: 2024,
      reference_month: 1,
      n_months: 1,
      metrics: {
        five_percent: {
          metric_id: 'five_percent',
          direction: 'higher_is_better',
          unit: '%',
          current_chain: 70,
          target: 75,
          required_change: 5,
          achievable_change: 4,
          final_chain: 74,
          feasible: false,
          store_end_of_period: {},
          monthly_change: {},
          projections: [
            {
              store_id: 1,
              months: [
                { year: 2024, month: 1, score: 68 },
                { year: 2024, month: 2, score: 72 },
              ],
            },
          ],
          chain_trajectory: [],
        },
      },
    };
    session.selectedStoreId = 1;
    fixture.detectChanges();

    expect(session.showStoreDetail).toBeTrue();
    expect(fixture.debugElement.query(By.css('app-store-dashboard'))).toBeNull();
    expect(fixture.debugElement.query(By.css('app-store-detail'))).not.toBeNull();
  }));
});
