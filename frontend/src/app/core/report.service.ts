import { Injectable } from '@angular/core';
import { CheckpointRow, Project, ResidualRow, Run, User } from './models';

export interface ReportStats {
  n: number;
  voidCount: number;
  residuals: number[];
  bias: number;
  bias_cm?: number;
  rmse: number;
  rmse_cm: number;
  wrmse: number | null;
  wrmse_cm: number | null;
  hasWeighted: boolean;
  sigma: number;
  sigma_cm?: number;
  p95lin: number;
  p95lin_cm?: number;
  p95emp: number;
  p95emp_cm?: number;
  resMin: number;
  resMax: number;
  resRange: number;
  resMedian?: number;
  resMin_cm?: number;
  resMax_cm?: number;
  resMedian_cm?: number;
  skew?: number;
  kurt?: number;
  outlierFlags: Array<ResidualRow['outlier_flag']>;
  outlierCount: number;
  warnCount: number;
  sigma2: number;
  sigma3: number;
  ql: {
    tier: 'QL0' | 'QL1/2' | 'QL3' | 'FAIL';
    class?: string;
    label?: string;
  };
}

interface ReportMeta {
  project?: Partial<Project> | null;
  user?: Partial<User> | null;
}

interface ReportVisuals {
  histogramDataUrl?: string;
  scatterDataUrl?: string;
}

interface ReportPoint {
  point: string;
  point_raw: string;
  point_label?: string;
  northing: number;
  easting: number;
  elevation: number;
  surfaceElev: number | null;
  verticalPrecision: number | null;
  code: string;
}

type JsPdfConstructor = new (options: Record<string, unknown>) => {
  addPage: () => void;
  circle: (...args: unknown[]) => void;
  getNumberOfPages: () => number;
  line: (...args: unknown[]) => void;
  rect: (...args: unknown[]) => void;
  save: (filename: string) => void;
  setDrawColor: (...args: unknown[]) => void;
  setFillColor: (...args: unknown[]) => void;
  setFont: (...args: unknown[]) => void;
  setFontSize: (size: number) => void;
  setPage: (page: number) => void;
  setTextColor: (...args: unknown[]) => void;
  splitTextToSize: (text: string, maxWidth: number) => string[];
  text: (...args: unknown[]) => void;
};

@Injectable({ providedIn: 'root' })
export class ReportService {
  downloadCSV(checkpoints: CheckpointRow[], run: Run, residuals: ResidualRow[]): void {
    const points = this.toReportPoints(checkpoints, residuals);
    const header = 'Point,Northing,Easting,Z_Checkpoint,Z_Surface,Residual_m,Residual_cm,V_Precision,Code,Flag';
    const rows = points.map((cp, index) => {
      const dz = cp.surfaceElev != null ? cp.surfaceElev - cp.elevation : null;
      const flag = residuals[index]?.outlier_flag || 'void';
      return [
        this.quote(this.pointLabel(cp, `PT${index + 1}`)),
        cp.northing.toFixed(4),
        cp.easting.toFixed(4),
        cp.elevation.toFixed(4),
        cp.surfaceElev != null ? cp.surfaceElev.toFixed(4) : '',
        dz != null ? dz.toFixed(6) : '',
        dz != null ? (dz * 100).toFixed(4) : '',
        cp.verticalPrecision || '',
        cp.code || '',
        flag,
      ].join(',');
    });
    this.downloadText([header, ...rows].join('\n'), `residuals_${run.id}_${new Date().toISOString().slice(0, 10)}.csv`);
  }

  downloadJSON(run: Run, checkpoints: CheckpointRow[], residuals: ResidualRow[], stats?: ReportStats): void {
    const points = this.toReportPoints(checkpoints, residuals);
    const reportStats = stats || this.statsFromRun(run, residuals);
    const payload = {
      run_id: run.id,
      run_name: run.name,
      generated: new Date().toISOString(),
      statistics: {
        n: reportStats.n,
        rmsez_m: reportStats.rmse,
        rmsez_cm: reportStats.rmse_cm,
        weighted_rmsez_m: reportStats.wrmse,
        bias_m: reportStats.bias,
        stddev_m: reportStats.sigma,
        p95_asprs_m: reportStats.p95lin,
        p95_empirical_m: reportStats.p95emp,
        skewness: reportStats.skew,
        kurtosis: reportStats.kurt,
        outlier_count: reportStats.outlierCount,
        warn_count: reportStats.warnCount,
        void_count: reportStats.voidCount,
        ql_tier: reportStats.ql.tier,
        verdict: reportStats.ql.tier !== 'FAIL' ? 'PASS' : 'FAIL',
      },
      checkpoints: points.map((cp, index) => ({
        point: this.pointLabel(cp, `PT${index + 1}`),
        point_raw: this.pointLabel(cp, null),
        northing: cp.northing,
        easting: cp.easting,
        z_checkpoint: cp.elevation,
        z_surface: cp.surfaceElev,
        residual_m: cp.surfaceElev != null ? cp.surfaceElev - cp.elevation : null,
        vertical_precision: cp.verticalPrecision,
        code: cp.code,
        flag: reportStats.outlierFlags[index],
      })),
    };
    this.downloadText(JSON.stringify(payload, null, 2), `report_${run.id}.json`);
  }

