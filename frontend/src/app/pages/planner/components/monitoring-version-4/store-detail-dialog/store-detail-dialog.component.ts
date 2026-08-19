import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';

import { formatMetricValue, getMetricConfig, metricInputStep, MetricConfig } from '../../../../../core/models/metric.config';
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
  previewScenarioEvenSplit,
  previewWhatIfEvenSplit,
  SandboxViewMode,
  storeScoresAtPeriod,
  ScenarioEvenSplitPreview,
  WhatIfEvenSplitPreview,
  monitoringSignalLabel,
} from '../../../../../core/models/monitoring.models';
import { MetricPlanResult } from '../../../../../core/models/planning.models';
import { MonitoringPlanActualLensComponent } from '../../monitoring-plan-actual-lens/monitoring-plan-actual-lens.component';

export interface StoreDetailDialogData {
  metricId: string;
  storeId: number;
  insights: MonitoringInsightsResponse;
  metricInsights: MetricMonitoringInsights;
  planResult: MetricPlanResult | null;
  storeActualByMetricPeriod: Record<string, Record<string, Record<number, number>>> | null;
  initialDraft: number | null;
  initialPreviewDraft: number | null;
  scenario: MetricSandboxScenario;
  knobs: { floor: number; ceiling: number; maxMonthlyImprove: number };
  onScenarioPatch: (patch: Partial<MetricSandboxScenario>) => void;
  onPreview: (draft: number | null) => void;
  onRebuildScenarioPreview: () => void;
  onClearScenarioStore: (storeId: number) => void;
  onResetScenario: () => void;
}

export interface StoreDetailDialogResult {
  draft: number | null;
  openStoreId?: number | null;
  viewMode?: SandboxViewMode;
  excludedStoreIds?: number[];
  sourceOnlyStoreIds?: number[];
}

interface CounterpartRow {
  storeId: number;
  signalLabel: string;
  included: boolean;
  sourceOnly: boolean;
}

@Component({
  selector: 'app-store-detail-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MonitoringPlanActualLensComponent],
  templateUrl: './store-detail-dialog.component.html',
  styleUrl: './store-detail-dialog.component.scss',
})
export class StoreDetailDialogComponent {
  readonly data = inject<StoreDetailDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<StoreDetailDialogComponent, StoreDetailDialogResult>>(MatDialogRef);

  readonly formatMetricValue = formatMetricValue;
  readonly metricInputStep = metricInputStep;
  readonly monitoringSignalLabel = monitoringSignalLabel;
  readonly viewModes: SandboxViewMode[] = ['base', 'preview', 'diff'];

  /** Local draft — mutated only in this dialog sandbox, never touches the plan. */
  draftValue: number | null = this.data.initialDraft;
  localScenario: MetricSandboxScenario = { ...this.data.scenario };

  get metric(): MetricConfig {
    return getMetricConfig(this.data.metricId);
  }

  get viewMode(): SandboxViewMode {
    return this.localScenario.viewMode;
  }

  get lensDraftLast(): number | null {
    if (this.viewMode === 'base') {
      return null;
    }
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
    if (this.viewMode === 'base' || this.draftValue == null) {
      return base;
    }
    const direction = this.data.planResult?.direction ?? 'higher_is_better';
    return applyDraftLastMonthToTable(base, this.draftValue, direction);
  }

  get estimateDiffRow(): Array<number | null> | null {
    const base = this.baseTable;
    const preview = this.table;
    if (!base || !preview || this.viewMode !== 'diff' || this.draftValue == null) {
      return null;
    }
    return base.estimate.map((value, index) => {
      const next = preview.estimate[index];
      if (value == null || next == null) {
        return null;
      }
      return next - value;
    });
  }

  get lastEstimateIndex(): number {
    const base = this.baseTable;
    return base ? lastEstimateIndex(base) : -1;
  }

  get hasDraft(): boolean {
    return this.draftValue != null;
  }

  get hasPreview(): boolean {
    return this.localScenario.previewedSourceIds.includes(this.data.storeId);
  }

  get scenarioSourceStoreIds(): number[] {
    const ids = new Set([
      ...this.localScenario.previewedSourceIds,
      ...Object.keys(this.localScenario.sourceDrafts).map((id) => Number(id)),
    ]);
    return [...ids].sort((left, right) => left - right);
  }

  /** Source stores for pool exclusion — includes current draft even before preview. */
  get activeScenarioSourceStoreIds(): number[] {
    const ids = new Set(this.scenarioSourceStoreIds);
    if (this.hasDraft) {
      ids.add(this.data.storeId);
    }
    if (!ids.size) {
      return [this.data.storeId];
    }
    return [...ids].sort((left, right) => left - right);
  }

  get canExcludeSelectedSources(): boolean {
    return this.activeScenarioSourceStoreIds.length > 0;
  }

  get scenarioCandidateStoreIds(): number[] {
    return this.data.metricInsights.stores
      .filter((row) => row.latest != null && row.signal !== 'insufficient_history')
      .map((row) => row.store_id)
      .filter((storeId) => storeId !== this.data.storeId && !this.scenarioSourceStoreIds.includes(storeId))
      .sort((left, right) => left - right);
  }

