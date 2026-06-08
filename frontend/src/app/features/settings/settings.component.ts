import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth.service';
import { BackendHealth, BackendService } from '../../core/backend.service';
import { LocalDbService } from '../../core/local-db.service';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <div class="page-title">Settings</div>
          <div class="page-sub">{{ environmentName }} · {{ appName }}</div>
        </div>
        <div class="page-actions">
          <button class="btn btn-amber" type="button" (click)="testConnection()" [disabled]="testing">{{ testing ? 'Testing...' : 'Test Connection' }}</button>
        </div>
      </div>

      <div *ngIf="message" class="alert" [ngClass]="messageType" style="margin-bottom:1rem;">
        <span class="alert-icon">{{ messageType === 'alert-error' ? '✗' : 'ℹ' }}</span>
        <span>{{ message }}</span>
      </div>

      <div class="metric-strip" style="margin-bottom:1rem;">
        <div class="metric-cell">
          <div class="metric-lbl">Backend</div>
          <div class="metric-val" [ngClass]="backendOnline ? 'green' : 'red'">{{ backendOnline ? 'Online' : 'Unknown' }}</div>
          <div class="metric-trend">{{ backendHealth?.backend || 'not tested' }}</div>
        </div>
        <div class="metric-cell">
          <div class="metric-lbl">Database</div>
          <div class="metric-val" [ngClass]="databaseOnline ? 'green' : backendHealth ? 'red' : 'neutral'">{{ databaseLabel }}</div>
          <div class="metric-trend">{{ backendHealth?.database?.dialect || 'not tested' }}</div>
        </div>
        <div class="metric-cell">
          <div class="metric-lbl">Users</div>
          <div class="metric-val neutral">{{ userCount }}</div>
          <div class="metric-trend">{{ activeUserCount }} active</div>
        </div>
        <div class="metric-cell">
          <div class="metric-lbl">Projects</div>
          <div class="metric-val neutral">{{ projectCount }}</div>
          <div class="metric-trend">{{ runCount }} QA runs</div>
        </div>
      </div>

      <div class="grid cols-2">
        <div class="panel">
          <div class="panel-header">
            <span class="panel-tag">Connectivity</span>
            <span class="panel-title">API Endpoint</span>
          </div>
          <div class="panel-body">
            <label class="field">
              <span class="field-label">Backend URL</span>
              <input class="input mono" [(ngModel)]="backendUrl" placeholder="{{ defaultUrl }}">
            </label>
            <div class="field-hint">Leave this as the environment default unless this workstation needs a different API endpoint.</div>
            <div class="button-row" style="margin-top:1rem;">
              <button class="btn btn-primary" type="button" (click)="save()">Save URL</button>
              <button class="btn btn-ghost" type="button" (click)="reset()">Reset Default</button>
              <button class="btn btn-secondary" type="button" (click)="testConnection()" [disabled]="testing">{{ testing ? 'Testing...' : 'Test' }}</button>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <span class="panel-tag">Service</span>
            <span class="panel-title">Backend Status</span>
          </div>
          <div class="panel-body">
            <div class="dashboard-stat-grid">
              <div class="dashboard-stat">
                <div class="k">Sampler</div>
                <div class="v">{{ backendHealth?.backend || '—' }}</div>
              </div>
              <div class="dashboard-stat">
                <div class="k">Rasterio</div>
                <div class="v">{{ backendHealth?.version || '—' }}</div>
              </div>
              <div class="dashboard-stat">
                <div class="k">Point Surfaces</div>
                <div class="v">{{ backendHealth?.supports_point_surfaces ? 'Yes' : '—' }}</div>
              </div>
              <div class="dashboard-stat">
                <div class="k">Extensions</div>
                <div class="v">{{ extensionList }}</div>
              </div>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <span class="panel-tag">Security</span>
            <span class="panel-title">Access Controls</span>
          </div>
          <div class="panel-body">
            <div class="dashboard-list">
              <div class="dashboard-item" style="cursor:default;">
                <div>
                  <div class="dashboard-item-title">Authenticated API</div>
                  <div class="dashboard-item-meta">State, uploads, and sampling require a signed backend session.</div>
                </div>
                <span class="badge badge-green">Enabled</span>
              </div>
              <div class="dashboard-item" style="cursor:default;">
                <div>
                  <div class="dashboard-item-title">Role Policy</div>
                  <div class="dashboard-item-meta">User permissions are assigned by administrator, manager, analyst, and viewer roles.</div>
                </div>
                <span class="badge badge-blue">{{ currentRole }}</span>
              </div>
              <div class="dashboard-item" style="cursor:default;">
                <div>
                  <div class="dashboard-item-title">First Admin Bootstrap</div>
                  <div class="dashboard-item-meta">Bootstrap credentials should be removed after first production sign-in.</div>
                </div>
                <span class="badge badge-amber">Deployment</span>
              </div>
            </div>
          </div>
        </div>

        <div class="panel">
          <div class="panel-header">
            <span class="panel-tag">Persistence</span>
            <span class="panel-title">Data Snapshot</span>
          </div>
          <div class="panel-body">
            <div class="dashboard-stat-grid">
              <div class="dashboard-stat">
                <div class="k">Users</div>
                <div class="v">{{ userCount }}</div>
              </div>
              <div class="dashboard-stat">
                <div class="k">Surfaces</div>
                <div class="v">{{ surfaceCount }}</div>
              </div>
              <div class="dashboard-stat">
                <div class="k">Checkpoints</div>
                <div class="v">{{ checkpointCount }}</div>
              </div>
              <div class="dashboard-stat">
                <div class="k">Audit Entries</div>
                <div class="v">{{ auditCount }}</div>
              </div>
            </div>
            <div class="dashboard-chip-row" style="justify-content:flex-end;margin-top:1rem;">
              <button class="btn btn-secondary btn-sm" type="button" (click)="refreshSnapshot()">Refresh Counts</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class SettingsComponent implements OnInit {
  readonly defaultUrl = environment.apiBaseUrl;
  readonly appName = environment.appName;
  readonly environmentName = environment.production ? 'Production' : 'Development';
  backendUrl = this.defaultUrl;
  message = '';
  messageType: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn' = 'alert-info';
  testing = false;
  backendHealth: BackendHealth | null = null;
  userCount = 0;
  activeUserCount = 0;
  projectCount = 0;
  runCount = 0;
  surfaceCount = 0;
  checkpointCount = 0;
  auditCount = 0;

  constructor(
    private readonly backend: BackendService,
    private readonly db: LocalDbService,
    private readonly auth: AuthService,
  ) {}

  ngOnInit(): void {
    this.backendUrl = localStorage.getItem('lidar_backend_url') || this.defaultUrl;
    this.refreshSnapshot();
    void this.testConnection(false);
  }

  save(): void {
    localStorage.setItem('lidar_backend_url', this.backendUrl.trim() || this.defaultUrl);
    this.setMessage('Backend URL saved.', 'alert-ok');
  }

  reset(): void {
    localStorage.removeItem('lidar_backend_url');
    this.backendUrl = this.defaultUrl;
    this.setMessage('Backend URL reset to environment default.', 'alert-info');
  }

  async testConnection(showMessage = true): Promise<void> {
    this.testing = true;
    try {
      const health = await this.backend.health();
      this.backendHealth = health;
      if (health.database?.available === false) {
        this.setMessage(`Backend responded, but database is unavailable: ${health.database.error || 'unknown database error'}`, 'alert-warn');
      } else if (showMessage) {
        const db = health.database?.dialect ? ` · ${health.database.dialect}` : '';
        const sampler = health.version ? ` · rasterio ${health.version}` : '';
        this.setMessage(`Connected${db}${sampler}`, 'alert-ok');
      }
    } catch (err) {
      this.backendHealth = null;
      this.setMessage(`Connection failed. Confirm the backend is running and CORS allows this origin. ${String((err as Error)?.message || '')}`.trim(), 'alert-error');
    } finally {
      this.testing = false;
    }
  }

  refreshSnapshot(): void {
    const users = this.db.users.all();
    this.userCount = users.length;
    this.activeUserCount = users.filter((user) => user.is_active !== false).length;
    this.projectCount = this.db.projects.all().length;
    this.runCount = this.db.runs.all().length;
    this.surfaceCount = this.db.surfaces.all().length;
    this.checkpointCount = this.db.checkpoints.all().length;
    this.auditCount = this.db.audit.all().length;
  }

  get effectiveBackendUrl(): string {
    return this.backendUrl.trim() || this.defaultUrl;
  }

  get backendOnline(): boolean {
    return !!this.backendHealth?.status;
  }

  get databaseOnline(): boolean {
    return this.backendHealth?.database?.available === true;
  }

  get databaseLabel(): string {
    if (!this.backendHealth) return 'Unknown';
    return this.databaseOnline ? 'Online' : 'Offline';
  }

  get extensionList(): string {
    const extensions = this.backendHealth?.point_surface_extensions || [];
    return extensions.length ? extensions.join(', ') : '—';
  }

  get currentRole(): string {
    return this.auth.currentUser()?.role || 'none';
  }

  private setMessage(message: string, type: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn'): void {
    this.message = message;
    this.messageType = type;
  }
}
