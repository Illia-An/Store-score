import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';

import {
  formatMetricValue,
  getMetricConfig,
  metricInputStep,
  MetricConfig,
} from '../../../../../core/models/metric.config';
import {
  applyDraftLastMonthToTable,
  buildCounterpartPoolRows,
  buildStorePlanActualDifferenceTable,
  clipPlanScore,
  lastEstimateIndex,
  MetricMonitoringInsights,
  MetricSandboxScenario,
  MonitoringInsightsResponse,
  MonitoringStorePlanActualTable,
  monitoringSignalLabel,
  previewScenarioEvenSplit,
  ScenarioEvenSplitPreview,
  storeScoresAtPeriod,
} from '../../../../../core/models/monitoring.models';
import { MetricPlanResult } from '../../../../../core/models/planning.models';
import { MonitoringPlanActualLensComponent } from '../../monitoring-plan-actual-lens/monitoring-plan-actual-lens.component';

export interface ScenarioDialogData {
  metricId: string;
  storeId: number;
  insights: MonitoringInsightsResponse;
  metricInsights: MetricMonitoringInsights;
  planResult: MetricPlanResult | null;
  storeActualByMetricPeriod: Record<string, Record<string, Record<number, number>>> | null;
  initialDraft: number | null;
  scenario: MetricSandboxScenario;
  knobs: { floor: number; ceiling: number; maxMonthlyImprove: number };
  onScenarioPatch: (patch: Partial<MetricSandboxScenario>) => void;
  onPreview: (draft: number | null) => void;
  onRebuildScenarioPreview: () => void;
  onClearScenarioStore: (storeId: number) => void;
  onResetScenario: () => void;
}

export interface ScenarioDialogResult {
  draft: number | null;
  openStoreId?: number | null;
  excludedStoreIds?: number[];
  sourceOnlyStoreIds?: number[];
}

interface ExcludedRow {
  storeId: number;
  signalLabel: string;
}

@Component({
  selector: 'app-scenario-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MonitoringPlanActualLensComponent],
  templateUrl: './scenario-dialog.component.html',
  styleUrl: './scenario-dialog.component.scss',
})
export class ScenarioDialogComponent {
  readonly data = inject<ScenarioDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<ScenarioDialogComponent, ScenarioDialogResult>>(MatDialogRef);

  readonly formatMetricValue = formatMetricValue;
  readonly metricInputStep = metricInputStep;
  readonly monitoringSignalLabel = monitoringSignalLabel;

  draftValue: number | null = this.data.initialDraft;
  localScenario: MetricSandboxScenario = { ...this.data.scenario };
  bucketExpanded = false;

  get metric(): MetricConfig {
    return getMetricConfig(this.data.metricId);
  }

  get lensDraftLast(): number | null {
    return this.draftValue;
  }

  get baseTable(): MonitoringStorePlanActualTable | null {
    return buildStorePlanActualDifferenceTable(
      this.data.planResult,
      this.data.storeId,
      this.data.insights,
      this.data.metricId,
      this.actualByPeriod,
    );
  }

  get table(): MonitoringStorePlanActualTable | null {
    const base = this.baseTable;
    if (!base) {
      return null;
    }
    if (this.draftValue == null) {
      return base;
    }
    const direction = this.data.planResult?.direction ?? 'higher_is_better';
    return applyDraftLastMonthToTable(base, this.draftValue, direction);
  }

  get lastEstimateIndex(): number {
    const base = this.baseTable;
    return base ? lastEstimateIndex(base) : -1;
  }

  get hasDraft(): boolean {
    return this.draftValue != null;
  }

  get originalLast(): number | null {
    const base = this.baseTable;
    if (!base) {
      return null;
    }
    const lastIndex = lastEstimateIndex(base);
    return lastIndex >= 0 ? base.estimate[lastIndex] : null;
  }

  get scenarioSourceStoreIds(): number[] {
    const ids = new Set([
      ...this.localScenario.previewedSourceIds,
      ...Object.keys(this.localScenario.sourceDrafts).map((id) => Number(id)),
    ]);
    return [...ids].sort((left, right) => left - right);
  }

  get activeScenarioSourceStoreIds(): number[] {
    const ids = new Set(this.scenarioSourceStoreIds);
    if (this.draftValue != null) {
      ids.add(this.data.storeId);
    }
    if (!ids.size) {
      return [this.data.storeId];
    }
    return [...ids].sort((left, right) => left - right);
  }

  get excludedRows(): ExcludedRow[] {
    return this.data.metricInsights.stores
      .filter((row) => this.localScenario.excludedStoreIds.includes(row.store_id))
      .map((row) => ({
        storeId: row.store_id,
        signalLabel: monitoringSignalLabel(row.signal),
      }))
      .sort((left, right) => left.storeId - right.storeId);
  }

  get scenarioPreview(): ScenarioEvenSplitPreview | null {
    const scores = this.periodScores;
    if (!scores || !this.localScenario.previewedSourceIds.length) {
      return null;
    }
    return previewScenarioEvenSplit({
      sourceDrafts: this.localScenario.sourceDrafts,
      previewedSourceIds: this.localScenario.previewedSourceIds,
      stores: this.data.metricInsights.stores,
      scores,
      knobs: this.data.knobs,
      excludedStoreIds: this.localScenario.excludedStoreIds,
      sourceOnlyStoreIds: this.localScenario.sourceOnlyStoreIds,
    });
  }

