import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { DashboardUser } from '../auth/auth.service';
import { ProjectsService } from '../projects/projects.service';
import { RequestsService } from '../requests/requests.service';
import { isDetectionEnabled } from './detection.service';
import { FindingSeverity, RULES, RuleDefinition, RuleId, RuleRequirement, SEVERITY_RANK } from './detection-rules';

type StoredFindingStatus = 'open' | 'resolved' | 'ignored';
/** A resolved finding that was seen again is reported as `regressed`. */
export type FindingStatus = StoredFindingStatus | 'regressed';

const STORED_STATUSES: readonly string[] = ['open', 'resolved', 'ignored'];
const STATUS_FILTERS: readonly string[] = ['all', 'open', 'regressed', 'resolved', 'ignored'];
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export interface FindingsQuery {
  projectId?: string;
  /** `open` includes regressed findings. Defaults to `all`. */
  status?: string;
  severity?: string;
  rule?: string;
  limit?: string;
  offset?: string;
}

export interface UpdateFindingRequest {
  projectId?: string;
  status?: unknown;
}

interface FindingRow {
  [column: string]: unknown;
  id: string;
  source: 'passive' | 'active';
  ruleId: string;
  severity: FindingSeverity;
  status: FindingStatus;
  service: string | null;
  method: string | null;
  route: string | null;
  evidence: Record<string, unknown>;
  sampleRequestId: string | null;
  occurrences: number;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
}

const STATUS_SQL = `CASE WHEN status = 'resolved' AND last_seen_at > resolved_at THEN 'regressed' ELSE status END`;
const SEVERITY_SQL = `CASE severity ${Object.entries(SEVERITY_RANK).map(([name, rank]) => `WHEN '${name}' THEN ${rank}`).join(' ')} END`;
const COLUMNS = `
  id, source, rule_id AS "ruleId", severity, ${STATUS_SQL} AS status,
  service, method, route, evidence, sample_request_id AS "sampleRequestId",
  occurrences::float8 AS occurrences,
  first_seen_at AS "firstSeenAt", last_seen_at AS "lastSeenAt", resolved_at AS "resolvedAt"`;

