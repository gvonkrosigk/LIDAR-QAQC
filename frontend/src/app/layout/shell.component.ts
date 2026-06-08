import { CommonModule } from '@angular/common';
import { Component, HostListener } from '@angular/core';
import { Router } from '@angular/router';
import { RouterModule } from '@angular/router';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { environment } from '../../environments/environment';
import { AuthService } from '../core/auth.service';
import { LocalDbService } from '../core/local-db.service';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [CommonModule, RouterModule],
  template: `
    <div class="app-shell">
      <header class="topbar">
        <div class="topbar-brandbar">
          <a class="logo" routerLink="/dashboard" aria-label="LiDAR QA/QC home">
            <div class="logo-mark">
              <img class="logo-mark-img" src="assets/img/EnSiteLogoSquare.png" alt="" aria-hidden="true">
            </div>
            <div class="logo-text">
              <span class="logo-title">{{ appName }}</span>
              <span class="logo-sub">USGS 3DEP Vertical Accuracy</span>
            </div>
          </a>

          <div class="topbar-brand-system">LiDAR QA/QC System — USGS 3DEP Vertical Accuracy</div>
        </div>

        <div class="topbar-contextbar">
          <div class="topbar-project">Client <span>Internal</span> · Project Group <span>All Projects</span></div>

          <div class="topbar-right" *ngIf="session$ | async as session">
            <div class="user-pill" (click)="toggleUserDropdown($event)">
              <div class="user-avatar">{{ session.initials }}</div>
              <div>
                <div class="user-name">{{ session.full_name }}</div>
                <div class="user-role-tag">{{ session.role }}</div>
              </div>
              <div class="user-dropdown" [class.open]="userDropdownOpen">
                <div class="user-dropdown-item" (click)="go('/settings'); $event.stopPropagation()">Settings</div>
                <div class="user-dropdown-item" (click)="go('/users'); $event.stopPropagation()">Users</div>
                <div class="user-dropdown-item" id="dd-logout" style="border-top:1px solid var(--b1);margin-top:4px;" (click)="logout(); $event.stopPropagation()">⇥ Sign Out</div>
              </div>
            </div>
          </div>
        </div>

        <div class="workspace-tabs">
          <a class="workspace-tab" routerLink="/dashboard" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">
            <span class="workspace-tab-icon" [innerHTML]="icons.dashboard"></span>
            <span class="workspace-tab-label">Dashboard</span>
          </a>
          <a *ngIf="auth.can('runs.create')" class="workspace-tab" routerLink="/new-run" routerLinkActive="active">
            <span class="workspace-tab-icon" [innerHTML]="icons.newRun"></span>
            <span class="workspace-tab-label">New QA Run</span>
          </a>
          <a class="workspace-tab" routerLink="/runs" routerLinkActive="active">
            <span class="workspace-tab-icon" [innerHTML]="icons.runs"></span>
            <span class="workspace-tab-label">Runs</span>
          </a>
          <a class="workspace-tab" routerLink="/projects" routerLinkActive="active">
            <span class="workspace-tab-icon" [innerHTML]="icons.projects"></span>
            <span class="workspace-tab-label">Projects</span>
          </a>
          <a class="workspace-tab" routerLink="/surfaces" routerLinkActive="active">
            <span class="workspace-tab-icon" [innerHTML]="icons.surfaces"></span>
            <span class="workspace-tab-label">Surfaces</span>
          </a>
          <a class="workspace-tab" routerLink="/checkpoints" routerLinkActive="active">
            <span class="workspace-tab-icon" [innerHTML]="icons.checkpoints"></span>
            <span class="workspace-tab-label">Checkpoints</span>
          </a>
          <a *ngIf="auth.requireRole('admin')" class="workspace-tab" routerLink="/settings" routerLinkActive="active">
            <span class="workspace-tab-icon" [innerHTML]="icons.settings"></span>
            <span class="workspace-tab-label">Settings</span>
          </a>
        </div>
      </header>

      <div class="shell">
        <nav class="sidebar">
          <div class="sidebar-context">
            <div class="sidebar-context-label">Client</div>
            <div class="sidebar-context-value">Internal</div>
            <div class="sidebar-context-label" style="margin-top:0.65rem;">Project Group</div>
            <div class="sidebar-context-value">All Projects</div>
            <div class="sidebar-context-sub">Surface-only QA/QC workflow</div>
          </div>

          <div class="sidebar-section">
            <div class="sidebar-section-label">Analysis</div>
            <a class="nav-item" routerLink="/dashboard" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">
              <span class="flex" style="gap:0.55rem;align-items:center;">
                <span class="nav-icon" [innerHTML]="icons.dashboard"></span>
                <span>Dashboard</span>
              </span>
            </a>
            <a *ngIf="auth.can('runs.create')" class="nav-item" routerLink="/new-run" routerLinkActive="active">
              <span class="flex" style="gap:0.55rem;align-items:center;">
                <span class="nav-icon" [innerHTML]="icons.newRun"></span>
                <span>New QA Run</span>
              </span>
            </a>
            <a class="nav-item" routerLink="/runs" routerLinkActive="active">
              <span class="flex" style="gap:0.55rem;align-items:center;">
                <span class="nav-icon" [innerHTML]="icons.runs"></span>
                <span>All Runs</span>
              </span>
              <span class="nav-badge">{{ runCount }}</span>
            </a>
          </div>

          <div class="sidebar-section">
            <div class="sidebar-section-label">Data</div>
            <a class="nav-item" routerLink="/projects" routerLinkActive="active">
              <span class="flex" style="gap:0.55rem;align-items:center;">
                <span class="nav-icon" [innerHTML]="icons.projects"></span>
                <span>Projects</span>
              </span>
            </a>
            <a class="nav-item" routerLink="/surfaces" routerLinkActive="active">
              <span class="flex" style="gap:0.55rem;align-items:center;">
                <span class="nav-icon" [innerHTML]="icons.surfaces"></span>
                <span>Surfaces</span>
              </span>
            </a>
            <a class="nav-item" routerLink="/checkpoints" routerLinkActive="active">
              <span class="flex" style="gap:0.55rem;align-items:center;">
                <span class="nav-icon" [innerHTML]="icons.checkpoints"></span>
                <span>Checkpoints</span>
              </span>
            </a>
          </div>

          <div class="sidebar-section" *ngIf="auth.requireRole('admin', 'manager')">
            <div class="sidebar-section-label">Administration</div>
            <a class="nav-item" routerLink="/audit" routerLinkActive="active">
              <span class="flex" style="gap:0.55rem;align-items:center;">
                <span class="nav-icon" [innerHTML]="icons.audit"></span>
                <span>Audit Log</span>
              </span>
            </a>
            <a class="nav-item" routerLink="/users" routerLinkActive="active">
              <span class="flex" style="gap:0.55rem;align-items:center;">
                <span class="nav-icon" [innerHTML]="icons.users"></span>
                <span>Users</span>
              </span>
            </a>
            <a class="nav-item" *ngIf="auth.requireRole('admin')" routerLink="/settings" routerLinkActive="active">
              <span class="flex" style="gap:0.55rem;align-items:center;">
                <span class="nav-icon" [innerHTML]="icons.settings"></span>
                <span>Settings</span>
              </span>
            </a>
          </div>

          <div class="sidebar-footer">
            <div class="sidebar-version">v1.0.10 · Local Build · {{ currentYear }}</div>
          </div>
        </nav>

        <main class="content">
          <router-outlet></router-outlet>
        </main>
      </div>
    </div>
  `,
})
export class ShellComponent {
  readonly appName = environment.appName;
  readonly icons: Record<string, SafeHtml>;
  readonly currentYear = new Date().getFullYear();
  userDropdownOpen = false;