  get counterpartRows(): CounterpartRow[] {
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
      excludedStoreIds: [],
      sourceOnlyStoreIds: [],
      sourceStoreIds: this.activeScenarioSourceStoreIds,
    });
    return rows.map((row) => ({
      storeId: row.store_id,
      signalLabel: monitoringSignalLabel(row.signal),
      included: !this.localScenario.excludedStoreIds.includes(row.store_id),
      sourceOnly: this.localScenario.sourceOnlyStoreIds.includes(row.store_id),
    }));
  }

  get excludedRows(): CounterpartRow[] {
    return this.data.metricInsights.stores
      .filter((row) => this.localScenario.excludedStoreIds.includes(row.store_id))
      .map((row) => ({
        storeId: row.store_id,
        signalLabel: monitoringSignalLabel(row.signal),
        included: false,
        sourceOnly: this.localScenario.sourceOnlyStoreIds.includes(row.store_id),
      }))
      .sort((left, right) => left.storeId - right.storeId);
  }

  get whatIfPreview(): WhatIfEvenSplitPreview | null {
    const base = this.baseTable;
    const plan = this.data.planResult;
    const scores = this.periodScores;
    if (this.draftValue == null || base == null || plan == null || scores == null) {
      return null;
    }
    const lastIndex = lastEstimateIndex(base);
    const lastColumn = lastIndex >= 0 ? base.columns[lastIndex] : null;
    if (!lastColumn) {
      return null;
    }
    const storeRow = this.data.metricInsights.stores.find((s) => s.store_id === this.data.storeId);
    return previewWhatIfEvenSplit({
      selectedStoreId: this.data.storeId,
      selectedSignal: storeRow?.signal ?? 'on_plan',
      selectedDeviation: storeRow?.latest?.deviation ?? null,
      proposedLast: this.draftValue,
      stores: this.data.metricInsights.stores,
      scores,
      knobs: this.data.knobs,
      excludedStoreIds: this.localScenario.excludedStoreIds,
      sourceOnlyStoreIds: this.localScenario.sourceOnlyStoreIds,
    });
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

  poolSignalLabels(preview: WhatIfEvenSplitPreview | ScenarioEvenSplitPreview): string {
    return preview.poolSignals.map((s) => monitoringSignalLabel(s)).join(', ');
  }

  counterpartChipTitle(row: CounterpartRow): string {
    const status = row.included ? 'included' : 'excluded';
    const sourceOnly = row.sourceOnly ? ' · source only' : '';
    return `Store ${row.storeId} · ${row.signalLabel} · ${status}${sourceOnly}`;
  }

  setViewMode(mode: SandboxViewMode): void {
    this.patchLocal({ viewMode: mode });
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

  clearPreview(): void {
    this.data.onPreview(null);
    this.localScenario = { ...this.localScenario, previewedSourceIds: this.localScenario.previewedSourceIds.filter((id) => id !== this.data.storeId) };
  }

  toggleCounterpart(storeId: number, included: boolean): void {
    const excluded = new Set(this.localScenario.excludedStoreIds);
    if (included) {
      excluded.delete(storeId);
    } else {
      excluded.add(storeId);
    }
    this.patchLocal({ excludedStoreIds: [...excluded].sort((a, b) => a - b) });
    this.data.onRebuildScenarioPreview();
  }

  includeAllCounterparts(): void {
    const candidateIds = new Set(this.counterpartRows.map((row) => row.storeId));
    this.patchLocal({
      excludedStoreIds: this.localScenario.excludedStoreIds.filter((id) => !candidateIds.has(id)),
    });
    this.data.onRebuildScenarioPreview();
  }

  excludeSelectedSourcesFromPool(): void {
    const sourceIds = this.activeScenarioSourceStoreIds;
    if (!sourceIds.length) {
      return;
    }
    this.patchLocal({
      sourceOnlyStoreIds: [...new Set([...this.localScenario.sourceOnlyStoreIds, ...sourceIds])].sort(
        (a, b) => a - b,
      ),
      excludedStoreIds: [...new Set([...this.localScenario.excludedStoreIds, ...sourceIds])].sort(
        (a, b) => a - b,
      ),
    });
    this.data.onRebuildScenarioPreview();
  }

  restoreExcluded(storeId: number): void {
    this.toggleCounterpart(storeId, true);
  }

  removeScenarioStore(storeId: number): void {
    this.data.onClearScenarioStore(storeId);
    this.localScenario = {
      ...this.localScenario,
      previewedSourceIds: this.localScenario.previewedSourceIds.filter((id) => id !== storeId),
      sourceDrafts: Object.fromEntries(
        Object.entries(this.localScenario.sourceDrafts).filter(([id]) => Number(id) !== storeId),
      ),
    };
  }

  resetScenario(): void {
    this.data.onResetScenario();
    this.localScenario = {
      sourceDrafts: {},
      excludedStoreIds: [],
      sourceOnlyStoreIds: [],
      viewMode: 'preview',
      previewedSourceIds: [],
      previewShiftsByStore: {},
    };
    this.draftValue = null;
  }

  openScenarioStore(storeId: number): void {
    this.dialogRef.close({
      draft: this.draftValue,
      openStoreId: storeId,
      viewMode: this.localScenario.viewMode,
      excludedStoreIds: this.localScenario.excludedStoreIds,
      sourceOnlyStoreIds: this.localScenario.sourceOnlyStoreIds,
    });
  }

  close(): void {
    this.dialogRef.close({
      draft: this.draftValue,
      viewMode: this.localScenario.viewMode,
      excludedStoreIds: this.localScenario.excludedStoreIds,
      sourceOnlyStoreIds: this.localScenario.sourceOnlyStoreIds,
    });
  }

  private patchLocal(patch: Partial<MetricSandboxScenario>): void {
    this.localScenario = { ...this.localScenario, ...patch };
    this.data.onScenarioPatch(patch);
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
