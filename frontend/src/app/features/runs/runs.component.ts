import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { LocalDbService } from '../../core/local-db.service';
import { CheckpointSet, Project, Run, Surface } from '../../core/models';
import {
  formatLegacyDate,
  isLegacyCheckpointSetRows,
  qlBadgeClass,
  runVerdict,
  statusBadgeLabel as legacyStatusBadgeLabel,
  statusBadgeClass,
} from '../../core/legacy-ui';

@Component({
  selector: 'app-runs',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <div class="page-title">QA Runs</div>
          <div class="page-sub">
            {{ runs.length }} total · {{ completeCount }} complete · {{ passedCount }} passed
          </div>
        </div>
        <div class="page-actions">
          <button *ngIf="auth.can('runs.create')" class="btn btn-primary" type="button" (click)="go('/new-run')">+ New Run</button>
        </div>
      </div>

      <div *ngIf="surfaces.length || cpSets.length" class="panel mb15">
        <div class="panel-header">
          <span class="panel-tag">QUICK START</span>
          <span class="panel-title">Ready to Run</span>
        </div>
        <div class="panel-body">
          <div class="flex" style="gap:1.5rem;flex-wrap:wrap;">
            <div *ngIf="surfaces.length" style="flex:1;min-width:250px;">
              <div style="font-size:12px;font-weight:600;color:var(--tx3);margin-bottom:0.5rem;text-transform:uppercase;letter-spacing:0.06em;">Surfaces ({{ surfaces.length }})</div>
              <div style="max-height:120px;overflow-y:auto;background:var(--ink);border:1px solid var(--b1);border-radius:var(--r);padding:0.5rem;">
                <div
                  *ngFor="let surface of surfaces"
                  class="surf-item"
                  [style.padding]="'0.4rem 0.5rem'"
                  [style.fontSize]="'11px'"
                  [style.borderBottom]="'1px solid var(--b2)'"
                  [style.cursor]="'pointer'"
                  [style.display]="'flex'"
                  [style.justifyContent]="'space-between'"
                  [style.alignItems]="'center'"
                  [style.gap]="'0.5rem'"
                  [style.transition]="'background 0.15s'"
                  [style.background]="surface.id === selectedSurfaceId ? 'var(--ink2)' : 'transparent'"
                  (click)="selectSurface(surface.id)"
                >
                  <div>
                    <div class="td-bold">{{ surface.name }}</div>
                    <div class="tx4" style="font-size:10.5px;">{{ projectName(surface.project_id) }}</div>
                  </div>
                  <span class="badge badge-teal" style="white-space:nowrap;font-size:10.5px;">{{ surface.source_type || 'upload' }}</span>
                </div>
              </div>
            </div>

            <div *ngIf="cpSets.length" style="flex:1;min-width:250px;">
              <div style="font-size:12px;font-weight:600;color:var(--tx3);margin-bottom:0.5rem;text-transform:uppercase;letter-spacing:0.06em;">Checkpoint Sets ({{ cpSets.length }})</div>
              <div style="max-height:120px;overflow-y:auto;background:var(--ink);border:1px solid var(--b1);border-radius:var(--r);padding:0.5rem;">
                <div
                  *ngFor="let cpSet of cpSets"
                  class="cpset-item"
                  [style.padding]="'0.4rem 0.5rem'"
                  [style.fontSize]="'11px'"
                  [style.borderBottom]="'1px solid var(--b2)'"
                  [style.cursor]="'pointer'"
                  [style.display]="'flex'"
                  [style.justifyContent]="'space-between'"
                  [style.alignItems]="'center'"
                  [style.gap]="'0.5rem'"
                  [style.transition]="'background 0.15s'"
                  [style.background]="cpSet.id === selectedCpSetId ? 'var(--ink2)' : 'transparent'"
                  (click)="selectCpSet(cpSet.id)"
                >
                  <div>
                    <div class="td-bold">{{ cpSet.name }}</div>
                    <div class="tx4" style="font-size:10.5px;">{{ projectName(cpSet.project_id) }} · {{ cpSet.point_count }} pts · {{ cpSet.id.slice(0, 8) }}</div>
                  </div>
                  <span class="badge badge-blue" style="white-space:nowrap;font-size:10.5px;"><strong>{{ cpSet.point_count }}</strong></span>
                </div>
              </div>
            </div>
          </div>

          <div style="margin-top:1rem;padding-top:1rem;border-top:1px solid var(--b1);">
            <button class="btn btn-primary full-w" type="button" (click)="startQuickRun()" [disabled]="!selectedSurfaceId || !selectedCpSetId">{{ quickStartLabel }}</button>
            <div class="tx3" style="font-size:10.5px;margin-top:0.5rem;text-align:center;">
              Select a surface and checkpoint set above, then click to begin
            </div>
          </div>
        </div>
      </div>

      <div class="panel mb15">
        <div class="panel-body" style="padding:0.75rem 1.25rem;">
          <div class="flex" style="flex-wrap:wrap;gap:0.75rem;">
            <div class="field" style="margin:0;min-width:160px;">
              <label class="field-label">Status</label>
              <select class="select" [(ngModel)]="filterStatus">
                <option value="all">All Status</option>
                <option value="complete">Complete</option>
                <option value="running">Running</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
              </select>
            </div>
            <div class="field" style="margin:0;min-width:200px;">
              <label class="field-label">Project</label>
              <select class="select" [(ngModel)]="filterProject">
                <option value="all">All Projects</option>
                <option *ngFor="let project of projects" [value]="project.id">{{ project.name }}</option>
              </select>
            </div>
            <div style="margin-left:auto;display:flex;align-items:flex-end;">
              <span class="badge badge-gray">{{ filteredRuns.length }} shown</span>
            </div>
          </div>
        </div>
      </div>

      <div *ngIf="message" class="alert" [ngClass]="messageType" style="margin-bottom:1rem;">
        <span class="alert-icon">{{ messageType === 'alert-error' ? '✗' : messageType === 'alert-warn' ? '⚠' : 'ℹ' }}</span>
        <span>{{ message }}</span>
      </div>

      <div class="panel">
        <div class="tbl-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Run Name</th>
                <th>Project</th>
                <th>QL Tier</th>
                <th>RMSEz</th>
                <th>N Pts</th>
                <th>Status</th>
                <th>Verdict</th>
                <th>Created</th>
                <th>By</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr *ngIf="filteredRuns.length === 0">
                <td colspan="10" style="text-align:center;padding:2rem;color:var(--tx4);">
                  No runs match the current filters.
                </td>
              </tr>
              <tr *ngFor="let run of filteredRuns" style="cursor:pointer;" (click)="openRun(run.id)">
                <td class="td-bold">{{ run.name }}</td>
                <td class="tx3">{{ projectName(run.project_id) }}</td>
                <td><span class="badge" [ngClass]="qlBadge(run.ql_tier)">{{ run.ql_tier || '—' }}</span></td>
                <td>{{ run.rmsez_cm != null ? (run.rmsez_cm | number:'1.2-2') + ' cm' : '—' }}</td>
                <td>{{ runPointCount(run) }}</td>
                <td><span class="badge" [ngClass]="statusBadge(run.status)">{{ statusBadgeLabel(run.status) }}</span></td>
                <td>
                  <span *ngIf="runVerdict(run)" class="badge" [ngClass]="runVerdict(run) === 'PASS' ? 'badge-green' : 'badge-red'">
                    {{ runVerdict(run) }}
                  </span>
                  <span *ngIf="!runVerdict(run)">—</span>
                </td>
                <td class="tx3">{{ formatDate(run.created_at) }}</td>
                <td class="tx3">{{ creatorFirstName(run.created_by) }}</td>
                <td>
                  <button class="btn btn-ghost btn-sm" type="button" (click)="openRun(run.id); $event.stopPropagation()">View →</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `,
})
export class RunsComponent implements OnInit {
  projects: Project[] = [];
  surfaces: Surface[] = [];
  cpSets: CheckpointSet[] = [];
  runs: Run[] = [];
  filterStatus = 'all';
  filterProject = 'all';
  selectedSurfaceId = '';
  selectedCpSetId = '';
  message = '';
  messageType: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn' = 'alert-info';

  constructor(
    public readonly auth: AuthService,
    private readonly db: LocalDbService,
    private readonly router: Router,
  ) {}

  ngOnInit(): void {
    this.projects = this.db.projects.all();
    this.surfaces = this.db.surfaces.all().slice().sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    this.cpSets = this.db.cpSets.all().slice().sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    this.runs = this.db.runs.all().slice().sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    this.selectedSurfaceId = '';
    this.selectedCpSetId = '';
  }

  get completeCount(): number {
    return this.runs.filter((run) => run.status === 'complete').length;
  }

  get passedCount(): number {
    return this.runs.filter((run) => run.status === 'complete' && runVerdict(run) === 'PASS').length;
  }

  get filteredRuns(): Run[] {
    return this.runs.filter((run) => {
      if (this.filterStatus !== 'all' && run.status !== this.filterStatus) return false;
      if (this.filterProject !== 'all' && run.project_id !== this.filterProject) return false;
      return true;
    });
  }

  get quickStartLabel(): string {
    if (!this.selectedSurfaceId && !this.selectedCpSetId) return '▶ Start Run with Selected Data';
    if (!this.selectedSurfaceId) return '▶ Select a Surface';
    if (!this.selectedCpSetId) return '▶ Select Checkpoints';
    return '▶ Start Run Now';
  }

  projectName(projectId: string): string {
    return this.projects.find((project) => project.id === projectId)?.name || '—';
  }

  formatDate(value?: string | null): string {
    return formatLegacyDate(value);
  }

  qlBadge(value?: string | null): string {
    return qlBadgeClass(value);
  }

  statusBadge(value?: string | null): string {
    return statusBadgeClass(value);
  }

  statusBadgeLabel(value?: string | null): string {
    return legacyStatusBadgeLabel(value);
  }

  runVerdict(run: Run): 'PASS' | 'FAIL' | '' {
    return runVerdict(run);
  }

  creatorFirstName(userId?: string | null): string {
    if (!userId) return '—';
    return this.db.users.byId(userId)?.full_name?.split(' ')[0] || '—';
  }

  runPointCount(run: Run): number | string {
    return run.n_points != null ? run.n_points : this.db.checkpoints.bySet(run.checkpoint_set_id || '').length || '—';
  }

  selectSurface(surfaceId: string): void {
    this.selectedSurfaceId = surfaceId;
  }

  selectCpSet(cpSetId: string): void {
    this.selectedCpSetId = cpSetId;
  }

  startQuickRun(): void {
    if (!this.selectedSurfaceId || !this.selectedCpSetId) {
      this.setMessage('Select both surface and checkpoint set', 'alert-warn');
      return;
    }

    const surf = this.db.surfaces.byId(this.selectedSurfaceId);
    const cpSet = this.db.cpSets.byId(this.selectedCpSetId);
    if (!surf || !cpSet) {
      this.setMessage('Selected surface/checkpoint set was not found. Re-select and try again.', 'alert-warn');
      return;
    }

    if (surf.project_id !== cpSet.project_id) {
      const surfProject = this.projectName(surf.project_id);
      const cpProject = this.projectName(cpSet.project_id);
      this.setMessage(`Selection mismatch: surface is in "${surfProject}" but checkpoint set is in "${cpProject}".`, 'alert-warn');
      return;
    }

    const rows = this.db.checkpoints.bySet(cpSet.id);
    if (isLegacyCheckpointSetRows(rows)) {
      this.setMessage('This checkpoint set still has generic PT# labels. Re-import the original CSV first so the report can use the real point numbers.', 'alert-warn');
      void this.router.navigate(['/new-run'], { queryParams: { surfaceId: surf.id, cpSetId: cpSet.id, step: 2 } });
      return;
    }

    void this.router.navigate(['/new-run'], { queryParams: { surfaceId: surf.id, cpSetId: cpSet.id, step: 3 } });
  }

  openRun(runId: string): void {
    void this.router.navigate(['/runs', runId]);
  }

  go(path: string): void {
    void this.router.navigateByUrl(path);
  }

  private setMessage(message: string, type: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn'): void {
    this.message = message;
    this.messageType = type;
  }
}
