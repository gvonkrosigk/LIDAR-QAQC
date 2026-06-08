import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { LocalDbService } from '../../core/local-db.service';
import { User, UserRole } from '../../core/models';

type UserDraft = {
  email: string;
  full_name: string;
  role: UserRole;
  permissions: string[];
  initials: string;
  org_unit: string;
  pls_number: string;
  password: string;
  is_active: boolean;
};

type RolePermissionGroup = {
  role: UserRole;
  label: string;
  permissions: string[];
};

@Component({
  selector: 'app-users',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <div class="page-title">Users & Permissions</div>
          <div class="page-sub">{{ activeCount }} active · {{ inactiveCount }} inactive · {{ adminCount }} admin</div>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" type="button" (click)="openModal(null)">+ New User</button>
        </div>
      </div>

      <div *ngIf="message" class="alert" [ngClass]="messageType" style="margin-bottom:1rem;">
        <span class="alert-icon">{{ messageType === 'alert-error' ? '✗' : 'ℹ' }}</span>
        <span>{{ message }}</span>
      </div>

      <div class="metric-strip" style="margin-bottom:1rem;">
        <div class="metric-cell">
          <div class="metric-lbl">Administrators</div>
          <div class="metric-val neutral">{{ countByRole('admin') }}</div>
          <div class="metric-trend">full access</div>
        </div>
        <div class="metric-cell">
          <div class="metric-lbl">Managers</div>
          <div class="metric-val neutral">{{ countByRole('manager') }}</div>
          <div class="metric-trend">project operations</div>
        </div>
        <div class="metric-cell">
          <div class="metric-lbl">Analysts</div>
          <div class="metric-val neutral">{{ countByRole('analyst') }}</div>
          <div class="metric-trend">QA execution</div>
        </div>
        <div class="metric-cell">
          <div class="metric-lbl">Viewers</div>
          <div class="metric-val neutral">{{ countByRole('viewer') }}</div>
          <div class="metric-trend">read-only review</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-header">
          <span class="panel-tag">Access</span>
          <span class="panel-title">User Accounts</span>
        </div>
        <div class="panel-body">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Permissions</th>
                  <th>Org Unit</th>
                  <th>PLS</th>
                  <th>Status</th>
                  <th>Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngIf="users.length === 0">
                  <td colspan="9">
                    <div class="empty-state" style="padding:2rem;">
                      <div class="empty-icon">👤</div>
                      <div class="empty-title">No Users Available</div>
                      <div class="empty-sub">Create the first admin or invite users through the bootstrap process.</div>
                    </div>
                  </td>
                </tr>
                <tr *ngFor="let user of users">
                  <td>
                    <div class="td-bold">{{ user.full_name }}</div>
                    <div class="tx3" style="font-size:10.5px;">{{ user.initials || initialsFor(user.full_name) }}</div>
                  </td>
                  <td class="mono">{{ user.email }}</td>
                  <td><span class="badge" [ngClass]="roleClass(user.role)">{{ roleLabel(user.role) }}</span></td>
                  <td>
                    <span class="badge badge-gray">{{ permissionCount(user) }} permissions</span>
                    <div class="tx3" style="font-size:10.5px;">{{ user.permissions ? 'custom' : 'role default' }}</div>
                  </td>
                  <td>{{ user.org_unit || '—' }}</td>
                  <td class="mono">{{ user.pls_number || '—' }}</td>
                  <td>
                    <span class="badge" [ngClass]="user.is_active === false ? 'badge-gray' : 'badge-green'">
                      {{ user.is_active === false ? 'Inactive' : 'Active' }}
                    </span>
                  </td>
                  <td class="tx3">{{ user.updated_at ? formatDate(user.updated_at) : '—' }}</td>
                  <td>
                    <div class="flex" style="gap:0.4rem;flex-wrap:wrap;">
                      <button class="btn btn-ghost btn-sm" type="button" (click)="openModal(user)">Edit</button>
                      <button class="btn btn-ghost btn-sm" type="button" (click)="openPasswordModal(user)">Password</button>
                      <button
                        class="btn btn-ghost btn-sm"
                        type="button"
                        [disabled]="isCurrentUser(user) && user.is_active !== false"
                        (click)="toggleActive(user)"
                      >
                        {{ user.is_active === false ? 'Activate' : 'Deactivate' }}
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="panel" style="margin-top:1rem;">
        <div class="panel-header">
          <span class="panel-tag">Permissions</span>
          <span class="panel-title">Role Matrix</span>
        </div>
        <div class="panel-body">
          <div class="grid cols-2">
            <div class="card" *ngFor="let group of roleGroups">
              <div class="card-label">{{ group.label }}</div>
              <div class="card-value" style="font-size:18px;">{{ countByRole(group.role) }} user{{ countByRole(group.role) === 1 ? '' : 's' }}</div>
              <div class="dashboard-chip-row" style="margin-top:0.75rem;">
                <span class="badge badge-gray" *ngFor="let permission of group.permissions">{{ permission }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="modal-overlay" *ngIf="modalOpen">
        <div class="modal">
          <div class="modal-header">
            <div class="modal-title">{{ editingUser ? 'Edit User' : 'New User' }}</div>
            <button class="modal-close" type="button" (click)="closeModal()">×</button>
          </div>
          <div class="modal-body">
            <div class="g2">
              <label class="field">
                <span class="field-label">Full Name *</span>
                <input class="input" name="full_name" [(ngModel)]="draft.full_name" (ngModelChange)="syncInitials()" placeholder="Jane Surveyor">
              </label>
              <label class="field">
                <span class="field-label">Email *</span>
                <input class="input mono" name="email" [(ngModel)]="draft.email" type="email" placeholder="jane@example.gov">
              </label>
            </div>
            <div class="g2">
              <label class="field">
                <span class="field-label">Role</span>
                <select class="input" name="role" [(ngModel)]="draft.role" (ngModelChange)="applyRoleDefaults()">
                  <option value="admin">Administrator</option>
                  <option value="manager">Manager</option>
                  <option value="analyst">Analyst</option>
                  <option value="viewer">Viewer</option>
                </select>
              </label>
              <label class="field">
                <span class="field-label">Initials</span>
                <input class="input mono" name="initials" [(ngModel)]="draft.initials" maxlength="4">
              </label>
            </div>
            <div class="g2">
              <label class="field">
                <span class="field-label">Org Unit</span>
                <input class="input" name="org_unit" [(ngModel)]="draft.org_unit" placeholder="Geospatial Division">
              </label>
              <label class="field">
                <span class="field-label">PLS Number</span>
                <input class="input mono" name="pls_number" [(ngModel)]="draft.pls_number" placeholder="TX-12345">
              </label>
            </div>
            <label class="field" *ngIf="!editingUser">
              <span class="field-label">Temporary Password *</span>
              <input class="input" name="password" [(ngModel)]="draft.password" type="password" autocomplete="new-password" placeholder="Minimum 8 characters">
            </label>
            <div class="panel" style="margin-top:1rem;">
              <div class="panel-header">
                <span class="panel-tag">Permissions</span>
                <span class="panel-title">Effective Access</span>
              </div>
              <div class="panel-body">
                <div class="button-row" style="margin-bottom:0.75rem;">
                  <button class="btn btn-secondary btn-sm" type="button" (click)="applyRoleDefaults()">Use Role Defaults</button>
                  <span class="badge badge-gray">{{ draft.permissions.length }} selected</span>
                </div>
                <div class="grid cols-2">
                  <label class="dashboard-item" style="cursor:pointer;" *ngFor="let permission of allPermissions">
                    <div>
                      <div class="dashboard-item-title mono">{{ permission }}</div>
                      <div class="dashboard-item-meta">{{ permissionDescription(permission) }}</div>
                    </div>
                    <input
                      type="checkbox"
                      [name]="'permission_' + permission"
                      [checked]="hasDraftPermission(permission)"
                      [disabled]="isProtectedPermission(permission)"
                      (change)="toggleDraftPermission(permission, $any($event.target).checked)"
                    >
                  </label>
                </div>
              </div>
            </div>
            <label class="flex" style="gap:0.5rem;align-items:center;margin-top:0.75rem;">
              <input type="checkbox" name="is_active" [(ngModel)]="draft.is_active">
              <span class="field-label" style="margin:0;">Account active</span>
            </label>
          </div>
          <div class="modal-footer">
            <button class="btn btn-ghost" type="button" (click)="closeModal()">Cancel</button>
            <button class="btn btn-primary" type="button" (click)="saveUser()">{{ editingUser ? 'Save Changes' : 'Create User' }}</button>
          </div>
        </div>
      </div>

      <div class="modal-overlay" *ngIf="passwordModalOpen">
        <div class="modal">
          <div class="modal-header">
            <div class="modal-title">Reset Password</div>
            <button class="modal-close" type="button" (click)="closePasswordModal()">×</button>
          </div>
          <div class="modal-body">
            <div class="alert alert-info" style="margin-bottom:1rem;">
              <span class="alert-icon">ℹ</span>
              <span>{{ passwordUser?.email }}</span>
            </div>
            <label class="field">
              <span class="field-label">New Temporary Password</span>
              <input class="input" name="new_password" [(ngModel)]="newPassword" type="password" autocomplete="new-password" placeholder="Minimum 8 characters">
            </label>
          </div>
          <div class="modal-footer">
            <button class="btn btn-ghost" type="button" (click)="closePasswordModal()">Cancel</button>
            <button class="btn btn-primary" type="button" (click)="resetPassword()">Save Password</button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class UsersComponent implements OnInit {
  users: User[] = [];
  editingUser: User | null = null;
  passwordUser: User | null = null;
  modalOpen = false;
  passwordModalOpen = false;
  newPassword = '';
  message = '';
  messageType: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn' = 'alert-info';
  draft: UserDraft;
  readonly allPermissions: string[];

  readonly roleGroups: RolePermissionGroup[] = [
    { role: 'admin', label: 'Administrator', permissions: ['users.manage', 'settings.manage', 'projects.manage', 'runs.manage', 'reports.sign', 'audit.view.all'] },
    { role: 'manager', label: 'Manager', permissions: ['projects.manage', 'surfaces.manage', 'runs.manage', 'reports.sign', 'audit.view.project'] },
    { role: 'analyst', label: 'Analyst', permissions: ['surfaces.manage', 'runs.create', 'runs.view', 'reports.generate'] },
    { role: 'viewer', label: 'Viewer', permissions: ['projects.view', 'surfaces.view', 'runs.view', 'reports.view'] },
  ];

  constructor(
    private readonly db: LocalDbService,
    private readonly auth: AuthService,
  ) {
    this.allPermissions = this.auth.allPermissions();
    this.draft = this.createDraft();
  }

  ngOnInit(): void {
    this.refresh();
  }

  refresh(): void {
    this.users = this.db.users.all().slice().sort((a, b) => a.full_name.localeCompare(b.full_name));
  }

  createDraft(): UserDraft {
    return {
      email: '',
      full_name: '',
      role: 'viewer',
      permissions: this.auth.defaultPermissionsForRole('viewer'),
      initials: '',
      org_unit: '',
      pls_number: '',
      password: '',
      is_active: true,
    };
  }

  openModal(user: User | null): void {
    this.editingUser = user;
    this.draft = user ? {
      email: user.email,
      full_name: user.full_name,
      role: user.role,
      permissions: this.auth.effectivePermissions(user),
      initials: user.initials,
      org_unit: user.org_unit || '',
      pls_number: user.pls_number || '',
      password: '',
      is_active: user.is_active !== false,
    } : this.createDraft();
    this.modalOpen = true;
  }

  closeModal(): void {
    this.modalOpen = false;
    this.editingUser = null;
    this.draft = this.createDraft();
  }

  saveUser(): void {
    const error = this.validateDraft();
    if (error) {
      this.setMessage(error, 'alert-error');
      return;
    }
    const email = this.draft.email.trim().toLowerCase();
    const duplicate = this.db.users.byEmail(email);
    if (duplicate && duplicate.id !== this.editingUser?.id) {
      this.setMessage('A user with that email already exists.', 'alert-error');
      return;
    }
    const payload = {
      email,
      full_name: this.draft.full_name.trim(),
      role: this.draft.role,
      permissions: this.normalizedDraftPermissions(),
      initials: (this.draft.initials.trim() || this.initialsFor(this.draft.full_name)).toUpperCase(),
      org_unit: this.draft.org_unit.trim() || null,
      pls_number: this.draft.pls_number.trim() || null,
      is_active: this.draft.is_active,
    };

    if (this.editingUser) {
      this.db.users.update(this.editingUser.id, payload);
      this.log('user.update', this.editingUser.id, { email, role: payload.role, permissions: payload.permissions, is_active: payload.is_active });
      this.setMessage('User updated.', 'alert-ok');
    } else {
      const created = this.db.users.create({ ...payload, password: this.draft.password });
      this.log('user.create', created.id, { email, role: payload.role, permissions: payload.permissions });
      this.setMessage('User created.', 'alert-ok');
    }
    this.closeModal();
    this.refresh();
  }

  openPasswordModal(user: User): void {
    this.passwordUser = user;
    this.newPassword = '';
    this.passwordModalOpen = true;
  }

  closePasswordModal(): void {
    this.passwordModalOpen = false;
    this.passwordUser = null;
    this.newPassword = '';
  }

  resetPassword(): void {
    if (!this.passwordUser) return;
    if (this.newPassword.length < 8) {
      this.setMessage('Password must be at least 8 characters.', 'alert-error');
      return;
    }
    this.db.users.update(this.passwordUser.id, { password: this.newPassword });
    this.log('user.password.reset', this.passwordUser.id, { email: this.passwordUser.email });
    this.closePasswordModal();
    this.refresh();
    this.setMessage('Temporary password saved.', 'alert-ok');
  }

  toggleActive(user: User): void {
    if (this.isCurrentUser(user) && user.is_active !== false) {
      this.setMessage('You cannot deactivate your own active account.', 'alert-warn');
      return;
    }
    const isActive = user.is_active === false;
    this.db.users.update(user.id, { is_active: isActive });
    this.log(isActive ? 'user.activate' : 'user.deactivate', user.id, { email: user.email });
    this.refresh();
    this.setMessage(isActive ? 'User activated.' : 'User deactivated.', 'alert-ok');
  }

  syncInitials(): void {
    if (!this.editingUser && !this.draft.initials.trim()) {
      this.draft.initials = this.initialsFor(this.draft.full_name);
    }
  }

  applyRoleDefaults(): void {
    this.draft.permissions = this.auth.defaultPermissionsForRole(this.draft.role);
  }

  hasDraftPermission(permission: string): boolean {
    return this.draft.permissions.includes(permission);
  }

  toggleDraftPermission(permission: string, checked: boolean): void {
    if (this.isProtectedPermission(permission)) return;
    const next = checked
      ? [...this.draft.permissions, permission]
      : this.draft.permissions.filter((item) => item !== permission);
    this.draft.permissions = Array.from(new Set(next)).sort();
  }

  isProtectedPermission(permission: string): boolean {
    return !!this.editingUser && this.isCurrentUser(this.editingUser) && ['users.manage', 'settings.manage'].includes(permission);
  }

  validateDraft(): string {
    if (!this.draft.full_name.trim()) return 'Full name is required.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.draft.email.trim())) return 'A valid email address is required.';
    if (!this.editingUser && this.draft.password.length < 8) return 'Temporary password must be at least 8 characters.';
    if (this.editingUser && this.isCurrentUser(this.editingUser) && !this.draft.is_active) return 'You cannot deactivate your own active account.';
    if (this.editingUser && this.isCurrentUser(this.editingUser) && !this.draft.permissions.includes('users.manage')) return 'You cannot remove your own user-management permission.';
    return '';
  }

  isCurrentUser(user: User): boolean {
    return this.auth.currentUser()?.userId === user.id;
  }

  countByRole(role: UserRole): number {
    return this.users.filter((user) => user.role === role).length;
  }

  permissionCount(user: User): number {
    return this.auth.effectivePermissions(user).length;
  }

  permissionDescription(permission: string): string {
    const descriptions: Record<string, string> = {
      'audit.view.all': 'Review audit history across the application.',
      'audit.view.project': 'Review audit history for managed project work.',
      'checkpoints.view': 'View uploaded checkpoint sets.',
      'projects.manage': 'Create, edit, and archive projects.',
      'projects.view': 'View project records.',
      'reports.generate': 'Generate QA/QC report packages.',
      'reports.sign': 'Certify report outputs.',
      'reports.view': 'View generated report records.',
      'runs.create': 'Start new QA/QC runs.',
      'runs.manage': 'Create, rerun, and manage QA/QC runs.',
      'runs.view': 'View QA/QC run results.',
      'settings.manage': 'Change application settings.',
      'surfaces.manage': 'Upload and manage surfaces.',
      'surfaces.view': 'View registered surfaces.',
      'teams.manage': 'Manage teams and organization groupings.',
      'users.manage': 'Create users, assign roles, and edit permissions.',
    };
    return descriptions[permission] || 'Application permission.';
  }

  get activeCount(): number {
    return this.users.filter((user) => user.is_active !== false).length;
  }

  get inactiveCount(): number {
    return this.users.filter((user) => user.is_active === false).length;
  }

  get adminCount(): number {
    return this.countByRole('admin');
  }

  initialsFor(name: string): string {
    const initials = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('');
    return initials || 'U';
  }

  roleLabel(role: string): string {
    switch (role) {
      case 'admin': return 'Administrator';
      case 'manager': return 'Manager';
      case 'analyst': return 'Analyst';
      default: return 'Viewer';
    }
  }

  roleClass(role: string): string {
    switch (role) {
      case 'admin': return 'badge-red';
      case 'manager': return 'badge-amber';
      case 'analyst': return 'badge-blue';
      default: return 'badge-gray';
    }
  }

  formatDate(value: string): string {
    return new Date(value).toLocaleDateString();
  }

  private log(action: string, resourceId: string, payload: Record<string, unknown>): void {
    const session = this.auth.currentUser();
    this.db.audit.log({
      user_id: session?.userId,
      user_email: session?.email,
      ip_address: '127.0.0.1',
      action,
      resource_type: 'user',
      resource_id: resourceId,
      payload,
      success: true,
    });
  }

  private normalizedDraftPermissions(): string[] {
    return Array.from(new Set(this.draft.permissions.filter((permission) => this.allPermissions.includes(permission)))).sort();
  }

  private setMessage(message: string, type: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn'): void {
    this.message = message;
    this.messageType = type;
  }
}
