import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';

import { PlannerSessionService } from '../../core/services/planner-session.service';
import { StoreDashboardComponent } from './components/store-dashboard/store-dashboard.component';
import { StoreDetailComponent } from './components/store-detail/store-detail.component';
import { MonitoringStoreBadgeComponent } from './components/monitoring-store-badge/monitoring-store-badge.component';
import { TopToolbarComponent } from './components/top-toolbar/top-toolbar.component';

@Component({
  selector: 'app-store-page',
  standalone: true,
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    RouterLink,
    TopToolbarComponent,
    StoreDashboardComponent,
    StoreDetailComponent,
    MonitoringStoreBadgeComponent,
  ],
  templateUrl: './store-page.component.html',
  styleUrl: './store-page.component.scss',
})
export class StorePageComponent implements OnInit {
  readonly session = inject(PlannerSessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  ngOnInit(): void {
    this.session.ensureInitialized();
    this.session.setScopeKind('store');
    this.route.queryParamMap.subscribe((params) => {
      this.session.applyStoreIdFromQuery(params.get('storeId'));
      this.session.ensureSelectedStoreId();
    });
  }

  onStoreIdChange(storeId: number | null): void {
    this.session.onSelectedStoreIdChange(storeId);
    if (storeId != null) {
      void this.router.navigate(['/store'], { queryParams: { storeId } });
    }
  }
}