  downloadTextReport(run: Run, checkpoints: CheckpointRow[], residuals: ResidualRow[], stats: ReportStats, meta: ReportMeta = {}): void {
    this.downloadText(this.buildText(run, stats, this.toReportPoints(checkpoints, residuals), meta), `VAS_Report_${run.id}.txt`);
  }

  downloadVisualReport(
    run: Run,
    checkpoints: CheckpointRow[],
    residuals: ResidualRow[],
    stats: ReportStats,
    meta: ReportMeta = {},
    visuals: ReportVisuals = {},
  ): void {
    this.downloadHTML(this.buildVisualHTML(run, stats, this.toReportPoints(checkpoints, residuals), meta, visuals), `VAS_Visual_Report_${run.id}.html`);
  }

  downloadPDFReport(run: Run, checkpoints: CheckpointRow[], residuals: ResidualRow[], stats: ReportStats, meta: ReportMeta = {}): void {
    const jspdf = (window as unknown as { jspdf?: { jsPDF?: JsPdfConstructor } }).jspdf;
    if (!jspdf?.jsPDF) {
      throw new Error('PDF export is unavailable because jsPDF did not load.');
    }
    const doc = this.buildPDF(jspdf.jsPDF, run, stats, this.toReportPoints(checkpoints, residuals), meta);
    doc.save(`VAS_Report_${run.id}.pdf`);
  }

