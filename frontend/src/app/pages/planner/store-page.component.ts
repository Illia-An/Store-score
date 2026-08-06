import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';

import { PlannerSessionService } from '../../core/services/planner-session.service';
import { StoreDetailComponent } from './components/store-detail/store-detail.component';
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
    StoreDetailComponent,
  ],
  templateUrl: './store-page.component.html',
  styleUrl: './store-page.component.scss',
})
export class StorePageComponent implements OnInit {
  readonly session = inject(PlannerSessionService);
  private readonly route = inject(ActivatedRoute);

  ngOnInit(): void {
    this.session.ensureInitialized();
    this.route.queryParamMap.subscribe((params) => {
      this.session.applyStoreIdFromQuery(params.get('storeId'));
      this.session.ensureSelectedStoreId();
    });
  }

  onStoreIdChange(storeId: number | null): void {
    this.session.onSelectedStoreIdChange(storeId);
  }
}
