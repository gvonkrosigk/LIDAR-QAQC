import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { LocalDbService } from '../../core/local-db.service';
import { AuditEntry } from '../../core/models';

@Component({
  selector: 'app-audit',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="page">
      <div class="panel">
        <div class="panel-header">
          <span class="panel-tag">Administration</span>
          <span class="panel-title">Audit Log</span>
        </div>
        <div class="panel-body">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>User</th>
                  <th>Action</th>
                  <th>Resource</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let entry of audit">
                  <td class="mono">{{ entry.created_at | date:'yyyy-MM-dd HH:mm' }}</td>
                  <td>{{ entry.user_email || entry.user_id || '—' }}</td>
                  <td class="mono">{{ entry.action }}</td>
                  <td>{{ entry.resource_type || '—' }} {{ entry.resource_id || '' }}</td>
                </tr>
                <tr *ngIf="audit.length === 0">
                  <td colspan="4" class="muted">No audit entries found.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class AuditComponent implements OnInit {
  audit: AuditEntry[] = [];

  constructor(private readonly db: LocalDbService) {}

  ngOnInit(): void {
    this.audit = this.db.audit.recent(50);
  }
}
