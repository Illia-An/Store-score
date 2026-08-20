import { DecimalPipe } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';

import {
  directionBadgeClass,
  directionLabelWithArrow,
  formatCurrentValue,
  formatMetricValue,
  METRIC_CONFIG,
  metricInputStep,
  storeScoreColumnLabel,
  TARGET_MUST_IMPROVE_MESSAGE,
} from '../../core/models/metric.config';
import { PlannerSessionService } from '../../core/services/planner-session.service';
import { ChainDashboardComponent } from './components/chain-dashboard/chain-dashboard.component';
import { MonitoringLensPreviewComponent } from './components/monitoring-lens-preview/monitoring-lens-preview.component';
import { MonitoringSummaryComponent } from './components/monitoring-summary/monitoring-summary.component';
import { MonitoringVersion3Component } from './components/monitoring-version-3/monitoring-version-3.component';
import { MonitoringVersion5Component } from './components/monitoring-version-5/monitoring-version-5.component';
import { MonitoringVersion4Component } from './components/monitoring-version-4/monitoring-version-4.component';
import { PlannerVisualizationComponent } from './components/planner-visualization/planner-visualization.component';
import { TopToolbarComponent } from './components/top-toolbar/top-toolbar.component';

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
    TopToolbarComponent,
    ChainDashboardComponent,
    MonitoringSummaryComponent,
    MonitoringLensPreviewComponent,
    MonitoringVersion3Component,
    MonitoringVersion5Component,
    MonitoringVersion4Component,
    PlannerVisualizationComponent,
  ],
  templateUrl: './planner.component.html',
  styleUrl: './planner.component.scss',
})
export class PlannerComponent implements OnInit {
  readonly session = inject(PlannerSessionService);

  readonly metricOptions = METRIC_CONFIG;
  readonly directionLabelWithArrow = directionLabelWithArrow;
  readonly formatCurrentValue = formatCurrentValue;
  readonly storeScoreColumnLabel = storeScoreColumnLabel;
  readonly formatMetricValue = formatMetricValue;
  readonly metricInputStep = metricInputStep;
  readonly directionBadgeClass = directionBadgeClass;
  readonly targetMustImproveMessage = TARGET_MUST_IMPROVE_MESSAGE;

  ngOnInit(): void {
    this.session.ensureInitialized();
    this.session.setScopeKind('chain');
  }
}
