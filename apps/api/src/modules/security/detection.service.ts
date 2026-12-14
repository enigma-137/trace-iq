import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService, QueryExecutor } from '../../database/database.service';
import { clientRequestSql } from '../requests/request-capture';
import {
  AUTH_FAILURE_MIN,
  BUCKET_MS,
  CREDENTIAL_HEADERS,
  CapturedSample,
  DetectedFinding,
  EndpointBucket,
  NotFoundBucket,
  PROBE_ROUTE_REGEX,
  PROBING_MIN_KNOWN,
  PROBING_MIN_ROUTES,
  SENSITIVE_ROUTE_REGEX,
  SERVER_ERROR_MIN,
  SEVERITY_RANK,
  SensitiveRouteHit,
  anonymousEndpoints,
  detectEndpointBursts,
  detectExposedRoutes,
  detectInSample,
  detectMissingCredentials,
  detectMissingHeaders,
  detectProbing,
  mergeFindings,
  severityRankSql,
  withoutServerDuplicates
} from './detection-rules';

const TICK_MS = BUCKET_MS;
// Rows become visible when their ingest transaction commits, a moment after their
// received_at, so the newest minute is left for the next run.
const SETTLE_MS = 60_000;
const SLICE_MS = 60 * 60 * 1000;
// How far back a project's first run, or the first run after downtime, looks.
const MAX_LOOKBACK_MS = 24 * 60 * 60 * 1000;
const STATEMENT_TIMEOUT_MS = 15_000;

const SAMPLES_PER_ENDPOINT = 10;
const MAX_SAMPLES = 1_000;
const MAX_ANONYMOUS_SCAN = 5_000;
const MAX_BODY_CHARS = 16_384;
const MAX_HISTORY_LOOKUPS = 25;
const HISTORY_REQUESTS = 200;
// Request paths come from whoever calls the API, so a project's findings are capped.
export const MAX_FINDINGS_PER_PROJECT = 1_000;

const FROM_BROWSER = `COALESCE(${clientRequestSql('r.instrumentation', 'r.session_id')}, false)`;

// Requests in the slice ($1 project, $2 from, $3 to), from any source. received_at
// decides which slice a request belongs to; the occurred_at bounds keep the read on the
// (project_id, occurred_at) index and leave out old requests uploaded late.
const ANY_IN_SLICE = `
  r.project_id = $1
  AND r.received_at >= $2::timestamptz AND r.received_at < $3::timestamptz
  AND r.occurred_at >= $2::timestamptz - interval '1 hour'
  AND r.occurred_at < $3::timestamptz + interval '5 minutes'
  AND lower(COALESCE(r.environment, '')) NOT IN ('development', 'dev', 'local', 'test', 'testing')`;

/** Recorded by a server SDK. Every check runs on these. */
const IN_SLICE = `${ANY_IN_SLICE}
  AND NOT ${FROM_BROWSER}`;

/** Recorded in the browser. These carry no environment, so calls to a developer's machine are told by host. */
const BROWSER_IN_SLICE = `${ANY_IN_SLICE}
  AND ${FROM_BROWSER}
  AND COALESCE(r.host, '') !~* '^(localhost|127[.]|10[.]|192[.]168[.]|\\[::1\\])|[.](localhost|local|test)(:[0-9]+)?$'`;

// Supabase answers a wrong password with 400, not 401.
const REJECTED = `(r.status_code IN (401, 403) OR (r.status_code = 400 AND r.route = '/auth/v1/token'))`;

// On a repeat of a known finding: seen again after it was resolved (the first time only),
// or more severe than it has been. Either one is reported to alerts again.
const REOPENED = `(security_findings.status = 'resolved'
  AND EXCLUDED.last_seen_at > security_findings.resolved_at
  AND security_findings.last_seen_at <= security_findings.resolved_at)`;
const WORSE = `(${severityRankSql('EXCLUDED.severity')} > ${severityRankSql('COALESCE(security_findings.notify_severity, security_findings.severity)')})`;

const BUCKET = `floor(extract(epoch FROM r.received_at) / ${BUCKET_MS / 1000})`;

/**
 * Projects to check, from SECURITY_DETECTION_PROJECTS: comma-separated project ids, or
 * `all`. Unset means detection is off.
 */
export function detectionProjects(raw = process.env.SECURITY_DETECTION_PROJECTS): 'all' | string[] {
  const ids = (raw ?? '').split(',').map((id) => id.trim()).filter(Boolean);
  return ids.some((id) => id.toLowerCase() === 'all') ? 'all' : ids;
}

export function isDetectionEnabled(projectId: string): boolean {
  const projects = detectionProjects();
  return projects === 'all' || projects.includes(projectId);
}

