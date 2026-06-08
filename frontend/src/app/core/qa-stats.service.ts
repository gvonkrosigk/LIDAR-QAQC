import { Injectable } from '@angular/core';
import { CheckpointRow, ResidualRow, SampleResponse } from './models';

export interface QaStats {
  error?: string;
  n: number;
  validCount?: number;
  voidCount: number;
  residuals: ResidualRow[];
  bias: number;
  rmse: number;
  rmse_cm: number;
  wrmse: number | null;
  wrmse_cm: number | null;
  hasWeighted: boolean;
  sigma: number;
  sigma2: number;
  sigma3: number;
  p95lin: number;
  p95emp: number;
  resMin: number;
  resMax: number;
  resRange: number;
  resMedian: number;
  warnCount: number;
  outlierCount: number;
  skew?: number;
  kurt?: number;
  bins?: Array<{ from: number; to: number; count: number }>;
  ql: {
    tier: 'QL0' | 'QL1/2' | 'QL3' | 'FAIL';
  };
}

@Injectable({ providedIn: 'root' })
export class QaStatsService {
  buildResiduals(checkpoints: CheckpointRow[], samples: SampleResponse['samples']): ResidualRow[] {
    return checkpoints.map((cp, index) => {
      const sample = samples[index];
      const surfaceElev = sample?.surfaceElev ?? null;
      const residual_m = surfaceElev != null ? (surfaceElev - cp.elevation) : null;
      const flag: ResidualRow['outlier_flag'] = surfaceElev == null
        ? 'void'
        : 'ok';
      const point = String(cp.point_raw || cp.point_label || cp.point || `PT${index + 1}`).trim() || `PT${index + 1}`;
      return {
        id: '',
        run_id: '',
        point,
        point_raw: point,
        northing: cp.northing,
        easting: cp.easting,
        z_checkpoint: cp.elevation,
        surface_elev: surfaceElev,
        residual_m,
        vertical_precision: cp.verticalPrecision ?? cp.vertical_precision ?? 0,
        code: cp.code || '',
        outlier_flag: flag,
      };
    });
  }

  compute(checkpoints: CheckpointRow[], samples: SampleResponse['samples']): QaStats {
    const residuals = this.buildResiduals(checkpoints, samples);
    const valid = residuals.filter((row) => row.surface_elev != null && row.residual_m != null);
    const dz = valid.map((row) => row.residual_m as number);
    const precisions = valid.map((row) => Number(row.vertical_precision ?? 0) || 0);
    const n = valid.length;
    const voidCount = residuals.length - valid.length;

    if (n < 3) {
      return {
        error: `Minimum 3 checkpoints with sampled surface elevations required. Found ${n} of ${checkpoints.length} checkpoints with a surface sample (${voidCount} void). Check the selected surface, CRS, and file path.`,
        n,
        validCount: n,
        voidCount,
        residuals,
        bias: 0,
        rmse: 0,
        rmse_cm: 0,
        wrmse: null,
        wrmse_cm: null,
        hasWeighted: false,
        sigma: 0,
        sigma2: 0,
        sigma3: 0,
        p95lin: 0,
        p95emp: 0,
        resMin: 0,
        resMax: 0,
        resRange: 0,
        resMedian: 0,
        warnCount: 0,
        outlierCount: 0,
        skew: 0,
        kurt: 0,
        bins: [],
        ql: { tier: 'FAIL' },
      };
    }

    const bias = dz.reduce((sum, value) => sum + value, 0) / dz.length;
    const rmse = Math.sqrt(dz.reduce((sum, value) => sum + (value ** 2), 0) / dz.length);
    const variance = dz.length > 1
      ? dz.reduce((sum, value) => sum + ((value - bias) ** 2), 0) / (dz.length - 1)
      : 0;
    const sigma = Math.sqrt(variance);
    const sigma2 = sigma * 2;
    const sigma3 = sigma * 3;
    const sorted = [...dz].sort((a, b) => a - b);
    const absSorted = [...dz].map((value) => Math.abs(value)).sort((a, b) => a - b);
    const p95emp = this.percentile(absSorted, 95);
    const p95lin = 1.96 * rmse;
    const resMin = Math.min(...dz);
    const resMax = Math.max(...dz);
    const resRange = resMax - resMin;
    const resMedian = this.percentile(sorted, 50);
    const wrmse = this.weightedRmsez(dz, precisions);
    const skew = this.skewness(dz);
    const kurt = this.kurtosis(dz);

    let warnCount = 0;
    let outlierCount = 0;
    residuals.forEach((row) => {
      if (row.residual_m == null) {
        row.outlier_flag = 'void';
        return;
      }
      const absDz = Math.abs(row.residual_m);
      if (absDz > sigma3) {
        row.outlier_flag = 'outlier_3s';
        outlierCount += 1;
      } else if (absDz > sigma2) {
        row.outlier_flag = 'warn_2s';
        warnCount += 1;
      } else {
        row.outlier_flag = 'ok';
      }
    });

    const rmse_cm = rmse * 100;
    const qlTier = rmse_cm <= 5 ? 'QL0' : rmse_cm <= 10 ? 'QL1/2' : rmse_cm <= 20 ? 'QL3' : 'FAIL';
    const binCount = Math.min(15, Math.max(7, Math.ceil(Math.sqrt(n))));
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
      validCount: n,
      voidCount,
      residuals,
      bias,
      rmse,
      rmse_cm,
      wrmse,
      wrmse_cm: wrmse != null ? wrmse * 100 : null,
      hasWeighted: wrmse != null,
      sigma,
      sigma2,
      sigma3,
      p95lin,
      p95emp,
      resMin,
      resMax,
      resRange,
      resMedian,
      warnCount,
      outlierCount,
      skew,
      kurt,
      bins,
      ql: { tier: qlTier },
    };
  }

  private mean(values: number[]): number {
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  }

  private percentile(sorted: number[], p: number): number {
    if (!sorted.length) return 0;
    if (sorted.length === 1) return sorted[0];
    const idx = (p / 100) * (sorted.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  }

  private skewness(values: number[]): number {
    const n = values.length;
    if (n < 3) return 0;
    const mean = this.mean(values);
    const sigma = this.sampleStdDev(values);
    if (sigma === 0) return 0;
    return (n / ((n - 1) * (n - 2))) * values.reduce((sum, value) => sum + (((value - mean) / sigma) ** 3), 0);
  }

  private kurtosis(values: number[]): number {
    const n = values.length;
    if (n < 4) return 0;
    const mean = this.mean(values);
    const sigma = this.sampleStdDev(values);
    if (sigma === 0) return 0;
    return values.reduce((sum, value) => sum + (((value - mean) / sigma) ** 4), 0) / n - 3;
  }

  private sampleStdDev(values: number[]): number {
    if (values.length < 2) return 0;
    const mean = this.mean(values);
    const variance = values.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / (values.length - 1);
    return Math.sqrt(variance);
  }

  private weightedRmsez(residuals: number[], precisions: number[]): number | null {
    if (!precisions.length || precisions.every((precision) => !precision || precision <= 0)) {
      return null;
    }
    const weights = precisions.map((precision) => (precision > 0 ? 1 / (precision ** 2) : 0));
    const weightedSum = residuals.reduce((sum, residual, index) => sum + (weights[index] * (residual ** 2)), 0);
    const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
    if (weightTotal === 0) return null;
    return Math.sqrt(weightedSum / weightTotal);
  }
}
