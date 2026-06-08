import { Injectable } from '@angular/core';
import { BackendService } from './backend.service';
import { CrsUnitInfo, Project } from './models';

type CanonicalUnit = 'metre' | 'us_survey_foot' | 'foot';

@Injectable({ providedIn: 'root' })
export class UnitsService {
  private readonly cache = new Map<number, CrsUnitInfo>();

  constructor(private readonly backend: BackendService) {}

  private normalizeKey(value: unknown): string {
    return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  parseEpsgCode(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
    const raw = String(value ?? '').trim();
    if (!raw) return null;
    if (/^\d{3,6}$/.test(raw)) return Number.parseInt(raw, 10);
    const match = raw.match(/EPSG\s*[: ]*\s*(\d{3,6})/i) || raw.match(/\b(\d{3,6})\b/);
    if (!match) return null;
    const code = Number.parseInt(match[1], 10);
    return Number.isFinite(code) && code > 0 ? code : null;
  }

  normalizeUnitName(value: unknown): CanonicalUnit | null {
    const raw = this.normalizeKey(value);
    if (!raw) return null;
    if (['meter', 'meters', 'metre', 'metres', 'm'].includes(raw)) return 'metre';
    if (['ussurveyfoot', 'ussurveyfeet', 'surveyfoot', 'surveyfeet', 'surveyft', 'usft', 'ftus'].includes(raw)) {
      return 'us_survey_foot';
    }
    if (['foot', 'feet', 'internationalfoot', 'internationalfeet', 'internationalft', 'ft'].includes(raw)) {
      return 'foot';
    }
    return null;
  }

  unitLabel(unit: string): string {
    switch (this.normalizeUnitName(unit)) {
      case 'us_survey_foot':
        return 'US survey foot';
      case 'foot':
        return 'international foot';
      case 'metre':
      default:
        return 'metre';
    }
  }

  metersPerUnit(unit: string): number {
    const unitName = this.normalizeUnitName(unit);
    if (unitName === 'us_survey_foot') return 1200 / 3937;
    if (unitName === 'foot') return 0.3048;
    return 1;
  }

  scaleFactor(sourceUnit: string, targetUnit = 'metre'): number {
    return this.metersPerUnit(sourceUnit) / this.metersPerUnit(targetUnit);
  }

  scaleRows<T extends object>(rows: T[], sourceUnit: string, targetUnit = 'metre'): T[] {
    const factor = this.scaleFactor(sourceUnit, targetUnit);
    return Array.isArray(rows) ? rows.map((row) => this.scaleRow(row, factor)) : [];
  }

  scaleRowsToMeters<T extends object>(rows: T[], sourceUnit: string): T[] {
    return this.scaleRows(rows, sourceUnit, 'metre');
  }

  surfaceUnitFromMeta(meta: Record<string, unknown> | null | undefined, fallbackUnit = 'metre'): string {
    const candidate =
      meta?.['linearUnit'] ||
      meta?.['linear_unit'] ||
      meta?.['heightUnit'] ||
      meta?.['height_unit'] ||
      meta?.['elevationUnit'] ||
      meta?.['elevation_unit'] ||
      meta?.['unit'] ||
      meta?.['units'];
    return this.normalizeUnitName(candidate) || this.normalizeUnitName(fallbackUnit) || 'metre';
  }

  unitConversionNote(sourceUnit: string, targetUnit = 'metre'): string {
    const from = this.unitLabel(sourceUnit);
    const to = this.unitLabel(targetUnit);
    return from === to ? '' : `${from} -> ${to}`;
  }

  projectUnitFromDescription(project: Project | null | undefined): string {
    const desc = String(project?.crs_description || '').toLowerCase();
    const epsg = this.parseEpsgCode(project?.crs_epsg);
    if (/survey\s*foot|us\s*survey\s*foot|surveyft|ftus|usft/.test(desc)) return 'us_survey_foot';
    if (/international\s*foot|international\s*ft/.test(desc)) return 'foot';
    if (/meter|metre/.test(desc)) return 'metre';
    if (epsg && (/^269\d{2}$/.test(String(epsg)) || /^326\d{2}$/.test(String(epsg)) || /^327\d{2}$/.test(String(epsg)) || epsg === 3857)) {
      return 'metre';
    }
    return 'metre';
  }

  async resolveEpsgUnitInfo(epsg: number | string | null | undefined): Promise<CrsUnitInfo> {
    const code = this.parseEpsgCode(epsg);
    if (!code) {
      return { epsg: null, unit: 'metre', unit_name: 'metre', meters_per_unit: 1, source: 'default' };
    }
    if (this.cache.has(code)) return this.cache.get(code)!;
    try {
      const info = await this.backend.getCrsUnits(code);
      const normalized = this.normalizeBackendUnitInfo(info);
      this.cache.set(code, normalized);
      return normalized;
    } catch {
      const fallback: CrsUnitInfo = { epsg: code, unit: 'metre', unit_name: 'metre', meters_per_unit: 1, source: 'fallback' };
      this.cache.set(code, fallback);
      return fallback;
    }
  }

  async resolveProjectUnitInfo(project: Project | null | undefined): Promise<CrsUnitInfo> {
    const epsg = this.parseEpsgCode(project?.crs_epsg);
    const storedUnit = this.normalizeUnitName(
      project?.crs_unit ||
      (project as Project & { crs_unit_name?: string; unit?: string; linear_unit?: string })?.crs_unit_name ||
      (project as Project & { unit?: string })?.unit ||
      (project as Project & { linear_unit?: string })?.linear_unit
    );
    const storedMetersPerUnit = Number(
      project?.crs_meters_per_unit ??
      (project as Project & { meters_per_unit?: number })?.meters_per_unit ??
      (project as Project & { metersPerUnit?: number })?.metersPerUnit
    );

    if (storedUnit) {
      return {
        epsg,
        unit: storedUnit,
        unit_name: this.unitLabel(storedUnit),
        meters_per_unit: Number.isFinite(storedMetersPerUnit) ? storedMetersPerUnit : this.metersPerUnit(storedUnit),
        source: 'project',
      };
    }

    if (Number.isFinite(storedMetersPerUnit) && storedMetersPerUnit > 0) {
      const inferredUnit = Math.abs(storedMetersPerUnit - (1200 / 3937)) < 1e-9
        ? 'us_survey_foot'
        : Math.abs(storedMetersPerUnit - 0.3048) < 1e-9
          ? 'foot'
          : 'metre';
      return {
        epsg,
        unit: inferredUnit,
        unit_name: this.unitLabel(inferredUnit),
        meters_per_unit: storedMetersPerUnit,
        source: 'project',
      };
    }

    try {
      return await this.resolveEpsgUnitInfo(epsg);
    } catch {
      const unit = this.projectUnitFromDescription(project);
      return {
        epsg,
        unit,
        unit_name: this.unitLabel(unit),
        meters_per_unit: this.metersPerUnit(unit),
        source: 'local',
      };
    }
  }

  formatProjectLabel(project: Project | null | undefined): string {
    if (!project) return '—';
    const epsg = this.parseEpsgCode(project.crs_epsg);
    const desc = String(project.crs_description || '').trim();
    const unitLabel = project.crs_unit ? ` · ${this.unitLabel(project.crs_unit)}` : '';
    if (desc && epsg) return `${desc} (EPSG:${epsg})${unitLabel}`;
    if (desc) return `${desc}${unitLabel}`;
    if (epsg) return `EPSG:${epsg}${unitLabel}`;
    return '—';
  }

  private scaleRow<T extends object>(row: T, factor: number): T {
    if (!row || typeof row !== 'object') return row;
    const out = { ...row } as Record<string, unknown>;
    [
      'northing',
      'easting',
      'elevation',
      'verticalPrecision',
      'vertical_precision',
      'horizontalPrecision',
      'horizontal_precision',
      'surfaceElev',
      'surface_elev',
      'z_checkpoint',
    ].forEach((key) => {
      if (out[key] === null || out[key] === undefined || out[key] === '') return;
      const value = Number(out[key]);
      if (Number.isFinite(value)) out[key] = value * factor;
    });
    return out as T;
  }

  private normalizeBackendUnitInfo(info: CrsUnitInfo): CrsUnitInfo {
    const unit = this.normalizeUnitName(info?.unit || info?.unit_name) || 'metre';
    const metersPer = Number(info?.meters_per_unit);
    return {
      ...info,
      epsg: this.parseEpsgCode(info?.epsg),
      unit,
      unit_name: this.unitLabel(unit),
      meters_per_unit: Number.isFinite(metersPer) ? metersPer : this.metersPerUnit(unit),
      source: info?.source || 'backend',
    };
  }
}
