import { CheckpointRow, Run } from './models';

export function formatLegacyDate(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatLegacyDatetime(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

export function timeAgo(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const diffMs = Date.now() - date.getTime();
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diffMs < minute) return 'just now';
  if (diffMs < hour) return `${Math.floor(diffMs / minute)}m ago`;
  if (diffMs < day) return `${Math.floor(diffMs / hour)}h ago`;
  return `${Math.floor(diffMs / day)}d ago`;
}

export function statusBadgeClass(status?: string): string {
  switch (String(status || '').toLowerCase()) {
    case 'complete':
      return 'badge-green';
    case 'running':
      return 'badge-teal';
    case 'failed':
      return 'badge-red';
    case 'pending':
    case 'archived':
      return 'badge-gray';
    case 'active':
      return 'badge-green';
    default:
      return 'badge-gray';
  }
}

export function statusBadgeLabel(status?: string): string {
  switch (String(status || '').toLowerCase()) {
    case 'complete':
      return '● Complete';
    case 'running':
      return '⟳ Running';
    case 'pending':
      return '○ Pending';
    case 'failed':
      return '✗ Failed';
    case 'active':
      return 'Active';
    case 'archived':
      return 'Archived';
    default:
      return String(status || '—');
  }
}

export function qlBadgeClass(tier?: string | null): string {
  switch (String(tier || '').toUpperCase()) {
    case 'QL0':
      return 'badge-green';
    case 'QL1/2':
      return 'badge-blue';
    case 'QL3':
      return 'badge-amber';
    case 'FAIL':
    default:
      return 'badge-red';
  }
}

export function qlTierLabel(tier?: string | null): string {
  return tier || '—';
}

export function runVerdict(run: Pick<Run, 'status' | 'ql_tier'> & { verdict?: string | null }): 'PASS' | 'FAIL' | '' {
  const verdict = String(run.verdict || '').trim().toUpperCase();
  if (verdict === 'PASS' || verdict === 'FAIL') return verdict;
  if (String(run.status || '').toLowerCase() !== 'complete') return '';
  return String(run.ql_tier || '').toUpperCase() === 'FAIL' ? 'FAIL' : 'PASS';
}

export function sourceTypeLabel(value?: string | null): string {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 's3') return 'S3';
  if (raw === 'gcs') return 'GCS';
  if (raw === 'network') return 'NETWORK';
  return 'UPLOAD';
}

export function sourceTypeIcon(value?: string | null): string {
  const raw = String(value || '').trim().toLowerCase();
  switch (raw) {
    case 's3':
      return '☁';
    case 'gcs':
      return '◎';
    case 'network':
      return '🗄';
    case 'upload':
    default:
      return '⬆';
  }
}

export function isSyntheticPointLabel(value?: string | null): boolean {
  return /^PT\d+$/i.test(String(value || '').trim());
}

export function isLegacyCheckpointSetRows(rows: CheckpointRow[]): boolean {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  let seen = 0;
  let synthetic = 0;
  rows.forEach((row) => {
    const label = String(row?.point_raw || row?.point_label || row?.point || '').trim();
    if (!label) return;
    seen += 1;
    if (isSyntheticPointLabel(label)) synthetic += 1;
  });
  return seen > 0 && synthetic === seen;
}

export function outlierBadgeLabel(flag?: string | null): string {
  switch (String(flag || 'void').toLowerCase()) {
    case 'ok':
      return 'OK';
    case 'warn_2s':
      return 'WARN 2σ';
    case 'outlier_3s':
      return 'OUTLIER 3σ';
    case 'void':
    default:
      return 'VOID';
  }
}

export function firstName(value?: string | null): string {
  const text = String(value || '').trim();
  if (!text) return '—';
  return text.split(/\s+/)[0];
}
