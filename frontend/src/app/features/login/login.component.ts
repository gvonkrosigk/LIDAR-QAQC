import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="login-bg">
      <div class="login-card">
        <div class="login-header">
          <div class="login-logo-wrap">
            <div class="login-logo">
              <img class="login-logo-img" src="assets/img/EnSiteLogoSquare.png" alt="" aria-hidden="true">
            </div>
          </div>
          <div class="login-title">LiDAR QA/QC System</div>
          <div class="login-subtitle">INTERNAL ACCESS ONLY · USGS 3DEP VERTICAL ACCURACY</div>
        </div>

        <div class="login-body">
          <div *ngIf="error" class="alert alert-error" style="margin-bottom:16px;">
            <span class="alert-icon">✗</span>
            <span>{{ error }}</span>
          </div>

          <form class="login-grid" (ngSubmit)="submit()">
            <label class="field">
              <span class="field-label">Agency Email Address</span>
              <input class="input" name="email" [(ngModel)]="email" type="email" autocomplete="username" placeholder="you@agency.gov" required>
            </label>
            <label class="field">
              <span class="field-label">Password</span>
              <input class="input" name="password" [(ngModel)]="password" type="password" autocomplete="current-password" placeholder="Password" required>
              <div class="field-hint">Use your agency account credentials.</div>
            </label>
            <div class="flex" style="justify-content:space-between;align-items:center;">
              <label class="flex" style="gap:0.5rem;cursor:pointer;font-size:12px;color:var(--tx2);">
                <input type="checkbox" name="remember" [(ngModel)]="remember">
                Remember this device
              </label>
              <span class="mono" style="font-size:10.5px;color:var(--tx3);">TLS Encrypted</span>
            </div>
            <button class="btn btn-primary btn-lg full-w" type="submit" [disabled]="isSubmitting || !email.trim() || !password">
              {{ isSubmitting ? 'Signing In...' : 'Sign In →' }}
            </button>
          </form>

          <div class="login-footer">First deployment? Ask your administrator to complete the bootstrap account setup.</div>
        </div>
      </div>
    </div>
  `,
})
export class LoginComponent {
  email = '';
  password = '';
  remember = true;
  error = '';
  isSubmitting = false;

  constructor(
    private readonly auth: AuthService,
    private readonly router: Router,
    private readonly route: ActivatedRoute,
  ) {}

  async submit(): Promise<void> {
    if (this.isSubmitting) return;
    this.isSubmitting = true;
    this.error = '';
    const result = await this.auth.login(this.email.trim(), this.password, this.remember);
    this.isSubmitting = false;
    if (!result.ok) {
      this.error = result.error || 'Unable to sign in.';
      return;
    }

    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') || '/dashboard';
    this.router.navigateByUrl(returnUrl);
  }

}