/** Checks newly recorded API requests for security problems every five minutes. */
@Injectable()
export class DetectionService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(DetectionService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly database: DatabaseService) {}

  onApplicationBootstrap(): void {
    if (detectionProjects().length === 0) return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.database.runExclusive('security.passive-detection', () => this.run());
    } catch (error) {
      this.logger.error('Security detection failed.', error instanceof Error ? error.stack : error);
    } finally {
      this.running = false;
    }
  }

  /** Checks every enabled project up to the last complete five-minute bucket. */
  async run(now = new Date()): Promise<void> {
    const until = Math.floor((now.getTime() - SETTLE_MS) / BUCKET_MS) * BUCKET_MS;
    const oldest = until - MAX_LOOKBACK_MS;
    const enabled = detectionProjects();

    const projects = await this.database.query<{ id: string; organizationId: string; processedUntil: Date | null }>(
      `SELECT p.id, p.organization_id AS "organizationId", s.processed_until AS "processedUntil"
       FROM projects p
       LEFT JOIN security_detection_state s ON s.project_id = p.id
       WHERE ($1::text[] IS NULL OR p.id = ANY($1::text[]))
         AND EXISTS (
           SELECT 1 FROM api_requests r
           WHERE r.project_id = p.id AND r.occurred_at >= $2::timestamptz - interval '1 hour'
         )
       ORDER BY s.processed_until NULLS FIRST, p.id`,
      [enabled === 'all' ? null : enabled, new Date(oldest)]
    );

    for (const project of projects.rows) {
      // One project's failure must not stop the others. Its position is not moved, so
      // the same slice is tried again on the next run.
      try {
        let from = Math.max(project.processedUntil ? new Date(project.processedUntil).getTime() : oldest, oldest);
        while (from < until) {
          const to = Math.min(from + SLICE_MS, until);
          await this.processSlice(project, new Date(from), new Date(to));
          from = to;
        }
      } catch (error) {
        this.logger.warn(`Security detection skipped project ${project.id}: ${error instanceof Error ? error.message : error}`);
      }
    }
  }

  private async processSlice(project: { id: string; organizationId: string }, from: Date, to: Date): Promise<void> {
    await this.database.transaction(async (client) => {
      const db = client as unknown as QueryExecutor;
      await db.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`);
      const slice = [project.id, from, to];
      const byId = new Map<string, CapturedSample>();
      for (const sample of [...(await this.samples(db, slice)), ...(await this.anonymousSamples(db, slice))]) {
        byId.set(sample.id, sample);
      }
      const samples = [...byId.values()];
      const bursts = detectEndpointBursts(await this.endpointBuckets(db, slice));
      const browserBursts = detectEndpointBursts(await this.browserEndpointBuckets(db, slice));
      const findings = mergeFindings([
        ...bursts,
        ...withoutServerDuplicates(browserBursts, bursts),
        ...detectProbing(await this.notFoundBuckets(db, slice)),
        ...detectExposedRoutes(await this.sensitiveRouteHits(db, slice)),
        ...samples.flatMap(detectInSample),
        ...detectMissingHeaders(samples),
        ...(await this.missingCredentials(db, project.id, to, samples))
      ]);
      await this.save(db, project, findings);
      await db.query(
        `INSERT INTO security_detection_state (project_id, processed_until, server_seen_at)
         VALUES ($1, $3, (SELECT max(r.occurred_at) FROM api_requests r WHERE ${IN_SLICE}))
         ON CONFLICT (project_id) DO UPDATE SET
           processed_until = EXCLUDED.processed_until,
           server_seen_at = GREATEST(security_detection_state.server_seen_at, EXCLUDED.server_seen_at)`,
        slice
      );
    });
  }

  private endpointBuckets(db: QueryExecutor, slice: unknown[]): Promise<EndpointBucket[]> {
    return this.burstBuckets<EndpointBucket>(db, slice, IN_SLICE, 'r.service');
  }

  /** Browser requests name no service, so the host called stands in for it. */
  private async browserEndpointBuckets(db: QueryExecutor, slice: unknown[]): Promise<EndpointBucket[]> {
    const buckets = await this.burstBuckets<EndpointBucket & { authSessions: number; errorSessions: number }>(
      db,
      slice,
      BROWSER_IN_SLICE,
      'COALESCE(r.service, r.host)'
    );
    return buckets.map(({ authSessions, errorSessions, ...bucket }) => ({ ...bucket, browser: { authSessions, errorSessions } }));
  }

  private async burstBuckets<T extends EndpointBucket>(
    db: QueryExecutor,
    slice: unknown[],
    source: string,
    service: string
  ): Promise<T[]> {
    const auth = `FILTER (WHERE ${REJECTED})`;
    const errors = 'FILTER (WHERE r.status_code BETWEEN 500 AND 599)';
    const result = await db.query<T & Record<string, unknown>>(
      `SELECT ${service} AS service, r.method, r.route,
         count(*)::int AS total,
         count(*) ${auth}::int AS "authFailures",
         min(r.occurred_at) ${auth} AS "authFirst",
         max(r.occurred_at) ${auth} AS "authLast",
         max(r.id) ${auth} AS "authSample",
         count(DISTINCT r.session_id) ${auth}::int AS "authSessions",
         count(*) ${errors}::int AS "serverErrors",
         min(r.occurred_at) ${errors} AS "errorFirst",
         max(r.occurred_at) ${errors} AS "errorLast",
         max(r.id) ${errors} AS "errorSample",
         count(DISTINCT r.session_id) ${errors}::int AS "errorSessions"
       FROM api_requests r
       WHERE ${source}
       GROUP BY ${BUCKET}, ${service}, r.method, r.route
       HAVING count(*) ${auth} >= ${AUTH_FAILURE_MIN} OR count(*) ${errors} >= ${SERVER_ERROR_MIN}`,
      slice
    );
    return result.rows;
  }

  private async notFoundBuckets(db: QueryExecutor, slice: unknown[]): Promise<NotFoundBucket[]> {
    const known = `count(DISTINCT r.route) FILTER (WHERE r.route ~* $4)`;
    const result = await db.query<NotFoundBucket & Record<string, unknown>>(
      `SELECT r.service,
         count(*)::int AS "notFound",
         count(DISTINCT r.route)::int AS routes,
         ${known}::int AS "knownRoutes",
         (array_agg(DISTINCT r.route))[1:10] AS "sampleRoutes",
         min(r.occurred_at) AS first,
         max(r.occurred_at) AS last,
         max(r.id) AS sample
       FROM api_requests r
       WHERE ${IN_SLICE} AND r.status_code = 404
       GROUP BY ${BUCKET}, r.service
       HAVING count(DISTINCT r.route) >= ${PROBING_MIN_ROUTES} OR ${known} >= ${PROBING_MIN_KNOWN}`,
      [...slice, PROBE_ROUTE_REGEX]
    );
    return result.rows;
  }

  private async sensitiveRouteHits(db: QueryExecutor, slice: unknown[]): Promise<SensitiveRouteHit[]> {
    const result = await db.query<SensitiveRouteHit & Record<string, unknown>>(
      `SELECT r.service, r.method, r.route,
         max(r.status_code) AS "statusCode",
         count(*)::int AS count,
         min(r.occurred_at) AS first,
         max(r.occurred_at) AS last,
         max(r.id) AS sample
       FROM api_requests r
       WHERE ${IN_SLICE}
         AND r.status_code BETWEEN 200 AND 299
         AND r.method IN ('GET', 'HEAD')
         AND r.route ~* $4
       GROUP BY r.service, r.method, r.route
       ORDER BY count(*) DESC
       LIMIT 100`,
      [...slice, SENSITIVE_ROUTE_REGEX]
    );
    return result.rows;
  }

  /** The newest few captured requests for each endpoint and status class. */
  private samples(db: QueryExecutor, slice: unknown[]): Promise<CapturedSample[]> {
    return this.pickSamples(
      db,
      `SELECT r.id, r.occurred_at, r.service, r.method, r.route, r.status_code
       FROM api_requests r
       WHERE ${IN_SLICE} AND r.capture_state IN ('captured', 'redacted')`,
      slice
    );
  }

  /**
   * Successful requests that carried no common credential header. Selected on purpose:
   * one anonymous request among thousands of signed-in ones would rarely be sampled.
   */
  private anonymousSamples(db: QueryExecutor, slice: unknown[]): Promise<CapturedSample[]> {
    return this.pickSamples(
      db,
      `SELECT * FROM (
         SELECT r.id, r.occurred_at, r.service, r.method, r.route, r.status_code,
           r.payload #> '{request,headers}' AS headers
         FROM api_requests r
         WHERE ${IN_SLICE}
           AND r.capture_state IN ('captured', 'redacted')
           AND r.status_code BETWEEN 200 AND 299
           AND r.user_id IS NULL
         ORDER BY r.occurred_at DESC
         LIMIT ${MAX_ANONYMOUS_SCAN}
       ) recent
       WHERE jsonb_typeof(headers) = 'object' AND NOT headers ?| $4::text[]`,
      [...slice, ['cookie', ...CREDENTIAL_HEADERS]]
    );
  }

  private async pickSamples(db: QueryExecutor, candidates: string, values: unknown[]): Promise<CapturedSample[]> {
    const result = await db.query<CapturedSample & Record<string, unknown>>(
      `WITH candidates AS (${candidates}),
       ranked AS (
         SELECT id, row_number() OVER (
           PARTITION BY service, method, route, status_code / 100
           ORDER BY occurred_at DESC
         ) AS position
         FROM candidates
       ),
       picked AS (
         SELECT id FROM ranked WHERE position <= ${SAMPLES_PER_ENDPOINT} ORDER BY position, id LIMIT ${MAX_SAMPLES}
       )
       SELECT r.id, r.occurred_at AS "occurredAt", r.service, r.method, r.route,
         r.status_code AS "statusCode", r.user_id AS "userId",
         NULLIF(r.payload #> '{request,headers}', 'null'::jsonb) AS "requestHeaders",
         NULLIF(r.payload #> '{response,headers}', 'null'::jsonb) AS "responseHeaders",
         NULLIF(r.payload #> '{request,query}', 'null'::jsonb) AS query,
         r.payload #>> '{response,body,contentType}' AS "responseType",
         CASE WHEN r.status_code >= 400 THEN left(r.payload #>> '{response,body,value}', ${MAX_BODY_CHARS}) END AS "errorBody"
       FROM picked JOIN api_requests r ON r.id = picked.id`,
      values
    );
    return result.rows;
  }

  private async missingCredentials(
    db: QueryExecutor,
    projectId: string,
    to: Date,
    samples: CapturedSample[]
  ): Promise<DetectedFinding[]> {
    const out: DetectedFinding[] = [];
    for (const endpoint of anonymousEndpoints(samples).slice(0, MAX_HISTORY_LOOKUPS)) {
      const history = await db.query<{ headers: Record<string, unknown> }>(
        `SELECT r.payload #> '{request,headers}' AS headers
         FROM api_requests r
         WHERE r.project_id = $1 AND r.route = $2 AND r.method = $3 AND r.service IS NOT DISTINCT FROM $4
           AND r.occurred_at >= $5::timestamptz - interval '24 hours' AND r.occurred_at < $5::timestamptz
           AND r.status_code BETWEEN 200 AND 299
           AND r.capture_state IN ('captured', 'redacted')
           AND jsonb_typeof(r.payload #> '{request,headers}') = 'object'
           AND NOT COALESCE(${clientRequestSql('r.instrumentation', 'r.session_id')}, false)
         ORDER BY r.occurred_at DESC
         LIMIT ${HISTORY_REQUESTS}`,
        [projectId, endpoint.route, endpoint.method, endpoint.service, to]
      );
      const found = detectMissingCredentials(endpoint, history.rows.map((row) => row.headers));
      if (found) out.push(found);
    }
    return out;
  }

  /** Adds new findings and counts repeats of known ones. Status is left to people. */
  private async save(
    db: QueryExecutor,
    project: { id: string; organizationId: string },
    findings: DetectedFinding[]
  ): Promise<void> {
    if (findings.length === 0) return;
    const existing = await db.query<{ fingerprint: string }>(
      'SELECT fingerprint FROM security_findings WHERE project_id = $1',
      [project.id]
    );
    const known = new Set(existing.rows.map((row) => row.fingerprint));
    let room = MAX_FINDINGS_PER_PROJECT - known.size;
    const bySeverity = [...findings].sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);

    for (const item of bySeverity) {
      if (!known.has(item.fingerprint)) {
        if (room <= 0) continue;
        room -= 1;
      }
      await db.query(
        `INSERT INTO security_findings (
           id, organization_id, project_id, source, rule_id, fingerprint, severity,
           service, method, route, evidence, sample_request_id, occurrences, first_seen_at, last_seen_at,
           notify_at, notify_severity
         ) VALUES ($1, $2, $3, 'passive', $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, clock_timestamp(), $6)
         ON CONFLICT (project_id, fingerprint) DO UPDATE SET
           severity = EXCLUDED.severity,
           notify_at = CASE WHEN ${REOPENED} OR ${WORSE} THEN clock_timestamp() ELSE security_findings.notify_at END,
           notify_severity = CASE WHEN ${REOPENED} OR ${WORSE} THEN EXCLUDED.severity
             ELSE COALESCE(security_findings.notify_severity, security_findings.severity) END,
           evidence = EXCLUDED.evidence,
           sample_request_id = EXCLUDED.sample_request_id,
           occurrences = security_findings.occurrences + EXCLUDED.occurrences,
           first_seen_at = LEAST(security_findings.first_seen_at, EXCLUDED.first_seen_at),
           last_seen_at = GREATEST(security_findings.last_seen_at, EXCLUDED.last_seen_at),
           updated_at = now()`,
        [
          `sf_${randomUUID().replace(/-/g, '')}`,
          project.organizationId,
          project.id,
          item.ruleId,
          item.fingerprint,
          item.severity,
          item.service,
          item.method,
          item.route,
          JSON.stringify(item.evidence),
          item.sampleRequestId,
          item.occurrences,
          item.firstSeenAt,
          item.lastSeenAt
        ]
      );
    }
  }
}
