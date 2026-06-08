import { Injectable } from '@angular/core';
import { BackendService } from './backend.service';
import {
  AppStateSnapshot,
  AuditEntry,
  CheckpointRow,
  CheckpointSet,
  Project,
  ReportRecord,
  ResidualRow,
  Run,
  Surface,
  Team,
  User,
} from './models';

@Injectable({ providedIn: 'root' })
export class LocalDbService {
  private readonly tables = {
    users: 'users',
    teams: 'teams',
    projects: 'projects',
    surfaces: 'surfaces',
    cpSets: 'cp_sets',
    checkpoints: 'checkpoints',
    runs: 'qa_runs',
    residuals: 'run_residuals',
    reports: 'reports',
    audit: 'audit_log',
  } as const;
  private bootstrapPromise: Promise<void> | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private syncSuspended = false;

  constructor(private readonly backend: BackendService) {
    this.syncSuspended = true;
    this.seed();
    this.syncSuspended = false;
    this.repairMixedUnitRuns();
  }

  uid(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  now(): string {
    return new Date().toISOString();
  }

  private readTable<T>(name: string): T[] {
    try {
      const raw = localStorage.getItem(`lidar_${name}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed as T[] : [];
    } catch {
      localStorage.setItem(`lidar_${name}`, '[]');
      return [];
    }
  }

  private writeTable<T>(name: string, rows: T[]): void {
    localStorage.setItem(`lidar_${name}`, JSON.stringify(rows));
    this.scheduleSync();
  }

  private insert<T extends { id?: string; created_at?: string; updated_at?: string }>(name: string, record: Omit<T, 'id' | 'created_at' | 'updated_at'> & Partial<Pick<T, 'id' | 'created_at' | 'updated_at'>>): T {
    const rows = this.readTable<T>(name);
    const row = {
      id: this.uid(),
      created_at: this.now(),
      ...record,
    } as T;
    rows.push(row);
    this.writeTable(name, rows);
    return row;
  }

  private update<T extends { id?: string }>(name: string, id: string, changes: Partial<T>): T | null {
    const rows = this.readTable<T>(name);
    const idx = rows.findIndex((row) => row.id === id);
    if (idx < 0) return null;
    rows[idx] = { ...rows[idx], ...changes, updated_at: this.now() } as T;
    this.writeTable(name, rows);
    return rows[idx];
  }

  private remove<T extends { id?: string }>(name: string, id: string): void {
    const rows = this.readTable<T>(name).filter((row) => row.id !== id);
    this.writeTable(name, rows);
  }

  private findById<T extends { id?: string }>(name: string, id: string): T | null {
    return this.readTable<T>(name).find((row) => row.id === id) || null;
  }

  async bootstrap(): Promise<void> {
    if (this.bootstrapPromise) return this.bootstrapPromise;

    this.bootstrapPromise = (async () => {
      this.syncSuspended = true;
      try {
        const remote = await this.backend.getState();
        if (this.snapshotHasData(remote)) {
          this.importState(remote);
        } else {
          await this.backend.putState(this.exportState());
        }
      } catch {
        // Offline or backend unavailable. Local cache remains the source of truth.
      } finally {
        this.syncSuspended = false;
      }
    })();

    return this.bootstrapPromise;
  }

  async refreshFromBackend(): Promise<void> {
    this.syncSuspended = true;
    try {
      const remote = await this.backend.getState();
      if (this.snapshotHasData(remote)) {
        this.importState(remote);
      }
    } catch {
      // Keep the local cache if the authenticated refresh fails.
    } finally {
      this.syncSuspended = false;
    }
  }

  private snapshotHasData(snapshot: AppStateSnapshot): boolean {
    return Object.values(snapshot).some((rows) => Array.isArray(rows) && rows.length > 0);
  }

  private exportState(): AppStateSnapshot {
    return {
      users: this.readTable<User>(this.tables.users),
      teams: this.readTable<Team>(this.tables.teams),
      projects: this.readTable<Project>(this.tables.projects),
      surfaces: this.readTable<Surface>(this.tables.surfaces),
      cp_sets: this.readTable<CheckpointSet>(this.tables.cpSets),
      checkpoints: this.readTable<CheckpointRow>(this.tables.checkpoints),
      qa_runs: this.readTable<Run>(this.tables.runs),
      run_residuals: this.readTable<ResidualRow>(this.tables.residuals),
      reports: this.readTable<ReportRecord>(this.tables.reports),
      audit_log: this.readTable<AuditEntry>(this.tables.audit),
    };
  }

  private importState(snapshot: AppStateSnapshot): void {
    this.syncSuspended = true;
    this.writeTable(this.tables.users, snapshot.users || []);
    this.writeTable(this.tables.teams, snapshot.teams || []);
    this.writeTable(this.tables.projects, snapshot.projects || []);
    this.writeTable(this.tables.surfaces, snapshot.surfaces || []);
    this.writeTable(this.tables.cpSets, snapshot.cp_sets || []);
    this.writeTable(this.tables.checkpoints, snapshot.checkpoints || []);
    this.writeTable(this.tables.runs, snapshot.qa_runs || []);
    this.writeTable(this.tables.residuals, snapshot.run_residuals || []);
    this.writeTable(this.tables.reports, snapshot.reports || []);
    this.writeTable(this.tables.audit, snapshot.audit_log || []);
    this.syncSuspended = false;
    localStorage.setItem('lidar_seeded', '1');
    this.repairMixedUnitRuns();
  }

  private scheduleSync(): void {
    if (this.syncSuspended) return;
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
    }
    this.syncTimer = setTimeout(() => {
      void this.pushSnapshot();
    }, 200);
  }

  private async pushSnapshot(): Promise<void> {
    try {
      await this.backend.putState(this.exportState());
    } catch {
      // Best-effort sync only.
    }
  }

  seed(): void {
    if (localStorage.getItem('lidar_seeded')) return;
    localStorage.setItem('lidar_seeded', '1');
  }

  private repairMixedUnitRuns(): void {
    const projects = this.readTable<Project>(this.tables.projects);
    const runs = this.readTable<Run>(this.tables.runs);
    const residuals = this.readTable<ResidualRow>(this.tables.residuals);
    if (!projects.length || !runs.length || !residuals.length) return;

    let runsChanged = false;
    let residualsChanged = false;
    const nextRuns = runs.map((run) => {
      const project = projects.find((item) => item.id === run.project_id);
      const factor = this.projectMetersPerUnit(project);
      if (!project || Math.abs(factor - 1) < 1e-9) return run;
      const runResiduals = residuals.filter((row) => row.run_id === run.id);
      const valid = runResiduals.filter((row) => row.surface_elev != null && row.z_checkpoint != null);
      if (valid.length < 3) return run;

      const mixedDz = valid.map((row) => Number(row.surface_elev) - Number(row.z_checkpoint));
      const correctedDz = valid.map((row) => Number(row.surface_elev) - (Number(row.z_checkpoint) * factor));
      const mixedRmse = this.rmse(mixedDz);
      const correctedRmse = this.rmse(correctedDz);

      // Only repair obvious mixed-unit runs. Good legacy JS runs already store
      // z_checkpoint in meters, so scaling them would make the RMSE much worse.
      if (!(mixedRmse > 10 && correctedRmse < mixedRmse * 0.25)) return run;

      residuals.forEach((row) => {
        if (row.run_id !== run.id) return;
        row.northing = this.scaleFinite(row.northing, factor);
        row.easting = this.scaleFinite(row.easting, factor);
        row.z_checkpoint = this.scaleFinite(row.z_checkpoint, factor);
        row.vertical_precision = row.vertical_precision != null ? this.scaleFinite(row.vertical_precision, factor) : row.vertical_precision;
        row.residual_m = row.surface_elev != null ? Number(row.surface_elev) - Number(row.z_checkpoint) : null;
        residualsChanged = true;
      });

      const repairedRows = residuals.filter((row) => row.run_id === run.id);
      const stats = this.statsFromResiduals(repairedRows);
      runsChanged = true;
      return {
        ...run,
        n_points: stats.n,
        void_count: stats.voidCount,
        outlier_count: stats.outlierCount,
        warn_count: stats.warnCount,
        rmsez_m: stats.rmse,
        rmsez_cm: stats.rmse * 100,
        bias_m: stats.bias,
        stddev_m: stats.sigma,
        p95lin_m: stats.p95lin,
        p95emp_m: stats.p95emp,
        p95_m: stats.p95lin,
        ql_tier: stats.qlTier,
        verdict: stats.qlTier === 'FAIL' ? 'FAIL' : 'PASS',
        updated_at: this.now(),
      };
    });

    if (residualsChanged) this.writeTable(this.tables.residuals, residuals);
    if (runsChanged) this.writeTable(this.tables.runs, nextRuns);
  }

  private projectMetersPerUnit(project: Project | null | undefined): number {
    const stored = Number(project?.crs_meters_per_unit);
    if (Number.isFinite(stored) && stored > 0) return stored;
    const unit = String(project?.crs_unit || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (['ussurveyfoot', 'ussurveyfeet', 'surveyfoot', 'surveyfeet', 'surveyft', 'usft', 'ftus'].includes(unit)) return 1200 / 3937;
    if (['foot', 'feet', 'internationalfoot', 'internationalfeet', 'internationalft', 'ft'].includes(unit)) return 0.3048;
    return 1;
  }

  private scaleFinite(value: number, factor: number): number {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric * factor : value;
  }

  private rmse(values: number[]): number {
    if (!values.length) return 0;
    return Math.sqrt(values.reduce((sum, value) => sum + (value ** 2), 0) / values.length);
  }

  private statsFromResiduals(rows: ResidualRow[]): {
    n: number;
    voidCount: number;
    bias: number;
    rmse: number;
    sigma: number;
    p95lin: number;
    p95emp: number;
    outlierCount: number;
    warnCount: number;
    qlTier: string;
  } {
    const valid = rows.filter((row) => row.residual_m != null);
    const dz = valid.map((row) => Number(row.residual_m));
    const n = dz.length;
    const voidCount = rows.length - n;
    if (n === 0) {
      return { n, voidCount, bias: 0, rmse: 0, sigma: 0, p95lin: 0, p95emp: 0, outlierCount: 0, warnCount: 0, qlTier: 'FAIL' };
    }
    const bias = dz.reduce((sum, value) => sum + value, 0) / n;
    const rmse = this.rmse(dz);
    const sigma = n > 1
      ? Math.sqrt(dz.reduce((sum, value) => sum + ((value - bias) ** 2), 0) / (n - 1))
      : 0;
    const p95lin = 1.96 * rmse;
    const absSorted = dz.map((value) => Math.abs(value)).sort((a, b) => a - b);
    const p95emp = this.percentile(absSorted, 95);
    let outlierCount = 0;
    let warnCount = 0;
    rows.forEach((row) => {
      if (row.residual_m == null) {
        row.outlier_flag = 'void';
        return;
      }
      const absDz = Math.abs(Number(row.residual_m));
      if (absDz > sigma * 3) {
        row.outlier_flag = 'outlier_3s';
        outlierCount += 1;
      } else if (absDz > sigma * 2) {
        row.outlier_flag = 'warn_2s';
        warnCount += 1;
      } else {
        row.outlier_flag = 'ok';
      }
    });
    const rmseCm = rmse * 100;
    const qlTier = rmseCm <= 5 ? 'QL0' : rmseCm <= 10 ? 'QL1/2' : rmseCm <= 20 ? 'QL3' : 'FAIL';
    return { n, voidCount, bias, rmse, sigma, p95lin, p95emp, outlierCount, warnCount, qlTier };
  }

  private percentile(sorted: number[], p: number): number {
    if (!sorted.length) return 0;
    if (sorted.length === 1) return sorted[0];
    const idx = (p / 100) * (sorted.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    return sorted[lo] + ((sorted[hi] - sorted[lo]) * (idx - lo));
  }

  users = {
    all: (): User[] => this.readTable<User>(this.tables.users),
    byId: (id: string): User | null => this.findById<User>(this.tables.users, id),
    byEmail: (email: string): User | null => this.readTable<User>(this.tables.users).find((user) => user.email.toLowerCase() === email.toLowerCase()) || null,
    create: (record: Omit<User, 'id' | 'created_at'>): User => this.insert<User>(this.tables.users, record),
    update: (id: string, changes: Partial<User>): User | null => this.update<User>(this.tables.users, id, changes),
    delete: (id: string): void => this.remove<User>(this.tables.users, id),
  };

  teams = {
    all: (): Team[] => this.readTable<Team>(this.tables.teams),
    byId: (id: string): Team | null => this.findById<Team>(this.tables.teams, id),
    create: (record: Omit<Team, 'id' | 'created_at'>): Team => this.insert<Team>(this.tables.teams, record),
    update: (id: string, changes: Partial<Team>): Team | null => this.update<Team>(this.tables.teams, id, changes),
  };

  projects = {
    all: (): Project[] => this.readTable<Project>(this.tables.projects),
    active: (): Project[] => this.readTable<Project>(this.tables.projects).filter((project) => project.status !== 'archived'),
    byId: (id: string): Project | null => this.findById<Project>(this.tables.projects, id),
    create: (record: Omit<Project, 'id' | 'created_at'>): Project => this.insert<Project>(this.tables.projects, record),
    update: (id: string, changes: Partial<Project>): Project | null => this.update<Project>(this.tables.projects, id, changes),
    delete: (id: string): void => this.remove<Project>(this.tables.projects, id),
  };

  surfaces = {
    all: (): Surface[] => this.readTable<Surface>(this.tables.surfaces),
    byId: (id: string): Surface | null => this.findById<Surface>(this.tables.surfaces, id),
    byProject: (projectId: string): Surface[] => this.readTable<Surface>(this.tables.surfaces).filter((surface) => surface.project_id === projectId),
    create: (record: Omit<Surface, 'id' | 'created_at'>): Surface => this.insert<Surface>(this.tables.surfaces, record),
    update: (id: string, changes: Partial<Surface>): Surface | null => this.update<Surface>(this.tables.surfaces, id, changes),
    delete: (id: string): void => this.remove<Surface>(this.tables.surfaces, id),
  };

  cpSets = {
    all: (): CheckpointSet[] => this.readTable<CheckpointSet>(this.tables.cpSets),
    byId: (id: string): CheckpointSet | null => this.findById<CheckpointSet>(this.tables.cpSets, id),
    byProject: (projectId: string): CheckpointSet[] => this.readTable<CheckpointSet>(this.tables.cpSets).filter((set) => set.project_id === projectId),
    create: (record: Omit<CheckpointSet, 'id' | 'created_at'>): CheckpointSet => this.insert<CheckpointSet>(this.tables.cpSets, record),
    delete: (id: string): void => {
      this.remove<CheckpointSet>(this.tables.cpSets, id);
      this.readTable<CheckpointRow>(this.tables.checkpoints).filter((row) => row.set_id === id).forEach((row) => this.remove<CheckpointRow>(this.tables.checkpoints, row.id || ''));
    },
  };

  checkpoints = {
    all: (): CheckpointRow[] => this.readTable<CheckpointRow>(this.tables.checkpoints),
    bySet: (setId: string): CheckpointRow[] => this.readTable<CheckpointRow>(this.tables.checkpoints).filter((row) => row.set_id === setId),
    create: (record: Omit<CheckpointRow, 'id'>): CheckpointRow => this.insert<CheckpointRow>(this.tables.checkpoints, record as CheckpointRow),
    bulkCreate: (rows: Omit<CheckpointRow, 'id'>[]): CheckpointRow[] => {
      const existing = this.readTable<CheckpointRow>(this.tables.checkpoints);
      const newRows = rows.map((row) => ({ id: this.uid(), created_at: this.now(), ...row } as CheckpointRow));
      this.writeTable(this.tables.checkpoints, [...existing, ...newRows]);
      return newRows;
    },
  };

  runs = {
    all: (): Run[] => this.readTable<Run>(this.tables.runs),
    recent: (count = 10): Run[] => this.readTable<Run>(this.tables.runs).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, count),
    byId: (id: string): Run | null => this.findById<Run>(this.tables.runs, id),
    byProject: (projectId: string): Run[] => this.readTable<Run>(this.tables.runs).filter((run) => run.project_id === projectId),
    create: (record: Omit<Run, 'id' | 'created_at'>): Run => this.insert<Run>(this.tables.runs, record),
    update: (id: string, changes: Partial<Run>): Run | null => this.update<Run>(this.tables.runs, id, changes),
    delete: (id: string): void => {
      this.remove<Run>(this.tables.runs, id);
      this.readTable<ResidualRow>(this.tables.residuals).filter((row) => row.run_id === id).forEach((row) => this.remove<ResidualRow>(this.tables.residuals, row.id));
      this.readTable<ReportRecord>(this.tables.reports).filter((row) => row.run_id === id).forEach((row) => this.remove<ReportRecord>(this.tables.reports, row.id));
    },
  };

  residuals = {
    byRun: (runId: string): ResidualRow[] => this.readTable<ResidualRow>(this.tables.residuals).filter((row) => row.run_id === runId),
    bulkCreate: (rows: Omit<ResidualRow, 'id'>[]): ResidualRow[] => {
      const existing = this.readTable<ResidualRow>(this.tables.residuals);
      const newRows = rows.map((row) => ({ id: this.uid(), created_at: this.now(), ...row } as ResidualRow));
      this.writeTable(this.tables.residuals, [...existing, ...newRows]);
      return newRows;
    },
  };

  reports = {
    byRun: (runId: string): ReportRecord[] => this.readTable<ReportRecord>(this.tables.reports).filter((row) => row.run_id === runId),
    byId: (id: string): ReportRecord | null => this.findById<ReportRecord>(this.tables.reports, id),
    create: (record: Omit<ReportRecord, 'id' | 'created_at'>): ReportRecord => this.insert<ReportRecord>(this.tables.reports, record),
    update: (id: string, changes: Partial<ReportRecord>): ReportRecord | null => this.update<ReportRecord>(this.tables.reports, id, changes),
  };

  audit = {
    all: (): AuditEntry[] => this.readTable<AuditEntry>(this.tables.audit).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    recent: (count = 20): AuditEntry[] => this.readTable<AuditEntry>(this.tables.audit).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, count),
    byProject: (projectId: string): AuditEntry[] => this.readTable<AuditEntry>(this.tables.audit).filter((entry) => entry.project_id === projectId).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    log: (entry: Omit<AuditEntry, 'id' | 'created_at'>): AuditEntry => this.insert<AuditEntry>(this.tables.audit, entry as AuditEntry),
  };
}
