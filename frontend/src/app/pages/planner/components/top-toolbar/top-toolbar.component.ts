import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';

import {
  CHAIN_VIEW_OPTIONS,
  ChainViewMode,
  PlannerSessionService,
} from '../../../../core/services/planner-session.service';

@Component({
  selector: 'app-top-toolbar',
  standalone: true,
  imports: [MatButtonModule, MatMenuModule, RouterLink, RouterLinkActive],
  templateUrl: './top-toolbar.component.html',
  styleUrl: './top-toolbar.component.scss',
})
export class TopToolbarComponent {
  readonly session = inject(PlannerSessionService);
  readonly chainViewOptions = CHAIN_VIEW_OPTIONS;

  get chainViewLabel(): string {
    return (
      this.chainViewOptions.find((option) => option.value === this.session.chainView)?.label ??
      'Chain overall view'
    );
  }

  selectChainView(mode: ChainViewMode): void {
    this.session.setChainView(mode);
  }

  resetView(): void {
    this.session.resetChainView();
  }

  resetApp(): void {
    this.session.resetApp();
  }
}
