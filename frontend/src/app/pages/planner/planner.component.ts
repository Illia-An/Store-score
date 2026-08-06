import { DecimalPipe } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { catchError, finalize } from 'rxjs/operators';

import {
  DEFAULT_METRIC_ID,
  directionBadgeClass,
  directionLabelWithArrow,
  formatCurrentValue,
  formatMetricValue,
  getMetricConfig,
  isTargetImprovingInDirection,
  METRIC_CONFIG,
  MetricConfig,
  MetricId,
  metricInputStep,
  storeScoreColumnLabel,
  TARGET_MUST_IMPROVE_MESSAGE,
} from '../../core/models/metric.config';

import {
  ApiError,
  BaselineResponse,
  buildMultiMetricPlanRequest,
  collectStoreIdsFromPlan,
  DEFAULT_SHARED_PARAMS,
  downloadPlanExport,
  MetricBaselineSummary,
  MetricPlanResult,
  mergeMultiMetricPlanResults,
  MultiMetricBaselineResponse,
  MultiMetricPlanRequest,
  MultiMetricPlanResult,
  ReferencePeriods,
} from '../../core/models/planning.models';

import { PlanningApiService } from '../../core/services/planning-api.service';

import { PlannerVisualizationComponent, VisualizationMode } from './components/planner-visualization/planner-visualization.component';

@Component({
  selector: 'app-planner',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    DecimalPipe,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatTableModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    PlannerVisualizationComponent,
  ],
  templateUrl: './planner.component.html',
  styleUrl: './planner.component.scss',
})
export class PlannerComponent implements OnInit {
  private readonly api = inject(PlanningApiService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  /** storeId from URL, applied once available store IDs load. */
  private pendingStoreIdFromQuery: number | null = null;

  readonly metricOptions = METRIC_CONFIG;
  readonly directionLabelWithArrow = directionLabelWithArrow;
  readonly formatCurrentValue = formatCurrentValue;
  readonly storeScoreColumnLabel = storeScoreColumnLabel;
  readonly formatMetricValue = formatMetricValue;
  readonly metricInputStep = metricInputStep;
  readonly directionBadgeClass = directionBadgeClass;
  readonly targetMustImproveMessage = TARGET_MUST_IMPROVE_MESSAGE;
  loadingPeriods = false;
  loadingBaseline = false;
  runningPlanner = false;
  exporting = false;
  periods: ReferencePeriods | null = null;
  baseline: BaselineResponse | null = null;
  metricsOverview: MultiMetricBaselineResponse | null = null;
  multiMetricResult: MultiMetricPlanResult | null = null;
  selectedMetricId: MetricId = DEFAULT_METRIC_ID;
  visualizationMode: VisualizationMode = 'chain';
  metricForm = this.fb.group({
    metricId: [DEFAULT_METRIC_ID as MetricId, Validators.required],
  });
  storeColumns = ['store_id', 'weight', 'score'];
  /** Multi-select used by heatmap / monthly-change filters (legacy). */
  selectedStoreIds: number[] = [];
  /** Single store inspected on the Store tab. */
  selectedStoreId: number | null = null;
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
    growth_factor: [DEFAULT_SHARED_PARAMS.growth_factor, [Validators.required, Validators.min(0), Validators.max(1)]],
  });
  trajectoryOptions = [
    { value: 'uniform', label: 'Uniform' },
    { value: 'front_loaded', label: 'Front loaded' },
    { value: 'accelerated', label: 'Accelerated' },
  ] as const;
  ngOnInit(): void {
    this.applyMetricDefaults(this.selectedMetricId);
    this.metricForm.controls.metricId.valueChanges.subscribe((metricId) => {
      if (metricId) {
        this.onMetricChange(metricId);
      }
    });
    this.referenceForm.valueChanges.subscribe(() => {
      this.loadBaseline(true);
    });
    this.route.queryParamMap.subscribe((params) => this.applyViewQueryParams(params));
    this.loadReferencePeriods();
  }
  get selectedMetricConfig(): MetricConfig {
    return getMetricConfig(this.selectedMetricId);
  }
  /** Store IDs for the Store tab dropdown (baseline first, else plan projections). */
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

  /** Current form monthly cap — used by Store-tab cap chart after a plan run. */
  get maxMonthlyImprove(): number | null {
    const value = this.plannerForm.controls.max_monthly_improve.value;
    return value == null || Number.isNaN(Number(value)) ? null : Number(value);
  }
  metricOverviewEntry(metricId: MetricId): MetricBaselineSummary | null {
    return this.metricsOverview?.metrics[metricId] ?? null;
  }
  onMetricChange(metricId: MetricId): void {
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
  onVisualizationModeChange(mode: VisualizationMode): void {
    this.visualizationMode = mode;
    this.syncViewQueryParams();
  }

  onSelectedStoreIdChange(storeId: number | null): void {
    this.selectedStoreId = storeId;
    this.syncViewQueryParams();
  }

  /** Keep Store-tab selection valid against available IDs. */
  ensureSelectedStoreId(): void {
    const ids = this.availableStoreIds;
    if (!ids.length) {
      this.selectedStoreId = null;
      this.syncViewQueryParams();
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

    this.syncViewQueryParams();
  }

  /** Read ``?view=store&storeId=108`` deep-link params. */
  applyViewQueryParams(params: ParamMap): void {
    const view = params.get('view');
    if (view === 'store' || view === 'chain') {
      this.visualizationMode = view;
    }

    const rawStoreId = params.get('storeId');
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

  /** Keep URL in sync with Chain/Store lens (replaceUrl — no history spam). */
  syncViewQueryParams(): void {
    const queryParams: Record<string, string | null> = {
      view: this.visualizationMode === 'store' ? 'store' : null,
      storeId:
        this.visualizationMode === 'store' && this.selectedStoreId != null
          ? String(this.selectedStoreId)
          : null,
    };

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  loadReferencePeriods(): void {
    this.loadingPeriods = true;
    this.api
      .getReferencePeriods()
      .pipe(
        catchError((err) => PlanningApiService.toError$(err)),
        finalize(() => (this.loadingPeriods = false)),
      )
      .subscribe({
        next: (periods) => {
          this.periods = periods;
          this.applyDefaultReferencePeriod(periods);
          this.loadBaseline(true);
        },
        error: (err: ApiError) => this.showError(err.message),
      });
  }
  loadBaseline(clearPlanResults = true): void {
    const year = this.referenceForm.value.year;
    const month = this.referenceForm.value.month;
    if (year == null || month == null) {
      return;
    }
    if (clearPlanResults) {
      this.multiMetricResult = null;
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
  resetApp(): void {
    this.multiMetricResult = null;
    this.baseline = null;
    this.metricsOverview = null;
    this.selectedMetricId = DEFAULT_METRIC_ID;
    this.visualizationMode = 'chain';
    this.selectedStoreId = null;
    this.pendingStoreIdFromQuery = null;
    this.syncViewQueryParams();
    this.metricForm.patchValue({ metricId: DEFAULT_METRIC_ID });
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
  private refreshTargetValidators(): void {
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
