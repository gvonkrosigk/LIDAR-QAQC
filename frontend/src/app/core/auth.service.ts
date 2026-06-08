import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { AppSession, User, UserRole } from './models';
import { LocalDbService } from './local-db.service';
import { BackendService } from './backend.service';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly sessionKey = 'lidar_session';
  readonly session$ = new BehaviorSubject<AppSession | null>(this.loadSession());

  readonly basePermissions = ['runs.view', 'projects.view', 'surfaces.view', 'checkpoints.view', 'reports.view'];
  readonly rolePermissions: Record<UserRole, string[]> = {
    admin: ['users.manage', 'projects.manage', 'surfaces.manage', 'runs.manage', 'reports.sign', 'audit.view.all', 'teams.manage', 'settings.manage'],
    manager: ['projects.manage', 'surfaces.manage', 'runs.manage', 'reports.sign', 'audit.view.project'],
    analyst: ['surfaces.manage', 'runs.create', 'runs.view', 'reports.generate'],
    viewer: ['runs.view', 'reports.view'],
  };

  constructor(
    private readonly db: LocalDbService,
    private readonly backend: BackendService,
  ) {}

  private loadSession(): AppSession | null {
    const raw = sessionStorage.getItem(this.sessionKey) || localStorage.getItem(this.sessionKey);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AppSession;
    } catch {
      return null;
    }
  }

  private persistSession(session: AppSession, remember = false): AppSession {
    const payload = JSON.stringify(session);
    sessionStorage.setItem(this.sessionKey, payload);
    if (remember) {
      localStorage.setItem(this.sessionKey, payload);
    }
    this.session$.next(session);
    return session;
  }

  async login(email: string, password: string, remember = false): Promise<{ ok: boolean; error?: string; session?: AppSession }> {
    if (!email || !password) {
      return { ok: false, error: 'Enter your email address and password.' };
    }
    let session: AppSession;
    try {
      const response = await this.backend.login(email, password);
      session = {
        ...response.user,
        token: response.token,
        loginAt: response.user.loginAt || new Date().toISOString(),
      };
    } catch (err) {
      return { ok: false, error: this.loginErrorMessage(err) };
    }

    this.persistSession(session, remember);
    await this.db.refreshFromBackend();

    this.db.audit.log({
      user_id: session.userId,
      user_email: session.email,
      ip_address: '127.0.0.1',
      action: 'auth.login',
      resource_type: 'user',
      resource_id: session.userId,
      payload: { remember },
      success: true,
    });

    return { ok: true, session };
  }

  private loginErrorMessage(err: unknown): string {
    const status = Number((err as { status?: number })?.status || 0);
    const detail = (err as { error?: { detail?: string } })?.error?.detail;
    if (status === 0) {
      return 'Cannot reach the backend service. Check the server connection and try again.';
    }
    if (status === 401) {
      return 'Invalid email or password.';
    }
    if (status === 403) {
      return detail || 'This account is not allowed to sign in.';
    }
    return detail || 'Unable to sign in right now. Try again or contact an administrator.';
  }

  logout(): void {
    const session = this.currentUser();
    if (session) {
      this.db.audit.log({
        user_id: session.userId,
        user_email: session.email,
        ip_address: '127.0.0.1',
        action: 'auth.logout',
        resource_type: 'user',
        resource_id: session.userId,
        payload: {},
        success: true,
      });
    }
    sessionStorage.removeItem(this.sessionKey);
    localStorage.removeItem(this.sessionKey);
    this.session$.next(null);
  }

  currentUser(): AppSession | null {
    return this.session$.value || this.loadSession();
  }

  isLoggedIn(): boolean {
    return !!this.currentUser();
  }

  requireRole(...roles: UserRole[]): boolean {
    const session = this.currentUser();
    return !!session && roles.includes(session.role);
  }

  can(permission: string): boolean {
    const session = this.currentUser();
    if (!session) return false;
    return this.effectivePermissions(session).includes(permission);
  }

  defaultPermissionsForRole(role: UserRole): string[] {
    return this.uniquePermissions([...this.basePermissions, ...(this.rolePermissions[role] || [])]);
  }

  effectivePermissions(user: Pick<User, 'role' | 'permissions'> | Pick<AppSession, 'role' | 'permissions'>): string[] {
    if (Array.isArray(user.permissions)) {
      return this.uniquePermissions(user.permissions);
    }
    return this.defaultPermissionsForRole(user.role);
  }

  allPermissions(): string[] {
    return this.uniquePermissions([...this.basePermissions, ...Object.values(this.rolePermissions).flat()]);
  }

  private uniquePermissions(permissions: string[]): string[] {
    return Array.from(new Set(permissions)).sort();
  }
}
