import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { QueryResultRow } from 'pg';
import { appConfig } from '../../config/app.config';
import { DatabaseService } from '../../database/database.service';
import { EntitlementService } from './entitlement.service';

interface RetentionProjectRow extends QueryResultRow {
  id: string;
  organization_id: string;
  data_retention_days: number;
}

@Injectable()
export class RetentionService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RetentionService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly database: DatabaseService,
    private readonly entitlements: EntitlementService
  ) {}

  onApplicationBootstrap() {
    const configured = Number(process.env.RETENTION_SWEEP_INTERVAL_MS ?? 21_600_000);
    const interval = Number.isFinite(configured) ? Math.max(configured, 60_000) : 21_600_000;
    this.timer = setInterval(() => void this.database.runExclusive('billing.retention-sweep', () => this.runSweep()).catch((error) => {
      this.logger.error('Retention sweep failed.', error instanceof Error ? error.stack : error);
    }), interval);
    this.timer.unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async runSweep() {
    const projects = await this.database.query<RetentionProjectRow>(`
      SELECT id, organization_id, data_retention_days FROM projects ORDER BY created_at
    `);
    let deletedEvents = 0;

    for (const project of projects.rows) {
      const retentionDays = await this.effectiveRetentionDays(project);
      deletedEvents += await this.database.transaction(async (client) => {
        // The forced SELECT policy hides expired rows from normal Cloud queries.
        // This transaction-local, server-only flag lets the retention worker see
        // those rows solely for physical deletion.
        await client.query("SELECT set_config('traceiq.retention_sweep', 'on', true)");
        let projectDeleted = 0;
        // Bound each sweep so one large tenant cannot monopolize the worker.
        for (let batch = 0; batch < 20; batch += 1) {
          const result = await client.query(`
            DELETE FROM events
            WHERE id IN (
              SELECT id FROM events
              WHERE project_id = $1 AND occurred_at < now() - ($2::int * interval '1 day')
              ORDER BY occurred_at
              LIMIT 1000
            )
          `, [project.id, retentionDays]);
          const count = result.rowCount ?? 0;
          projectDeleted += count;
          if (count < 1000) break;
        }

        // Clean up expired observability logs
        for (let batch = 0; batch < 20; batch += 1) {
          const result = await client.query(`
            DELETE FROM observability_logs
            WHERE id IN (
              SELECT id FROM observability_logs
              WHERE project_id = $1 AND timestamp < now() - ($2::int * interval '1 day')
              ORDER BY timestamp
              LIMIT 1000
            )
          `, [project.id, retentionDays]);
          const count = result?.rowCount ?? 0;
          projectDeleted += count;
          if (count < 1000) break;
        }

        // Request records (and any captured payloads) follow the same window.
        for (let batch = 0; batch < 20; batch += 1) {
          const result = await client.query(`
            DELETE FROM api_requests
            WHERE id IN (
              SELECT id FROM api_requests
              WHERE project_id = $1 AND occurred_at < now() - ($2::int * interval '1 day')
              ORDER BY occurred_at
              LIMIT 1000
            )
          `, [project.id, retentionDays]);
          const count = result?.rowCount ?? 0;
          projectDeleted += count;
          if (count < 1000) break;
        }

        // Findings not seen again within the window go too. Their number per project is capped.
        const findings = await client.query(`
          DELETE FROM security_findings
          WHERE project_id = $1 AND last_seen_at < now() - ($2::int * interval '1 day')
        `, [project.id, retentionDays]);
        projectDeleted += findings?.rowCount ?? 0;

        return projectDeleted;
      });
    }

    if (deletedEvents > 0) this.logger.log(`Retention sweep deleted ${deletedEvents} expired records (events, logs, requests & security findings).`);
    return { projectsScanned: projects.rows.length, deletedEvents };
  }

  private async effectiveRetentionDays(project: RetentionProjectRow) {
    if (appConfig.deploymentMode === 'self_hosted') {
      return Math.max(1, Number(project.data_retention_days) || 365);
    }
    const snapshot = await this.entitlements.getSnapshot(project.organization_id);
    return Math.max(1, snapshot.limits.retentionDays ?? 30);
  }
}
