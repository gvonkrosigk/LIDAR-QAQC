export type UserRole = 'admin' | 'manager' | 'analyst' | 'viewer';

export interface User {
  id: string;
  email: string;
  password?: string;
  full_name: string;
  role: UserRole;
  permissions?: string[] | null;
  initials: string;
  org_unit?: string | null;
  pls_number?: string | null;
  is_active?: boolean;
  created_at: string;
  updated_at?: string;
}

export interface Team {
  id: string;
  name: string;
  description?: string;
  created_by?: string;
  created_at: string;
  updated_at?: string;
}

export interface Project {
  id: string;
  name: string;
  description?: string;
  team_id?: string | null;
  created_by?: string;
  status: 'active' | 'archived';
  crs_epsg: number | string;
  crs_description?: string;
  crs_unit?: string;
  crs_meters_per_unit?: number;
  created_at: string;
  updated_at?: string;
}

export interface Surface {
  id: string;
  name: string;
  project_id: string;
  source_path: string;
  source_type?: 'upload' | 's3' | 'gcs' | 'network';
  format?: string;
  registered_by?: string;
  surface_parsed_rows?: CheckpointRow[];
  surface_parsed_meta?: Record<string, unknown>;
  surface_parsed_format?: string;
  created_at: string;
  updated_at?: string;
}

export interface CheckpointSet {
  id: string;
  name: string;
  project_id: string;
  point_count: number;
  has_vp_field?: boolean;
  has_hp_field?: boolean;
  source_name?: string;
  created_by?: string;
  uploaded_by?: string;
  created_at: string;
  updated_at?: string;
}

export interface CheckpointRow {
  id?: string;
  set_id?: string;
  created_at?: string;
  updated_at?: string;
  point: string;
  point_raw?: string;
  point_label?: string;
  northing: number;
  easting: number;
  elevation: number;
  code?: string;
  verticalPrecision?: number;
  vertical_precision?: number;
  horizontalPrecision?: number;
  horizontal_precision?: number;
  attrs?: Record<string, string>;
  surfaceElev?: number | null;
  samplingStatus?: string | null;
}

export interface Run {
  id: string;
  name: string;
  project_id: string;
  project_name?: string;
  surface_id?: string;
  surface_name?: string;
  checkpoint_set_id?: string;
  checkpoint_set_name?: string;
  crs?: string;
  interp_method?: string;
  nodata_handling?: string;
  status: 'pending' | 'running' | 'complete' | 'failed';
  ql_tier?: string;
  verdict?: 'PASS' | 'FAIL' | string;
  n_points?: number;
  bias_m?: number;
  rmsez_m?: number;
  rmsez_cm?: number;
  rmsez_weighted_m?: number;
  stddev_m?: number;
  p95lin_m?: number;
  p95emp_m?: number;
  p95_m?: number;
  skewness?: number;
  outlier_count?: number;
  warn_count?: number;
  void_count?: number;
  created_by?: string;
  created_at: string;
  completed_at?: string;
  error_message?: string;
  notes?: string;
  sampling_mode?: string;
}

export interface ResidualRow {
  id: string;
  run_id: string;
  created_at?: string;
  updated_at?: string;
  point: string;
  point_raw?: string;
  point_label?: string;
  northing: number;
  easting: number;
  z_checkpoint: number;
  surface_elev: number | null;
  residual_m: number | null;
  vertical_precision?: number;
  code?: string;
  outlier_flag?: 'ok' | 'warn_2s' | 'outlier_3s' | 'void' | string;
}

export interface ReportRecord {
  id: string;
  run_id: string;
  report_type?: string;
  storage_path?: string;
  generated_by?: string;
  signed_by?: string;
  signed_at?: string;
  pls_number?: string;
  is_certified?: boolean;
  created_at: string;
  updated_at?: string;
}

export interface AuditEntry {
  id: string;
  user_id?: string;
  user_email?: string;
  ip_address?: string;
  action: string;
  resource_type?: string;
  resource_id?: string;
  payload?: Record<string, unknown>;
  success?: boolean;
  project_id?: string;
  created_at: string;
}

export interface AppSession {
  userId: string;
  email: string;
  full_name: string;
  role: UserRole;
  permissions?: string[] | null;
  initials: string;
  pls_number?: string | null;
  loginAt: string;
  token?: string;
}

export interface Bounds {
  min_x: number;
  max_x: number;
  min_y: number;
  max_y: number;
  min_z?: number;
  max_z?: number;
  count?: number;
}

export interface CrsUnitInfo {
  epsg: number | null;
  unit: string;
  unit_name: string;
  meters_per_unit: number;
  name?: string;
  description?: string;
  source?: string;
}

export interface SamplePoint {
  x: number;
  y: number;
}

export interface SampleRequest {
  surface_path: string;
  source_type?: string;
  surface_format?: string;
  interp_method?: string;
  coords: SamplePoint[];
  src_crs?: string;
  project_epsg?: number | null;
  nodata_handling?: string;
}

export interface SampleResponse {
  samples: Array<{ surfaceElev: number | null; status: string }>;
  surface_bounds?: Bounds | null;
  query_bounds?: Bounds | null;
  unit_note?: string | null;
  project_unit?: string | null;
  surface_xy_unit?: string | null;
  surface_z_unit?: string | null;
  backend?: string;
}

export interface AppStateSnapshot {
  users: User[];
  teams: Team[];
  projects: Project[];
  surfaces: Surface[];
  cp_sets: CheckpointSet[];
  checkpoints: CheckpointRow[];
  qa_runs: Run[];
  run_residuals: ResidualRow[];
  reports: ReportRecord[];
  audit_log: AuditEntry[];
}