@Injectable()
export class FindingsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly projects: ProjectsService,
    private readonly requests: RequestsService
  ) {}

  /** Findings for a project, most severe first, plus which checks can currently run. */
  async list(user: DashboardUser, query: FindingsQuery) {
    const status = this.oneOf('status', query.status, STATUS_FILTERS) ?? 'all';
    const severity = this.oneOf('severity', query.severity, Object.keys(SEVERITY_RANK));
    const rule = this.oneOf('rule', query.rule, Object.keys(RULES));
    const limit = Math.max(1, Math.min(this.wholeNumber('limit', query.limit, DEFAULT_LIMIT), MAX_LIMIT));
    const offset = this.wholeNumber('offset', query.offset, 0);
    const counts = { all: 0, open: 0, regressed: 0, resolved: 0, ignored: 0 };
    const severityCounts = { critical: 0, high: 0, medium: 0, low: 0 };

    const project = await this.projects.resolveActiveProject(user, query.projectId);
    if (!project) return { project: null, detectionEnabled: false, findings: [], total: 0, counts, severityCounts, checks: [] };

    const listed = await this.database.query<FindingRow>(
      `SELECT * FROM (SELECT ${COLUMNS} FROM security_findings WHERE project_id = $1) f
       WHERE ($2::text = 'all' OR status = $2 OR ($2 = 'open' AND status = 'regressed'))
         AND ($3::text IS NULL OR severity = $3)
         AND ($4::text IS NULL OR "ruleId" = $4)
       ORDER BY ${SEVERITY_SQL} DESC, "lastSeenAt" DESC, id
       LIMIT $5 OFFSET $6`,
      [project.id, status, severity, rule, limit, offset]
    );
    const counted = await this.database.query<{ status: FindingStatus; severity: FindingSeverity; ruleId: string; total: number }>(
      `SELECT ${STATUS_SQL} AS status, severity, rule_id AS "ruleId", count(*)::int AS total
       FROM security_findings WHERE project_id = $1 GROUP BY 1, 2, 3`,
      [project.id]
    );
    let total = 0;
    for (const row of counted.rows) {
      counts[row.status] += row.total;
      counts.all += row.total;
      const inStatus = status === 'all' || row.status === status || (status === 'open' && row.status === 'regressed');
      if (!inStatus || (rule && row.ruleId !== rule)) continue;
      // Severity counts ignore the severity filter, so each one says what choosing it would show.
      severityCounts[row.severity] += row.total;
      if (!severity || row.severity === severity) total += row.total;
    }
    // "Open" includes regressions, as it does for error issues: they need attention again.
    counts.open += counts.regressed;

    return {
      project,
      detectionEnabled: isDetectionEnabled(project.id),
      findings: listed.rows.map(describe),
      /** How many findings match the filters, across every page. */
      total,
      counts,
      severityCounts,
      checks: await this.checks(project.id)
    };
  }

  async get(user: DashboardUser, id: string, projectId?: string) {
    const project = await this.projects.requireActiveProject(user, projectId);
    const result = await this.database.query<FindingRow>(
      `SELECT ${COLUMNS} FROM security_findings WHERE project_id = $1 AND id = $2`,
      [project.id, id]
    );
    if (!result.rows[0]) throw new NotFoundException('Security finding not found.');
    return { finding: describe(result.rows[0]) };
  }

  /** Resolves, ignores or reopens a finding. Any project member may triage. */
  async update(user: DashboardUser, id: string, body: UpdateFindingRequest) {
    const project = await this.projects.requireWritableProject(user, body.projectId);
    if (typeof body.status !== 'string' || !STORED_STATUSES.includes(body.status)) {
      throw new BadRequestException(`status must be one of: ${STORED_STATUSES.join(', ')}.`);
    }
    const result = await this.database.query<FindingRow>(
      `UPDATE security_findings SET
         status = $3,
         resolved_at = CASE WHEN $3 = 'resolved' THEN now() END,
         updated_by_user_id = $4,
         updated_at = now()
       WHERE project_id = $1 AND id = $2
       RETURNING ${COLUMNS}`,
      [project.id, id, body.status, user.id]
    );
    if (!result.rows[0]) throw new NotFoundException('Security finding not found.');
    return { finding: describe(result.rows[0]) };
  }

  /**
   * Every rule, and whether the project sends the data it needs. `requires` names what is
   * missing first: `server` when the rule needs a server SDK and none has sent requests lately.
   */
  private async checks(projectId: string) {
    const capture = await this.requests.captureSettingsFor(projectId);
    const available = {
      metadata: true,
      headers: Boolean(capture?.enabled && capture.captureHeaders),
      bodies: Boolean(capture?.enabled && capture.captureBodies)
    };
    const state = await this.database.query<{ hasServer: boolean }>(
      `SELECT COALESCE(server_seen_at > now() - interval '30 days', false) AS "hasServer"
       FROM security_detection_state WHERE project_id = $1`,
      [projectId]
    );
    // Before the first run nothing is known, so nothing is reported as missing.
    const browserOnly = state.rows[0]?.hasServer === false;
    return Object.entries(RULES as Record<RuleId, RuleDefinition>).map(([id, rule]) => {
      const needsServer = browserOnly && !rule.browser;
      const requires: RuleRequirement | 'server' = needsServer ? 'server' : rule.requires;
      return { id, title: rule.title, requires, active: !needsServer && available[rule.requires] };
    });
  }

  private oneOf(name: string, value: string | undefined, allowed: readonly string[]): string | null {
    if (!value) return null;
    if (allowed.includes(value)) return value;
    throw new BadRequestException(`${name} must be one of: ${allowed.join(', ')}.`);
  }

  private wholeNumber(name: string, value: string | undefined, fallback: number): number {
    if (value === undefined || value === '') return fallback;
    if (!/^\d{1,6}$/.test(value)) throw new BadRequestException(`${name} must be a whole number.`);
    return Number(value);
  }
}

function describe(row: FindingRow) {
  const rule: RuleDefinition | undefined = RULES[row.ruleId as RuleId];
  return {
    ...row,
    title: rule?.title ?? row.ruleId,
    description: rule?.description ?? '',
    fix: rule?.fix ?? ''
  };
}
