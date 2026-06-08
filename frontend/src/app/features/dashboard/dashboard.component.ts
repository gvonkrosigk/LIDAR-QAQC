import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { BackendHealth, BackendService } from '../../core/backend.service';
import { AuthService } from '../../core/auth.service';
import { AuditEntry, CheckpointSet, Project, Run, Surface } from '../../core/models';
import { LocalDbService } from '../../core/local-db.service';
import {
  firstName,
  formatLegacyDate,
  qlBadgeClass,
  runVerdict,
  statusBadgeLabel as legacyStatusBadgeLabel,
  statusBadgeClass,
  timeAgo,
} from '../../core/legacy-ui';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <div class="page dashboard-page">
      <div class="page-header">
        <div>
          <div class="page-title">▾ Dashboard</div>
          <div class="page-sub">
            Client · Internal · Project Group · All Projects · {{ todayLabel }}
          </div>
        </div>
        <div class="page-actions">
          <span class="badge" [ngClass]="systemBadgeClass">● {{ systemTitle }}</span>
          <a *ngIf="auth.can('runs.create')" class="btn btn-primary" routerLink="/new-run">+ New QA Run</a>
        </div>
      </div>

      <div class="metric-strip">
        <div class="metric-cell">
          <div class="metric-lbl">Active Projects</div>
          <div class="metric-val">{{ activeProjects.length }}</div>
          <div class="metric-trend">of {{ projects.length }} total</div>
        </div>
        <div class="metric-cell">
          <div class="metric-lbl">Total QA Runs</div>
          <div class="metric-val neutral">{{ runs.length }}</div>
          <div class="metric-trend">{{ completedRuns.length }} completed</div>
        </div>
        <div class="metric-cell">
          <div class="metric-lbl">Pass Rate</div>
          <div class="metric-val" [ngClass]="passRate >= 80 ? 'green' : passRate >= 60 ? 'amber' : 'red'">
            {{ passRate }}<span class="metric-unit">%</span>
          </div>
          <div class="metric-trend">{{ passedRuns.length }} passed</div>
        </div>
        <div class="metric-cell">
          <div class="metric-lbl">Avg RMSEz</div>
          <div class="metric-val" [ngClass]="avgRmse != null && avgRmse <= 10 ? 'green' : avgRmse != null && avgRmse <= 20 ? 'amber' : 'red'">
            {{ avgRmse != null ? avgRmse.toFixed(1) : '—' }}<span class="metric-unit">{{ avgRmse != null ? 'cm' : '' }}</span>
          </div>
          <div class="metric-trend">across completed runs</div>
        </div>
        <div class="metric-cell">
          <div class="metric-lbl">Surfaces Registered</div>
          <div class="metric-val neutral">{{ surfaces.length }}</div>
          <div class="metric-trend">{{ surfaces.length ? 'available for run setup' : 'none yet' }}</div>
        </div>
        <div class="metric-cell">
          <div class="metric-lbl">Pending Jobs</div>
          <div class="metric-val" [ngClass]="pendingCount > 0 ? 'amber' : 'neutral'">{{ pendingCount }}</div>
          <div class="metric-trend">{{ pendingCount > 0 ? 'waiting in queue' : 'all caught up' }}</div>
        </div>
      </div>

      <div class="dashboard-grid">
        <section class="dashboard-card tone-blue">
          <div class="dashboard-card-head">
            <span class="dashboard-tag">PROJECTS</span>
            <span class="dashboard-title">Projects List</span>
            <span class="dashboard-subtitle">{{ projects.length }} total</span>
          </div>
          <div class="dashboard-body">
            <div class="dashboard-search">
              <input class="input" [(ngModel)]="projectQuery" placeholder="Search projects">
            </div>
            <div class="dashboard-list scroll">
              <ng-container *ngIf="filteredProjects.length; else noProjects">
                <button
                  *ngFor="let project of filteredProjects"
                  type="button"
                  class="dashboard-item"
                  [class.selected]="project.id === selectedProjectId"
                  (click)="selectProject(project.id)"
                >
                  <div>
                    <div class="dashboard-item-title">{{ project.name }}</div>
                    <div class="dashboard-item-meta">
                      {{ project.crs_description || 'CRS not set' }} · {{ formatDate(project.created_at) }}
                    </div>
                  </div>
                  <div class="dashboard-item-right">
                    <span class="badge" [ngClass]="statusBadge(project.status)">{{ statusBadgeLabel(project.status) }}</span>
                    <span class="badge badge-gray">{{ runCountForProject(project.id) }} run{{ runCountForProject(project.id) === 1 ? '' : 's' }} · {{ surfaceCountForProject(project.id) }} surface{{ surfaceCountForProject(project.id) === 1 ? '' : 's' }}</span>
                  </div>
                </button>
              </ng-container>
              <ng-template #noProjects>
                <div class="dashboard-empty">{{ projectEmptyMessage }}</div>
              </ng-template>
            </div>
          </div>
        </section>

        <section class="dashboard-card tone-green">
          <div class="dashboard-card-head">
            <span class="dashboard-tag">RUNS</span>
            <span class="dashboard-title">Recent QA Runs</span>
            <span class="dashboard-subtitle">{{ runs.length }} total</span>
          </div>
          <div class="dashboard-body">
            <div class="dashboard-search">
              <input class="input" [(ngModel)]="runQuery" placeholder="Search runs">
            </div>
            <div class="dashboard-list scroll">
              <ng-container *ngIf="filteredRuns.length; else noRuns">
                <button
                  *ngFor="let run of filteredRuns"
                  type="button"
                  class="dashboard-item"
                  (click)="openRun(run.id)"
                >
                  <div>
                    <div class="dashboard-item-title">{{ run.name }}</div>
                    <div class="dashboard-item-meta">
                      {{ projectName(run.project_id) }} · {{ timeAgo(run.created_at) }}
                    </div>
                  </div>
                  <div class="dashboard-item-right">
                    <span class="badge" [ngClass]="qlBadge(run.ql_tier)">{{ run.ql_tier || '—' }}</span>
                    <span class="badge" [ngClass]="statusBadge(run.status)">{{ statusBadgeLabel(run.status) }}</span>
                    <span *ngIf="runVerdict(run)" class="badge" [ngClass]="runVerdict(run) === 'PASS' ? 'badge-green' : 'badge-red'">
                      {{ runVerdict(run) }}
                    </span>
                  </div>
                </button>
              </ng-container>
              <ng-template #noRuns>
                <div class="dashboard-empty">{{ runEmptyMessage }}</div>
              </ng-template>
            </div>
          </div>
        </section>

        <section class="dashboard-card tone-purple">
          <div class="dashboard-card-head">
            <span class="dashboard-tag">STATUS</span>
            <span class="dashboard-title">EPIC Notifications</span>
            <span class="dashboard-subtitle">{{ pendingCount }} pending</span>
          </div>
          <div class="dashboard-body">
            <div class="dashboard-notice" [ngClass]="systemTone">
              <h5>{{ systemTitle }}</h5>
              <p>{{ systemCopy }}</p>
            </div>
            <div class="dashboard-list scroll">
              <ng-container *ngIf="audit.length; else noAudit">
                <div class="dashboard-item" *ngFor="let entry of audit">
                  <div>
                    <div class="dashboard-item-title">{{ entry.action }}</div>
                    <div class="dashboard-item-meta">
                      {{ entry.user_email?.split('@')[0] || 'system' }} · {{ timeAgo(entry.created_at) }}
                    </div>
                  </div>
                  <div class="dashboard-item-right">
                    <span class="badge badge-teal">{{ resourceTypeLabel(entry.resource_type) }}</span>
                  </div>
                </div>
              </ng-container>
              <ng-template #noAudit>
                <div class="dashboard-empty">No recent activity.</div>
              </ng-template>
            </div>
          </div>
        </section>

        <section class="dashboard-card tone-amber">
          <div class="dashboard-card-head">
            <span class="dashboard-tag">SHORTCUTS</span>
            <span class="dashboard-title">Quick Links</span>
          </div>
          <div class="dashboard-body">
            <div class="dashboard-quick-grid">
              <button class="dashboard-quick-link" type="button" (click)="go('/new-run')">
                <span class="label">New QA Run</span>
                <span class="meta">Start a validation workflow</span>
              </button>
              <button class="dashboard-quick-link" type="button" (click)="go('/projects')">
                <span class="label">Projects</span>
                <span class="meta">Review and configure</span>
              </button>
              <button class="dashboard-quick-link" type="button" (click)="go('/runs')">
                <span class="label">Runs</span>
                <span class="meta">Open the run queue</span>
              </button>
              <button class="dashboard-quick-link" type="button" (click)="go('/surfaces')">
                <span class="label">Surfaces</span>
                <span class="meta">Manage source surfaces</span>
              </button>
              <button class="dashboard-quick-link" type="button" (click)="go('/checkpoints')">
                <span class="label">Checkpoints</span>
                <span class="meta">Control point sets</span>
              </button>
              <button class="dashboard-quick-link" type="button" (click)="go('/audit')">
                <span class="label">Audit Log</span>
                <span class="meta">Trace system activity</span>
              </button>
            </div>
          </div>
        </section>

        <section class="dashboard-card tone-cyan">
          <div class="dashboard-card-head">
            <span class="dashboard-tag">SUPPORT</span>
            <span class="dashboard-title">Help Desk</span>
          </div>
          <div class="dashboard-body">
            <div class="dashboard-notice info">
              <h5>Local Support</h5>
              <p>
                Data is synchronized through the secured backend. Use Settings for connectivity,
                Users for access review, and the Audit Log for traceability.
              </p>
            </div>
            <div class="dashboard-list">
              <div class="dashboard-item" style="cursor: default;">
                <div>
                  <div class="dashboard-item-title">Workflow Notes</div>
                  <div class="dashboard-item-meta">Upload surfaces before checkpoint review. Validate the selected project context before starting a run.</div>
                </div>
              </div>
              <div class="dashboard-item" style="cursor: default;">
                <div>
                  <div class="dashboard-item-title">Access</div>
                  <div class="dashboard-item-meta">Admin and manager actions are enforced by the backend session and role policy.</div>
                </div>
              </div>
            </div>
            <div class="dashboard-chip-row">
              <button class="btn btn-secondary btn-sm" type="button" (click)="go('/settings')">Open Settings</button>
              <button class="btn btn-secondary btn-sm" type="button" (click)="go('/users')">User Admin</button>
            </div>
          </div>
        </section>

        <section class="dashboard-card tone-blue">
          <div class="dashboard-card-head">
            <span class="dashboard-tag">FOCUS</span>
            <span class="dashboard-title">Project Health</span>
            <span class="dashboard-subtitle">{{ selectedProject?.name || 'No project selected' }}</span>
          </div>
          <div class="dashboard-body">
            <ng-container *ngIf="selectedProject; else noSelection">
              <div class="dashboard-notice" [ngClass]="selectedPassRate >= 80 ? 'good' : selectedPassRate >= 60 ? 'info' : 'warn'">
                <h5>{{ selectedProject?.name }}</h5>
                <p>
                  {{ selectedProject?.crs_description || 'CRS not configured' }}
                  <ng-container *ngIf="selectedProject?.description"> · {{ selectedProject?.description }}</ng-container>
                </p>
              </div>
              <div class="dashboard-chip-row">
                <span class="badge" [ngClass]="statusBadge(selectedProject.status)">{{ statusBadgeLabel(selectedProject.status) }}</span>
                <span class="badge badge-gray">{{ selectedRuns.length }} run{{ selectedRuns.length === 1 ? '' : 's' }}</span>
                <span class="badge badge-gray">{{ selectedSurfaces.length }} surface{{ selectedSurfaces.length === 1 ? '' : 's' }}</span>
                <span *ngIf="selectedLatestRun" class="badge" [ngClass]="qlBadge(selectedLatestRun.ql_tier)">{{ selectedLatestRun.ql_tier || '—' }}</span>
              </div>
              <div class="dashboard-stat-grid">
                <div class="dashboard-stat">
                  <div class="k">Pass Rate</div>
                  <div class="v">{{ selectedRuns.length ? selectedPassRate + '%' : '—' }}</div>
                </div>
                <div class="dashboard-stat">
                  <div class="k">Avg RMSEz</div>
                  <div class="v">{{ selectedAvgRmse != null ? selectedAvgRmse.toFixed(1) + ' cm' : '—' }}</div>
                </div>
                <div class="dashboard-stat">
                  <div class="k">Created</div>
                  <div class="v">{{ formatDate(selectedProject.created_at) }}</div>
                </div>
                <div class="dashboard-stat">
                  <div class="k">Latest Run</div>
                  <div class="v">{{ selectedLatestRun ? timeAgo(selectedLatestRun.created_at) : '—' }}</div>
                </div>
              </div>
              <div class="dashboard-chip-row" style="justify-content:flex-end;">
                <button class="btn btn-ghost btn-sm" type="button" (click)="go('/projects')">Open Project</button>
                <button class="btn btn-primary btn-sm" type="button" (click)="go('/new-run')">Run QA</button>
              </div>
            </ng-container>
            <ng-template #noSelection>
              <div class="dashboard-empty">{{ projectFocusEmptyMessage }}</div>
            </ng-template>
          </div>
        </section>
      </div>
    </div>
  `,
})
export class DashboardComponent implements OnInit {
  projectQuery = '';
  runQuery = '';
  selectedProjectId = '';
  projects: Project[] = [];
  runs: Run[] = [];
  surfaces: Surface[] = [];
  cpSets: CheckpointSet[] = [];
  audit: AuditEntry[] = [];
  backendHealth: BackendHealth | null = null;
  todayLabel = '';

  constructor(
    public readonly auth: AuthService,
    private readonly db: LocalDbService,
    private readonly backend: BackendService,
    private readonly router: Router,
  ) {}

  async ngOnInit(): Promise<void> {
    this.refresh();
    try {
      this.backendHealth = await this.backend.health();
    } catch {
      this.backendHealth = null;
    }
    this.todayLabel = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(new Date());
  }

  refresh(): void {
    this.projects = this.db.projects.all().slice().sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    this.runs = this.db.runs.all().slice().sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    this.surfaces = this.db.surfaces.all();
    this.cpSets = this.db.cpSets.all();
    this.audit = this.db.audit.recent(6);

    if (!this.selectedProjectId || !this.projects.some((project) => project.id === this.selectedProjectId)) {
      this.selectedProjectId = this.activeProjects[0]?.id || this.projects[0]?.id || '';
    }
  }

  get activeProjects(): Project[] {
    return this.projects.filter((project) => project.status !== 'archived');
  }

  get completedRuns(): Run[] {
    return this.runs.filter((run) => run.status === 'complete');
  }

  get passedRuns(): Run[] {
    return this.completedRuns.filter((run) => runVerdict(run) === 'PASS');
  }

  get avgRmse(): number | null {
    const withRmse = this.completedRuns.filter((run) => Number.isFinite(run.rmsez_cm));
    if (!withRmse.length) return null;
    return withRmse.reduce((sum, run) => sum + Number(run.rmsez_cm || 0), 0) / withRmse.length;
  }

  get pendingCount(): number {
    return this.runs.filter((run) => run.status === 'pending' || run.status === 'running').length;
  }

  get filteredProjects(): Project[] {
    const query = this.projectQuery.trim().toLowerCase();
    const list = this.projects.slice();
    if (!query) return list;
    return list.filter((project) => [
      project.name,
      project.status,
      project.description,
      project.crs_description,
      project.crs_epsg,
    ].some((field) => String(field || '').toLowerCase().includes(query)));
  }

  get filteredRuns(): Run[] {
    const query = this.runQuery.trim().toLowerCase();
    const list = this.runs.slice();
    const filtered = !query ? list : list.filter((run) => {
      const project = this.projects.find((item) => item.id === run.project_id);
      return [
        run.name,
        run.status,
        run.verdict,
        run.ql_tier,
        run.rmsez_cm,
        project?.name,
      ].some((field) => String(field || '').toLowerCase().includes(query));
    });
    return filtered.slice(0, 10);
  }

  get selectedProject(): Project | null {
    return this.projects.find((project) => project.id === this.selectedProjectId) || null;
  }

  get selectedRuns(): Run[] {
    if (!this.selectedProject) return [];
    return this.runs.filter((run) => run.project_id === this.selectedProject!.id);
  }

  get selectedCompleted(): Run[] {
    return this.selectedRuns.filter((run) => run.status === 'complete');
  }

  get selectedPassRate(): number {
    if (!this.selectedCompleted.length) return 0;
    return Math.round((this.selectedCompleted.filter((run) => runVerdict(run) === 'PASS').length / this.selectedCompleted.length) * 100);
  }

  get selectedAvgRmse(): number | null {
    const withRmse = this.selectedCompleted.filter((run) => Number.isFinite(run.rmsez_cm));
    if (!withRmse.length) return null;
    return withRmse.reduce((sum, run) => sum + Number(run.rmsez_cm || 0), 0) / withRmse.length;
  }

  get selectedSurfaces(): Surface[] {
    return this.selectedProject ? this.surfaces.filter((surface) => surface.project_id === this.selectedProject!.id) : [];
  }

  get selectedLatestRun(): Run | null {
    return this.selectedRuns[0] || null;
  }

  get systemTone(): 'good' | 'warn' | 'info' {
    if (this.pendingCount > 0) return 'warn';
    if (this.completedRuns.length === 0) return 'info';
    return 'good';
  }

  get systemBadgeClass(): string {
    if (this.pendingCount > 0) return 'badge-amber';
    if (this.completedRuns.length === 0) return 'badge-blue';
    return 'badge-green';
  }

  get systemTitle(): string {
    if (this.projects.length === 0) {
      return 'Workspace ready';
    }
    if (this.pendingCount > 0) {
      return `${this.pendingCount} queued job${this.pendingCount === 1 ? '' : 's'}`;
    }
    if (this.completedRuns.length === 0) {
      return 'No completed runs yet';
    }
    return 'All systems online';
  }

  get systemCopy(): string {
    if (this.projects.length === 0) {
      return this.auth.can('projects.manage')
        ? 'Create the first project, then register surfaces and checkpoint sets to begin QA runs.'
        : 'No projects are available yet. Ask an administrator or manager to create the first project.';
    }
    if (this.pendingCount > 0) {
      return 'Jobs are waiting in the queue. Review the run list, then start a new QA run when the inputs are ready.';
    }
    if (this.completedRuns.length === 0) {
      return 'Start a QA run to populate the dashboard with project health, tier distribution, and audit activity.';
    }
    const avg = this.avgRmse != null ? this.avgRmse.toFixed(1) : '—';
    return `Pass rate is ${this.passRate}% with an average RMSEz of ${avg} cm.`;
  }

  get projectEmptyMessage(): string {
    if (this.projects.length > 0) return 'No projects match your search.';
    return this.auth.can('projects.manage')
      ? 'No projects yet. Create a project to start organizing surfaces, checkpoints, and QA runs.'
      : 'No projects are available yet. Ask an administrator or manager to create one.';
  }

  get runEmptyMessage(): string {
    if (this.runs.length > 0) return 'No runs match your search.';
    if (!this.projects.length) return 'Create a project before starting QA runs.';
    return 'No QA runs yet. Register a surface and checkpoint set, then start the first run.';
  }

  get projectFocusEmptyMessage(): string {
    if (!this.projects.length) {
      return 'Project health appears after the first project is created.';
    }
    return 'Select a project in the Projects List card to inspect its health summary.';
  }

  get passRate(): number {
    if (!this.completedRuns.length) return 0;
    return Math.round((this.passedRuns.length / this.completedRuns.length) * 100);
  }

  formatDate(value?: string | null): string {
    return formatLegacyDate(value);
  }

  timeAgo(value?: string | null): string {
    return timeAgo(value);
  }

  qlBadge(value?: string | null): string {
    return qlBadgeClass(value);
  }

  statusBadge(value?: string | null): string {
    return statusBadgeClass(value);
  }

  runVerdict(run: Run): 'PASS' | 'FAIL' | '' {
    return runVerdict(run);
  }

  projectName(projectId: string): string {
    return this.projects.find((project) => project.id === projectId)?.name || '—';
  }

  runCountForProject(projectId: string): number {
    return this.runs.filter((run) => run.project_id === projectId).length;
  }

  surfaceCountForProject(projectId: string): number {
    return this.surfaces.filter((surface) => surface.project_id === projectId).length;
  }

  selectProject(projectId: string): void {
    this.selectedProjectId = projectId;
  }

  openRun(runId: string): void {
    void this.router.navigateByUrl(`/runs/${runId}`);
  }

  go(path: string): void {
    void this.router.navigateByUrl(path);
  }

  firstName(value?: string | null): string {
    return firstName(value);
  }

  statusBadgeLabel(status?: string | null): string {
    return legacyStatusBadgeLabel(status);
  }

  resourceTypeLabel(value?: string | null): string {
    return String(value || 'activity').replace(/_/g, ' ');
  }
}