  private buildText(run: Run, stats: ReportStats, checkpoints: ReportPoint[], meta: ReportMeta): string {
    const date = new Date(run.completed_at || run.created_at);
    const ds = date.toISOString().slice(0, 10);
    const ts = `${date.toISOString().slice(11, 19)} UTC`;
    const user = meta.user || {};
    const project = meta.project || {};
    const divider = '='.repeat(80);
    const line = '-'.repeat(80);

    const residualRows = checkpoints.map((cp, index) => {
      const dz = cp.surfaceElev != null ? (cp.surfaceElev - cp.elevation) * 100 : null;
      const flag = stats.outlierFlags[index] || 'ok';
      const flagStr = flag === 'outlier_3s' ? 'OUTLIER' : flag === 'warn_2s' ? 'WARN 2σ' : 'OK';
      const vp = cp.verticalPrecision ?? '-';
      return `  ${this.pad(this.pointLabel(cp), 12)} ${this.padL(cp.elevation.toFixed(4), 11)} ${this.padL(dz !== null ? dz.toFixed(2) : 'VOID', 9)} cm  ${this.pad(cp.code || '-', 8)} ${this.pad(vp, 6)} ${flagStr}`;
    }).join('\n');

    return `${divider}
  LIDAR SURFACE VERTICAL ACCURACY REPORT
  USGS 3DEP Quality Level Assessment - Surface-Only Workflow
${divider}
  Report ID  : ${run.id}
  Generated  : ${ds}  ${ts}
  Operator   : ${user.full_name || '[Not Specified]'}  |  PLS #: ${user.pls_number || '[Not Set]'}
  Project    : ${project.name || '[Not Specified]'}
  Run Name   : ${run.name}
  Surface    : ${run.surface_name || '[Unspecified]'}
  CRS / Datum: ${run.crs || '[Not Specified]'}
  Checkpoints: ${run.checkpoint_set_name || '[Unnamed Set]'}
${line}

  1. EXECUTIVE SUMMARY
${line}
  Checkpoint Count         : ${stats.n} independent checkpoints  (${stats.voidCount} void/excluded)
  RMSEz (Standard)         : ${this.fmtC(stats.rmse)}  [${this.fmtM(stats.rmse)}]
  Weighted RMSEz           : ${stats.hasWeighted ? this.fmtC(stats.wrmse) : 'N/A - VerticalPrecision not provided'}
  Mean Vertical Bias       : ${this.fmtC(stats.bias)}  (${(stats.bias || 0) >= 0 ? 'surface HIGH' : 'surface LOW'})
  Standard Deviation       : ${this.fmtC(stats.sigma)}
  95th Pct — ASPRS (1.96×RMSEz) : ${this.fmtC(stats.p95lin)}
  95th Pct — Empirical     : ${this.fmtC(stats.p95emp)}
  Residual Min/Max         : ${this.fmtC(stats.resMin)} / ${this.fmtC(stats.resMax)}
  Residual Range           : ${this.fmtC(stats.resRange)}
  Skewness                 : ${this.fmt(stats.skew, 3)}  (>|1.0| = potential systematic error)
  Excess Kurtosis          : ${this.fmt(stats.kurt, 3)}  (>0 = heavier tails than normal)
  Outliers (|dz| > 3σ)    : ${stats.outlierCount}
  Warnings (|dz| > 2σ)    : ${stats.warnCount}
  Vertical Accuracy Tier   : ${stats.ql.tier}
  Overall Verdict          : ${stats.ql.tier !== 'FAIL' ? 'PASS' : 'FAIL'}

  2. USGS 3DEP THRESHOLD COMPARISON (RMSEz, open terrain)
${line}
  Tier    Threshold   Result        Margin
  ----    ---------   ------        ------
  QL0     ≤ 5 cm      ${this.padL(stats.rmse_cm <= 5 ? 'MEETS' : 'FAILS', 12)}  ${this.fmtC(5 / 100 - stats.rmse)} ${stats.rmse_cm <= 5 ? 'under limit' : 'over limit'}
  QL1/2   ≤ 10 cm     ${this.padL(stats.rmse_cm <= 10 ? 'MEETS' : 'FAILS', 12)}  ${this.fmtC(10 / 100 - stats.rmse)}
  QL3     ≤ 20 cm     ${this.padL(stats.rmse_cm <= 20 ? 'MEETS' : 'FAILS', 12)}  ${this.fmtC(20 / 100 - stats.rmse)}

  HIGHEST VERTICAL ACCURACY TIER ACHIEVED: ${stats.ql.tier}

  Full USGS 3DEP Quality Level classification requires point cloud metrics
  not available in this surface-only workflow. See Section 5 caveat.

  3. CHECKPOINT RESIDUALS  (dZ = z_surface - z_checkpoint)
${line}
  Point         Z_Checkpoint  dZ          Code      V.Prec  Status
  -----         ------------  --          ----      ------  ------
${residualRows}

  4. OUTLIER ANALYSIS  (threshold: 3σ = ${this.fmtC(stats.sigma3)})
${line}
${stats.outlierCount === 0
  ? '  No outliers detected at the 3σ threshold.\n'
  : checkpoints.filter((_, index) => stats.outlierFlags[index] === 'outlier_3s')
    .map((cp) => `  Point ${this.pointLabel(cp).padEnd(12)} dZ = ${this.fmtC((cp.surfaceElev || 0) - cp.elevation)}  Code: ${cp.code || '-'}  VP: ${cp.verticalPrecision ?? '-'}m`)
    .join('\n') + '\n'
}
  5. CERTIFICATION STATEMENTS
${divider}

  5A. SURFACE-ONLY VERTICAL ACCURACY VALIDATION (FOR IMMEDIATE SIGNING)
  I hereby certify that the vertical accuracy of the lidar-derived surface
  identified herein has been assessed using ${stats.n} independent check points
  in accordance with ASPRS Positional Accuracy Standards for Digital Geospatial
  Data (2023 Edition) and applicable USGS 3DEP specifications.

  The surface achieves a Root Mean Square Error in the vertical (RMSEz) of
  ${this.fmtC(stats.rmse)} (${this.fmtM(stats.rmse)}), satisfying the vertical
  accuracy threshold for USGS 3DEP ${stats.ql.tier} (open terrain classification).

  95th-percentile vertical accuracy (ASPRS NSSDA): ${this.fmtC(stats.p95lin)}
  Mean vertical bias: ${this.fmtC(stats.bias)} (surface ${(stats.bias || 0) >= 0 ? 'HIGH' : 'LOW'} relative to checkpoints)
  Weighted RMSEz: ${stats.hasWeighted ? this.fmtC(stats.wrmse) : 'Not computed (VerticalPrecision field absent or zero)'}
  Outliers at 3σ threshold: ${stats.outlierCount}

  IMPORTANT - This certification pertains to VERTICAL ACCURACY ONLY.
  Full Quality Level classification under USGS 3DEP additionally requires:
    - Point cloud density verification (pts/m2)
    - Nominal Pulse Density (NPD) and Nominal Point Spacing (NPS) analysis
    - Swath overlap and data void assessment
    - Horizontal accuracy testing (TRU/TH_AH)
    - Calibration flight documentation review
  Those elements were NOT evaluated in this surface-only workflow.
  A complete USGS 3DEP Quality Level designation is NOT claimed herein.

  Certified by: _________________________________________  Date: ____________
  PLS License #: ________________  State: ___________
  Signature Seal:

  5B. FULL LIDAR DATASET VALIDATION (REQUIRES POINT CLOUD - DO NOT SIGN YET)
  [TEMPLATE - Complete point cloud analysis required before signing]

  6. DATA LINEAGE & METHODOLOGY
${line}
  - Checkpoints are classified as INDEPENDENT CHECK POINTS, not control.
  - Surface z-values extracted by bilinear interpolation at each checkpoint XY.
  - VerticalPrecision used as measurement uncertainty; weight = 1/sigma^2.
  - Outlier detection: 3s rule on residual population.
  - 95th-percentile accuracy: 1.9600 x RMSEz per ASPRS NSSDA methodology.
  - Residuals follow convention: positive = surface elevated above checkpoint.
  - Void points outside raster extent or no-data are excluded from statistics.
  - No land cover stratification applied; open terrain statistics assumed.

  7. STANDARDS REFERENCES
${line}
  [1] ASPRS Positional Accuracy Standards for Digital Geospatial Data, 2023.
  [2] USGS 3DEP Lidar Base Specification, v2023.1, July 2023.
  [3] FGDC-STD-007.3, Geospatial Positioning Accuracy Standards, Part 3.
  [4] NSSDA (FGDC-STD-007.3), National Standard for Spatial Data Accuracy.
  [5] Grubbs, F.E. (1969). Procedures for detecting outlying observations.

${divider}
  END OF REPORT
${divider}`;
  }

