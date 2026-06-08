import { Routes } from '@angular/router';
import { authGuard, guestGuard, roleGuard } from './core/guards';
import { ShellComponent } from './layout/shell.component';
import { LoginComponent } from './features/login/login.component';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { ProjectsComponent } from './features/projects/projects.component';
import { RunsComponent } from './features/runs/runs.component';
import { RunDetailComponent } from './features/run-detail/run-detail.component';
import { NewRunComponent } from './features/new-run/new-run.component';
import { SurfacesComponent } from './features/surfaces/surfaces.component';
import { CheckpointsComponent } from './features/checkpoints/checkpoints.component';
import { SettingsComponent } from './features/settings/settings.component';
import { UsersComponent } from './features/users/users.component';
import { AuditComponent } from './features/audit/audit.component';

export const routes: Routes = [
  { path: 'login', component: LoginComponent, canActivate: [guestGuard] },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: 'dashboard', component: DashboardComponent },
      { path: 'new-run', component: NewRunComponent },
      { path: 'runs', component: RunsComponent },
      { path: 'runs/:id', component: RunDetailComponent },
      { path: 'projects', component: ProjectsComponent },
      { path: 'surfaces', component: SurfacesComponent },
      { path: 'checkpoints', component: CheckpointsComponent },
      { path: 'users', component: UsersComponent, canActivate: [roleGuard], data: { permissions: ['users.manage'] } },
      { path: 'audit', component: AuditComponent, canActivate: [roleGuard], data: { permissions: ['audit.view.all', 'audit.view.project'] } },
      { path: 'settings', component: SettingsComponent, canActivate: [roleGuard], data: { permissions: ['settings.manage'] } },
    ],
  },
  { path: '**', redirectTo: '' },
];
