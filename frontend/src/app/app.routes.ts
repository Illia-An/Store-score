import { Routes } from '@angular/router';
import { PlannerComponent } from './pages/planner/planner.component';
import { StorePageComponent } from './pages/planner/store-page.component';

export const routes: Routes = [
  { path: '', component: PlannerComponent },
  { path: 'store', component: StorePageComponent },
  { path: '**', redirectTo: '' },
];
