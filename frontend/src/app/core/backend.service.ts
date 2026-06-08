import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { AppSession, AppStateSnapshot, CrsUnitInfo, SampleRequest, SampleResponse } from './models';

export interface BackendHealth {
  status?: string;
  backend?: string;
  version?: string;
  supports_point_surfaces?: boolean;
  point_surface_extensions?: string[];
  database?: {
    available?: boolean;
    dialect?: string;
    driver?: string;
    error?: string;
    counts?: Record<string, number>;
  };
}

export interface LoginResponse {
  token: string;
  user: AppSession;
}

@Injectable({ providedIn: 'root' })
export class BackendService {
  private readonly sessionKey = 'lidar_session';

  constructor(private readonly http: HttpClient) {}

  private baseUrl(): string {
    return localStorage.getItem('lidar_backend_url')?.trim() || environment.apiBaseUrl;
  }

  private token(): string {
    const raw = sessionStorage.getItem(this.sessionKey) || localStorage.getItem(this.sessionKey);
    if (!raw) return '';
    try {
      return String((JSON.parse(raw) as AppSession).token || '');
    } catch {
      return '';
    }
  }

  private authOptions(): { headers: Record<string, string> } {
    const token = this.token();
    return token ? { headers: { Authorization: `Bearer ${token}` } } : { headers: {} };
  }

  async health(): Promise<BackendHealth> {
    return firstValueFrom(this.http.get<BackendHealth>(`${this.baseUrl()}/health`));
  }

  async login(email: string, password: string): Promise<LoginResponse> {
    return firstValueFrom(this.http.post<LoginResponse>(`${this.baseUrl()}/auth/login`, { email, password }));
  }

  async me(): Promise<AppSession> {
    return firstValueFrom(this.http.get<AppSession>(`${this.baseUrl()}/auth/me`, this.authOptions()));
  }

  async getState(): Promise<AppStateSnapshot> {
    return firstValueFrom(this.http.get<AppStateSnapshot>(`${this.baseUrl()}/state`, this.authOptions()));
  }

  async putState(snapshot: AppStateSnapshot): Promise<AppStateSnapshot> {
    return firstValueFrom(this.http.put<AppStateSnapshot>(`${this.baseUrl()}/state`, snapshot, this.authOptions()));
  }

  async getCrsUnits(epsg: number | string): Promise<CrsUnitInfo> {
    const code = Number(epsg);
    const params = new HttpParams().set('epsg', String(code));
    return firstValueFrom(this.http.get<CrsUnitInfo>(`${this.baseUrl()}/crs-units`, { params }));
  }

  async uploadSurface(file: File): Promise<{ surface_path: string; filename: string; stored_name: string }> {
    const form = new FormData();
    form.append('file', file);
    return firstValueFrom(this.http.post<{ surface_path: string; filename: string; stored_name: string }>(`${this.baseUrl()}/upload-surface`, form, this.authOptions()));
  }

  async sampleSurface(request: SampleRequest): Promise<SampleResponse> {
    return firstValueFrom(this.http.post<SampleResponse>(`${this.baseUrl()}/sample`, request, this.authOptions()));
  }
}
