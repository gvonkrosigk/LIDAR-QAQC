import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { CheckpointParserService, ParsedCheckpointImport } from '../../core/checkpoint-parser.service';
import { LocalDbService } from '../../core/local-db.service';
import { CheckpointRow, CheckpointSet, Project } from '../../core/models';
import { formatLegacyDate, firstName } from '../../core/legacy-ui';

@Component({
  selector: 'app-checkpoints',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <div class="page-title">Checkpoint Sets</div>
          <div class="page-sub">{{ cpSets.length }} uploaded sets · {{ totalPoints.toLocaleString() }} total checkpoints</div>
        </div>
        <div class="page-actions">
          <label *ngIf="auth.can('surfaces.manage')" class="btn btn-primary" for="cp-file-input">+ Upload Set</label>
          <input *ngIf="auth.can('surfaces.manage')" type="file" id="cp-file-input" accept=".csv,.txt,.tsv,.xml,.landxml" style="display:none;" (change)="onFileSelected($event)">
        </div>
      </div>

      <div class="panel mb15">
        <div class="panel-body" style="padding:0.75rem 1.25rem;">
          <div class="flex" style="gap:0.75rem;">
            <div class="field" style="margin:0;min-width:200px;">
              <label class="field-label">Project</label>
              <select class="select" [(ngModel)]="filterProject">
                <option value="all">All Projects</option>
                <option *ngFor="let project of projects" [value]="project.id">{{ project.name }}</option>
              </select>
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
                <th>Set Name</th>
                <th>Project</th>
                <th>Points</th>
                <th>V.Precision</th>
                <th>H.Precision</th>
                <th>Uploaded</th>
                <th>By</th>
                <th *ngIf="auth.can('surfaces.manage')">Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngIf="filteredSets.length === 0">
                <td [attr.colspan]="auth.can('surfaces.manage') ? 8 : 7">
                  <div class="empty-state" style="padding:2rem;">
                    <div class="empty-icon">📍</div>
                    <div class="empty-title">No Checkpoint Sets</div>
                    <div class="empty-sub">Upload checkpoint CSVs during a New QA Run.</div>
                  </div>
                </td>
              </tr>
              <tr *ngFor="let set of filteredSets">
                <td class="td-bold">{{ set.name }}</td>
                <td class="tx3">{{ projectName(set.project_id) }}</td>
                <td>{{ set.point_count || pointCount(set.id) }}</td>
                <td>
                  <span *ngIf="set.has_vp_field" class="badge badge-green">YES</span>
                  <span *ngIf="!set.has_vp_field" class="badge badge-gray">NO</span>
                </td>
                <td>
                  <span *ngIf="set.has_hp_field" class="badge badge-teal">YES</span>
                  <span *ngIf="!set.has_hp_field" class="badge badge-gray">NO</span>
                </td>
                <td class="tx3">{{ formatDate(set.created_at) }}</td>
                <td class="tx3">{{ firstName(userName(set.uploaded_by || set.created_by)) }}</td>
                <td *ngIf="auth.can('surfaces.manage')">
                  <div class="flex" style="gap:0.4rem;">
                    <button class="btn btn-ghost btn-sm" type="button" (click)="viewPoints(set)">View Points</button>
                    <button class="btn btn-danger btn-sm" type="button" (click)="remove(set)">Delete</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="modal-overlay" *ngIf="viewingSet">
        <div class="modal modal-lg">
          <div class="modal-header">
            <div class="modal-title">{{ viewingSet.name }} — {{ viewingPoints.length }} checkpoints</div>
            <button class="modal-close" type="button" (click)="closeView()">×</button>
          </div>
          <div class="modal-body">
            <div class="tbl-scroll" style="max-height:400px;overflow-y:auto;">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Point</th>
                    <th>Northing</th>
                    <th>Easting</th>
                    <th>Elevation</th>
                    <th>Code</th>
                    <th>V.Prec</th>
                  </tr>
                </thead>
                <tbody>
                  <tr *ngFor="let point of viewingPoints; let index = index">
                    <td class="tx3">{{ index + 1 }}</td>
                    <td class="td-bold">{{ point.point_raw || point.point_label || '—' }}</td>
                    <td>{{ point.northing?.toFixed(3) }}</td>
                    <td>{{ point.easting?.toFixed(3) }}</td>
                    <td>{{ point.elevation?.toFixed(4) }}</td>
                    <td>{{ point.code || '—' }}</td>
                    <td>{{ point.vertical_precision || point.verticalPrecision || '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-ghost" type="button" (click)="closeView()">Close</button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class CheckpointsComponent implements OnInit {
  projects: Project[] = [];
  cpSets: CheckpointSet[] = [];
  filterProject = 'all';
  selectedFile: File | null = null;
  parsed: ParsedCheckpointImport | null = null;
  message = '';
  messageType: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn' = 'alert-info';
  viewingSet: CheckpointSet | null = null;
  viewingPoints: CheckpointRow[] = [];

  constructor(
    public readonly auth: AuthService,
    private readonly db: LocalDbService,
    private readonly parser: CheckpointParserService,
  ) {}

  ngOnInit(): void {
    this.refresh();
  }

  refresh(): void {
    this.projects = this.db.projects.all();
    this.cpSets = this.db.cpSets.all().slice().sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  }

  get filteredSets(): CheckpointSet[] {
    if (this.filterProject === 'all') return this.cpSets;
    return this.cpSets.filter((set) => set.project_id === this.filterProject);
  }

  get totalPoints(): number {
    return this.cpSets.reduce((sum, set) => sum + Number(set.point_count || 0), 0);
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    if (!file) return;
    void this.uploadFile(file).finally(() => {
      input.value = '';
    });
  }

  async uploadFile(file: File): Promise<void> {
    const uploadProjectId = (() => {
      if (this.filterProject !== 'all' && this.db.projects.byId(this.filterProject)) return this.filterProject;
      if (this.projects.length === 1) return this.projects[0].id;
      return '';
    })();

    if (!uploadProjectId) {
      this.setMessage('Select a target project in the Project filter before uploading checkpoints.', 'alert-warn');
      return;
    }

    try {
      const result = await this.parser.readFile(file);
      const currentUser = this.auth.currentUser();
      const cpSet = this.db.cpSets.create({
        project_id: uploadProjectId,
        name: file.name,
        point_count: result.rows.length,
        has_vp_field: result.meta?.hasVP,
        has_hp_field: result.meta?.hasHP,
        created_by: currentUser?.userId,
        uploaded_by: currentUser?.userId,
      });

      this.db.checkpoints.bulkCreate(result.rows.map((row) => ({
        set_id: cpSet.id,
        point: row.point_raw || row.point,
        point_raw: row.point_raw || row.point,
        point_label: row.point_raw || row.point,
        northing: row.northing,
        easting: row.easting,
        elevation: row.elevation,
        code: row.code,
        verticalPrecision: row.verticalPrecision,
        vertical_precision: row.verticalPrecision,
        horizontalPrecision: row.horizontalPrecision,
        horizontal_precision: row.horizontalPrecision,
        attrs: row.attrs || {},
      })));

      this.db.audit.log({
        user_id: currentUser?.userId,
        user_email: currentUser?.email,
        action: 'cp_set.upload',
        resource_type: 'cp_set',
        payload: { name: file.name, set_id: cpSet.id },
      });

      const projectName = this.db.projects.byId(uploadProjectId)?.name || 'selected project';
      this.setMessage(`Uploaded ${result.rows.length} checkpoints to set ${file.name} (${projectName})`, 'alert-ok');
      this.refresh();
    } catch (err) {
      this.setMessage(`Upload failed: ${String((err as Error)?.message || err)}`, 'alert-error');
    }
  }

  viewPoints(set: CheckpointSet): void {
    this.viewingSet = set;
    this.viewingPoints = this.db.checkpoints.bySet(set.id);
  }

  closeView(): void {
    this.viewingSet = null;
    this.viewingPoints = [];
  }

  remove(set: CheckpointSet): void {
    if (!confirm(`Delete set ${set.name} and all its checkpoints?`)) return;
    this.db.cpSets.delete(set.id);
    this.setMessage('Checkpoint set deleted', 'alert-ok');
    this.refresh();
  }

  projectName(id: string): string {
    return this.projects.find((project) => project.id === id)?.name || '—';
  }

  userName(id?: string | null): string {
    if (!id) return '—';
    return this.db.users.byId(id)?.full_name || '—';
  }

  firstName(value?: string | null): string {
    return firstName(value);
  }

  formatDate(value?: string | null): string {
    return formatLegacyDate(value);
  }

  pointCount(setId: string): number {
    return this.db.checkpoints.bySet(setId).length;
  }

  private setMessage(message: string, type: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn'): void {
    this.message = message;
    this.messageType = type;
  }
}
