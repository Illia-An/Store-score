import { DecimalPipe } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatChipsModule } from '@angular/material/chips';
import { catchError, finalize } from 'rxjs/operators';

import {
  ApiError,
  BaselineResponse,
  DEFAULT_PLAN_REQUEST,
  MonthScore,
  PlanRequest,
  PlanResponse,
  ReferencePeriods,
  StoreProjection,
} from '../../core/models/planning.models';
import { PlanningApiService } from '../../core/services/planning-api.service';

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
    MatChipsModule,
  ],
  templateUrl: './planner.component.html',
  styleUrl: './planner.component.scss',
})
export class PlannerComponent implements OnInit {
  private readonly api = inject(PlanningApiService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly fb = inject(FormBuilder);

  loadingPeriods = false;
  loadingBaseline = false;
  runningPlanner = false;
  exporting = false;

  periods: ReferencePeriods | null = null;
  baseline: BaselineResponse | null = null;
  planResult: PlanResponse | null = null;

  storeColumns = ['store_id', 'weight', 'score'];
  selectedStoreIds: number[] = [];

  referenceForm = this.fb.group({
    year: [DEFAULT_PLAN_REQUEST.reference_year, Validators.required],
    month: [DEFAULT_PLAN_REQUEST.reference_month, Validators.required],
  });

  plannerForm = this.fb.group({
    target_score: [DEFAULT_PLAN_REQUEST.target_score, [Validators.required, Validators.min(0), Validators.max(100)]],
    n_months: [DEFAULT_PLAN_REQUEST.n_months, [Validators.required, Validators.min(1), Validators.max(60)]],
    max_monthly_improve: [DEFAULT_PLAN_REQUEST.max_monthly_improve, [Validators.required, Validators.min(0.1)]],
    priority_power: [DEFAULT_PLAN_REQUEST.priority_power, [Validators.required, Validators.min(0.1)]],
    trajectory: [DEFAULT_PLAN_REQUEST.trajectory, Validators.required],
    power: [DEFAULT_PLAN_REQUEST.power, [Validators.required, Validators.min(0.1)]],
    growth_factor: [DEFAULT_PLAN_REQUEST.growth_factor, [Validators.required, Validators.min(0), Validators.max(1)]],
  });

  trajectoryOptions = [
    { value: 'uniform', label: 'Uniform' },
    { value: 'front_loaded', label: 'Front loaded' },
    { value: 'accelerated', label: 'Accelerated' },
  ] as const;

  ngOnInit(): void {
    this.loadReferencePeriods();
    this.referenceForm.valueChanges.subscribe(() => {
      this.loadBaseline();
    });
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

  get heatmapPeriods(): MonthScore[] {
    if (!this.planResult?.projections.length) {
      return [];
    }
    return this.planResult.projections[0].months;
  }

  get filteredProjections(): StoreProjection[] {
    if (!this.planResult) {
      return [];
    }
    if (!this.selectedStoreIds.length) {
      return this.planResult.projections.slice(0, 10);
    }
    return this.planResult.projections.filter((p) => this.selectedStoreIds.includes(p.store_id));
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
          if (periods.years.length) {
            const latestYear = periods.years[periods.years.length - 1];
            const months = periods.months_by_year[String(latestYear)] ?? [];
            const latestMonth = months.length ? months[months.length - 1] : 1;
            this.referenceForm.patchValue({ year: latestYear, month: latestMonth }, { emitEvent: true });
          }
        },
        error: (err: ApiError) => this.showError(err.message),
      });
  }

  loadBaseline(): void {
    const year = this.referenceForm.value.year;
    const month = this.referenceForm.value.month;
    if (year == null || month == null) {
      return;
    }

    this.loadingBaseline = true;
    this.planResult = null;
    this.api
      .getBaseline(year, month)
      .pipe(
        catchError((err) => PlanningApiService.toError$(err)),
        finalize(() => (this.loadingBaseline = false)),
      )
      .subscribe({
        next: (baseline) => {
          this.baseline = baseline;
          this.selectedStoreIds = baseline.stores.slice(0, 5).map((s) => s.store_id);
        },
        error: (err: ApiError) => {
          this.baseline = null;
          this.showError(err.message);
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
      .createPlan(request)
      .pipe(
        catchError((err) => PlanningApiService.toError$(err)),
        finalize(() => (this.runningPlanner = false)),
      )
      .subscribe({
        next: (result) => {
          this.planResult = result;
          this.showMessage('Planner completed successfully');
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
      .exportPlan(request)
      .pipe(
        catchError((err) => PlanningApiService.toError$(err)),
        finalize(() => (this.exporting = false)),
      )
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = `store_planning_results_${request.reference_year}_${String(request.reference_month).padStart(2, '0')}.xlsx`;
          anchor.click();
          URL.revokeObjectURL(url);
        },
        error: (err: ApiError) => this.showError(err.message),
      });
  }

  resetApp(): void {
    this.planResult = null;
    this.baseline = null;
    this.plannerForm.reset(DEFAULT_PLAN_REQUEST);
    this.loadReferencePeriods();
  }

  periodLabel(period: MonthScore): string {
    return `${period.month}/${period.year}`;
  }

  scoreForStore(projection: StoreProjection, period: MonthScore): number | null {
    const match = projection.months.find(
      (m) => m.year === period.year && m.month === period.month,
    );
    return match?.score ?? null;
  }

  chainScoreForPeriod(period: MonthScore): number | null {
    const match = this.planResult?.chain_trajectory.find(
      (m) => m.year === period.year && m.month === period.month,
    );
    return match?.score ?? null;
  }

  heatmapColor(score: number | null): string {
    if (score == null || Number.isNaN(score)) {
      return '#f5f5f5';
    }
    const clamped = Math.max(0, Math.min(100, score));
    const hue = (clamped / 100) * 120;
    return `hsl(${hue} 70% 85%)`;
  }

  toggleStoreSelection(storeId: number): void {
    if (this.selectedStoreIds.includes(storeId)) {
      this.selectedStoreIds = this.selectedStoreIds.filter((id) => id !== storeId);
    } else {
      this.selectedStoreIds = [...this.selectedStoreIds, storeId];
    }
  }

  private buildPlanRequest(): PlanRequest {
    const ref = this.referenceForm.getRawValue();
    const params = this.plannerForm.getRawValue();
    return {
      reference_year: ref.year!,
      reference_month: ref.month!,
      target_score: params.target_score!,
      n_months: params.n_months!,
      max_monthly_improve: params.max_monthly_improve!,
      priority_power: params.priority_power!,
      trajectory: params.trajectory!,
      power: params.power!,
      growth_factor: params.growth_factor!,
    };
  }

  private showError(message: string): void {
    this.snackBar.open(message, 'Close', { duration: 8000, panelClass: 'error-snackbar' });
  }

  private showMessage(message: string): void {
    this.snackBar.open(message, 'Close', { duration: 4000 });
  }
}
