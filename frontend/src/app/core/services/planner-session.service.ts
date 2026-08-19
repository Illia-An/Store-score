import { Injectable, inject } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { MatSnackBar } from '@angular/material/snack-bar';
import { forkJoin, of } from 'rxjs';
import { catchError, finalize, map } from 'rxjs/operators';

import {
  DEFAULT_METRIC_ID,
  getMetricConfig,
  isTargetImprovingInDirection,
  METRIC_CONFIG,
  MetricConfig,
  MetricId,
} from '../models/metric.config';
import {
  ApiError,
  BaselineResponse,
  buildMultiMetricPlanRequest,
  collectStoreIdsFromPlan,
  dashboardPeriodKey,
  DEFAULT_SHARED_PARAMS,
  downloadPlanExport,
  filterDashboardPeriodsAvailableInSource,
  MetricBaselineSummary,
  MetricPlanResult,
  mergeMultiMetricPlanResults,
  MultiMetricBaselineResponse,
  MultiMetricPlanRequest,
  MultiMetricPlanResult,
  PlanLatestSnapshot,
  ReferencePeriods,
  resolveDashboardPeriods,
} from '../models/planning.models';
import {
  clampMonitoringTrendWindow,
  DEFAULT_MONITORING_TREND_WINDOW,
  MonitoringInsightsResponse,
} from '../models/monitoring.models';
import { MonitoringApiService } from './monitoring-api.service';
import { PlanningApiService } from './planning-api.service';

/** Toolbar chain-view modes (UI state; set-estimates is a placeholder). */
export type ChainViewMode = 'chain-overall-view' | 'set-estimates';

export const CHAIN_VIEW_OPTIONS: ReadonlyArray<{ value: ChainViewMode; label: string }> = [
  { value: 'set-estimates', label: 'Set estimates' },
  { value: 'chain-overall-view', label: 'Chain overall view' },
];

/** Scope axis: Chain vs one StoreID. */
export type ScopeKind = 'chain' | 'store';

/** KPI axis: All metrics (dashboard) or a single registered metric. */
export type KpiViewSelection = 'all' | MetricId;

export const KPI_VIEW_ALL: KpiViewSelection = 'all';

export const KPI_VIEW_OPTIONS: ReadonlyArray<{ value: KpiViewSelection; label: string }> = [
  { value: 'all', label: 'All' },
  ...METRIC_CONFIG.map((metric) => ({ value: metric.id as KpiViewSelection, label: metric.label })),
];

/**
 * Shared planner session across Chain and Store pages.
 * Owns forms, API orchestration, and plan cache — not calculation logic
 * (that stays on the backend StorePlanner).
 */