  private buildVisualHTML(run: Run, stats: ReportStats, checkpoints: ReportPoint[], meta: ReportMeta, visuals: ReportVisuals): string {
    const generatedAt = `${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`;
    const project = meta.project || {};
    const user = meta.user || {};
    const tierRows = [
      { tier: 'QL0', limit: 5 },
      { tier: 'QL1/2', limit: 10 },
      { tier: 'QL3', limit: 20 },
    ].map((row) => {
      const pass = Number(stats.rmse_cm) <= row.limit;
      const margin = row.limit - Number(stats.rmse_cm || 0);
      return `<tr><td>${row.tier}</td><td>&le; ${row.limit} cm</td><td style="color:${pass ? '#0e9f6e' : '#f05252'};font-weight:700;">${pass ? 'PASS' : 'FAIL'}</td><td>${margin.toFixed(2)} cm</td></tr>`;
    }).join('');
    const residualRows = checkpoints.map((cp, index) => {
      const dz = cp.surfaceElev != null ? (cp.surfaceElev - cp.elevation) * 100 : null;
      const flag = stats.outlierFlags[index] || 'void';
      return `<tr><td>${index + 1}</td><td>${this.esc(this.pointLabel(cp, `PT${index + 1}`))}</td><td>${cp.elevation.toFixed(4)}</td><td>${cp.surfaceElev != null ? cp.surfaceElev.toFixed(4) : 'VOID'}</td><td>${dz != null ? dz.toFixed(2) : '-'}</td><td>${this.esc(flag)}</td></tr>`;
    }).join('');
    const histogram = visuals.histogramDataUrl ? `<div class="card chart"><div class="lbl">Residual Histogram</div><img alt="Residual histogram" src="${visuals.histogramDataUrl}"></div>` : '';
    const scatter = visuals.scatterDataUrl ? `<div class="card chart"><div class="lbl">Residual Scatter</div><img alt="Residual scatter" src="${visuals.scatterDataUrl}"></div>` : '';

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>VAS Visual Report - ${this.esc(run.name || run.id || 'Run')}</title>
  <style>
    :root { --bg:#f4f7fb; --ink:#0f1728; --muted:#51627a; --line:#d8e1ea; --card:#ffffff; --green:#0e9f6e; --red:#f05252; }
    body { margin:0; background:var(--bg); color:var(--ink); font-family:Segoe UI, Arial, sans-serif; }
    .wrap { max-width:1200px; margin:0 auto; padding:24px; }
    .head { background:linear-gradient(135deg,#0f1728,#1f3251); color:#fff; border-radius:12px; padding:20px 22px; }
    .sub { color:#c8d4e4; font-size:13px; margin-top:6px; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:12px; margin-top:16px; }
    .card { background:var(--card); border:1px solid var(--line); border-radius:8px; padding:12px; }
    .lbl { font-size:11px; color:var(--muted); text-transform:uppercase; letter-spacing:0.06em; }
    .val { font-size:22px; font-weight:700; margin-top:4px; }
    .row, .charts { display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-top:14px; }
    table { width:100%; border-collapse:collapse; font-size:12px; }
    th, td { border-bottom:1px solid var(--line); text-align:left; padding:7px; }
    th { color:var(--muted); font-size:11px; text-transform:uppercase; letter-spacing:0.05em; }
    .pill { display:inline-block; padding:4px 10px; border-radius:999px; font-size:11px; font-weight:700; }
    .p-pass { background:#ddf8ea; color:#086b49; } .p-fail { background:#fde4e4; color:#a31a1a; }
    .chart img { width:100%; border:1px solid var(--line); border-radius:8px; background:#fff; }
    .note { margin-top:14px; font-size:12px; color:var(--muted); }
    @media (max-width: 900px) { .row, .charts { grid-template-columns:1fr; } }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="head">
      <div style="font-size:24px;font-weight:800;">LiDAR QA/QC Visual Report</div>
      <div class="sub">Generated ${this.esc(generatedAt)} · Run ${this.esc(run.id || '-')} · Project ${this.esc(project.name || '-')}</div>
      <div class="sub">Operator ${this.esc(user.full_name || '-')} · Surface ${this.esc(run.surface_name || '-')} · CRS ${this.esc(run.crs || '-')}</div>
    </div>
    <div class="grid">
      <div class="card"><div class="lbl">Run Name</div><div class="val" style="font-size:16px;">${this.esc(run.name || '-')}</div></div>
      <div class="card"><div class="lbl">QL Tier</div><div class="val">${this.esc(stats.ql.tier || '-')}</div></div>
      <div class="card"><div class="lbl">Verdict</div><div class="val">${this.esc(run.verdict || '-')}</div></div>
      <div class="card"><div class="lbl">RMSEz</div><div class="val">${Number(stats.rmse_cm || 0).toFixed(2)} cm</div></div>
      <div class="card"><div class="lbl">95th Percentile</div><div class="val">${Number(stats.p95lin_cm || stats.p95lin * 100 || 0).toFixed(2)} cm</div></div>
      <div class="card"><div class="lbl">Checkpoints</div><div class="val">${Number(stats.n || 0)}</div></div>
      <div class="card"><div class="lbl">Outliers (3σ)</div><div class="val">${Number(stats.outlierCount || 0)}</div></div>
      <div class="card"><div class="lbl">Void Points</div><div class="val">${Number(stats.voidCount || 0)}</div></div>
    </div>
    <div class="row">
      <div class="card"><div class="lbl">Threshold Compliance</div><table><thead><tr><th>Tier</th><th>Threshold</th><th>Status</th><th>Margin</th></tr></thead><tbody>${tierRows}</tbody></table></div>
      <div class="card"><div class="lbl">Certification Scope</div><p style="font-size:13px;line-height:1.6;margin:8px 0 0;">This visual report certifies vertical accuracy for a surface-only workflow. Full USGS 3DEP quality-level certification requires additional point cloud metrics.</p><div style="margin-top:10px;"><span class="pill ${run.verdict === 'PASS' ? 'p-pass' : 'p-fail'}">${this.esc(run.verdict || '-')}</span></div></div>
    </div>
    ${histogram || scatter ? `<div class="charts">${histogram}${scatter}</div>` : ''}
    <div class="card" style="margin-top:14px;"><div class="lbl">Residual Detail</div><table><thead><tr><th>#</th><th>Point</th><th>Z Checkpoint (m)</th><th>Z Surface (m)</th><th>dZ (cm)</th><th>Flag</th></tr></thead><tbody>${residualRows}</tbody></table></div>
    <div class="note">Report generated by LiDAR QA/QC System. For enterprise records, archive with the matching PDF and JSON exports.</div>
  </div>
</body>
</html>`;
  }

  private buildPDF(jsPDF: JsPdfConstructor, run: Run, stats: ReportStats, checkpoints: ReportPoint[], meta: ReportMeta) {
    const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'letter' });
    const width = 216;
    const margin = 18;
    const contentWidth = width - margin * 2;
    let y = margin;
    const colors = {
      ink: [8, 20, 40],
      teal: [0, 180, 195],
      green: [30, 160, 70],
      red: [200, 50, 50],
      amber: [200, 140, 20],
      gray: [120, 150, 170],
      ltgray: [230, 235, 240],
      white: [255, 255, 255],
    } satisfies Record<string, [number, number, number]>;
    const setColor = (color: [number, number, number]) => doc.setTextColor(...color);
    const setFill = (color: [number, number, number]) => doc.setFillColor(...color);
    const checkY = (needed = 10) => {
      if (y + needed > 270) {
        doc.addPage();
        y = margin;
      }
    };

    setFill(colors.ink);
    doc.rect(0, 0, width, 28, 'F');
    setFill(colors.teal);
    doc.rect(0, 28, width, 1.5, 'F');
    doc.circle(margin + 6, 14, 6, 'F');
    setColor(colors.white);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('LIDAR QA/QC SYSTEM', margin + 15, 11);
    doc.setFont('courier', 'normal');
    doc.setFontSize(7);
    setColor(colors.teal);
    doc.text('USGS 3DEP VERTICAL ACCURACY REPORT - SURFACE-ONLY WORKFLOW', margin + 15, 17);
    setColor(colors.gray);
    doc.text(`Report ID: ${run.id} | Generated: ${new Date(run.completed_at || run.created_at).toISOString().slice(0, 19).replace('T', ' ')} UTC`, margin + 15, 23);
    y = 36;

    setFill(colors.ltgray);
    doc.rect(margin, y, contentWidth, 7, 'F');
    setColor(colors.ink);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('PROJECT METADATA', margin + 2, y + 5);
    y += 8;
    const project = meta.project || {};
    const user = meta.user || {};
    const metaRows = [
      ['Project', project.name || '-'],
      ['Run Name', run.name],
      ['Operator', user.full_name || '-'],
      ['PLS Number', user.pls_number || '-'],
      ['Surface', run.surface_name || '-'],
      ['CRS / Datum', run.crs || '-'],
      ['Checkpoints', run.checkpoint_set_name || '-'],
    ];
    doc.setFont('courier', 'normal');
    doc.setFontSize(7.5);
    metaRows.forEach(([key, value]) => {
      checkY(6);
      setColor(colors.gray);
      doc.text(String(key).padEnd(16), margin + 2, y + 4);
      setColor(colors.ink);
      doc.text(String(value), margin + 42, y + 4);
      y += 5.5;
    });
    y += 4;

    const tierColor = stats.ql.tier === 'QL0' ? colors.green : stats.ql.tier === 'QL1/2' ? [30, 100, 220] as [number, number, number] : stats.ql.tier === 'QL3' ? colors.amber : colors.red;
    setFill(tierColor);
    doc.rect(margin, y, 2.5, 22, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(28);
    setColor(tierColor);
    doc.text(stats.ql.tier, margin + 6, y + 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    setColor(colors.ink);
    doc.text(`Vertical Accuracy Tier Achieved  |  ${stats.ql.tier !== 'FAIL' ? 'PASS' : 'FAIL'}`, margin + 6, y + 20);
    y += 26;

    const metrics = [
      { label: 'RMSEz', value: `${stats.rmse_cm.toFixed(2)} cm` },
      { label: 'Weighted RMSEz', value: stats.hasWeighted && stats.wrmse_cm != null ? `${stats.wrmse_cm.toFixed(2)} cm` : 'N/A' },
      { label: 'Mean Bias', value: `${(stats.bias * 100).toFixed(2)} cm` },
      { label: 'Std Deviation', value: `${(stats.sigma * 100).toFixed(2)} cm` },
      { label: '95th Pct', value: `${(stats.p95lin * 100).toFixed(2)} cm` },
      { label: 'Outliers (3σ)', value: String(stats.outlierCount) },
    ];
    const metricWidth = (contentWidth - 2) / 3;
    setFill(colors.ltgray);
    doc.rect(margin, y, contentWidth, 18, 'F');
    metrics.forEach((metric, index) => {
      const col = index % 3;
      const row = Math.floor(index / 3);
      const mx = margin + 1 + col * metricWidth;
      const my = y + row * 9;
      setColor(colors.gray);
      doc.setFont('courier', 'normal');
      doc.setFontSize(6.5);
      doc.text(metric.label.toUpperCase(), mx + 1, my + 5);
      setColor(colors.ink);
      doc.setFont('courier', 'bold');
      doc.setFontSize(10);
      doc.text(metric.value, mx + 1, my + 10);
    });
    y += 22;

    checkY(28);
    setFill(colors.ltgray);
    doc.rect(margin, y, contentWidth, 7, 'F');
    setColor(colors.ink);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('USGS 3DEP THRESHOLD COMPARISON', margin + 2, y + 5);
    y += 8;
    [
      { tier: 'QL0', limit: 5 },
      { tier: 'QL1/2', limit: 10 },
      { tier: 'QL3', limit: 20 },
    ].forEach((row) => {
      checkY(8);
      const pass = stats.rmse_cm <= row.limit;
      const pct = Math.min(1, stats.rmse_cm / row.limit);
      setColor(colors.ink);
      doc.setFont('courier', 'normal');
      doc.setFontSize(7.5);
      doc.text(`${row.tier.padEnd(6)} ≤ ${row.limit} cm`, margin + 2, y + 4);
      setFill([220, 225, 230]);
      doc.rect(margin + 45, y + 1, 100, 3, 'F');
      setFill(pass ? colors.green : colors.red);
      doc.rect(margin + 45, y + 1, 100 * pct, 3, 'F');
      setColor(pass ? colors.green : colors.red);
      doc.setFont('helvetica', 'bold');
      doc.text(pass ? 'PASS' : 'FAIL', margin + 148, y + 4);
      y += 7;
    });
    y += 4;

    checkY(10);
    setFill(colors.ink);
    doc.rect(margin, y, contentWidth, 7, 'F');
    setColor(colors.teal);
    doc.setFont('courier', 'bold');
    doc.setFontSize(7);
    const cols = ['Point', 'Z_CP (m)', 'Z_Surf (m)', 'dZ (cm)', 'V.Prec', 'Code', 'Flag'];
    const colWidths = [22, 28, 28, 22, 16, 16, 18];
    let x = margin + 1;
    cols.forEach((col, index) => {
      doc.text(col, x, y + 5);
      x += colWidths[index];
    });
    y += 8;
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.5);
    checkpoints.forEach((cp, index) => {
      checkY(6);
      const dz = cp.surfaceElev != null ? ((cp.surfaceElev - cp.elevation) * 100).toFixed(2) : 'VOID';
      const flag = stats.outlierFlags[index] || 'ok';
      const rowBg = flag === 'outlier_3s' ? [255, 240, 240] as [number, number, number] : flag === 'warn_2s' ? [255, 250, 235] as [number, number, number] : (index % 2 === 0 ? colors.white : [245, 248, 252] as [number, number, number]);
      setFill(rowBg);
      doc.rect(margin, y, contentWidth, 5.5, 'F');
      setColor(flag === 'outlier_3s' ? colors.red : flag === 'warn_2s' ? colors.amber : colors.ink);
      x = margin + 1;
      const vals = [
        this.pointLabel(cp).slice(0, 10),
        cp.elevation.toFixed(3),
        cp.surfaceElev != null ? cp.surfaceElev.toFixed(3) : '-',
        dz,
        String(cp.verticalPrecision || '-'),
        cp.code || '-',
        flag === 'outlier_3s' ? 'OUTLIER' : flag === 'warn_2s' ? 'WARN' : 'OK',
      ];
      vals.forEach((value, colIndex) => {
        doc.text(String(value).slice(0, 12), x, y + 4);
        x += colWidths[colIndex];
      });
      y += 5.5;
    });

    checkY(24);
    y += 6;
    setFill([255, 248, 225]);
    doc.rect(margin, y, contentWidth, 22, 'F');
    setFill(colors.amber);
    doc.rect(margin, y, 2, 22, 'F');
    setColor(colors.amber);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text('SURFACE-ONLY WORKFLOW - IMPORTANT LIMITATION', margin + 5, y + 6);
    setColor([120, 90, 10]);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text('This report evaluates vertical accuracy only via surface-to-checkpoint comparison. Full USGS 3DEP Quality Level classification also requires point cloud density, nominal pulse density/spacing, swath overlap, horizontal accuracy, and calibration review.', margin + 5, y + 12, { maxWidth: contentWidth - 8 });

    doc.addPage();
    setFill(colors.ink);
    doc.rect(0, 0, width, 12, 'F');
    setColor(colors.teal);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('CERTIFICATION STATEMENT 5A - SURFACE-ONLY VERTICAL ACCURACY', margin, 9);
    y = 20;
    const certText = `I hereby certify that the vertical accuracy of the lidar-derived surface identified herein has been assessed using ${stats.n} independent check points in accordance with ASPRS Positional Accuracy Standards for Digital Geospatial Data (2023 Edition) and applicable USGS 3DEP specifications. The surface achieves a Root Mean Square Error in the vertical (RMSEz) of ${stats.rmse_cm.toFixed(2)} cm (${stats.rmse.toFixed(4)} m), satisfying the vertical accuracy threshold for USGS 3DEP ${stats.ql.tier} (open terrain). The 95th-percentile vertical accuracy (ASPRS NSSDA) is ${(stats.p95lin * 100).toFixed(2)} cm. Mean vertical bias is ${(stats.bias * 100).toFixed(2)} cm.`;
    setColor(colors.ink);
    doc.setFont('times', 'normal');
    doc.setFontSize(9);
    const splitCert = doc.splitTextToSize(certText, contentWidth - 8);
    doc.text(splitCert, margin + 4, y);
    y += splitCert.length * 5 + 12;
    setFill(colors.ltgray);
    doc.rect(margin, y, contentWidth, 38, 'F');
    setColor(colors.ink);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('PROFESSIONAL LAND SURVEYOR CERTIFICATION', margin + 4, y + 7);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    [
      ['Certified by (Print Name)', 0, 14],
      ['Signature', 0, 22],
      ['PLS License Number', 0, 30],
      ['State of Licensure', contentWidth / 2, 30],
      ['Date', contentWidth / 2, 22],
      ['Official Seal (affix here)', contentWidth * 3 / 4, 14],
    ].forEach(([label, ox, oy]) => {
      setColor(colors.gray);
      doc.text(String(label), margin + 4 + Number(ox), y + Number(oy) - 2);
      doc.setDrawColor(...colors.gray);
      doc.line(margin + 4 + Number(ox), y + Number(oy) + 1, margin + (Number(ox) === 0 ? contentWidth / 2 - 4 : contentWidth - 4), y + Number(oy) + 1);
    });

    const pageCount = doc.getNumberOfPages();
    for (let page = 1; page <= pageCount; page += 1) {
      doc.setPage(page);
      setColor(colors.gray);
      doc.setFont('courier', 'normal');
      doc.setFontSize(7);
      doc.text(`Page ${page} of ${pageCount}  |  LiDAR QA/QC System  |  Run: ${run.id}  |  ${new Date().toISOString().slice(0, 10)}`, margin, 276);
    }
    return doc;
  }

  private toReportPoints(checkpoints: CheckpointRow[], residuals: ResidualRow[]): ReportPoint[] {
    const count = Math.max(checkpoints.length, residuals.length);
    return Array.from({ length: count }, (_, index) => {
      const cp = checkpoints[index];
      const residual = residuals[index];
      const point = this.pointLabel({
        point: residual?.point || cp?.point || '',
        point_raw: residual?.point_raw || cp?.point_raw || '',
        point_label: residual?.point_label || cp?.point_label || '',
      }, `PT${index + 1}`);
      return {
        point,
        point_raw: point,
        northing: Number(residual?.northing ?? cp?.northing ?? 0),
        easting: Number(residual?.easting ?? cp?.easting ?? 0),
        elevation: Number(residual?.z_checkpoint ?? cp?.elevation ?? 0),
        surfaceElev: residual?.surface_elev ?? cp?.surfaceElev ?? null,
        verticalPrecision: Number(residual?.vertical_precision ?? cp?.verticalPrecision ?? cp?.vertical_precision ?? 0) || null,
        code: residual?.code || cp?.code || '',
      };
    });
  }

  private statsFromRun(run: Run, residuals: ResidualRow[]): ReportStats {
    const valid = residuals.filter((row) => row.surface_elev != null && row.residual_m != null);
    const dz = valid.map((row) => row.residual_m as number);
    const n = valid.length;
    const voidCount = residuals.length - valid.length;
    const bias = run.bias_m ?? (dz.length ? dz.reduce((sum, value) => sum + value, 0) / dz.length : 0);
    const rmse = run.rmsez_m ?? (dz.length ? Math.sqrt(dz.reduce((sum, value) => sum + value ** 2, 0) / dz.length) : 0);
    const rmseCm = run.rmsez_cm ?? rmse * 100;
    const sigma = run.stddev_m ?? 0;
    const p95lin = run.p95lin_m ?? run.p95_m ?? 1.96 * rmse;
    const p95emp = run.p95emp_m ?? p95lin;
    const resMin = dz.length ? Math.min(...dz) : 0;
    const resMax = dz.length ? Math.max(...dz) : 0;
    const outlierFlags = residuals.map((row) => row.outlier_flag || 'void');
    return {
      n,
      voidCount,
      residuals: dz,
      bias,
      rmse,
      rmse_cm: rmseCm,
      wrmse: run.rmsez_weighted_m ?? null,
      wrmse_cm: run.rmsez_weighted_m != null ? run.rmsez_weighted_m * 100 : null,
      hasWeighted: run.rmsez_weighted_m != null,
      sigma,
      p95lin,
      p95emp,
      resMin,
      resMax,
      resRange: resMax - resMin,
      outlierFlags,
      outlierCount: outlierFlags.filter((flag) => flag === 'outlier_3s').length,
      warnCount: outlierFlags.filter((flag) => flag === 'warn_2s').length,
      sigma2: sigma * 2,
      sigma3: sigma * 3,
      ql: { tier: this.classifyQl(rmseCm) },
    };
  }

  private classifyQl(rmseCm: number): ReportStats['ql']['tier'] {
    if (rmseCm <= 5) return 'QL0';
    if (rmseCm <= 10) return 'QL1/2';
    if (rmseCm <= 20) return 'QL3';
    return 'FAIL';
  }

  private downloadText(text: string, filename: string): void {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  private downloadHTML(html: string, filename: string): void {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  private pointLabel(cp: Partial<Pick<CheckpointRow, 'point' | 'point_raw' | 'point_label'>> | ReportPoint, fallback: string | null = '-'): string {
    const candidates = [cp.point_raw, cp.point, cp.point_label];
    for (const candidate of candidates) {
      const text = String(candidate ?? '').trim();
      if (text) return text;
    }
    return fallback || '';
  }

  private quote(value: unknown): string {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  private fmt(value: number | null | undefined, digits = 4): string {
    return value != null && !Number.isNaN(value) ? Number(value).toFixed(digits) : 'N/A';
  }

  private fmtC(value: number | null | undefined, digits = 2): string {
    return value != null && !Number.isNaN(value) ? `${(Number(value) * 100).toFixed(digits)} cm` : 'N/A';
  }

  private fmtM(value: number | null | undefined, digits = 4): string {
    return value != null && !Number.isNaN(value) ? `${Number(value).toFixed(digits)} m` : 'N/A';
  }

  private pad(value: unknown, length: number): string {
    return String(value).padEnd(length);
  }

  private padL(value: unknown, length: number): string {
    return String(value).padStart(length);
  }

  private esc(value: unknown): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
}
