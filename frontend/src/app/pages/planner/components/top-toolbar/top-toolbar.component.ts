import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';

import {
  KPI_VIEW_OPTIONS,
  KpiViewSelection,
  PlannerSessionService,
} from '../../../../core/services/planner-session.service';

@Component({
  selector: 'app-top-toolbar',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatFormFieldModule, MatSelectModule],
  templateUrl: './top-toolbar.component.html',
  styleUrl: './top-toolbar.component.scss',
})
export class TopToolbarComponent {
  readonly session = inject(PlannerSessionService);
  private readonly router = inject(Router);

  readonly kpiViewOptions = KPI_VIEW_OPTIONS;

  get scopeValue(): 'chain' | number {
    if (this.session.scopeKind === 'store' && this.session.selectedStoreId != null) {
      return this.session.selectedStoreId;
    }
    return 'chain';
  }

  onScopeChange(value: 'chain' | number): void {
    if (value === 'chain') {
      this.session.setScopeKind('chain');
      void this.router.navigateByUrl('/');
      return;
    }
    this.session.onSelectedStoreIdChange(value);
    this.session.setScopeKind('store');
    void this.router.navigate(['/store'], { queryParams: { storeId: value } });
  }

  onKpiViewChange(view: KpiViewSelection): void {
    this.session.setKpiView(view);
  }

  resetView(): void {
    this.session.resetChainView();
    this.session.setKpiView('all');
    this.session.setScopeKind('chain');
    void this.router.navigateByUrl('/');
  }

  resetApp(): void {
    this.session.resetApp();
    void this.router.navigateByUrl('/');
  }

  asScope(value: unknown): 'chain' | number {
    return value as 'chain' | number;
  }

  asKpiView(value: unknown): KpiViewSelection {
    return value as KpiViewSelection;
  }
}
