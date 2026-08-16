import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  buildMonitoringInsightsRequest,
  MonitoringInsightsRequest,
  MonitoringInsightsResponse,
  MonitoringParams,
} from '../models/monitoring.models';
import { MultiMetricPlanResult } from '../models/planning.models';
import { PlanningApiService } from './planning-api.service';

@Injectable({ providedIn: 'root' })
export class MonitoringApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiUrl;

  evaluateInsights(
    planCache: MultiMetricPlanResult,
    options?: { asOfYear?: number; asOfMonth?: number; params?: MonitoringParams },
  ): Observable<MonitoringInsightsResponse> {
    const body = buildMonitoringInsightsRequest(planCache, options);
    return this.http.post<MonitoringInsightsResponse>(`${this.baseUrl}/monitoring/insights`, body);
  }

  evaluateInsightsRequest(body: MonitoringInsightsRequest): Observable<MonitoringInsightsResponse> {
    return this.http.post<MonitoringInsightsResponse>(`${this.baseUrl}/monitoring/insights`, body);
  }

  static readonly parseError = PlanningApiService.parseError;
  static readonly toError$ = PlanningApiService.toError$;
}