  constructor(
    public readonly auth: AuthService,
    private readonly db: LocalDbService,
    private readonly router: Router,
    private readonly sanitizer: DomSanitizer,
  ) {
    this.icons = {
      dashboard: this.trusted(`
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4.5" y="5.5" width="15" height="13" rx="2.5" stroke="currentColor" stroke-width="1.8"></rect>
        <path d="M4.5 9.5h15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path>
        <path d="M8 16.5v-3M12 16.5v-6M16 16.5v-2.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path>
      </svg>`),
      newRun: this.trusted(`
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="1.8"></circle>
        <path d="M12 4.5v2.1M19.5 12h-2.1M12 19.5v-2.1M4.5 12h2.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"></path>
        <path d="M10.6 8.8 15 12l-4.4 3.2V8.8Z" fill="currentColor"></path>
      </svg>`),
      runs: this.trusted(`
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6 6.5h12M6 12h12M6 17.5h12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path>
        <circle cx="7" cy="6.5" r="1.1" fill="currentColor"></circle>
        <circle cx="7" cy="12" r="1.1" fill="currentColor"></circle>
        <circle cx="7" cy="17.5" r="1.1" fill="currentColor"></circle>
      </svg>`),
      projects: this.trusted(`
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4.5 8.2a2 2 0 0 1 2-2h3l1.5 1.7h6.5a2 2 0 0 1 2 2v6.6a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"></path>
        <path d="M4.5 10.7h15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path>
      </svg>`),
      surfaces: this.trusted(`
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4.5 8.2c2.2-2 4.7-2 7.5 0s5.3 2 7.5 0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path>
        <path d="M4.5 12c2.2-2 4.7-2 7.5 0s5.3 2 7.5 0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path>
        <path d="M4.5 15.8c2.2-2 4.7-2 7.5 0s5.3 2 7.5 0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path>
      </svg>`),
      checkpoints: this.trusted(`
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="7.2" stroke="currentColor" stroke-width="1.8"></circle>
        <circle cx="12" cy="12" r="2.1" fill="currentColor"></circle>
        <path d="M12 4.5v2.1M19.5 12h-2.1M12 19.5v-2.1M4.5 12h2.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"></path>
      </svg>`),
      audit: this.trusted(`
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M7 4.8h7.4L17.5 8v11.2H7z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"></path>
        <path d="M14.4 4.8V8h3.1" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"></path>
        <path d="M9.2 11h5M9.2 14h4.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path>
        <circle cx="16" cy="16.2" r="2.4" stroke="currentColor" stroke-width="1.8"></circle>
        <path d="M17.7 17.9 19.2 19.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path>
      </svg>`),
      users: this.trusted(`
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="9" cy="9" r="2.4" fill="currentColor"></circle>
        <path d="M4.8 18c.8-2.7 3-4.3 4.2-4.3s3.4 1.6 4.2 4.3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path>
        <circle cx="16.7" cy="10.2" r="1.8" fill="currentColor" opacity="0.92"></circle>
        <path d="M14.9 18c.5-1.9 2-3 3.1-3s2.6 1.1 3.1 3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"></path>
      </svg>`),
      settings: this.trusted(`
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="2.8" fill="currentColor"></circle>
        <path d="M12 4.2v2.1M12 17.7v2.1M4.2 12h2.1M17.7 12h2.1M6.5 6.5l1.5 1.5M16 16l1.5 1.5M17.5 6.5 16 8M8.1 15.9 6.6 17.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"></path>
        <path d="M12 6.2a5.8 5.8 0 1 1 0 11.6a5.8 5.8 0 0 1 0-11.6Z" stroke="currentColor" stroke-width="1.8"></path>
      </svg>`),
    };
  }

  get session$() {
    return this.auth.session$;
  }

  get runCount(): number {
    return this.db.runs.all().length;
  }

  toggleUserDropdown(event: MouseEvent): void {
    event.stopPropagation();
    this.userDropdownOpen = !this.userDropdownOpen;
  }

  go(path: string): void {
    this.userDropdownOpen = false;
    void this.router.navigateByUrl(path);
  }

  logout(): void {
    this.userDropdownOpen = false;
    this.auth.logout();
    this.router.navigateByUrl('/login');
  }

  @HostListener('document:click')
  closeDropdown(): void {
    this.userDropdownOpen = false;
  }

  private trusted(svg: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(svg);
  }
}
