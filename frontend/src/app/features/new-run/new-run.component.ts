import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { BackendService } from '../../core/backend.service';
import { AuthService } from '../../core/auth.service';
import { LocalDbService } from '../../core/local-db.service';
import { CrsUnitInfo, Project, Surface, CheckpointSet, CheckpointRow, Run, SampleResponse } from '../../core/models';
import { QaStatsService } from '../../core/qa-stats.service';
import { UnitsService } from '../../core/units.service';

interface LocalPointSampleResult {
  samples: SampleResponse['samples'];
  byNameCount: number;
  byXyCount: number;
  voidCount: number;
  sampledCount: number;
  unitNote: string;
}

@Component({
  selector: 'app-new-run',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page">
      <div class="panel">
        <div class="panel-header">
          <span class="panel-tag">Workflow</span>
          <span class="panel-title">New QA Run</span>
        </div>
        <div class="panel-body">
          <div class="alert alert-info">
            <span class="alert-icon">ℹ</span>
            <div>
              <strong>Quick Start friendly.</strong> If you leave the run name blank, this screen auto-generates one from the selected project, surface, and checkpoint set.
            </div>
          </div>

          <div class="grid cols-2" style="margin-top:16px;">
            <label class="field">
              <span class="field-label">Project</span>
              <select class="select" [(ngModel)]="selectedProjectId" (ngModelChange)="onProjectChange($event)">
                <option *ngFor="let project of projects" [value]="project.id">{{ project.name }}</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Run Name</span>
              <input class="input" [(ngModel)]="runName" placeholder="Optional for quick start">
            </label>
            <label class="field">
              <span class="field-label">Surface</span>
              <select class="select" [(ngModel)]="selectedSurfaceId">
                <option *ngFor="let surface of surfaces" [value]="surface.id">{{ surface.name }}</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Checkpoint Set</span>
              <select class="select" [(ngModel)]="selectedCpSetId">
                <option *ngFor="let cpSet of cpSets" [value]="cpSet.id">{{ cpSet.name }} ({{ cpSet.point_count }})</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Interpolation</span>
              <select class="select" [(ngModel)]="interpMethod">
                <option value="bilinear">Bilinear</option>
                <option value="bicubic">Bicubic</option>
                <option value="nearest">Nearest</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">Nodata Handling</span>
              <select class="select" [(ngModel)]="nodataHandling">
                <option value="exclude">Exclude from statistics</option>
                <option value="warn">Warn and continue</option>
                <option value="fail">Fail on voids</option>
              </select>
            </label>
            <label class="field" style="grid-column:1 / -1;">
              <span class="field-label">Notes</span>
              <textarea class="textarea" [(ngModel)]="notes" placeholder="Optional run notes"></textarea>
            </label>
          </div>

          <div class="button-row" style="margin-top:16px;">
            <button class="btn btn-primary" type="button" (click)="execute()" [disabled]="busy">{{ busy ? 'Running...' : 'Execute Run' }}</button>
            <button class="btn btn-ghost" type="button" (click)="fillQuickStart()">Quick Start</button>
          </div>

          <div *ngIf="backendHealth" class="alert alert-info" style="margin-top:16px;">
            <span class="alert-icon">ℹ</span>
            <div>
              Backend: {{ backendHealth.status || 'unknown' }}
              <div class="small muted">Sampler {{ backendHealth.version || 'unknown' }}</div>
            </div>
          </div>

          <div *ngIf="message" class="alert" [ngClass]="messageType" style="margin-top:16px;">
            <span class="alert-icon">{{ messageType === 'alert-error' ? '✗' : 'ℹ' }}</span>
            <span>{{ message }}</span>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class NewRunComponent implements OnInit {
  projects: Project[] = [];
  surfaces: Surface[] = [];
  cpSets: CheckpointSet[] = [];
  selectedProjectId = '';
  selectedSurfaceId = '';
  selectedCpSetId = '';
  runName = '';
  interpMethod = 'bilinear';
  nodataHandling = 'exclude';
  notes = '';
  busy = false;
  message = '';
  messageType: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn' = 'alert-info';
  backendHealth: { status?: string; version?: string; supports_point_surfaces?: boolean } | null = null;

  constructor(
    private readonly auth: AuthService,
    private readonly db: LocalDbService,
    private readonly backend: BackendService,
    private readonly stats: QaStatsService,
    private readonly units: UnitsService,
    private readonly router: Router,
    private readonly route: ActivatedRoute,
  ) {}

  async ngOnInit(): Promise<void> {
    this.projects = this.db.projects.all();
    const params = this.route.snapshot.queryParamMap;
    const projectId = params.get('projectId') || '';
    const surfaceId = params.get('surfaceId') || '';
    const cpSetId = params.get('cpSetId') || '';
    const requestedStep = Number.parseInt(params.get('step') || '0', 10) || 0;

    const surface = surfaceId ? this.db.surfaces.byId(surfaceId) : null;
    const cpSet = cpSetId ? this.db.cpSets.byId(cpSetId) : null;
    const project = projectId
      ? this.db.projects.byId(projectId)
      : surface?.project_id
        ? this.db.projects.byId(surface.project_id)
        : cpSet?.project_id
          ? this.db.projects.byId(cpSet.project_id)
          : null;

    this.selectedProjectId = project?.id || this.projects[0]?.id || '';
    this.refreshProjectData();

    if (surface && this.surfaces.some((item) => item.id === surface.id)) {
      this.selectedSurfaceId = surface.id;
    }
    if (cpSet && this.cpSets.some((item) => item.id === cpSet.id)) {
      this.selectedCpSetId = cpSet.id;
    }
    if (requestedStep >= 3 && !this.runName.trim() && this.selectedSurfaceId && this.selectedCpSetId) {
      this.runName = this.buildRunName();
    }

    try {
      this.backendHealth = await this.backend.health();
    } catch {
      this.backendHealth = null;
    }
  }

  refreshProjectData(): void {
    const currentSurfaceId = this.selectedSurfaceId;
    const currentCpSetId = this.selectedCpSetId;
    this.surfaces = this.db.surfaces.byProject(this.selectedProjectId);
    this.cpSets = this.db.cpSets.byProject(this.selectedProjectId);
    this.selectedSurfaceId = this.surfaces.some((item) => item.id === currentSurfaceId) ? currentSurfaceId : (this.surfaces[0]?.id || '');
    this.selectedCpSetId = this.cpSets.some((item) => item.id === currentCpSetId) ? currentCpSetId : (this.cpSets[0]?.id || '');
  }

  onProjectChange(projectId: string): void {
    this.selectedProjectId = projectId;
    this.refreshProjectData();
  }

  fillQuickStart(): void {
    this.runName = this.buildRunName();
  }

  buildRunName(): string {
    const project = this.projects.find((item) => item.id === this.selectedProjectId);
    const surface = this.surfaces.find((item) => item.id === this.selectedSurfaceId);
    const cpSet = this.cpSets.find((item) => item.id === this.selectedCpSetId);
    const stamp = new Date();
    const pad = (value: number) => String(value).padStart(2, '0');
    const dateStamp = `${stamp.getFullYear()}-${pad(stamp.getMonth() + 1)}-${pad(stamp.getDate())} ${pad(stamp.getHours())}-${pad(stamp.getMinutes())}`;
    const surfaceLabel = surface?.name || 'Surface';
    const cpLabel = cpSet?.name || 'Checkpoints';
    const projectLabel = project?.name || 'Project';
    return `Quick Start - ${surfaceLabel} / ${cpLabel} - ${projectLabel} - ${dateStamp}`;
  }

  async execute(): Promise<void> {
    const project = this.projects.find((item) => item.id === this.selectedProjectId);
    const surface = this.surfaces.find((item) => item.id === this.selectedSurfaceId);
    const cpSet = this.cpSets.find((item) => item.id === this.selectedCpSetId);
    if (!project || !surface || !cpSet) {
      this.setMessage('Choose a project, surface, and checkpoint set first.', 'alert-error');
      return;
    }

    const checkpoints = this.db.checkpoints.bySet(cpSet.id);
    if (!checkpoints.length) {
      this.setMessage('No checkpoints found for the selected set.', 'alert-error');
      return;
    }

    this.busy = true;
    this.setMessage('Running surface-to-checkpoint sampling...', 'alert-info');

    try {
      const runName = this.runName.trim() || this.buildRunName();
      this.runName = runName;
      const projectUnitInfo = await this.units.resolveProjectUnitInfo(project);
      const rawCheckpoints = checkpoints.map((row, index) => this.normalizeCheckpoint(row, index));
      const checkpointsMeters = this.checkpointRowsToMeters(rawCheckpoints, projectUnitInfo);
      let samples: SampleResponse['samples'] | null = null;
      let samplingMode = 'raster';
      let unitNote = this.buildUnitNote(projectUnitInfo, surface.surface_parsed_meta || null);

      if (surface.surface_parsed_rows?.length) {
        const localSample = this.sampleFromSurfacePoints(
          surface.surface_parsed_rows,
          rawCheckpoints,
          surface.surface_parsed_meta || null,
          projectUnitInfo,
        );
        samples = localSample.samples;
        samplingMode = 'local-xml';
        unitNote = localSample.unitNote;
        this.setMessage(
          `XML validation completed: ${localSample.byNameCount} point-name matches, ${localSample.byXyCount} XY matches, ${localSample.voidCount} void.`,
          localSample.voidCount > 0 ? 'alert-warn' : 'alert-info',
        );
      }

      if (!samples) {
        const sampleResponse = await this.backend.sampleSurface({
          surface_path: surface.source_path,
          source_type: surface.source_type || 'upload',
          surface_format: surface.format || '',
          interp_method: this.interpMethod,
          src_crs: projectUnitInfo.epsg != null ? `EPSG:${projectUnitInfo.epsg}` : undefined,
          coords: rawCheckpoints.map((row) => ({ x: row.easting, y: row.northing })),
          project_epsg: projectUnitInfo.epsg,
          nodata_handling: this.nodataHandling,
        });

        if (!sampleResponse.samples || sampleResponse.samples.length !== rawCheckpoints.length) {
          throw new Error(`Backend returned ${sampleResponse.samples?.length || 0} samples for ${rawCheckpoints.length} checkpoints.`);
        }
        samples = sampleResponse.samples;
        samplingMode = sampleResponse.backend === 'point-surface' ? 'point-surface' : 'raster';
        unitNote = sampleResponse.unit_note || unitNote;
      }

      const result = this.stats.compute(checkpointsMeters, samples);
      if (result.error) {
        this.setMessage(result.error, 'alert-error');
        return;
      }
      const session = this.auth.currentUser();
      const run: Run = this.db.runs.create({
        name: runName,
        project_id: project.id,
        project_name: project.name,
        surface_id: surface.id,
        surface_name: surface.name,
        checkpoint_set_id: cpSet.id,
        checkpoint_set_name: cpSet.name,
        crs: this.units.formatProjectLabel(project),
        interp_method: this.interpMethod,
        nodata_handling: this.nodataHandling,
        status: 'complete',
        ql_tier: result.ql.tier,
        bias_m: result.bias,
        rmsez_m: result.rmse,
        rmsez_cm: result.rmse_cm,
        rmsez_weighted_m: result.wrmse ?? null,
        stddev_m: result.sigma,
        p95lin_m: result.p95lin,
        p95emp_m: result.p95emp,
        p95_m: result.p95lin,
        outlier_count: result.outlierCount,
        warn_count: result.warnCount,
        void_count: result.voidCount,
        n_points: result.n,
        verdict: result.ql.tier === 'FAIL' ? 'FAIL' : 'PASS',
        created_by: session?.userId || this.db.users.all()[0]?.id || '',
        completed_at: this.db.now(),
        sampling_mode: unitNote ? `${samplingMode} · ${unitNote}` : samplingMode,
        notes: this.notes.trim() || '',
      });

      const residuals = result.residuals.map((row) => {
        const { id, ...rest } = row;
        return {
          ...rest,
          run_id: run.id,
        };
      });
      this.db.residuals.bulkCreate(residuals);

      this.db.audit.log({
        user_id: session?.userId || '',
        user_email: session?.email || '',
        action: 'run.create',
        resource_type: 'run',
        resource_id: run.id,
        payload: {
          ql_tier: result.ql.tier,
          rmsez_cm: result.rmse_cm,
          void_count: result.voidCount,
        },
        success: true,
      });

      this.setMessage(`Run completed: ${result.n} sampled, ${result.voidCount} void.`, 'alert-ok');
      await this.router.navigate(['/runs', run.id]);
    } catch (err) {
      this.setMessage(`Run failed: ${String((err as Error)?.message || err)}`, 'alert-error');
    } finally {
      this.busy = false;
    }
  }

  private resolvePointLabel(row: Partial<CheckpointRow> | null | undefined, index: number): string {
    const candidates = [row?.point_raw, row?.point, row?.point_label];
    for (const candidate of candidates) {
      const text = String(candidate ?? '').trim();
      if (text) return text;
    }
    return `PT${index + 1}`;
  }

  private normalizeCheckpoint(row: CheckpointRow, index: number): CheckpointRow {
    const point = this.resolvePointLabel(row, index);
    const pointRaw = String(row.point_raw ?? row.point ?? row.point_label ?? '').trim() || point;
    return {
      ...row,
      point,
      point_raw: pointRaw,
      northing: Number(row.northing),
      easting: Number(row.easting),
      elevation: Number(row.elevation),
      code: row.code || '',
      verticalPrecision: Number(row.verticalPrecision ?? row.vertical_precision ?? 0) || 0,
      vertical_precision: Number(row.verticalPrecision ?? row.vertical_precision ?? 0) || 0,
      horizontalPrecision: Number(row.horizontalPrecision ?? row.horizontal_precision ?? 0) || 0,
      horizontal_precision: Number(row.horizontalPrecision ?? row.horizontal_precision ?? 0) || 0,
      attrs: row.attrs || {},
    };
  }

  private checkpointRowsToMeters(rows: CheckpointRow[], projectUnitInfo: CrsUnitInfo): CheckpointRow[] {
    return this.units.scaleRowsToMeters(rows, projectUnitInfo.unit || 'metre');
  }

  private surfaceRowsToMeters(
    rows: CheckpointRow[],
    surfaceMeta: Record<string, unknown> | null | undefined,
    projectUnitInfo: CrsUnitInfo,
  ): CheckpointRow[] {
    const surfaceUnit = this.units.surfaceUnitFromMeta(surfaceMeta, projectUnitInfo.unit || 'metre');
    return this.units.scaleRowsToMeters(rows, surfaceUnit);
  }

  private sampleFromSurfacePoints(
    surfaceRows: CheckpointRow[],
    checkpoints: CheckpointRow[],
    surfaceMeta: Record<string, unknown> | null | undefined,
    projectUnitInfo: CrsUnitInfo,
  ): LocalPointSampleResult {
    const surfacePoints = this.surfaceRowsToMeters(surfaceRows, surfaceMeta, projectUnitInfo)
      .map((row, index) => this.normalizeCheckpoint(row, index))
      .filter((point) =>
        Number.isFinite(point.easting) &&
        Number.isFinite(point.northing) &&
        Number.isFinite(point.elevation)
      );
    const checkpointPoints = this.checkpointRowsToMeters(checkpoints, projectUnitInfo)
      .map((row, index) => this.normalizeCheckpoint(row, index));
    const byPoint = new Map<string, CheckpointRow>();
    surfacePoints.forEach((point) => {
      const key = this.normKey(point.point);
      if (key && !byPoint.has(key)) byPoint.set(key, point);
    });

    const xyTolerance = 0.35;
    let byNameCount = 0;
    let byXyCount = 0;
    let voidCount = 0;
    const samples = checkpointPoints.map((checkpoint) => {
      let match: CheckpointRow | null = byPoint.get(this.normKey(checkpoint.point)) || null;
      let status = 'void';
      if (match) {
        status = 'xml_point';
        byNameCount += 1;
      } else {
        let nearest: CheckpointRow | null = null;
        let bestD2 = Number.POSITIVE_INFINITY;
        surfacePoints.forEach((surfacePoint) => {
          const dx = surfacePoint.easting - checkpoint.easting;
          const dy = surfacePoint.northing - checkpoint.northing;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            nearest = surfacePoint;
          }
        });
        if (nearest && Math.sqrt(bestD2) <= xyTolerance) {
          match = nearest;
          status = 'xml_xy';
          byXyCount += 1;
        }
      }

      if (!match) voidCount += 1;
      return {
        surfaceElev: match ? match.elevation : null,
        status,
      };
    });

    return {
      samples,
      byNameCount,
      byXyCount,
      voidCount,
      sampledCount: samples.length - voidCount,
      unitNote: this.buildUnitNote(projectUnitInfo, surfaceMeta),
    };
  }

  private buildUnitNote(projectUnitInfo: CrsUnitInfo, surfaceMeta: Record<string, unknown> | null | undefined): string {
    const parts: string[] = [];
    const projectUnit = projectUnitInfo.unit || 'metre';
    if (this.units.unitLabel(projectUnit) !== 'metre') {
      parts.push(`project coordinates: ${this.units.unitLabel(projectUnit)} -> metre`);
    }
    const surfaceUnit = this.units.surfaceUnitFromMeta(surfaceMeta, projectUnit);
    if (this.units.unitLabel(surfaceUnit) !== 'metre') {
      parts.push(`surface coordinates: ${this.units.unitLabel(surfaceUnit)} -> metre`);
    }
    return parts.join('; ');
  }

  private normKey(value: unknown): string {
    return String(value || '').trim().toLowerCase();
  }

  private setMessage(message: string, type: 'alert-info' | 'alert-error' | 'alert-ok' | 'alert-warn'): void {
    this.message = message;
    this.messageType = type;
  }
}
