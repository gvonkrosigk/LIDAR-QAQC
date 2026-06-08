import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { LocalDbService } from '../../core/local-db.service';
import { Project, Team } from '../../core/models';
import { UnitsService } from '../../core/units.service';
import { formatLegacyDate, statusBadgeClass, statusBadgeLabel as legacyStatusBadgeLabel } from '../../core/legacy-ui';

type ProjectDraft = {
  name: string;
  description: string;
  crs_epsg: string | number;
  crs_description: string;
};

@Component({
  selector: 'app-projects',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <div class="page-title">Projects</div>
          <div class="page-sub">{{ activeCount }} active · {{ archivedCount }} archived</div>
        </div>
        <div class="page-actions">
          <button *ngIf="auth.can('projects.manage')" class="btn btn-primary" type="button" (click)="openModal(null)">+ New Project</button>
        </div>
      </div>

      <div *ngIf="message" class="alert" [ngClass]="messageType" style="margin-bottom:1rem;">
        <span class="alert-icon">{{ messageType === 'alert-error' ? '✗' : 'ℹ' }}</span>
        <span>{{ message }}</span>
      </div>

      <div class="panel">
        <div class="tbl-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Project Name</th>
                <th>Team</th>
                <th>CRS</th>
                <th>Runs</th>
                <th>Surfaces</th>
                <th>CP Sets</th>
                <th>Status</th>
                <th>Created</th>
                <th *ngIf="auth.can('projects.manage')">Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngIf="rows.length === 0">
                <td [attr.colspan]="auth.can('projects.manage') ? 9 : 8">
                  <div class="empty-state" style="padding:2rem;">
                    <div class="empty-icon">📁</div>
                    <div class="empty-title">{{ projectEmptyTitle }}</div>
                    <div class="empty-sub">{{ projectEmptySubtext }}</div>
                    <button *ngIf="auth.can('projects.manage')" class="btn btn-primary" type="button" style="margin-top:1rem;" (click)="openModal(null)">Create Project</button>
                  </div>
                </td>
              </tr>
              <tr *ngFor="let project of rows">
                <td>
                  <div class="td-bold">{{ project.name }}</div>
                  <div class="tx3" style="font-size:10.5px;">{{ project.description || '' }}</div>
                </td>
                <td class="tx3">{{ teamName(project.team_id) }}</td>
                <td class="tx3" style="font-size:10.5px;">{{ project.crs_description || '—' }}</td>
                <td>{{ runCount(project.id) }}</td>
                <td>{{ surfaceCount(project.id) }}</td>
                <td>{{ cpCount(project.id) }}</td>
                <td><span class="badge" [ngClass]="statusBadge(project.status)">{{ statusBadgeLabel(project.status) }}</span></td>
                <td class="tx3">{{ formatDate(project.created_at) }}</td>
                <td *ngIf="auth.can('projects.manage')">
                  <div class="flex" style="gap:0.4rem;">
                    <button class="btn btn-ghost btn-sm" type="button" (click)="openModal(project)">Edit</button>
                    <button *ngIf="project.status === 'active'" class="btn btn-ghost btn-sm" type="button" (click)="archive(project)">Archive</button>
                    <button *ngIf="project.status !== 'active'" class="btn btn-ghost btn-sm" type="button" (click)="restore(project)">Restore</button>
                    <button *ngIf="runCount(project.id) === 0" class="btn btn-danger btn-sm" type="button" (click)="remove(project)">Delete</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="modal-overlay" *ngIf="modalOpen">
        <div class="modal">
          <div class="modal-header">
            <div class="modal-title">{{ editingProject ? 'Edit Project' : 'New Project' }}</div>
            <button class="modal-close" type="button" (click)="closeModal()">×</button>
          </div>
          <div class="modal-body">
            <div class="field">
              <label class="field-label">Project Name *</label>
              <input class="input" name="name" [(ngModel)]="draft.name" placeholder="e.g. TXDOT-2024-Hwy290">
            </div>
            <div class="field">
              <label class="field-label">Description</label>
              <textarea class="textarea" name="description" [(ngModel)]="draft.description" placeholder="Project scope, acquisition details, notes…"></textarea>
            </div>
            <div class="g2">
              <div class="field">
                <label class="field-label">EPSG Code</label>
                <input class="input" name="crs_epsg" [(ngModel)]="draft.crs_epsg" (ngModelChange)="onEpsgChange($event)" placeholder="26914">
              </div>
              <div class="field">
                <label class="field-label">CRS Description</label>
                <input class="input" name="crs_description" [(ngModel)]="draft.crs_description" (ngModelChange)="onDescriptionChange($event)" placeholder="NAD83 / UTM Zone 14N">
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-ghost" type="button" (click)="closeModal()">Cancel</button>
            <button class="btn btn-primary" type="button" (click)="save()">{{ editingProject ? 'Save Changes' : 'Create Project' }}</button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class ProjectsComponent implements OnInit {
  projects: Project[] = [];
  teams: Team[] = [];
  rows: Project[] = [];
  editingProject: Project | null = null;
  modalOpen = false;
  message = '';
  messageType: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn' = 'alert-info';
  draft: ProjectDraft = this.createDraft();
  private lookupSeq = 0;
  private descAuto = true;

  constructor(
    public readonly auth: AuthService,
    private readonly db: LocalDbService,
    private readonly units: UnitsService,
  ) {}

  ngOnInit(): void {
    this.refresh();
  }

  refresh(): void {
    this.projects = this.db.projects.all().slice().sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
    this.rows = this.projects.map((project) => ({
      ...project,
    }));
    this.teams = this.db.teams.all();
  }

  get activeCount(): number {
    return this.projects.filter((project) => project.status === 'active').length;
  }

  get archivedCount(): number {
    return this.projects.filter((project) => project.status === 'archived').length;
  }

  get projectEmptyTitle(): string {
    return this.auth.can('projects.manage') ? 'Create Your First Project' : 'No Projects Available';
  }

  get projectEmptySubtext(): string {
    return this.auth.can('projects.manage')
      ? 'Projects organize surfaces, checkpoint sets, QA runs, and reports.'
      : 'Ask an administrator or manager to create a project before QA work can begin.';
  }

  createDraft(): ProjectDraft {
    return {
      name: '',
      description: '',
      crs_epsg: 26914,
      crs_description: 'NAD83 / UTM Zone 14N',
    };
  }

  openModal(project: Project | null): void {
    this.editingProject = project;
    this.descAuto = true;
    if (project) {
      this.draft = {
        name: project.name,
        description: project.description || '',
        crs_epsg: this.units.parseEpsgCode(project.crs_epsg) || project.crs_epsg || 26914,
        crs_description: project.crs_description || '',
      };
    } else {
      this.draft = this.createDraft();
    }
    this.modalOpen = true;
    const existingDesc = String(project?.crs_description || '').trim();
    const isBareEpsgDesc = /^epsg\s*:\s*\d{3,6}$/i.test(existingDesc);
    if (!project || !existingDesc || isBareEpsgDesc) {
      void this.applyDescFromEpsg(true);
    }
  }

  closeModal(): void {
    this.modalOpen = false;
    this.editingProject = null;
    this.draft = this.createDraft();
    this.descAuto = true;
  }

  async onEpsgChange(value: string | number): Promise<void> {
    this.draft.crs_epsg = value;
    this.descAuto = true;
    await this.applyDescFromEpsg(true);
  }

  onDescriptionChange(_: string): void {
    if (this.descAuto) {
      this.descAuto = false;
    }
  }

  async applyDescFromEpsg(force = false): Promise<void> {
    const code = this.units.parseEpsgCode(this.draft.crs_epsg);
    if (!code) return;
    if (!force && this.draft.crs_description.trim() && !this.descAuto) return;

    const info = await this.units.resolveEpsgUnitInfo(code);
    const resolved = String(info.name || info.description || '').trim() || this.describeCrsLocal(code);
    if (force || !this.draft.crs_description.trim() || this.descAuto) {
      this.draft.crs_description = resolved;
    }
  }

  describeCrsLocal(code: number): string {
    switch (code) {
      case 4326: return 'WGS 84';
      case 4269: return 'NAD83';
      case 3857: return 'WGS 84 / Pseudo-Mercator';
      case 6318: return 'NAD83(2011)';
      case 2277: return 'NAD83 / Texas Central (ftUS)';
      default:
        if (code >= 26903 && code <= 26923) return `NAD83 / UTM zone ${code - 26900}N`;
        if (code >= 32601 && code <= 32660) return `WGS 84 / UTM zone ${code - 32600}N`;
        if (code >= 32701 && code <= 32760) return `WGS 84 / UTM zone ${code - 32700}S`;
        return `EPSG:${code}`;
    }
  }

  async save(): Promise<void> {
    const name = this.draft.name.trim();
    if (!name) {
      this.setMessage('Project name is required', 'alert-warn');
      return;
    }

    const epsg = this.units.parseEpsgCode(this.draft.crs_epsg);
    if (!epsg) {
      this.setMessage('EPSG code is required', 'alert-warn');
      return;
    }

    const unitInfo = await this.units.resolveEpsgUnitInfo(epsg);
    const resolvedDesc = this.draft.crs_description.trim() || this.describeCrsLocal(epsg);
    const currentUser = this.auth.currentUser();

    const data = {
      name,
      description: this.draft.description.trim(),
      team_id: this.editingProject ? (this.editingProject.team_id ?? null) : null,
      status: this.editingProject ? this.editingProject.status : 'active',
      created_by: this.editingProject?.created_by || currentUser?.userId || '',
      crs_epsg: epsg,
      crs_description: resolvedDesc,
      crs_unit: unitInfo.unit_name,
      crs_meters_per_unit: unitInfo.meters_per_unit,
    };

    if (this.editingProject) {
      this.db.projects.update(this.editingProject.id, data);
      this.db.audit.log({
        user_id: currentUser?.userId,
        user_email: currentUser?.email,
        action: 'project.update',
        resource_type: 'project',
        resource_id: this.editingProject.id,
        payload: data as Record<string, unknown>,
      });
      this.setMessage('Project updated', 'alert-ok');
    } else {
      const created = this.db.projects.create(data);
      this.db.audit.log({
        user_id: currentUser?.userId,
        user_email: currentUser?.email,
        action: 'project.create',
        resource_type: 'project',
        resource_id: created.id,
        payload: data as Record<string, unknown>,
      });
      this.setMessage('Project created', 'alert-ok');
    }

    this.closeModal();
    this.refresh();
  }

  archive(project: Project): void {
    if (!confirm(`Archive project ${project.name}? Existing runs and data are preserved.`)) return;
    this.db.projects.update(project.id, { status: 'archived' });
    const currentUser = this.auth.currentUser();
    this.db.audit.log({
      user_id: currentUser?.userId,
      user_email: currentUser?.email,
      action: 'project.archive',
      resource_type: 'project',
      resource_id: project.id,
      payload: { name: project.name },
    });
    this.setMessage('Project archived', 'alert-ok');
    this.refresh();
  }

  restore(project: Project): void {
    this.db.projects.update(project.id, { status: 'active' });
    this.setMessage('Project restored', 'alert-ok');
    this.refresh();
  }

  remove(project: Project): void {
    if (!confirm(`Permanently delete project ${project.name}?`)) return;
    this.db.projects.delete(project.id);
    this.setMessage('Project deleted', 'alert-ok');
    this.refresh();
  }

  teamName(teamId?: string | null): string {
    if (!teamId) return '—';
    return this.teams.find((team) => team.id === teamId)?.name || '—';
  }

  runCount(projectId: string): number {
    return this.db.runs.byProject(projectId).length;
  }

  surfaceCount(projectId: string): number {
    return this.db.surfaces.byProject(projectId).length;
  }

  cpCount(projectId: string): number {
    return this.db.cpSets.byProject(projectId).length;
  }

  formatDate(value?: string | null): string {
    return formatLegacyDate(value);
  }

  statusBadge(status?: string): string {
    return statusBadgeClass(status);
  }

  statusBadgeLabel(status?: string): string {
    return legacyStatusBadgeLabel(status);
  }

  private setMessage(message: string, type: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn'): void {
    this.message = message;
    this.messageType = type;
  }
}