@Injectable({ providedIn: 'root' })
export class PlannerSessionService {
  private readonly api = inject(PlanningApiService);
  private readonly monitoringApi = inject(MonitoringApiService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly fb = inject(FormBuilder);

  /** storeId from URL, applied once available store IDs load. */
  private pendingStoreIdFromQuery: number | null = null;

  /** Whether reference periods were requested at least once. */
  private periodsLoadStarted = false;

  loadingPeriods = false;
  loadingBaseline = false;
  runningPlanner = false;
  exporting = false;
  savingPlan = false;
  periods: ReferencePeriods | null = null;
  baseline: BaselineResponse | null = null;
  metricsOverview: MultiMetricBaselineResponse | null = null;
  multiMetricResult: MultiMetricPlanResult | null = null;
  monitoringInsights: MonitoringInsightsResponse | null = null;
  loadingMonitoring = false;
  monitoringTrendWindow = DEFAULT_MONITORING_TREND_WINDOW;
  private monitoringRequestId = 0;
  /**
   * Chain Dashboard actuals: metricId → "year-month" → chain score.
   * Filled for horizon months that exist in source reference-periods.
   */
  dashboardChainActualByMetricPeriod: Record<string, Record<string, number>> = {};
  /**
   * Store Dashboard actuals: metricId → "year-month" → storeId → score.
   */
  dashboardStoreActualByMetricPeriod: Record<string, Record<string, Record<number, number>>> = {};
  loadingDashboardActuals = false;
  private dashboardActualsRequestId = 0;
  selectedMetricId: MetricId = DEFAULT_METRIC_ID;
  chainView: ChainViewMode = 'chain-overall-view';
  /** Scope axis — Chain landing vs Store deep-dive. */
  scopeKind: ScopeKind = 'chain';
  /** KPI axis — All (dashboard) or one metric (planner / store detail). */
  kpiView: KpiViewSelection = KPI_VIEW_ALL;
  storeColumns = ['store_id', 'weight', 'score'];
  /** Multi-select used by chain heatmap filters. */
  selectedStoreIds: number[] = [];
  /** Single store inspected on the Store page. */
  selectedStoreId: number | null = null;

  metricForm = this.fb.group({
    metricId: [DEFAULT_METRIC_ID as MetricId, Validators.required],
  });
  referenceForm = this.fb.group({
    year: [2024, Validators.required],
    month: [1, Validators.required],
  });
  plannerForm = this.fb.group({
    target_score: [75, [Validators.required]],
    n_months: [6, [Validators.required, Validators.min(1), Validators.max(60)]],
    max_monthly_improve: [4, [Validators.required, Validators.min(0.01)]],
    priority_power: [DEFAULT_SHARED_PARAMS.priority_power, [Validators.required, Validators.min(0.1)]],
    trajectory: [DEFAULT_SHARED_PARAMS.trajectory, Validators.required],
    power: [DEFAULT_SHARED_PARAMS.power, [Validators.required, Validators.min(0.1)]],
    growth_factor: [
      DEFAULT_SHARED_PARAMS.growth_factor,
      [Validators.required, Validators.min(0), Validators.max(1)],
    ],
  });

  readonly trajectoryOptions = [
    { value: 'uniform', label: 'Uniform' },
    { value: 'front_loaded', label: 'Front loaded' },
    { value: 'accelerated', label: 'Accelerated' },
  ] as const;

  private subscriptionsWired = false;

  /** Wire form listeners once; call from page ngOnInit. */
  ensureInitialized(): void {
    if (!this.subscriptionsWired) {
      this.subscriptionsWired = true;
      this.applyMetricDefaults(this.selectedMetricId);
      this.metricForm.controls.metricId.valueChanges.subscribe((metricId) => {
        if (metricId) {
          this.onMetricChange(metricId);
        }
      });
      this.referenceForm.valueChanges.subscribe(() => {
        this.loadBaseline(true);
      });
      this.plannerForm.controls.n_months.valueChanges.subscribe(() => {
        if (this.kpiView === 'all') {
          this.loadDashboardActuals();
        }
      });
    }
    if (!this.periodsLoadStarted) {
      this.loadReferencePeriods(true);
    }
  }

  get selectedMetricConfig(): MetricConfig {
    return getMetricConfig(this.selectedMetricId);
  }

  get availableStoreIds(): number[] {
    if (this.baseline?.stores?.length) {
      return this.baseline.stores.map((store) => store.store_id);
    }
    return collectStoreIdsFromPlan(this.multiMetricResult);
  }

  get availableYears(): number[] {
    return this.periods?.years ?? [];
  }

  get availableMonths(): number[] {
    const year = this.referenceForm.value.year;
    if (!this.periods || year == null) {
      return [];
    }
    return this.periods.months_by_year[String(year)] ?? [];
  }

  get selectedMetricPlan(): MetricPlanResult | null {
    return this.multiMetricResult?.metrics[this.selectedMetricId] ?? null;
  }

  get hasPlannedMetrics(): boolean {
    return this.multiMetricResult != null && Object.keys(this.multiMetricResult.metrics).length > 0;
  }

  /** Chain + All → landing Dashboard. */
  get showChainDashboard(): boolean {
    return this.scopeKind === 'chain' && this.kpiView === 'all';
  }

  /** Chain + single KPI → existing planner configuration page. */
  get showChainPlanner(): boolean {
    return this.scopeKind === 'chain' && this.kpiView !== 'all';
  }

  /** Store + All → Store Dashboard (estimate/actual by metric for one store). */
  get showStoreDashboard(): boolean {
    return this.scopeKind === 'store' && this.kpiView === 'all';
  }

  /** Store + single KPI → existing store detail visuals. */
  get showStoreDetail(): boolean {
    return this.scopeKind === 'store' && this.kpiView !== 'all';
  }

  get nMonthsForDashboard(): number {
    const value = this.plannerForm.controls.n_months.value;
    return value == null || Number.isNaN(Number(value)) ? 6 : Number(value);
  }

  metricOverviewEntry(metricId: MetricId): MetricBaselineSummary | null {
    return this.metricsOverview?.metrics[metricId] ?? null;
  }

  setChainView(mode: ChainViewMode): void {
    this.chainView = mode;
  }

  resetChainView(): void {
    this.chainView = 'chain-overall-view';
  }

  setScopeKind(kind: ScopeKind): void {
    this.scopeKind = kind;
    if (kind === 'store') {
      this.ensureSelectedStoreId();
    }
    this.loadDashboardActuals();
  }

  setKpiView(view: KpiViewSelection): void {
    this.kpiView = view;
    if (view !== 'all') {
      this.onMetricChange(view);
    }
    this.loadDashboardActuals();
  }

  /**
   * Observed store scores for dashboards, keyed metric → period → score for
   * the currently selected store (empty map when no store selected).
   */
  storeDashboardActualByMetricPeriod(
    storeId: number | null = this.selectedStoreId,
  ): Record<string, Record<string, number>> {
    if (storeId == null) {
      return {};
    }
    const out: Record<string, Record<string, number>> = {};
    for (const [metricId, byPeriod] of Object.entries(this.dashboardStoreActualByMetricPeriod)) {
      const series: Record<string, number> = {};
      for (const [periodKey, byStore] of Object.entries(byPeriod)) {
        const score = byStore[storeId];
        if (score != null && Number.isFinite(score)) {
          series[periodKey] = score;
        }
      }
      if (Object.keys(series).length) {
        out[metricId] = series;
      }
    }
    return out;
  }

  /** Actual series for one store + one metric (plan vs actual chart). */
  storeActualByPeriodForMetric(
    storeId: number | null = this.selectedStoreId,
    metricId: MetricId = this.selectedMetricId,
  ): Record<string, number> {
    return this.storeDashboardActualByMetricPeriod(storeId)[metricId] ?? {};
  }

  /** Load actuals for dashboard horizon ∩ available source months. */
  loadDashboardActuals(): void {
    const year = this.referenceForm.value.year;
    const month = this.referenceForm.value.month;
    if (year == null || month == null || !this.periods) {
      return;
    }

    const horizon = resolveDashboardPeriods(
      this.multiMetricResult,
      year,
      month,
      this.nMonthsForDashboard,
    );
    const available = filterDashboardPeriodsAvailableInSource(horizon, this.periods);
    if (!available.length) {
      this.dashboardChainActualByMetricPeriod = {};
      this.dashboardStoreActualByMetricPeriod = {};
      return;
    }

    const requestId = ++this.dashboardActualsRequestId;
    this.loadingDashboardActuals = true;

    forkJoin(
      available.map((period) =>
        forkJoin({
          chain: this.api.getAllMetricsBaseline(period.year, period.month).pipe(
            catchError(() => of(null)),
          ),
          stores: forkJoin(
            METRIC_CONFIG.map((metric) =>
              this.api.getBaseline(period.year, period.month, metric.id).pipe(
                map((baseline) => ({ metricId: metric.id, baseline })),
                catchError(() => of({ metricId: metric.id, baseline: null })),
              ),
            ),
          ),
        }).pipe(map((bundle) => ({ period, ...bundle }))),
      ),
    )
      .pipe(finalize(() => {
        if (requestId === this.dashboardActualsRequestId) {
          this.loadingDashboardActuals = false;
        }
      }))
      .subscribe({
        next: (rows) => {
          if (requestId !== this.dashboardActualsRequestId) {
            return;
          }
          const chain: Record<string, Record<string, number>> = {};
          const stores: Record<string, Record<string, Record<number, number>>> = {};

          for (const row of rows) {
            const key = dashboardPeriodKey(row.period.year, row.period.month);
            if (row.chain?.metrics) {
              for (const [metricId, entry] of Object.entries(row.chain.metrics)) {
                if (!Number.isFinite(entry.value)) {
                  continue;
                }
                if (!chain[metricId]) {
                  chain[metricId] = {};
                }
                chain[metricId][key] = entry.value;
              }
            }
            for (const { metricId, baseline } of row.stores) {
              if (!baseline?.stores?.length) {
                continue;
              }
              if (!stores[metricId]) {
                stores[metricId] = {};
              }
              if (!stores[metricId][key]) {
                stores[metricId][key] = {};
              }
              for (const store of baseline.stores) {
                if (Number.isFinite(store.score)) {
                  stores[metricId][key][store.store_id] = store.score;
                }
              }
              // Prefer store-level chain_score into chain map if overview failed.
              if (Number.isFinite(baseline.chain_score)) {
                if (!chain[metricId]) {
                  chain[metricId] = {};
                }
                if (chain[metricId][key] == null) {
                  chain[metricId][key] = baseline.chain_score;
                }
              }
            }
          }

          this.dashboardChainActualByMetricPeriod = chain;
          this.dashboardStoreActualByMetricPeriod = stores;
        },
        error: () => {
          if (requestId !== this.dashboardActualsRequestId) {
            return;
          }
          this.dashboardChainActualByMetricPeriod = {};
          this.dashboardStoreActualByMetricPeriod = {};
        },
      });
  }

  onMetricChange(metricId: MetricId): void {
    this.kpiView = metricId;
    if (metricId === this.selectedMetricId) {
      return;
    }
    this.selectedMetricId = metricId;
    this.metricForm.controls.metricId.setValue(metricId, { emitEvent: false });
    this.applyMetricDefaults(metricId);
    this.loadBaseline(false);
  }

  onStoreSelectionChange(storeId: number): void {
    if (this.selectedStoreIds.includes(storeId)) {
      this.selectedStoreIds = this.selectedStoreIds.filter((id) => id !== storeId);
    } else {
      this.selectedStoreIds = [...this.selectedStoreIds, storeId];
    }
  }

  onSelectedStoreIdChange(storeId: number | null): void {
    this.selectedStoreId = storeId;
  }

  /** Apply pending storeId from `/store?storeId=` deep-link. */
  applyStoreIdFromQuery(rawStoreId: string | null): void {
    if (rawStoreId == null || rawStoreId === '') {
      return;
    }
    const storeId = Number(rawStoreId);
    if (Number.isNaN(storeId)) {
      return;
    }
    this.pendingStoreIdFromQuery = storeId;
    if (this.availableStoreIds.includes(storeId)) {
      this.selectedStoreId = storeId;
      this.pendingStoreIdFromQuery = null;
    }
  }

  ensureSelectedStoreId(): void {
    const ids = this.availableStoreIds;
    if (!ids.length) {
      this.selectedStoreId = null;
      return;
    }

    const preferred = this.pendingStoreIdFromQuery ?? this.selectedStoreId;
    if (preferred != null && ids.includes(preferred)) {
      this.selectedStoreId = preferred;
      this.pendingStoreIdFromQuery = null;
    } else if (this.selectedStoreId == null || !ids.includes(this.selectedStoreId)) {
      this.selectedStoreId = ids[0];
      this.pendingStoreIdFromQuery = null;
    }
  }

  loadReferencePeriods(hydrateLatest = false): void {
    this.periodsLoadStarted = true;
    this.loadingPeriods = true;
    this.api
      .getReferencePeriods()
      .pipe(catchError((err) => PlanningApiService.toError$(err)))
      .subscribe({
        next: (periods) => {
          this.periods = periods;
          if (!hydrateLatest) {
            this.applyDefaultReferencePeriod(periods);
            this.loadBaseline(true);
            this.loadingPeriods = false;
            return;
          }
          this.hydrateLatestPlanOrDefault();
        },
        error: (err: ApiError) => {
          this.loadingPeriods = false;
          this.showError(err.message);
        },
      });
  }

  private hydrateLatestPlanOrDefault(): void {
    this.api
      .getLatestPlan()
      .pipe(
        catchError(() => of({ plan: null })),
        finalize(() => (this.loadingPeriods = false)),
      )
      .subscribe({
        next: (envelope) => {
          if (!envelope.plan) {
            if (this.periods) {
              this.applyDefaultReferencePeriod(this.periods);
            }
            this.loadBaseline(true);
            return;
          }
          this.applySavedPlanSnapshot(envelope.plan);
        },
      });
  }

  private applySavedPlanSnapshot(snapshot: PlanLatestSnapshot): void {
    this.referenceForm.patchValue(
      { year: snapshot.reference_year, month: snapshot.reference_month },
      { emitEvent: false },
    );
    this.plannerForm.patchValue(
      {
        n_months: snapshot.n_months,
        priority_power: snapshot.params.priority_power,
        trajectory: snapshot.params.trajectory,
        power: snapshot.params.power,
        growth_factor: snapshot.params.growth_factor,
        ...(snapshot.params.max_monthly_improve != null
          ? { max_monthly_improve: snapshot.params.max_monthly_improve }
          : {}),
      },
      { emitEvent: false },
    );
    const selected = snapshot.metrics[this.selectedMetricId];
    if (selected) {
      this.plannerForm.controls.target_score.setValue(selected.target, { emitEvent: false });
    }
    this.multiMetricResult = {
      reference_year: snapshot.reference_year,
      reference_month: snapshot.reference_month,
      n_months: snapshot.n_months,
      metrics: snapshot.metrics,
    };
    this.ensureSelectedStoreId();
    this.loadBaseline(false);
    this.loadMonitoringInsights();
  }

  loadBaseline(clearPlanResults = true): void {
    const year = this.referenceForm.value.year;
    const month = this.referenceForm.value.month;
    if (year == null || month == null) {
      return;
    }
    if (clearPlanResults) {
      this.multiMetricResult = null;
      this.monitoringInsights = null;
    }
    this.loadingBaseline = true;
    this.api
      .getBaseline(year, month, this.selectedMetricId)
      .pipe(
        catchError((err) => PlanningApiService.toError$(err)),
        finalize(() => (this.loadingBaseline = false)),
      )
      .subscribe({
        next: (baseline) => {
          this.baseline = baseline;
          this.selectedStoreIds = baseline.stores.slice(0, 5).map((s) => s.store_id);
          this.ensureSelectedStoreId();
          this.refreshTargetValidators();
          this.loadDashboardActuals();
        },
        error: (err: ApiError) => {
          this.baseline = null;
          this.refreshTargetValidators();
          this.showError(err.message);
        },
      });
    this.api.getAllMetricsBaseline(year, month).subscribe({
      next: (overview) => {
        this.metricsOverview = overview;
      },
      error: () => {
        this.metricsOverview = null;
      },
    });
  }

  runPlanner(): void {
    if (this.referenceForm.invalid || this.plannerForm.invalid) {
      return;
    }
    const request = this.buildPlanRequest();
    this.runningPlanner = true;
    this.api
      .runMultiMetricPlan(request)
      .pipe(
        catchError((err) => PlanningApiService.toError$(err)),
        finalize(() => (this.runningPlanner = false)),
      )
      .subscribe({
        next: (result) => {
          this.multiMetricResult = mergeMultiMetricPlanResults(this.multiMetricResult, result);
          this.ensureSelectedStoreId();
          this.loadDashboardActuals();
          this.loadMonitoringInsights();
          this.showMessage(`${this.selectedMetricConfig.label} planner completed`);
        },
        error: (err: ApiError) => this.showError(err.message),
      });
  }

  exportPlan(): void {
    if (this.referenceForm.invalid || this.plannerForm.invalid) {
      return;
    }
    const request = this.buildPlanRequest();
    this.exporting = true;
    this.api
      .exportMultiMetricPlan(request)
      .pipe(
        catchError((err) => PlanningApiService.toError$(err)),
        finalize(() => (this.exporting = false)),
      )
      .subscribe({
        next: ({ blob, filename }) => {
          downloadPlanExport(blob, filename);
        },
        error: (err: ApiError) => this.showError(err.message),
      });
  }

  savePlanToDatabase(): void {
    const cached = this.multiMetricResult;
    if (!cached || Object.keys(cached.metrics).length === 0) {
      return;
    }
    const form = this.plannerForm.getRawValue();
    this.savingPlan = true;
    this.api
      .saveMultiMetricPlan(cached, {
        priority_power: form.priority_power!,
        trajectory: form.trajectory!,
        power: form.power!,
        growth_factor: form.growth_factor!,
        max_monthly_improve: form.max_monthly_improve!,
      })
      .pipe(
        catchError((err) => PlanningApiService.toError$(err)),
        finalize(() => (this.savingPlan = false)),
      )
      .subscribe({
        next: (result) => {
          this.showMessage(
            `Saved ${result.rows_written} rows ` +
              `(${result.metric_types.join(', ')}, ${result.store_count} stores)`,
          );
        },
        error: (err: ApiError) => this.showError(err.message),
      });
  }

  /** Refresh plan-centric monitoring after a planner run (requires cached plan). */
  loadMonitoringInsights(): void {
    const cached = this.multiMetricResult;
    if (!cached || Object.keys(cached.metrics).length === 0) {
      this.monitoringInsights = null;
      return;
    }

    const requestId = ++this.monitoringRequestId;
    this.loadingMonitoring = true;
    this.monitoringApi
      .evaluateInsights(cached, { params: { trend_window: this.monitoringTrendWindow } })
      .pipe(
        catchError((err) => MonitoringApiService.toError$(err)),
        finalize(() => {
          if (requestId === this.monitoringRequestId) {
            this.loadingMonitoring = false;
          }
        }),
      )
      .subscribe({
        next: (insights) => {
          if (requestId !== this.monitoringRequestId) {
            return;
          }
          this.monitoringInsights = insights;
        },
        error: (err: ApiError) => {
          if (requestId !== this.monitoringRequestId) {
            return;
          }
          this.monitoringInsights = null;
          this.showError(err.message);
        },
      });
  }

  /** Clamp 1–24 and reload insights so signal mix uses the new trend window. */
  setMonitoringTrendWindow(value: number): void {
    const next = clampMonitoringTrendWindow(value);
    if (next === this.monitoringTrendWindow) {
      return;
    }
    this.monitoringTrendWindow = next;
    this.loadMonitoringInsights();
  }

  resetApp(): void {
    this.multiMetricResult = null;
    this.monitoringInsights = null;
    this.monitoringRequestId += 1;
    this.monitoringTrendWindow = DEFAULT_MONITORING_TREND_WINDOW;
    this.baseline = null;
    this.metricsOverview = null;
    this.dashboardChainActualByMetricPeriod = {};
    this.dashboardStoreActualByMetricPeriod = {};
    this.dashboardActualsRequestId += 1;
    this.selectedMetricId = DEFAULT_METRIC_ID;
    this.chainView = 'chain-overall-view';
    this.scopeKind = 'chain';
    this.kpiView = KPI_VIEW_ALL;
    this.selectedStoreId = null;
    this.pendingStoreIdFromQuery = null;
    this.metricForm.patchValue({ metricId: DEFAULT_METRIC_ID }, { emitEvent: false });
    this.applyMetricDefaults(this.selectedMetricId);
    this.plannerForm.patchValue({
      n_months: 6,
      priority_power: DEFAULT_SHARED_PARAMS.priority_power,
      trajectory: DEFAULT_SHARED_PARAMS.trajectory,
      power: DEFAULT_SHARED_PARAMS.power,
      growth_factor: DEFAULT_SHARED_PARAMS.growth_factor,
    });
    this.loadReferencePeriods();
  }

  private applyDefaultReferencePeriod(periods: ReferencePeriods): void {
    if (!periods.years.length) {
      return;
    }
    const latestYear = periods.years[periods.years.length - 1];
    const months = periods.months_by_year[String(latestYear)] ?? [];
    const latestMonth = months.length ? months[months.length - 1] : 1;
    this.referenceForm.patchValue({ year: latestYear, month: latestMonth }, { emitEvent: false });
  }

  private applyMetricDefaults(metricId: MetricId): void {
    const config = getMetricConfig(metricId);
    this.plannerForm.controls.target_score.setValue(config.defaultTarget);
    this.plannerForm.controls.max_monthly_improve.setValue(config.defaultMonthlyCap);
    this.refreshTargetValidators();
  }

  /** Exposed for unit tests that refresh validators after assigning baseline. */
  refreshTargetValidators(): void {
    const config = getMetricConfig(this.selectedMetricId);
    const currentChain = this.baseline?.chain_score;
    const targetControl = this.plannerForm.controls.target_score;
    targetControl.setValidators([
      Validators.required,
      Validators.min(config.floor),
      Validators.max(config.ceiling),
      targetImprovesInDirectionValidator(config, currentChain),
    ]);
    targetControl.updateValueAndValidity();
  }

  private buildPlanRequest(): MultiMetricPlanRequest {
    const ref = this.referenceForm.getRawValue();
    const params = this.plannerForm.getRawValue();
    return buildMultiMetricPlanRequest(
      ref.year!,
      ref.month!,
      params.n_months!,
      { [this.selectedMetricId]: params.target_score! },
      {
        max_monthly_improve: params.max_monthly_improve!,
        priority_power: params.priority_power!,
        trajectory: params.trajectory!,
        power: params.power!,
        growth_factor: params.growth_factor!,
      },
    );
  }

  private showError(message: string): void {
    this.snackBar.open(message, 'Close', { duration: 8000, panelClass: 'error-snackbar' });
  }

  private showMessage(message: string): void {
    this.snackBar.open(message, 'Close', { duration: 4000 });
  }
}

function targetImprovesInDirectionValidator(
  metric: MetricConfig,
  currentChain: number | undefined,
): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    if (currentChain == null || control.value == null || control.value === '') {
      return null;
    }
    const target = Number(control.value);
    if (!Number.isFinite(target)) {
      return null;
    }
    return isTargetImprovingInDirection(target, currentChain, metric)
      ? null
      : { targetDirection: true };
  };
}
