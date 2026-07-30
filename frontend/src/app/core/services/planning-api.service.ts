import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, throwError } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  ApiError,
  BaselineResponse,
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

  getBaseline(year: number, month: number): Observable<BaselineResponse> {
    const params = new HttpParams().set('year', year).set('month', month);
    return this.http.get<BaselineResponse>(`${this.baseUrl}/baseline`, { params });
  }

  createPlan(request: PlanRequest): Observable<PlanResponse> {
    return this.http.post<PlanResponse>(`${this.baseUrl}/plans`, request);
  }

  exportPlan(request: PlanRequest): Observable<Blob> {
    return this.http.post(`${this.baseUrl}/plans/export`, request, {
      responseType: 'blob',
    });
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
