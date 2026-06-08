import { CommonModule } from '@angular/common';
import { Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { LocalDbService } from '../../core/local-db.service';
import { Project, ReportRecord, ResidualRow, Run } from '../../core/models';
import { ReportService } from '../../core/report.service';
import {
  formatLegacyDatetime,
  outlierBadgeLabel as legacyOutlierBadgeLabel,
  qlBadgeClass as legacyQlBadgeClass,
  runVerdict as legacyRunVerdict,
  statusBadgeClass as legacyStatusBadgeClass,
  statusBadgeLabel as legacyStatusBadgeLabel,
} from '../../core/legacy-ui';

type ResidualSortKey = 'index' | 'point' | 'zcp' | 'zsurf' | 'dz' | 'code' | 'flag';

interface IndexedResidual extends ResidualRow {
  index: number;
}

interface RunStats {
  n: number;
  voidCount: number;
  residuals: number[];
  bias: number;
  bias_cm: number;
  rmse: number;
  rmse_cm: number;
  wrmse: number | null;
  wrmse_cm: number | null;
  hasWeighted: boolean;
  sigma: number;
  sigma_cm: number;
  p95lin: number;
  p95lin_cm: number;
  p95emp: number;
  p95emp_cm: number;
  resMin: number;
  resMax: number;
  resRange: number;
  resMedian: number;
  resMin_cm: number;
  resMax_cm: number;
  resMedian_cm: number;
  outlierFlags: Array<ResidualRow['outlier_flag']>;
  outlierCount: number;
  warnCount: number;
  sigma2: number;
  sigma3: number;
  ql: {
    tier: 'QL0' | 'QL1/2' | 'QL3' | 'FAIL';
    class: 'v-ql0' | 'v-ql12' | 'v-ql3' | 'v-fail';
    label: string;
  };
  bins: Array<{ from: number; to: number; count: number }>;
}

interface ChartArea {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

@Component({
  selector: 'app-run-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <div class="page" *ngIf="run; else missing">
      <div class="page-header">
        <div>
          <div class="page-title">{{ run?.name }}</div>
          <div class="page-sub">
            Run ID: {{ run?.id }} · Project: {{ project?.name || '—' }} · {{ formatDatetime(run?.completed_at || run?.created_at) }}
          </div>
        </div>
        <div class="page-actions tag-row">
          <span class="badge" [ngClass]="qlBadge(run?.ql_tier)">{{ run?.ql_tier || '—' }}</span>
          <span class="badge" [ngClass]="statusBadge(run?.status)">{{ statusBadgeLabel(run?.status) }}</span>
          <a class="btn btn-ghost btn-sm" routerLink="/runs">← All Runs</a>
          <button *ngIf="auth.can('runs.manage')" class="btn btn-danger btn-sm" type="button" (click)="deleteRun()">Delete Run</button>
        </div>
      </div>

      <div *ngIf="run?.status !== 'complete'" class="alert alert-warn">
        <span class="alert-icon">⚠</span>
        <span>This run has status <strong>{{ run?.status }}</strong>. Full results are only available for completed runs.</span>
      </div>

      <div *ngIf="run?.status === 'failed'" class="alert alert-error">
        <span class="alert-icon">✗</span>
        <span>{{ run?.error_message || 'Run failed - no error message recorded.' }}</span>
      </div>

      <div class="panel mb15">
        <div class="panel-header">
          <span class="panel-tag">META</span>
          <span class="panel-title">Run Metadata</span>
        </div>
        <div class="panel-body">
          <div class="g3">
            <div>
              <div class="field-label" style="margin-bottom:0.2rem;">Project</div>
              <div class="mono tx2">{{ project?.name || '—' }}</div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:0.2rem;">Run Name</div>
              <div class="mono tx2">{{ run?.name }}</div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:0.2rem;">Created By</div>
              <div class="mono tx2">{{ createdByName(run?.created_by) }}</div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:0.2rem;">CRS / Datum</div>
              <div class="mono tx2">{{ run?.crs || '—' }}</div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:0.2rem;">Surface</div>
              <div class="mono tx2">{{ run?.surface_name || '—' }}</div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:0.2rem;">Sampling Mode</div>
              <div class="mono tx2">{{ run?.sampling_mode || 'backend sampling' }}</div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:0.2rem;">Interp Method</div>
              <div class="mono tx2">{{ run?.interp_method || 'bilinear' }}</div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:0.2rem;">No-Data Mode</div>
              <div class="mono tx2">{{ run?.nodata_handling || 'exclude' }}</div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:0.2rem;">Submitted</div>
              <div class="mono tx2">{{ formatDatetime(run?.created_at) }}</div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:0.2rem;">Completed</div>
              <div class="mono tx2">{{ formatDatetime(run?.completed_at) }}</div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:0.2rem;">Checkpoints</div>
              <div class="mono tx2">{{ run?.checkpoint_set_name || '—' }}</div>
            </div>
            <div>
              <div class="field-label" style="margin-bottom:0.2rem;">Notes</div>
              <div class="mono tx2">{{ run?.notes || '—' }}</div>
            </div>
          </div>
        </div>
      </div>

      <ng-container *ngIf="run?.status === 'complete' && stats as runStats">
        <div class="verdict" [ngClass]="runStats.ql.class">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:1rem;flex-wrap:wrap;">
            <div>
              <div class="verdict-tier">{{ runStats.ql.tier }}</div>
              <div class="verdict-rmsez">{{ runStats.rmse_cm.toFixed(2) }} <small>cm RMSEz</small></div>
              <div class="verdict-desc">
                <strong>Vertical Accuracy Tier Achieved</strong> — {{ runStats.ql.label }}<br>
                {{ runStats.n }} checkpoints · {{ runStats.voidCount }} void · {{ runStats.outlierCount }} outlier{{ runStats.outlierCount !== 1 ? 's' : '' }}
              </div>
            </div>
            <div class="tag-row" style="flex-direction:column;align-items:flex-end;">
              <span class="badge" [ngClass]="verdictBadgeClass">{{ verdictLabel }}</span>
              <span *ngIf="signedReport" class="badge badge-green">✍ Certified · PLS {{ signedReport.pls_number }}</span>
            </div>
          </div>
          <div class="verdict-caveat">⚠ SURFACE-ONLY WORKFLOW — Vertical accuracy tier only. Full USGS 3DEP QL requires point cloud analysis.</div>
        </div>

        <div class="metric-strip mb15">
          <div class="metric-cell">
            <div class="metric-lbl">RMSEz</div>
            <div class="metric-val">{{ runStats.rmse_cm.toFixed(2) }}<span class="metric-unit">cm</span></div>
          </div>
          <div class="metric-cell">
            <div class="metric-lbl">Weighted RMSEz</div>
            <div class="metric-val">{{ runStats.hasWeighted && runStats.wrmse_cm != null ? runStats.wrmse_cm.toFixed(2) : 'N/A' }}<span class="metric-unit">{{ runStats.hasWeighted && runStats.wrmse_cm != null ? 'cm' : '' }}</span></div>
          </div>
          <div class="metric-cell">
            <div class="metric-lbl">Mean Bias</div>
            <div class="metric-val">{{ runStats.bias_cm.toFixed(2) }}<span class="metric-unit">cm</span></div>
          </div>
          <div class="metric-cell">
            <div class="metric-lbl">Std Deviation</div>
            <div class="metric-val">{{ runStats.sigma_cm.toFixed(2) }}<span class="metric-unit">cm</span></div>
          </div>
          <div class="metric-cell">
            <div class="metric-lbl">95th Pct</div>
            <div class="metric-val">{{ runStats.p95lin_cm.toFixed(2) }}<span class="metric-unit">cm</span></div>
          </div>
          <div class="metric-cell">
            <div class="metric-lbl">Outliers (3σ)</div>
            <div class="metric-val">{{ runStats.outlierCount }}<span class="metric-unit"></span></div>
          </div>
        </div>

        <div class="two-col mb15">
          <div class="panel">
            <div class="panel-header">
              <span class="panel-tag">HIST</span>
              <span class="panel-title">Residual Distribution</span>
            </div>
            <div class="panel-body">
              <div class="chart-wrap"><canvas #histCanvas></canvas></div>
              <div class="chart-legend">
                <span><i class="legend-dot legend-ok"></i>Within 2σ</span>
                <span><i class="legend-dot legend-warn"></i>2σ–3σ watch</span>
                <span><i class="legend-dot legend-out"></i>Beyond 3σ</span>
                <span><i class="legend-line legend-bias"></i>Bias</span>
              </div>
            </div>
          </div>
          <div class="panel">
            <div class="panel-header">
              <span class="panel-tag">SCATTER</span>
              <span class="panel-title">Residuals by Index</span>
            </div>
            <div class="panel-body">
              <div class="chart-wrap"><canvas #scatterCanvas></canvas></div>
              <div class="chart-legend">
                <span><i class="legend-dot legend-ok"></i>OK</span>
                <span><i class="legend-dot legend-warn"></i>2σ warning</span>
                <span><i class="legend-dot legend-out"></i>3σ outlier</span>
                <span><i class="legend-line legend-zero"></i>Zero residual</span>
              </div>
            </div>
          </div>
        </div>

        <div class="panel mb15">
          <div class="panel-header">
            <span class="panel-tag">QL</span>
            <span class="panel-title">Threshold Comparison</span>
          </div>
          <div class="panel-body">
            <div class="prog-wrap">
              <div class="prog-header">
                <span class="prog-label">QL0 — ≤ 5 cm ({{ runStats.rmse_cm.toFixed(2) }} cm)</span>
                <span class="badge" [ngClass]="progressClass(runStats.rmse_cm, 5)">{{ progressLabel(runStats.rmse_cm, 5) }}</span>
              </div>
              <div class="prog-track"><div class="prog-fill" [ngClass]="progressClass(runStats.rmse_cm, 5)" [style.width.%]="progressPct(runStats.rmse_cm, 5)"></div></div>
            </div>
            <div class="prog-wrap">
              <div class="prog-header">
                <span class="prog-label">QL1/2 — ≤ 10 cm ({{ runStats.rmse_cm.toFixed(2) }} cm)</span>
                <span class="badge" [ngClass]="progressClass(runStats.rmse_cm, 10)">{{ progressLabel(runStats.rmse_cm, 10) }}</span>
              </div>
              <div class="prog-track"><div class="prog-fill" [ngClass]="progressClass(runStats.rmse_cm, 10)" [style.width.%]="progressPct(runStats.rmse_cm, 10)"></div></div>
            </div>
            <div class="prog-wrap mb0">
              <div class="prog-header">
                <span class="prog-label">QL3 — ≤ 20 cm ({{ runStats.rmse_cm.toFixed(2) }} cm)</span>
                <span class="badge" [ngClass]="progressClass(runStats.rmse_cm, 20)">{{ progressLabel(runStats.rmse_cm, 20) }}</span>
              </div>
              <div class="prog-track"><div class="prog-fill" [ngClass]="progressClass(runStats.rmse_cm, 20)" [style.width.%]="progressPct(runStats.rmse_cm, 20)"></div></div>
            </div>
          </div>
        </div>

        <div class="panel mb15">
          <div class="panel-header">
            <span class="panel-tag">RES</span>
            <span class="panel-title">Checkpoint Residuals ({{ residuals.length }} total)</span>
            <button class="btn btn-ghost btn-sm" type="button" (click)="downloadCsv()" style="margin-left:auto;">⬇ CSV</button>
          </div>
          <div class="panel-body" style="padding:0.75rem 1rem 0.25rem;">
            <div class="flex" style="flex-wrap:wrap;gap:0.75rem;align-items:end;margin-bottom:0.75rem;">
              <div class="field" style="margin:0;min-width:160px;">
                <label class="field-label">Filter Flag</label>
                <select class="select" [(ngModel)]="flagFilter" (ngModelChange)="applyFilters()">
                  <option value="all">All Flags</option>
                  <option value="ok">OK</option>
                  <option value="warn_2s">Warn 2σ</option>
                  <option value="outlier_3s">Outlier 3σ</option>
                  <option value="void">Void</option>
                </select>
              </div>
              <div class="tx3 mono" style="font-size:10.5px;align-self:center;">Click any column header to sort.</div>
              <div class="tx3 mono" style="margin-left:auto;font-size:10.5px;">{{ visibleResiduals.length }}/{{ residuals.length }} visible</div>
            </div>
            <div class="tbl-scroll">
              <table class="data-table" id="residuals-table">
                <thead>
                  <tr>
                    <th (click)="setSort('index')" style="cursor:pointer;">#</th>
                    <th (click)="setSort('point')" style="cursor:pointer;">Point</th>
                    <th (click)="setSort('zcp')" style="cursor:pointer;">Z_CP (m)</th>
                    <th (click)="setSort('zsurf')" style="cursor:pointer;">Z_Surf (m)</th>
                    <th (click)="setSort('dz')" style="cursor:pointer;">dZ (cm)</th>
                    <th (click)="setSort('flag')" style="cursor:pointer;">Flag</th>
                  </tr>
                </thead>
                <tbody>
                  <tr *ngFor="let row of visibleResiduals" [ngClass]="rowClass(row)">
                    <td class="tx3">{{ row.index }}</td>
                    <td class="td-bold">{{ row.point_raw || row.point_label || row.point || '—' }}</td>
                    <td>{{ row.z_checkpoint?.toFixed(4) || '—' }}</td>
                    <td>{{ row.surface_elev != null ? row.surface_elev.toFixed(4) : 'VOID' }}</td>
                    <td style="font-weight:500;">{{ row.residual_m != null ? (row.residual_m * 100).toFixed(2) : '—' }}</td>
                    <td><span class="badge" [ngClass]="flagClass(row.outlier_flag)">{{ outlierBadgeLabel(row.outlier_flag) }}</span></td>
                  </tr>
                  <tr *ngIf="visibleResiduals.length === 0">
                    <td colspan="6" class="muted">No residuals match the current filter.</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="panel mb15">
          <div class="panel-header">
            <span class="panel-tag">CERT</span>
            <span class="panel-title">Certification & Export</span>
          </div>
          <div class="panel-body">
            <div *ngIf="message" class="alert" [ngClass]="messageType" style="margin-bottom:0.75rem;">
              <span class="alert-icon">{{ messageType === 'alert-error' ? '✗' : messageType === 'alert-warn' ? '⚠' : messageType === 'alert-ok' ? '✓' : 'ℹ' }}</span>
              <span>{{ message }}</span>
            </div>

            <div *ngIf="signedReport; else signBlock" class="alert alert-ok mb1">
              <span class="alert-icon">✓</span>
              <span>This report was certified on {{ formatDatetime(signedReport.signed_at) }} — PLS #{{ signedReport.pls_number }}</span>
            </div>

            <ng-template #signBlock>
                <div *ngIf="auth.can('reports.sign')" class="flex mb1" style="gap:0.75rem;">
                <input #plsInput class="input" placeholder="PLS License #" [value]="currentUserPlsNumber" style="max-width:180px;">
                <button class="btn btn-amber" type="button" (click)="signReport(plsInput.value)">✍ Sign & Certify</button>
              </div>
              <div *ngIf="!auth.can('reports.sign')" class="alert alert-info mb1">
                <span class="alert-icon">ℹ</span>
                <span>Manager or Admin role required to certify.</span>
              </div>
            </ng-template>

            <div class="flex" style="flex-wrap:wrap;gap:0.75rem;">
              <button class="btn btn-primary" type="button" (click)="downloadPdf()">⬇ PDF Report</button>
              <button class="btn btn-secondary" type="button" (click)="downloadVisual()">⬇ Visual Report (HTML)</button>
              <button class="btn btn-ghost" type="button" (click)="downloadTxt()">⬇ TXT Report</button>
              <button class="btn btn-ghost" type="button" (click)="downloadJson()">⬇ JSON</button>
            </div>
          </div>
        </div>

        <div class="flex-end" style="margin-top:1rem;gap:0.75rem;">
          <a class="btn btn-ghost" routerLink="/runs">← All Runs</a>
        </div>
      </ng-container>
    </div>

    <ng-template #missing>
      <div class="page">
        <div class="alert alert-error">
          <span class="alert-icon">✗</span>
          <span>Run not found. It may have been deleted.</span>
        </div>
        <a class="btn btn-ghost" routerLink="/runs">← Back to Runs</a>
      </div>
    </ng-template>
  `,
})
export class RunDetailComponent implements OnInit, OnDestroy {
  @ViewChild('histCanvas') histCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('scatterCanvas') scatterCanvas?: ElementRef<HTMLCanvasElement>;

  run: Run | null = null;
  project: Project | null = null;
  residuals: IndexedResidual[] = [];
  visibleResiduals: IndexedResidual[] = [];
  reports: ReportRecord[] = [];
  signedReport: ReportRecord | null = null;
  stats: RunStats | null = null;
  flagFilter: 'all' | 'ok' | 'warn_2s' | 'outlier_3s' | 'void' = 'all';
  sortKey: ResidualSortKey = 'index';
  sortDir = 1;
  message = '';
  messageType: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn' = 'alert-info';

  private chartTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly db: LocalDbService,
    public readonly auth: AuthService,
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly reportsService: ReportService,
  ) {}

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id') || '';
    this.run = this.db.runs.byId(id);
    if (!this.run) {
      this.residuals = [];
      this.visibleResiduals = [];
      return;
    }

    this.project = this.db.projects.byId(this.run.project_id);
    this.residuals = this.db.residuals.byRun(this.run.id).map((row, index) => ({ ...row, index: index + 1 }));
    this.reports = this.db.reports.byRun(this.run.id);
    this.signedReport = this.reports.find((record) => record.is_certified) || null;
    this.stats = this.buildStats();
    this.applyFilters();
  }

  ngOnDestroy(): void {
    if (this.chartTimer) {
      clearTimeout(this.chartTimer);
      this.chartTimer = null;
    }
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.scheduleChartDraw();
  }

  get currentUserPlsNumber(): string {
    return this.auth.currentUser()?.pls_number || '';
  }

  get verdictLabel(): string {
    return this.runVerdict(this.run) === 'PASS' ? '✓ PASS' : '✗ FAIL';
  }

  get verdictBadgeClass(): string {
    return this.runVerdict(this.run) === 'PASS' ? 'badge-green' : 'badge-red';
  }

  formatDatetime(value?: string | null): string {
    return formatLegacyDatetime(value);
  }

  qlBadge(value?: string | null): string {
    return legacyQlBadgeClass(value);
  }

  statusBadge(value?: string | null): string {
    return legacyStatusBadgeClass(value);
  }

  statusBadgeLabel(value?: string | null): string {
    return legacyStatusBadgeLabel(value);
  }

  outlierBadgeLabel(value?: string | null): string {
    return legacyOutlierBadgeLabel(value);
  }

  runVerdict(run: Run | null): 'PASS' | 'FAIL' | '' {
    if (!run) return '';
    return legacyRunVerdict(run);
  }

  createdByName(userId?: string | null): string {
    if (!userId) return '—';
    return this.db.users.byId(userId)?.full_name || userId || '—';
  }

  setSort(key: ResidualSortKey): void {
    if (this.sortKey === key) {
      this.sortDir *= -1;
    } else {
      this.sortKey = key;
      this.sortDir = 1;
    }
    this.applyFilters();
  }

  applyFilters(): void {
    const rows = [...this.residuals].filter((row) => this.flagFilter === 'all' || row.outlier_flag === this.flagFilter);
    rows.sort((a, b) => this.compareRows(a, b) * this.sortDir);
    this.visibleResiduals = rows;
    this.scheduleChartDraw();
  }

  compareRows(a: IndexedResidual, b: IndexedResidual): number {
    switch (this.sortKey) {
      case 'point':
        return this.compareString(this.pointLabel(a), this.pointLabel(b));
      case 'zcp':
        return this.compareNumeric(a.z_checkpoint, b.z_checkpoint);
      case 'zsurf':
        return this.compareNumeric(a.surface_elev, b.surface_elev);
      case 'dz':
        return this.compareNumeric(a.residual_m, b.residual_m);
      case 'code':
        return this.compareString(a.code || '', b.code || '');
      case 'flag':
        return this.compareNumeric(this.flagRank(a.outlier_flag), this.flagRank(b.outlier_flag));
      case 'index':
      default:
        return this.compareNumeric(a.index, b.index);
    }
  }

  compareString(a: string, b: string): number {
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  }

  compareNumeric(a: number | null | undefined, b: number | null | undefined): number {
    const left = a ?? Number.POSITIVE_INFINITY;
    const right = b ?? Number.POSITIVE_INFINITY;
    if (left === right) return 0;
    return left < right ? -1 : 1;
  }

  flagRank(flag?: string | null): number {
    switch ((flag || 'void').toLowerCase()) {
      case 'ok':
        return 0;
      case 'warn_2s':
        return 1;
      case 'outlier_3s':
        return 2;
      case 'void':
      default:
        return 3;
    }
  }

  flagClass(flag?: string | null): string {
    switch ((flag || 'void').toLowerCase()) {
      case 'ok':
        return 'badge-green';
      case 'warn_2s':
        return 'badge-amber';
      case 'outlier_3s':
        return 'badge-red';
      case 'void':
      default:
        return 'badge-gray';
    }
  }

  rowClass(row: IndexedResidual): string {
    switch ((row.outlier_flag || 'void').toLowerCase()) {
      case 'outlier_3s':
        return 'row-outlier';
      case 'warn_2s':
        return 'row-warn';
      case 'void':
        return 'row-void';
      default:
        return '';
    }
  }

  downloadCsv(): void {
    if (!this.run) return;
    this.reportsService.downloadCSV(this.db.checkpoints.bySet(this.run.checkpoint_set_id || ''), this.run, this.db.residuals.byRun(this.run.id));
  }

  downloadPdf(): void {
    if (!this.run || !this.stats) return;
    try {
      this.reportsService.downloadPDFReport(
        this.run,
        this.db.checkpoints.bySet(this.run.checkpoint_set_id || ''),
        this.db.residuals.byRun(this.run.id),
        this.stats,
        this.reportMeta(),
      );
      this.setMessage('PDF downloaded', 'alert-ok');
    } catch (err) {
      this.setMessage(`PDF export failed: ${String((err as Error)?.message || err)}`, 'alert-error');
    }
  }

  downloadVisual(): void {
    if (!this.run || !this.stats) return;
    try {
      this.reportsService.downloadVisualReport(
        this.run,
        this.db.checkpoints.bySet(this.run.checkpoint_set_id || ''),
        this.db.residuals.byRun(this.run.id),
        this.stats,
        this.reportMeta(),
        {
          histogramDataUrl: this.canvasDataUrl(this.histCanvas?.nativeElement),
          scatterDataUrl: this.canvasDataUrl(this.scatterCanvas?.nativeElement),
        },
      );
      this.setMessage('Visual report downloaded', 'alert-ok');
    } catch (err) {
      this.setMessage(`Visual report export failed: ${String((err as Error)?.message || err)}`, 'alert-error');
    }
  }

  downloadTxt(): void {
    if (!this.run || !this.stats) return;
    try {
      this.reportsService.downloadTextReport(
        this.run,
        this.db.checkpoints.bySet(this.run.checkpoint_set_id || ''),
        this.db.residuals.byRun(this.run.id),
        this.stats,
        this.reportMeta(),
      );
      this.setMessage('Report downloaded', 'alert-ok');
    } catch (err) {
      this.setMessage(`TXT report export failed: ${String((err as Error)?.message || err)}`, 'alert-error');
    }
  }

  downloadJson(): void {
    if (!this.run || !this.stats) return;
    this.reportsService.downloadJSON(this.run, this.db.checkpoints.bySet(this.run.checkpoint_set_id || ''), this.db.residuals.byRun(this.run.id), this.stats);
    this.setMessage('JSON downloaded', 'alert-ok');
  }

  signReport(plsNumber: string): void {
    if (!this.run) return;
    const pls = plsNumber.trim();
    if (!pls) {
      this.setMessage('Enter PLS license number first', 'alert-warn');
      return;
    }

    const currentUser = this.auth.currentUser();
    const report = this.db.reports.create({
      run_id: this.run.id,
      report_type: 'certified',
      storage_path: `report_${this.run.id}.txt`,
      generated_by: currentUser?.userId,
      signed_by: currentUser?.userId,
      signed_at: this.db.now(),
      pls_number: pls,
      is_certified: true,
    });
    this.reports.push(report);
    this.signedReport = report;
    this.db.audit.log({
      user_id: currentUser?.userId,
      user_email: currentUser?.email,
      action: 'report.sign',
      resource_type: 'run',
      resource_id: this.run.id,
      payload: { pls_number: pls, ql_tier: this.run.ql_tier },
    });
    this.setMessage(`Report certified — PLS ${pls}`, 'alert-ok');
  }

  deleteRun(): void {
    if (!this.run) return;
    const residuals = this.db.residuals.byRun(this.run.id);
    if (!window.confirm(`Delete run ${this.run.name}? This will also delete all ${residuals.length} residual records and cannot be undone.`)) return;

    const currentUser = this.auth.currentUser();
    this.db.runs.delete(this.run.id);
    this.db.audit.log({
      user_id: currentUser?.userId,
      user_email: currentUser?.email,
      action: 'run.delete',
      resource_type: 'run',
      resource_id: this.run.id,
      payload: { name: this.run.name },
    });
    void this.router.navigateByUrl('/runs');
  }

  progressPct(rmseCm?: number | null, limit = 1): number {
    const value = rmseCm ?? Number.POSITIVE_INFINITY;
    return Math.min(100, (value / limit) * 100);
  }

  progressClass(rmseCm?: number | null, limit = 1): string {
    const pass = (rmseCm ?? Number.POSITIVE_INFINITY) <= limit;
    return pass ? 'badge-green' : 'badge-red';
  }

  progressLabel(rmseCm?: number | null, limit = 1): string {
    const pass = (rmseCm ?? Number.POSITIVE_INFINITY) <= limit;
    return pass ? '✓ PASS' : '✗ FAIL';
  }

  progressFillClass(rmseCm?: number | null, limit = 1): string {
    return this.progressClass(rmseCm, limit);
  }

  private pointLabel(row: IndexedResidual): string {
    return row.point_raw || row.point_label || row.point || '';
  }

  private reportMeta(): { project: Project | null; user: ReturnType<AuthService['currentUser']> } {
    return {
      project: this.project,
      user: this.auth.currentUser(),
    };
  }

  private canvasDataUrl(canvas?: HTMLCanvasElement): string {
    try {
      return canvas?.toDataURL ? canvas.toDataURL('image/png') : '';
    } catch {
      return '';
    }
  }

  private buildStats(): RunStats {
    const valid = this.residuals.filter((row) => row.surface_elev != null && row.residual_m != null);
    const dz = valid.map((row) => row.residual_m as number);
    const n = valid.length;
    const voidCount = this.residuals.length - valid.length;
    const bias = dz.length ? dz.reduce((sum, value) => sum + value, 0) / dz.length : (this.run?.bias_m ?? 0);
    const rmse = dz.length ? Math.sqrt(dz.reduce((sum, value) => sum + (value ** 2), 0) / dz.length) : (this.run?.rmsez_m ?? 0);
    const rmseCm = dz.length ? rmse * 100 : (this.run?.rmsez_cm ?? rmse * 100);
    const computedWrmse = this.weightedRmse(valid);
    const wrmse = dz.length ? computedWrmse : (this.run?.rmsez_weighted_m ?? computedWrmse);
    const hasWeighted = wrmse != null;
    const sigma = dz.length > 1 ? Math.sqrt(dz.reduce((sum, value) => sum + ((value - bias) ** 2), 0) / (dz.length - 1)) : (this.run?.stddev_m ?? 0);
    const p95lin = dz.length ? 1.96 * rmse : (this.run?.p95lin_m ?? 1.96 * rmse);
    const p95emp = dz.length ? this.percentile([...dz].map((value) => Math.abs(value)).sort((a, b) => a - b), 95) : (this.run?.p95emp_m ?? this.run?.p95_m ?? p95lin);
    const resMin = dz.length ? Math.min(...dz) : 0;
    const resMax = dz.length ? Math.max(...dz) : 0;
    const resMedian = 0;
    const outlierFlags = this.residuals.map((row) => row.outlier_flag || 'void');
    const outlierCount = outlierFlags.filter((flag) => flag === 'outlier_3s').length;
    const warnCount = outlierFlags.filter((flag) => flag === 'warn_2s').length;
    const sigma2 = sigma * 2;
    const sigma3 = sigma * 3;
    const binCount = dz.length ? Math.min(15, Math.max(7, Math.ceil(Math.sqrt(dz.length)))) : 7;
    const resRange = resMax - resMin;
    const binWidth = resRange / binCount || 0.01;
    const bins = Array.from({ length: binCount }, (_, i) => ({
      from: resMin + i * binWidth,
      to: resMin + (i + 1) * binWidth,
      count: 0,
    }));
    dz.forEach((value) => {
      const index = Math.min(binCount - 1, Math.floor((value - resMin) / binWidth));
      if (index >= 0) bins[index].count += 1;
    });

    return {
      n,
      voidCount,
      residuals: dz,
      bias,
      bias_cm: bias * 100,
      rmse,
      rmse_cm: rmseCm,
      wrmse,
      wrmse_cm: wrmse != null ? wrmse * 100 : null,
      hasWeighted,
      sigma,
      sigma_cm: sigma * 100,
      p95lin,
      p95lin_cm: p95lin * 100,
      p95emp,
      p95emp_cm: p95emp * 100,
      resMin,
      resMax,
      resRange,
      resMedian,
      resMin_cm: resMin * 100,
      resMax_cm: resMax * 100,
      resMedian_cm: resMedian * 100,
      outlierFlags,
      outlierCount,
      warnCount,
      sigma2,
      sigma3,
      ql: this.classifyQl(rmseCm),
      bins,
    };
  }

  private percentile(sorted: number[], p: number): number {
    if (!sorted.length) return 0;
    if (sorted.length === 1) return sorted[0];
    const idx = (p / 100) * (sorted.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }

  private weightedRmse(rows: IndexedResidual[]): number | null {
    const precisions = rows.map((row) => Number(row.vertical_precision ?? 0) || 0);
    if (!precisions.length || precisions.every((precision) => !precision || precision <= 0)) {
      return null;
    }
    const weights = precisions.map((precision) => (precision > 0 ? 1 / (precision ** 2) : 0));
    const weightedSum = rows.reduce((sum, row, index) => {
      const dz = Number(row.residual_m ?? 0);
      return sum + (weights[index] * (dz ** 2));
    }, 0);
    const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
    if (weightTotal === 0) return null;
    return Math.sqrt(weightedSum / weightTotal);
  }

  private classifyQl(rmseCm: number): RunStats['ql'] {
    if (rmseCm <= 5) return { tier: 'QL0', class: 'v-ql0', label: 'QL0 - Highest Accuracy' };
    if (rmseCm <= 10) return { tier: 'QL1/2', class: 'v-ql12', label: 'QL1/2 - High Accuracy' };
    if (rmseCm <= 20) return { tier: 'QL3', class: 'v-ql3', label: 'QL3 - Standard Accuracy' };
    return { tier: 'FAIL', class: 'v-fail', label: 'Below QL3 Threshold' };
  }

  private scheduleChartDraw(): void {
    if (this.chartTimer) {
      clearTimeout(this.chartTimer);
    }
    this.chartTimer = setTimeout(() => this.drawCharts(), 0);
  }

  private drawCharts(): void {
    if (!this.run || !this.stats) return;
    if (this.drawHistogram()) {
      this.drawScatter();
    }
  }

  private drawHistogram(): boolean {
    const canvas = this.histCanvas?.nativeElement;
    if (!canvas || !this.stats) return false;
    const prepared = this.prepareChartCanvas(canvas);
    if (!prepared) return false;

    const { ctx, width, height } = prepared;
    const bins = this.stats.bins.filter((bin) => Number.isFinite(bin.from) && Number.isFinite(bin.to));
    this.paintChartBackground(ctx, width, height);

    if (!bins.length || this.stats.n === 0) {
      this.drawEmptyChart(ctx, width, height, 'No residuals available for distribution');
      return true;
    }

    const area = this.chartArea(width, height, { top: 24, right: 28, bottom: 52, left: 58 });
    const sigma2Cm = Math.abs(this.stats.sigma2 * 100);
    const sigma3Cm = Math.abs(this.stats.sigma3 * 100);
    const binMinCm = Math.min(...bins.map((bin) => bin.from * 100));
    const binMaxCm = Math.max(...bins.map((bin) => bin.to * 100));
    let xMin = Math.min(binMinCm, this.stats.bias_cm, 0, -sigma3Cm);
    let xMax = Math.max(binMaxCm, this.stats.bias_cm, 0, sigma3Cm);
    const xPadding = Math.max(1, (xMax - xMin) * 0.08);
    xMin -= xPadding;
    xMax += xPadding;
    if (Math.abs(xMax - xMin) < 1e-6) {
      xMin -= 1;
      xMax += 1;
    }

    const maxCount = Math.max(1, ...bins.map((bin) => bin.count));
    const yTicks = this.niceTicks(0, maxCount, 5);
    const yMax = Math.max(maxCount, yTicks[yTicks.length - 1] || maxCount);
    const xTicks = this.niceTicks(xMin, xMax, 6);

    this.drawVerticalThresholdBands(ctx, area, xMin, xMax, sigma2Cm, sigma3Cm);
    this.drawChartScaffold(
      ctx,
      area,
      xTicks,
      yTicks,
      xMin,
      xMax,
      0,
      yMax,
      'Residual dZ (cm)',
      'Checkpoint count',
      (value) => this.formatCmTick(value),
      (value) => this.formatCountTick(value),
    );

    bins.forEach((bin) => {
      const x1 = this.scaleValue(bin.from * 100, xMin, xMax, area.left, area.right);
      const x2 = this.scaleValue(bin.to * 100, xMin, xMax, area.left, area.right);
      const barWidth = Math.max(1, x2 - x1 - 2);
      const barHeight = (bin.count / yMax) * area.height;
      const x = x1 + 1;
      const y = area.bottom - barHeight;
      const midCm = ((bin.from + bin.to) / 2) * 100;

      ctx.fillStyle = this.thresholdFill(Math.abs(midCm), sigma2Cm, sigma3Cm, 0.9);
      this.roundedRect(ctx, x, y, barWidth, Math.max(0, barHeight), 3);
      ctx.fill();
    });

    this.drawVerticalGuide(ctx, area, 0, xMin, xMax, 'rgba(37,49,63,0.52)', [5, 5], '0');
    this.drawVerticalGuide(
      ctx,
      area,
      this.stats.bias_cm,
      xMin,
      xMax,
      '#d0a02d',
      [4, 4],
      `Bias ${this.formatSignedCm(this.stats.bias_cm)}`,
    );
    this.strokePlotBorder(ctx, area);
    return true;
  }

  private drawScatter(): void {
    const canvas = this.scatterCanvas?.nativeElement;
    if (!canvas || !this.stats) return;
    const valid = this.residuals.filter((row) => row.surface_elev != null && row.residual_m != null);
    const prepared = this.prepareChartCanvas(canvas);
    if (!prepared) return;

    const { ctx, width, height } = prepared;
    this.paintChartBackground(ctx, width, height);

    if (!valid.length) {
      this.drawEmptyChart(ctx, width, height, 'No valid checkpoint residuals available');
      return;
    }

    const area = this.chartArea(width, height, { top: 24, right: 72, bottom: 52, left: 58 });
    const residualsCm = valid.map((row) => (row.residual_m || 0) * 100);
    const sigma2Cm = Math.abs(this.stats.sigma2 * 100);
    const sigma3Cm = Math.abs(this.stats.sigma3 * 100);
    const maxAbsResidual = Math.max(...residualsCm.map((value) => Math.abs(value)));
    const yAbs = Math.max(5, maxAbsResidual, Math.abs(this.stats.bias_cm), sigma3Cm);
    let yMin = -yAbs * 1.12;
    let yMax = yAbs * 1.12;
    const yTicks = this.niceTicks(yMin, yMax, 7);
    yMin = Math.min(yMin, yTicks[0] ?? yMin);
    yMax = Math.max(yMax, yTicks[yTicks.length - 1] ?? yMax);

    const xMin = 1;
    const xMax = Math.max(1, valid.length);
    const xTicks = this.indexTicks(valid.length, 7);

    this.drawHorizontalThresholdBands(ctx, area, yMin, yMax, sigma2Cm, sigma3Cm);
    this.drawChartScaffold(
      ctx,
      area,
      xTicks,
      yTicks,
      xMin,
      xMax,
      yMin,
      yMax,
      'Checkpoint index',
      'Residual dZ (cm)',
      (value) => value.toFixed(0),
      (value) => this.formatCmTick(value),
    );

    this.drawHorizontalGuide(ctx, area, 0, yMin, yMax, 'rgba(37,49,63,0.58)', [5, 5], '0 cm');
    this.drawHorizontalGuide(
      ctx,
      area,
      this.stats.bias_cm,
      yMin,
      yMax,
      '#d0a02d',
      [4, 4],
      `Bias ${this.formatSignedCm(this.stats.bias_cm)}`,
    );
    if (sigma2Cm > 0) {
      this.drawHorizontalGuide(ctx, area, sigma2Cm, yMin, yMax, 'rgba(208,160,45,0.78)', [3, 4], '+2σ');
      this.drawHorizontalGuide(ctx, area, -sigma2Cm, yMin, yMax, 'rgba(208,160,45,0.78)', [3, 4], '-2σ');
    }
    if (sigma3Cm > 0) {
      this.drawHorizontalGuide(ctx, area, sigma3Cm, yMin, yMax, 'rgba(216,90,85,0.78)', [3, 4], '+3σ');
      this.drawHorizontalGuide(ctx, area, -sigma3Cm, yMin, yMax, 'rgba(216,90,85,0.78)', [3, 4], '-3σ');
    }

    const pointRadius = valid.length > 500 ? 2.3 : valid.length > 200 ? 2.7 : 3.4;
    ctx.save();
    ctx.globalAlpha = valid.length > 300 ? 0.82 : 0.92;
    valid.forEach((row, index) => {
      const residualCm = (row.residual_m || 0) * 100;
      const x = this.scaleValue(index + 1, xMin, xMax, area.left, area.right);
      const y = this.scaleValue(residualCm, yMin, yMax, area.bottom, area.top);
      const flag = (row.outlier_flag || 'void').toLowerCase();

      ctx.beginPath();
      ctx.fillStyle = this.flagFill(flag);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 0.9;
      ctx.arc(x, y, flag === 'outlier_3s' ? pointRadius + 0.9 : pointRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
    ctx.restore();
    this.strokePlotBorder(ctx, area);
  }

  private prepareChartCanvas(canvas: HTMLCanvasElement): { ctx: CanvasRenderingContext2D; width: number; height: number } | null {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width || 0));
    const height = Math.max(1, Math.floor(rect.height || 0));
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.floor(width * ratio);
    canvas.height = Math.floor(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    return { ctx, width, height };
  }

  private chartArea(
    width: number,
    height: number,
    margin: { top: number; right: number; bottom: number; left: number },
  ): ChartArea {
    const left = margin.left;
    const top = margin.top;
    const right = Math.max(left + 1, width - margin.right);
    const bottom = Math.max(top + 1, height - margin.bottom);
    return {
      left,
      top,
      right,
      bottom,
      width: right - left,
      height: bottom - top,
    };
  }

  private paintChartBackground(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(1, '#f5f8fb');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
  }

  private drawEmptyChart(ctx: CanvasRenderingContext2D, width: number, height: number, message: string): void {
    ctx.save();
    ctx.fillStyle = '#8a95a1';
    ctx.font = '500 12px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(message, width / 2, height / 2);
    ctx.restore();
  }

  private drawChartScaffold(
    ctx: CanvasRenderingContext2D,
    area: ChartArea,
    xTicks: number[],
    yTicks: number[],
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    xLabel: string,
    yLabel: string,
    xFormatter: (value: number) => string,
    yFormatter: (value: number) => string,
  ): void {
    ctx.save();
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.lineWidth = 1;
    ctx.textBaseline = 'middle';

    ctx.strokeStyle = 'rgba(37,49,63,0.08)';
    ctx.fillStyle = '#66727e';
    ctx.textAlign = 'right';
    yTicks.forEach((tick) => {
      if (tick < yMin - 1e-9 || tick > yMax + 1e-9) return;
      const y = this.scaleValue(tick, yMin, yMax, area.bottom, area.top);
      ctx.beginPath();
      ctx.moveTo(area.left, y);
      ctx.lineTo(area.right, y);
      ctx.stroke();
      ctx.fillText(yFormatter(tick), area.left - 8, y);
    });

    ctx.textAlign = 'center';
    xTicks.forEach((tick) => {
      if (tick < xMin - 1e-9 || tick > xMax + 1e-9) return;
      const x = this.scaleValue(tick, xMin, xMax, area.left, area.right);
      ctx.beginPath();
      ctx.moveTo(x, area.top);
      ctx.lineTo(x, area.bottom);
      ctx.stroke();
      ctx.fillText(xFormatter(tick), x, area.bottom + 18);
    });

    ctx.strokeStyle = '#c8d0d8';
    ctx.beginPath();
    ctx.moveTo(area.left, area.top);
    ctx.lineTo(area.left, area.bottom);
    ctx.lineTo(area.right, area.bottom);
    ctx.stroke();

    ctx.fillStyle = '#4d5966';
    ctx.font = '600 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(xLabel, area.left + area.width / 2, area.bottom + 38);

    ctx.save();
    ctx.translate(16, area.top + area.height / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(yLabel, 0, 0);
    ctx.restore();
    ctx.restore();
  }

  private drawVerticalThresholdBands(
    ctx: CanvasRenderingContext2D,
    area: ChartArea,
    xMin: number,
    xMax: number,
    sigma2Cm: number,
    sigma3Cm: number,
  ): void {
    if (sigma2Cm <= 0 || sigma3Cm <= 0) return;

    this.fillVerticalBand(ctx, area, xMin, -sigma3Cm, xMin, xMax, 'rgba(216,90,85,0.08)');
    this.fillVerticalBand(ctx, area, -sigma3Cm, -sigma2Cm, xMin, xMax, 'rgba(208,160,45,0.10)');
    this.fillVerticalBand(ctx, area, sigma2Cm, sigma3Cm, xMin, xMax, 'rgba(208,160,45,0.10)');
    this.fillVerticalBand(ctx, area, sigma3Cm, xMax, xMin, xMax, 'rgba(216,90,85,0.08)');
  }

  private drawHorizontalThresholdBands(
    ctx: CanvasRenderingContext2D,
    area: ChartArea,
    yMin: number,
    yMax: number,
    sigma2Cm: number,
    sigma3Cm: number,
  ): void {
    if (sigma2Cm <= 0 || sigma3Cm <= 0) return;

    this.fillHorizontalBand(ctx, area, yMin, -sigma3Cm, yMin, yMax, 'rgba(216,90,85,0.08)');
    this.fillHorizontalBand(ctx, area, -sigma3Cm, -sigma2Cm, yMin, yMax, 'rgba(208,160,45,0.10)');
    this.fillHorizontalBand(ctx, area, sigma2Cm, sigma3Cm, yMin, yMax, 'rgba(208,160,45,0.10)');
    this.fillHorizontalBand(ctx, area, sigma3Cm, yMax, yMin, yMax, 'rgba(216,90,85,0.08)');
  }

  private fillVerticalBand(
    ctx: CanvasRenderingContext2D,
    area: ChartArea,
    rawStart: number,
    rawEnd: number,
    xMin: number,
    xMax: number,
    fill: string,
  ): void {
    const start = Math.max(xMin, Math.min(rawStart, rawEnd));
    const end = Math.min(xMax, Math.max(rawStart, rawEnd));
    if (end <= start) return;

    const x1 = this.scaleValue(start, xMin, xMax, area.left, area.right);
    const x2 = this.scaleValue(end, xMin, xMax, area.left, area.right);
    ctx.save();
    ctx.fillStyle = fill;
    ctx.fillRect(x1, area.top, x2 - x1, area.height);
    ctx.restore();
  }

  private fillHorizontalBand(
    ctx: CanvasRenderingContext2D,
    area: ChartArea,
    rawStart: number,
    rawEnd: number,
    yMin: number,
    yMax: number,
    fill: string,
  ): void {
    const start = Math.max(yMin, Math.min(rawStart, rawEnd));
    const end = Math.min(yMax, Math.max(rawStart, rawEnd));
    if (end <= start) return;

    const y1 = this.scaleValue(start, yMin, yMax, area.bottom, area.top);
    const y2 = this.scaleValue(end, yMin, yMax, area.bottom, area.top);
    ctx.save();
    ctx.fillStyle = fill;
    ctx.fillRect(area.left, Math.min(y1, y2), area.width, Math.abs(y2 - y1));
    ctx.restore();
  }

  private drawVerticalGuide(
    ctx: CanvasRenderingContext2D,
    area: ChartArea,
    value: number,
    xMin: number,
    xMax: number,
    color: string,
    dash: number[],
    label?: string,
  ): void {
    if (!Number.isFinite(value) || value < xMin || value > xMax) return;

    const x = this.scaleValue(value, xMin, xMax, area.left, area.right);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x, area.top);
    ctx.lineTo(x, area.bottom);
    ctx.stroke();
    ctx.setLineDash([]);

    if (label) {
      ctx.fillStyle = color;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const labelX = Math.min(Math.max(x + 5, area.left + 4), area.right - 70);
      ctx.fillText(label, labelX, area.top + 6);
    }
    ctx.restore();
  }

  private drawHorizontalGuide(
    ctx: CanvasRenderingContext2D,
    area: ChartArea,
    value: number,
    yMin: number,
    yMax: number,
    color: string,
    dash: number[],
    label?: string,
  ): void {
    if (!Number.isFinite(value) || value < yMin || value > yMax) return;

    const y = this.scaleValue(value, yMin, yMax, area.bottom, area.top);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.3;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(area.left, y);
    ctx.lineTo(area.right, y);
    ctx.stroke();
    ctx.setLineDash([]);

    if (label) {
      ctx.fillStyle = color;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, area.right + 7, y);
    }
    ctx.restore();
  }

  private strokePlotBorder(ctx: CanvasRenderingContext2D, area: ChartArea): void {
    ctx.save();
    ctx.strokeStyle = '#c8d0d8';
    ctx.lineWidth = 1;
    ctx.strokeRect(area.left, area.top, area.width, area.height);
    ctx.restore();
  }

  private scaleValue(value: number, min: number, max: number, start: number, end: number): number {
    const range = max - min;
    if (!Number.isFinite(value) || !Number.isFinite(range) || Math.abs(range) < 1e-12) {
      return (start + end) / 2;
    }
    return start + ((value - min) / range) * (end - start);
  }

  private niceTicks(min: number, max: number, targetCount: number): number[] {
    if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
    if (Math.abs(max - min) < 1e-12) return [min];

    const range = this.niceNumber(max - min, false);
    const step = this.niceNumber(range / Math.max(1, targetCount - 1), true);
    const niceMin = Math.floor(min / step) * step;
    const niceMax = Math.ceil(max / step) * step;
    const ticks: number[] = [];

    for (let value = niceMin; value <= niceMax + step * 0.5; value += step) {
      ticks.push(Number(value.toFixed(10)));
    }

    return ticks;
  }

  private niceNumber(range: number, round: boolean): number {
    if (!Number.isFinite(range) || range <= 0) return 1;

    const exponent = Math.floor(Math.log10(range));
    const fraction = range / (10 ** exponent);
    let niceFraction: number;

    if (round) {
      if (fraction < 1.5) niceFraction = 1;
      else if (fraction < 3) niceFraction = 2;
      else if (fraction < 7) niceFraction = 5;
      else niceFraction = 10;
    } else if (fraction <= 1) niceFraction = 1;
    else if (fraction <= 2) niceFraction = 2;
    else if (fraction <= 5) niceFraction = 5;
    else niceFraction = 10;

    return niceFraction * (10 ** exponent);
  }

  private indexTicks(count: number, targetCount: number): number[] {
    if (count <= 1) return [1];

    const step = Math.max(1, Math.ceil(count / Math.max(2, targetCount - 1)));
    const ticks: number[] = [];
    for (let value = 1; value < count; value += step) {
      ticks.push(value);
    }
    if (ticks[ticks.length - 1] !== count) ticks.push(count);
    return ticks;
  }

  private thresholdFill(absCm: number, sigma2Cm: number, sigma3Cm: number, alpha: number): string {
    if (sigma3Cm > 0 && absCm > sigma3Cm) return `rgba(216,90,85,${alpha})`;
    if (sigma2Cm > 0 && absCm > sigma2Cm) return `rgba(208,160,45,${alpha})`;
    return `rgba(79,121,207,${alpha})`;
  }

  private flagFill(flag: string): string {
    if (flag === 'outlier_3s') return '#d85a55';
    if (flag === 'warn_2s') return '#d0a02d';
    if (flag === 'void') return '#8a95a1';
    return '#4f79cf';
  }

  private formatCmTick(value: number): string {
    const normalized = Math.abs(value) < 0.005 ? 0 : value;
    const abs = Math.abs(normalized);
    if (abs >= 100) return normalized.toFixed(0);
    if (abs >= 10) return normalized.toFixed(1);
    return normalized.toFixed(2);
  }

  private formatCountTick(value: number): string {
    return Math.round(value).toString();
  }

  private formatSignedCm(value: number): string {
    const normalized = Math.abs(value) < 0.005 ? 0 : value;
    const sign = normalized > 0 ? '+' : '';
    return `${sign}${this.formatCmTick(normalized)} cm`;
  }

  private roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height);
    ctx.lineTo(x, y + height);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  private setMessage(message: string, type: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn'): void {
    this.message = message;
    this.messageType = type;
  }
}
