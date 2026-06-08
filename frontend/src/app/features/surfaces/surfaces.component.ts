import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { BackendService } from '../../core/backend.service';
import { CheckpointParserService } from '../../core/checkpoint-parser.service';
import { LocalDbService } from '../../core/local-db.service';
import { Project, Surface } from '../../core/models';
import {
  firstName,
  formatLegacyDate,
  sourceTypeIcon,
  sourceTypeLabel,
  statusBadgeClass,
} from '../../core/legacy-ui';

type SurfaceDraft = {
  project_id: string;
  name: string;
  format: string;
};

@Component({
  selector: 'app-surfaces',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <div class="page-title">Surface Registry</div>
          <div class="page-sub">{{ surfaces.length }} registered DEM surfaces across all projects</div>
        </div>
        <div class="page-actions">
          <button *ngIf="auth.can('surfaces.manage')" class="btn btn-primary" type="button" (click)="openModal()">+ Register Surface</button>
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
            <div style="margin-left:auto;display:flex;align-items:flex-end;">
              <span class="badge badge-gray">{{ filteredSurfaces.length }} shown</span>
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
                <th>Name</th>
                <th>Project</th>
                <th>Source</th>
                <th>Path / URI</th>
                <th>Format</th>
                <th>Registered</th>
                <th>By</th>
                <th *ngIf="auth.can('surfaces.manage')">Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngIf="filteredSurfaces.length === 0">
                <td [attr.colspan]="auth.can('surfaces.manage') ? 8 : 7">
                  <div class="empty-state" style="padding:2rem;">
                    <div class="empty-icon">🗺</div>
                    <div class="empty-title">No Surfaces Registered</div>
                    <div class="empty-sub">Register an XML or TTM surface to begin QA runs.</div>
                  </div>
                </td>
              </tr>
              <tr *ngFor="let surface of filteredSurfaces">
                <td class="td-bold">{{ surface.name }}</td>
                <td class="tx3">{{ projectName(surface.project_id) }}</td>
                <td>
                  <span class="badge badge-teal">
                    {{ sourceTypeIcon(surface.source_type) }} {{ sourceTypeLabel(surface.source_type) }}
                  </span>
                </td>
                <td class="truncate tx3" [title]="surface.source_path">
                  {{ surface.source_path || '—' }}
                  <div *ngIf="isStaleUpload(surface)" class="tx3" style="color:var(--amber);margin-top:0.25rem;">
                    ⚠ Re-upload required (backend path missing)
                  </div>
                </td>
                <td class="tx3">{{ surface.format || '—' }}</td>
                <td class="tx3">{{ formatDate(surface.created_at) }}</td>
                <td class="tx3">{{ firstName(userName(surface.registered_by)) }}</td>
                <td *ngIf="auth.can('surfaces.manage')">
                  <button class="btn btn-danger btn-sm" type="button" (click)="remove(surface)">Delete</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="modal-overlay" *ngIf="modalOpen">
        <div class="modal">
          <div class="modal-header">
            <div class="modal-title">Register Surface</div>
            <button class="modal-close" type="button" (click)="closeModal()">×</button>
          </div>
          <div class="modal-body">
            <div class="field">
              <label class="field-label">Project *</label>
              <select class="select" [(ngModel)]="draft.project_id">
                <option value="">— Select project —</option>
                <option *ngFor="let project of activeProjects" [value]="project.id">{{ project.name }}</option>
              </select>
            </div>
            <div class="field">
              <label class="field-label">Surface Name *</label>
              <input class="input" [(ngModel)]="draft.name" placeholder="e.g. hwy290_dem_1m_2024.tif">
            </div>
            <div class="field">
              <label class="field-label">Upload File *</label>
              <div class="dropzone" [class.loaded]="selectedFile" [class.drag]="dropzoneDrag"
                   (dragover)="onDropzoneDragOver($event)" (dragleave)="onDropzoneDragLeave()" (drop)="onDropzoneDrop($event)">
                <div class="dropzone-icon">⬆</div>
                <div class="dropzone-title">{{ selectedFile ? selectedFile.name : 'Choose a file to upload' }}</div>
                <div class="dropzone-sub" style="margin-bottom:0.75rem;">Drag and drop .xml or .ttm files here</div>
                <label class="btn btn-secondary" for="surf-file-input" style="cursor:pointer;">Choose File...</label>
                <input type="file" id="surf-file-input" accept=".xml,.ttm" style="display:none;" (change)="onFileSelected($event)">
              </div>
            </div>
            <div class="field">
              <label class="field-label">Format</label>
              <select class="select" [(ngModel)]="draft.format">
                <option>XML (.xml)</option>
                <option>TTM (.ttm)</option>
              </select>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-ghost" type="button" (click)="closeModal()">Cancel</button>
            <button class="btn btn-primary" type="button" (click)="save()">Register Surface</button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class SurfacesComponent implements OnInit {
  projects: Project[] = [];
  surfaces: Surface[] = [];
  filterProject = 'all';
  activeProjects: Project[] = [];
  modalOpen = false;
  selectedFile: File | null = null;
  dropzoneDrag = false;
  message = '';
  messageType: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn' = 'alert-info';
  draft: SurfaceDraft = this.createDraft();
  private parsedSurface: { rows: Surface['surface_parsed_rows']; meta: Record<string, unknown>; format: string | null } | null = null;

  constructor(
    public readonly auth: AuthService,
    private readonly db: LocalDbService,
    private readonly backend: BackendService,
    private readonly parser: CheckpointParserService,
  ) {}

  ngOnInit(): void {
    this.refresh();
  }

  refresh(): void {
    this.projects = this.db.projects.all();
    this.activeProjects = this.db.projects.active();
    this.surfaces = this.db.surfaces.all().slice().sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  }

  get filteredSurfaces(): Surface[] {
    if (this.filterProject === 'all') return this.surfaces;
    return this.surfaces.filter((surface) => surface.project_id === this.filterProject);
  }

  createDraft(): SurfaceDraft {
    return {
      project_id: '',
      name: '',
      format: 'XML (.xml)',
    };
  }

  openModal(): void {
    this.modalOpen = true;
    this.selectedFile = null;
    this.parsedSurface = null;
    this.dropzoneDrag = false;
    this.draft = this.createDraft();
    this.draft.project_id = this.activeProjects[0]?.id || '';
  }

  closeModal(): void {
    this.modalOpen = false;
    this.selectedFile = null;
    this.dropzoneDrag = false;
    this.parsedSurface = null;
    this.draft = this.createDraft();
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.setSelectedFile(input.files?.[0] || null);
  }

  onDropzoneDragOver(event: DragEvent): void {
    event.preventDefault();
    this.dropzoneDrag = true;
  }

  onDropzoneDragLeave(): void {
    this.dropzoneDrag = false;
  }

  onDropzoneDrop(event: DragEvent): void {
    event.preventDefault();
    this.dropzoneDrag = false;
    const file = event.dataTransfer?.files?.[0] || null;
    if (!file) return;
    this.setSelectedFile(file);
  }

  setSelectedFile(file: File | null): void {
    if (file && !/\.(xml|ttm)$/i.test(file.name)) {
      this.setMessage('Only .xml and .ttm files are allowed.', 'alert-warn');
      return;
    }
    this.selectedFile = file;
    if (file) {
      this.draft.format = file.name.toLowerCase().endsWith('.ttm') ? 'TTM (.ttm)' : 'XML (.xml)';
      if (!this.draft.name.trim()) this.draft.name = file.name;
      this.parseSurfaceFile(file).catch(() => undefined);
    }
  }

  async parseSurfaceFile(file: File): Promise<void> {
    try {
      const parsed = await this.parser.readFile(file);
      this.parsedSurface = {
        rows: parsed.rows,
        meta: parsed.meta as Record<string, unknown>,
        format: parsed.format,
      };
    } catch {
      this.parsedSurface = null;
    }
  }

  async save(): Promise<void> {
    const name = this.draft.name.trim();
    if (!name) {
      this.setMessage('Surface name required', 'alert-warn');
      return;
    }
    if (!this.draft.project_id) {
      this.setMessage('Project required', 'alert-warn');
      return;
    }
    if (!this.selectedFile) {
      this.setMessage('Please choose a file for upload', 'alert-warn');
      return;
    }
    if (!/\.(xml|ttm)$/i.test(this.selectedFile.name)) {
      this.setMessage('Only .xml and .ttm files are supported.', 'alert-warn');
      return;
    }

    let parsedSurface = this.parsedSurface;
    if (!parsedSurface) {
      try {
        await this.parseSurfaceFile(this.selectedFile);
        parsedSurface = this.parsedSurface;
      } catch {
        parsedSurface = null;
      }
    }

    const currentUser = this.auth.currentUser();
    let resolvedSourcePath = '';
    let uploadError: unknown = null;

    try {
      this.setMessage('Uploading surface file to backend…', 'alert-info');
      const uploaded = await this.backend.uploadSurface(this.selectedFile);
      resolvedSourcePath = uploaded?.surface_path || '';
      if (!resolvedSourcePath) {
        uploadError = new Error('Backend upload did not return a valid surface path.');
      }
    } catch (err) {
      uploadError = err;
    }

    if (!resolvedSourcePath && !parsedSurface) {
      this.setMessage(`Surface upload failed: ${String((uploadError as Error)?.message || uploadError || 'No backend path or local parsed copy is available.')}`, 'alert-error');
      return;
    }

    const surface = this.db.surfaces.create({
      project_id: this.draft.project_id,
      name,
      source_type: 'upload',
      source_path: resolvedSourcePath || this.selectedFile.name,
      format: this.draft.format,
      registered_by: currentUser?.userId,
      surface_parsed_rows: parsedSurface?.rows || [],
      surface_parsed_meta: parsedSurface?.meta || {},
      surface_parsed_format: parsedSurface?.format || this.draft.format,
    });

    this.db.audit.log({
      user_id: currentUser?.userId,
      user_email: currentUser?.email,
      action: 'surface.register',
      resource_type: 'surface',
      payload: { name, projId: this.draft.project_id },
    });

    this.setMessage(resolvedSourcePath ? 'Surface registered' : 'Backend unavailable. Saved a browser-local copy of the surface.', resolvedSourcePath ? 'alert-ok' : 'alert-warn');
    this.closeModal();
    this.refresh();
  }

  remove(surface: Surface): void {
    if (!confirm(`Delete surface ${surface.name}?`)) return;
    this.db.surfaces.delete(surface.id);
    this.setMessage('Surface deleted', 'alert-ok');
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

  sourceTypeLabel(value?: string | null): string {
    return sourceTypeLabel(value);
  }

  sourceTypeIcon(value?: string | null): string {
    return sourceTypeIcon(value);
  }

  isStaleUpload(surface: Surface): boolean {
    const raw = String(surface.source_path || '').trim();
    const backendLike = /^(\/|[A-Za-z]:[\\/]|\\\\|https?:\/\/|\/vsi)/.test(raw);
    const filenameLike = !!raw && !/[\\/]/.test(raw) && !/^https?:\/\//i.test(raw) && /\.[A-Za-z0-9]{2,8}$/.test(raw);
    return String(surface.source_type || '').toLowerCase() === 'upload' && !backendLike && !filenameLike;
  }

  statusBadge(status?: string): string {
    return statusBadgeClass(status);
  }

  private setMessage(message: string, type: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn'): void {
    this.message = message;
    this.messageType = type;
  }
}