  /** Pool size for bucket line — from preview when active, else eligible counterpart count. */
  get poolCount(): number {
    if (this.scenarioPreview) {
      return this.scenarioPreview.pool.length;
    }
    return this.eligiblePoolRows.length;
  }

  get poolSignalSummary(): string {
    if (this.scenarioPreview?.poolSignals.length) {
      return this.scenarioPreview.poolSignals.map((s) => this.poolSignalShortLabel(s)).join(' + ');
    }
    const signals = new Set(this.eligiblePoolRows.map((row) => row.signal));
    if (!signals.size) {
      return '—';
    }
    return [...signals].map((s) => this.poolSignalShortLabel(s)).join(' + ');
  }

  get summaryTaken(): number {
    return this.scenarioPreview?.totalSourceDelta ?? 0;
  }

  get summaryDistributed(): number {
    return this.scenarioPreview?.distributed ?? 0;
  }

  get summaryLeftover(): number {
    return this.scenarioPreview?.unplaced ?? 0;
  }

  get hasLeftover(): boolean {
    return Math.abs(this.summaryLeftover) > 1e-9;
  }

  onDraftInput(event: Event): void {
    const base = this.baseTable;
    if (!base) {
      return;
    }
    const lastIndex = lastEstimateIndex(base);
    const original = lastIndex >= 0 ? base.estimate[lastIndex] : null;
    if (lastIndex < 0 || original == null) {
      return;
    }
    const parsed = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(parsed)) {
      this.draftValue = null;
      return;
    }
    const previous = lastIndex > 0 ? (base.estimate[lastIndex - 1] ?? null) : null;
    const clipped = clipPlanScore(parsed, previous, this.data.knobs);
    this.draftValue = Math.abs(clipped - original) < 1e-9 ? null : clipped;
  }

  resetDraft(): void {
    this.draftValue = null;
  }

  preview(): void {
    if (this.draftValue != null) {
      const nextDrafts = { ...this.localScenario.sourceDrafts, [this.data.storeId]: this.draftValue };
      this.patchLocal({ sourceDrafts: nextDrafts });
    }
    this.data.onPreview(this.draftValue);
    const nextPreviewed = new Set(this.localScenario.previewedSourceIds);
    if (this.draftValue == null) {
      nextPreviewed.delete(this.data.storeId);
    } else {
      nextPreviewed.add(this.data.storeId);
    }
    this.localScenario = {
      ...this.localScenario,
      previewedSourceIds: [...nextPreviewed].sort((a, b) => a - b),
    };
  }

  openScenarioStore(storeId: number): void {
    this.dialogRef.close({
      draft: this.draftValue,
      openStoreId: storeId,
      excludedStoreIds: this.localScenario.excludedStoreIds,
      sourceOnlyStoreIds: this.localScenario.sourceOnlyStoreIds,
    });
  }

  toggleBucket(): void {
    this.bucketExpanded = !this.bucketExpanded;
  }

  close(): void {
    this.dialogRef.close({
      draft: this.draftValue,
      excludedStoreIds: this.localScenario.excludedStoreIds,
      sourceOnlyStoreIds: this.localScenario.sourceOnlyStoreIds,
    });
  }

  private poolSignalShortLabel(signal: string): string {
    switch (signal) {
      case 'behind_plan':
        return 'Behind';
      case 'ahead_of_plan':
        return 'Ahead';
      case 'on_plan':
        return 'On plan';
      case 'outside_band':
        return 'Outside band';
      default:
        return monitoringSignalLabel(signal as never);
    }
  }

  private get eligiblePoolRows() {
    const scores = this.periodScores;
    if (!scores) {
      return [];
    }
    const storeRow = this.data.metricInsights.stores.find((row) => row.store_id === this.data.storeId);
    const { rows } = buildCounterpartPoolRows({
      focusedStoreId: this.data.storeId,
      focusedSignal: storeRow?.signal ?? 'on_plan',
      focusedDeviation: storeRow?.latest?.deviation ?? null,
      stores: this.data.metricInsights.stores,
      scores,
      excludedStoreIds: this.localScenario.excludedStoreIds,
      sourceOnlyStoreIds: this.localScenario.sourceOnlyStoreIds,
      sourceStoreIds: this.activeScenarioSourceStoreIds,
    });
    return rows;
  }

  private get periodScores() {
    const plan = this.data.planResult;
    const base = this.baseTable;
    if (!plan || !base) {
      return null;
    }
    const lastIndex = lastEstimateIndex(base);
    const lastColumn = lastIndex >= 0 ? base.columns[lastIndex] : null;
    if (!lastColumn) {
      return null;
    }
    const previousColumn = lastIndex > 0 ? base.columns[lastIndex - 1] : null;
    return storeScoresAtPeriod(plan, lastColumn, previousColumn);
  }

  private patchLocal(patch: Partial<MetricSandboxScenario>): void {
    this.localScenario = { ...this.localScenario, ...patch };
    this.data.onScenarioPatch(patch);
  }

  private get actualByPeriod(): Record<string, number> {
    const byPeriod = this.data.storeActualByMetricPeriod?.[this.data.metricId];
    if (!byPeriod) {
      return {};
    }
    const series: Record<string, number> = {};
    for (const [key, byStore] of Object.entries(byPeriod)) {
      const score = byStore[this.data.storeId];
      if (score != null && Number.isFinite(score)) {
        series[key] = score;
      }
    }
    return series;
  }
}
