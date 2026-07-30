import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { map } from 'rxjs/operators';

import { environment } from '../../../environments/environment';
import { DEFAULT_METRIC_ID, MetricId } from '../models/metric.config';
import {
  ApiError,
  BaselineResponse,
  fallbackPlanExportFilename,
  legacyPlanRequestToMultiMetric,
  MultiMetricBaselineResponse,
  MultiMetricPlanRequest,
  parseContentDispositionFilename,
  PlanExportResponse,
  PlanRequest,
  PlanResponse,
  ReferencePeriods,
} from '../models/planning.models';

@Injectable({ providedIn: 'root' })
export class PlanningApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiUrl;

  getReferencePeriods(): Observable<ReferencePeriods> {
    return this.http.get<ReferencePeriods>(`${this.baseUrl}/baseline/reference-periods`);
  }

  /** Single-metric baseline (existing Angular contract). */
  getBaseline(year: number, month: number, metricId: MetricId = DEFAULT_METRIC_ID): Observable<BaselineResponse> {
    const params = new HttpParams()
      .set('year', year)
      .set('month', month)
      .set('metric_id', metricId);
    return this.http.get<BaselineResponse>(`${this.baseUrl}/baseline`, { params });
  }

  /** Compact baseline for all prepared metrics. */
  getAllMetricsBaseline(year: number, month: number): Observable<MultiMetricBaselineResponse> {
    const params = new HttpParams()
      .set('year', year)
      .set('month', month)
      .set('all_metrics', 'true');
    return this.http.get<MultiMetricBaselineResponse>(`${this.baseUrl}/baseline`, { params });
  }

  /**
   * Run multi-metric planning (preferred API).
   *
   * @example
   * runMultiMetricPlan({
   *   reference_year: 2024,
   *   reference_month: 1,
   *   horizon: 6,
   *   targets: { five_percent: 75, tts: 4.5 },
   *   params: { trajectory: 'uniform' },
   * })
   */
  runMultiMetricPlan(request: MultiMetricPlanRequest): Observable<PlanResponse> {
    return this.http.post<PlanResponse>(`${this.baseUrl}/plans`, request);
  }

  /** Export plan workbook — Excel formatting is server-side only. */
  exportMultiMetricPlan(request: MultiMetricPlanRequest): Observable<PlanExportResponse> {
    return this.http
      .post(`${this.baseUrl}/plans/export`, request, {
        responseType: 'blob',
        observe: 'response',
      })
      .pipe(
        map((response) => ({
          blob: response.body ?? new Blob(),
          filename: parseContentDispositionFilename(
            response.headers.get('Content-Disposition'),
            fallbackPlanExportFilename(request),
          ),
        })),
      );
  }

  /**
   * @deprecated Use {@link runMultiMetricPlan} with {@link MultiMetricPlanRequest}.
   * Kept for backward compatibility — accepts the same multi-metric body.
   */
  createPlan(request: MultiMetricPlanRequest): Observable<PlanResponse> {
    return this.runMultiMetricPlan(request);
  }

  /**
   * @deprecated Use {@link exportMultiMetricPlan}.
   * Kept for backward compatibility.
   */
  exportPlan(request: MultiMetricPlanRequest): Observable<Blob> {
    return this.exportMultiMetricPlan(request).pipe(map((exportResponse) => exportResponse.blob));
  }

  /**
   * Legacy single-metric planning via converted multi-metric body.
   * API still accepts the old field names server-side; this path sends
   * the preferred `targets` / `horizon` / `params` shape.
   */
  runLegacyPlan(request: PlanRequest): Observable<PlanResponse> {
    return this.runMultiMetricPlan(legacyPlanRequestToMultiMetric(request));
  }

  static parseError(error: HttpErrorResponse): ApiError {
    if (error.error && typeof error.error === 'object' && 'error' in error.error) {
      return error.error as ApiError;
    }
    return {
      error: 'UNKNOWN_ERROR',
      message: error.message || 'Unexpected error',
    };
  }

  static toError$(error: HttpErrorResponse) {
    return throwError(() => PlanningApiService.parseError(error));
  }
}
