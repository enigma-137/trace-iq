import { BadRequestException, Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { DashboardUser } from '../auth/auth.service';
import { DatabaseService } from '../../database/database.service';
import { extractClientIp, resolveGeo } from '../../common/geo';
import { WebhooksService } from '../webhooks/webhooks.service';
import { AchievementsService } from '../achievements/achievements.service';
import { UsageService } from '../billing/usage.service';
import { EntitlementService } from '../billing/entitlement.service';
import { sanitizeIngestedTraits } from '../users/users.service';
import { getPreferredProjectId } from '../../common/active-project';
import { isPassiveEvent } from '../../common/passive-events';
import { SetupVerificationsService } from '../setup-verifications/setup-verifications.service';
import { RequestsService } from '../requests/requests.service';
import { EventLogInput, ObservabilityService } from '../observability/observability.service';
import { EXCEPTION_EVENT, FINGERPRINT_PROPERTY, withExceptionFingerprint } from '../errors/fingerprint';
import { LinearAutoCreateService } from '../integrations/linear/linear-auto-create.service';
import { isThirdPartyTelemetryHost } from './third-party-hosts';
import {
  API_REQUEST_EVENT,
  ApiRequestRecord,
  normalizeApiRequest,
  stripApiRequestPayload
} from '../requests/request-capture';

type JsonObject = Record<string, unknown>;

export interface IngestMeta {
  ip?: string;
  forwardedFor?: string;
  realIp?: string;
  headers?: Record<string, string | undefined>;
}

export interface WriteKeyRecord {
  [column: string]: unknown;
  project_id: string;
  organization_id: string;
}

interface UserRecord {
  [column: string]: unknown;
  id: string;
}

export interface IngestEventRequest {
  writeKey?: string;
  projectId?: string;
  userId?: string;
  anonymousId?: string;
  sessionId?: string;
  eventName?: string;
  properties?: JsonObject;
  deviceInfo?: JsonObject;
  networkInfo?: JsonObject;
  context?: JsonObject;
  timestamp?: string;
}

export type IngestEventResponse =
  | { accepted: true; eventId: string; usageWarningPercentage?: 70 | 90 | 95 | 100 }
  /** Not stored and not counted: a browser request to another analytics/tracking service. */
  | { accepted: true; skipped: 'third_party_request' };

export interface BatchIngestResponse {
  accepted: true;
  results: Array<{ accepted: boolean; eventId?: string; error?: string; skipped?: 'third_party_request' }>;
  usageWarningPercentage?: 70 | 90 | 95 | 100;
}

const MAX_BATCH_SIZE = 500;

const SESSION_UPSERT_ATTEMPTS = 3;

// Client clocks can run ahead. A timestamp further in the future than this is
// treated as "now" so the event can't show up at a time nobody was online.
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

// unique_violation on the sessions keys, or a deadlock: both clear on retry.
// The page an event happened on (browser SDK context), for the log line's route.
function pageRoute(context: unknown): string | null {
  const page = (context as { page?: { path?: unknown } } | undefined)?.page;
  return typeof page?.path === 'string' && page.path ? page.path : null;
}

/**
 * Imported events keep the location they had in the source tool. Only plain location
 * fields are kept; an IP address is never imported.
 */
function sanitizeImportedNetworkInfo(info: JsonObject | undefined): JsonObject {
  const out: JsonObject = {};
  for (const key of ['country', 'region', 'city'] as const) {
    const value = info?.[key];
    if (typeof value === 'string' && value.trim()) out[key] = value.trim().slice(0, 120);
  }
  return out;
}

function isTransientSessionConflict(error: unknown): boolean {
  const pg = error as { code?: string; constraint?: string };
  if (pg?.code === '40P01') return true;
  return pg?.code === '23505' && (pg.constraint === 'sessions_id_project_replay_fk_idx' || pg.constraint === 'sessions_pkey');
}

// Write keys change rarely, so caching the lookup removes a DB round-trip from the
// ingest hot path. Kept short so a revoked key stops working within seconds.
const WRITE_KEY_TTL_MS = 10 * 1000;
// Once an anonymous_id is stitched to a user we never need to redo it, so remember
// the pairing and skip the (transactional) backfill on every later event.
const MAX_LINK_CACHE = 100_000;

// One prepared, validated event awaiting a bulk insert.
interface PreparedEvent {
  index: number;
  eventName: string;
  occurredAt: Date;
  anonymousId?: string;
  externalId?: string;
  sessionId?: string;
  properties?: JsonObject;
  // `$api_request` only: the properties as sent, payload included. Never stored on
  // the event; only read to build the redacted `api_requests` row.
  rawProperties?: JsonObject;
  deviceInfo?: JsonObject;
  networkInfo: JsonObject;
  context: JsonObject;
  userId: string | null;
}

@Injectable()
export class EventsService {
  private writeKeyCache = new Map<string, { record: WriteKeyRecord; expiresAt: number }>();
  private linkedIdentities = new Set<string>();

  constructor(
    private readonly database: DatabaseService,
    private readonly webhooks: WebhooksService,
    private readonly achievements: AchievementsService,
    private readonly usage: UsageService = new UsageService(new EntitlementService(database)),
    @Optional() private readonly setupVerifications?: SetupVerificationsService,
    @Optional() private readonly requests?: RequestsService,
    @Optional() private readonly observability?: ObservabilityService,
    @Optional() private readonly linearAutoCreate?: LinearAutoCreateService
  ) {}

  async ingest(input: IngestEventRequest, meta: IngestMeta = {}): Promise<IngestEventResponse> {
    const writeKey = this.requiredString(input.writeKey, 'writeKey');
    const projectId = this.requiredString(input.projectId, 'projectId');
    const auth = await this.authenticateWriteKey(writeKey, projectId);
    return this.ingestWithAuth(auth, input, meta);
  }

  // Batch path for server SDKs: authenticate the write key once, then insert every
  // event. A single bad event fails only itself; the rest still land.
  async ingestBatch(
    writeKey: string | undefined,
    projectId: string | undefined,
    batch: IngestEventRequest[] | undefined,
    meta: IngestMeta = {}
  ): Promise<BatchIngestResponse> {
    const key = this.requiredString(writeKey, 'writeKey');
    const pid = this.requiredString(projectId, 'projectId');
    if (!Array.isArray(batch) || batch.length === 0) {
      throw new BadRequestException('batch must be a non-empty array of events.');
    }
    if (batch.length > MAX_BATCH_SIZE) {
      throw new BadRequestException(`batch is limited to ${MAX_BATCH_SIZE} events per request.`);
    }

    const auth = await this.authenticateWriteKey(key, pid);
    return this.ingestBatchWithAuth(auth, batch, meta, false);
  }

  /**
   * Imports historical events (from another tool, or a TraceIQ export) into a project
   * the caller already has access to. Differences from SDK ingestion:
   * - no IP geolocation: the request comes from whoever runs the import, not from the
   *   original users, so the location in each event's networkInfo is kept instead;
   * - no webhook deliveries, log mirroring, setup verification or Linear issues, which
   *   are reactions to live traffic.
   * Usage still counts against the plan.
   */
  async ingestImportBatch(
    project: { id: string; organizationId: string },
    batch: IngestEventRequest[] | undefined
  ): Promise<BatchIngestResponse> {
    if (!Array.isArray(batch) || batch.length === 0) {
      throw new BadRequestException('events must be a non-empty array.');
    }
    if (batch.length > MAX_BATCH_SIZE) {
      throw new BadRequestException(`An import request is limited to ${MAX_BATCH_SIZE} events.`);
    }
    const auth: WriteKeyRecord = { project_id: project.id, organization_id: project.organizationId };
    return this.ingestBatchWithAuth(auth, batch, {}, true);
  }

  private async ingestBatchWithAuth(
    auth: WriteKeyRecord,
    batch: IngestEventRequest[],
    meta: IngestMeta,
    historical: boolean
  ): Promise<BatchIngestResponse> {
    const results: BatchIngestResponse['results'] = new Array(batch.length);

    // Validate + normalize each event up front. A bad event fails only itself; the
    // rest are processed together in bulk below.
    const prepared: PreparedEvent[] = [];
    batch.forEach((item, index) => {
      try {
        const eventName = this.requiredString(item.eventName, 'eventName');
        if (!historical && isThirdPartyApiRequest(eventName, item.properties)) {
          results[index] = { accepted: true, skipped: 'third_party_request' };
          return;
        }
        prepared.push({
          index,
          eventName,
          occurredAt: this.parseTimestamp(item.timestamp),
          anonymousId: this.optionalString(item.anonymousId),
          externalId: this.optionalString(item.userId),
          sessionId: this.optionalString(item.sessionId),
          properties: withExceptionFingerprint(eventName, stripApiRequestPayload(eventName, item.properties)),
          rawProperties: eventName === API_REQUEST_EVENT ? item.properties : undefined,
          deviceInfo: item.deviceInfo,
          networkInfo: historical ? sanitizeImportedNetworkInfo(item.networkInfo) : this.buildNetworkInfo(item.networkInfo, meta),
          context: item.context ?? {},
          userId: null
        });
      } catch (error) {
        results[index] = { accepted: false, error: error instanceof Error ? error.message : 'ingest failed' };
      }
    });

    if (prepared.length === 0) {
      return { accepted: true, results };
    }

    // 1) Upsert every distinct identified user once, then map each event to its user id.
    const userMap = await this.bulkEnsureUsers(
      auth.project_id,
      prepared.filter((p) => p.externalId).map((p) => ({
        externalId: p.externalId as string,
        anonymousId: p.anonymousId,
        occurredAt: p.occurredAt,
        active: !isPassiveEvent(p.eventName)
      }))
    );
    for (const p of prepared) {
      p.userId = p.externalId ? userMap.get(p.externalId) ?? null : null;
    }

    // 2) Upsert every distinct session once.
    const sessionIds = [...new Set(prepared.filter((p) => p.sessionId).map((p) => p.sessionId as string))];
    await this.bulkEnsureSessions(
      auth.project_id,
      prepared
        .filter((p) => p.sessionId)
        .map((p) => ({ sessionId: p.sessionId as string, userId: p.userId, anonymousId: p.anonymousId, context: p.context }))
    );
    await this.backfillSessionIdentities(auth.project_id, sessionIds);

    // 3) Stitch each distinct new anonymous→user pairing (cache-guarded, so repeats are free).
    const seenPairs = new Set<string>();
    for (const p of prepared) {
      if (p.userId && p.anonymousId) {
        const pairKey = `${p.anonymousId}=>${p.userId}`;
        if (!seenPairs.has(pairKey)) {
          seenPairs.add(pairKey);
          await this.linkIdentity(auth.project_id, p.anonymousId, p.userId);
        }
      }
    }

    // 4) One multi-row insert for the whole batch.
    const { eventIds, usageWarningPercentage } = await this.bulkInsertEvents(auth, prepared);
    await this.backfillSessionIdentities(auth.project_id, sessionIds);

    // Merge traits onto user profiles if identified. A `$group` event's traits
    // describe the account, not the person, so they never touch the profile.
    for (const p of prepared) {
      if (p.userId && p.eventName !== '$group' && (p.eventName === '$identify' || (p.properties && p.properties.traits))) {
        const rawTraits = (p.properties?.traits ?? (p.eventName === '$identify' ? p.properties : {})) as Record<string, unknown>;
        const sanitized = sanitizeIngestedTraits(rawTraits);
        if (sanitized && Object.keys(sanitized).length > 0) {
          void this.database.query(
            `UPDATE users SET traits = COALESCE(traits, '{}'::jsonb) || $3::jsonb, updated_at = now() WHERE project_id = $1 AND id = $2`,
            [auth.project_id, p.userId, JSON.stringify(sanitized)]
          );
        }
      }
    }

    if (historical) {
      prepared.forEach((p, i) => {
        results[p.index] = { accepted: true, eventId: eventIds[i] };
      });
      void this.achievements.afterProjectIngest(auth.project_id);
      return { accepted: true, results, ...(usageWarningPercentage ? { usageWarningPercentage } : {}) };
    }

    this.mirrorToLogs(
      auth.project_id,
      prepared.map((p, i) => ({
        eventId: eventIds[i],
        eventName: p.eventName,
        occurredAt: p.occurredAt,
        properties: p.properties,
        sessionId: p.sessionId,
        distinctId: p.externalId ?? p.anonymousId,
        route: pageRoute(p.context)
      }))
    );

    prepared.forEach((p, i) => {
      const eventId = eventIds[i];
      results[p.index] = { accepted: true, eventId };
      void this.webhooks.deliverForEvent(auth.project_id, {
        id: eventId,
        eventName: p.eventName,
        userId: p.userId,
        anonymousId: p.anonymousId ?? null,
        sessionId: p.sessionId ?? null,
        properties: p.properties ?? {},
        occurredAt: p.occurredAt.toISOString()
      });

      // Match against pending verification sessions
      const resolvedProjectId = auth.project_id ?? (auth as { projectId?: string }).projectId;
      if (resolvedProjectId) {
        void this.setupVerifications?.recordVerificationIfMatching(
          resolvedProjectId,
          {
            eventName: p.eventName,
            occurredAt: p.occurredAt,
            properties: p.properties,
            context: p.context,
            deviceInfo: p.deviceInfo,
            networkInfo: p.networkInfo,
            userId: p.userId,
            anonymousId: p.anonymousId
          },
          meta,
          eventId
        );
      }
    });

    // Opt-in Linear auto-create: returns at once and never fails the ingest.
    this.linearAutoCreate?.onExceptionsIngested(
      auth.project_id,
      prepared.filter((p) => p.eventName === EXCEPTION_EVENT).map((p) => exceptionFingerprint(p.properties))
    );

    // Re-evaluate workspace achievements without blocking the ingest response.
    void this.achievements.afterProjectIngest(auth.project_id);

    return { accepted: true, results, ...(usageWarningPercentage ? { usageWarningPercentage } : {}) };
  }

  // Ensure every unique external_id in this batch has a corresponding row in `users`.
  // Uses ON CONFLICT to make it idempotent, returning a map of external_id -> user_id.
  private async bulkEnsureUsers(
    projectId: string,
    users: Array<{ externalId: string; anonymousId?: string; occurredAt: Date; active: boolean }>
  ): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    // Dedupe by external_id so one INSERT can't touch the same conflict row twice.
    // Per user: the earliest and latest event of any kind (used only when a new row
    // is created) and the latest event the person triggered (the only thing that
    // moves an existing user's last_seen_at).
    const distinct = new Map<string, { anonymousId?: string; firstAt: Date; seenAt: Date; activeAt: Date | null }>();
    for (const u of users) {
      const existing = distinct.get(u.externalId);
      const activeAt = u.active ? u.occurredAt : null;
      if (!existing) {
        distinct.set(u.externalId, { anonymousId: u.anonymousId, firstAt: u.occurredAt, seenAt: u.occurredAt, activeAt });
        continue;
      }
      if (u.occurredAt < existing.firstAt) existing.firstAt = u.occurredAt;
      if (u.occurredAt > existing.seenAt) existing.seenAt = u.occurredAt;
      if (activeAt && (!existing.activeAt || activeAt > existing.activeAt)) existing.activeAt = activeAt;
    }
    if (distinct.size === 0) return map;

    const values: unknown[] = [];
    const groups: string[] = [];
    let idx = 0;
    for (const [externalId, u] of distinct) {
      const base = idx * 6;
      groups.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}::timestamptz, $${base + 6}::timestamptz)`
      );
      values.push(
        `usr_${randomUUID()}`,
        projectId,
        externalId,
        u.anonymousId ?? null,
        u.firstAt.toISOString(),
        (u.activeAt ?? u.seenAt).toISOString()
      );
      idx += 1;
    }

    // last_seen_at is left alone on conflict; the UPDATE below moves it, and only
    // for users with an event they triggered themselves.
    const result = await this.database.query<{ external_id: string; id: string }>(
      `
        INSERT INTO users (id, project_id, external_id, anonymous_id, first_seen_at, last_seen_at)
        VALUES ${groups.join(', ')}
        ON CONFLICT (project_id, external_id)
        WHERE external_id IS NOT NULL
        DO UPDATE
        SET anonymous_id = COALESCE(users.anonymous_id, EXCLUDED.anonymous_id),
            updated_at = now()
        RETURNING external_id, id
      `,
      values
    );

    const active = [...distinct].filter(([, u]) => u.activeAt);
    if (active.length > 0) {
      const activeValues: unknown[] = [projectId];
      const activeGroups = active.map(([externalId, u], i) => {
        activeValues.push(externalId, (u.activeAt as Date).toISOString());
        return `($${i * 2 + 2}, $${i * 2 + 3}::timestamptz)`;
      });
      await this.database.query(
        `
          UPDATE users u
          SET last_seen_at = v.active_at
          FROM (VALUES ${activeGroups.join(', ')}) AS v(external_id, active_at)
          WHERE u.project_id = $1 AND u.external_id = v.external_id AND v.active_at > u.last_seen_at
        `,
        activeValues
      );
    }
    for (const row of result.rows) map.set(row.external_id, row.id);
    return map;
  }

  // Upsert distinct sessions in a single statement.
  private async bulkEnsureSessions(
    projectId: string,
    sessions: Array<{ sessionId: string; userId: string | null; anonymousId?: string; context: JsonObject }>
  ): Promise<void> {
    const distinct = new Map<string, { userId: string | null; anonymousId?: string; context: JsonObject }>();
    for (const s of sessions) {
      const existing = distinct.get(s.sessionId);
      distinct.set(s.sessionId, {
        userId: s.userId ?? existing?.userId ?? null,
        anonymousId: s.anonymousId ?? existing?.anonymousId,
        context: s.context ?? existing?.context ?? {}
      });
    }
    if (distinct.size === 0) return;

    const values: unknown[] = [];
    const groups: string[] = [];
    let idx = 0;
    // Sorted so concurrent batches lock session rows in the same order (no deadlocks).
    for (const [sessionId, s] of [...distinct].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const base = idx * 5;
      groups.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}::jsonb)`);
      values.push(sessionId, projectId, s.userId, s.anonymousId ?? null, JSON.stringify(s.context ?? {}));
      idx += 1;
    }

    await this.upsertSessions(groups, values);
  }

  /**
   * Session upsert, retried on transient conflicts. `ON CONFLICT (id)` only absorbs
   * conflicts on the primary key, so two requests creating the same new session at
   * once can trip the (id, project_id) unique index instead, and the upsert can
   * deadlock with identity stitching. The statement is idempotent, so a retry
   * (which then takes the conflict path) is always safe.
   */
  private async upsertSessions(groups: string[], values: unknown[]): Promise<void> {
    const sql = `
        INSERT INTO sessions (id, project_id, user_id, anonymous_id, context)
        VALUES ${groups.join(', ')}
        ON CONFLICT (id) DO UPDATE
        SET user_id = COALESCE(EXCLUDED.user_id, sessions.user_id),
            anonymous_id = COALESCE(EXCLUDED.anonymous_id, sessions.anonymous_id),
            last_seen_at = now(),
            context = sessions.context || EXCLUDED.context
      `;
    for (let attempt = 1; ; attempt += 1) {
      try {
        await this.database.query(sql, values);
        return;
      } catch (error) {
        if (attempt >= SESSION_UPSERT_ATTEMPTS || !isTransientSessionConflict(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 10 * attempt + Math.floor(Math.random() * 15)));
      }
    }
  }

  // Insert all prepared events in one multi-row statement; returns ids aligned to `prepared`.
  // Normalizes `$api_request` events into request records (payloads gated by the
  // project's capture policy and redacted). Malformed requests are skipped here
  // but the event itself is still stored, exactly as before.
  private async buildApiRequestRecords(
    auth: WriteKeyRecord,
    items: Array<{
      eventId: string;
      eventName: string;
      occurredAt: Date;
      sessionId?: string;
      anonymousId?: string;
      userId: string | null;
      rawProperties?: JsonObject;
      context: JsonObject;
    }>
  ): Promise<ApiRequestRecord[]> {
    const candidates = items.filter((item) => item.eventName === API_REQUEST_EVENT);
    if (!this.requests || candidates.length === 0) return [];
    const hasPayload = candidates.some((item) => item.rawProperties?.payload);
    const settings = hasPayload ? await this.requests.captureSettingsFor(auth.project_id) : null;

    const records: ApiRequestRecord[] = [];
    for (const item of candidates) {
      const record = normalizeApiRequest({
        id: `req_${randomUUID().replace(/-/g, '')}`,
        eventId: item.eventId,
        organizationId: auth.organization_id,
        projectId: auth.project_id,
        occurredAt: item.occurredAt,
        properties: item.rawProperties,
        context: item.context,
        sessionId: item.sessionId ?? null,
        userId: item.userId,
        anonymousId: item.anonymousId ?? null,
        settings
      });
      if (record) records.push(record);
    }
    return records;
  }

  private async bulkInsertEvents(auth: WriteKeyRecord, prepared: PreparedEvent[]) {
    if (prepared.length === 0) return { eventIds: [] as string[], usageWarningPercentage: undefined };

    const values: unknown[] = [];
    const groups: string[] = [];
    const ids: string[] = [];
    prepared.forEach((p, i) => {
      const eventId = `evt_${randomUUID()}`;
      ids.push(eventId);
      const base = i * 12;
      groups.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}::jsonb, $${base + 9}::jsonb, $${base + 10}::jsonb, $${base + 11}::jsonb, $${base + 12})`
      );
      values.push(
        eventId,
        auth.organization_id,
        auth.project_id,
        p.userId,
        p.anonymousId ?? null,
        p.sessionId ?? null,
        p.eventName,
        JSON.stringify(p.properties ?? {}),
        JSON.stringify(p.deviceInfo ?? {}),
        JSON.stringify(p.networkInfo),
        JSON.stringify(p.context ?? {}),
        p.occurredAt.toISOString()
      );
    });

    const requestRecords = await this.buildApiRequestRecords(
      auth,
      prepared.map((p, i) => ({ ...p, eventId: ids[i] }))
    );

    const consumption = await this.database.transaction(async (client) => {
      const usage = await this.usage.consumeProjectEvents(client, auth.organization_id, auth.project_id, prepared.length);
      await client.query(`
        INSERT INTO events (
          id, organization_id, project_id, user_id, anonymous_id, session_id,
          event_name, properties, device_info, network_info, context, occurred_at
        )
        VALUES ${groups.join(', ')}
      `, values);
      await this.requests?.insertRecords(client, requestRecords);
      return usage;
    });
    return { eventIds: ids, usageWarningPercentage: consumption.warningThreshold ?? undefined };
  }

  private async ingestWithAuth(
    auth: WriteKeyRecord,
    input: IngestEventRequest,
    meta: IngestMeta
  ): Promise<IngestEventResponse> {
    const eventName = this.requiredString(input.eventName, 'eventName');
    if (isThirdPartyApiRequest(eventName, input.properties)) {
      return { accepted: true, skipped: 'third_party_request' };
    }
    const rawProperties = input.properties;
    // Payload material on `$api_request` never reaches the events table or webhooks.
    input = { ...input, properties: withExceptionFingerprint(eventName, stripApiRequestPayload(eventName, input.properties)) };
    const occurredAt = this.parseTimestamp(input.timestamp);
    const anonymousId = this.optionalString(input.anonymousId);
    const userId = await this.ensureUser(auth.project_id, input.userId, anonymousId, occurredAt, !isPassiveEvent(eventName));
    const sessionId = await this.ensureSession(auth.project_id, input.sessionId, userId, anonymousId, input.context);

    // Identity stitching: once a previously-anonymous visitor identifies, merge their
    // earlier anonymous events onto the user so they count as one person everywhere.
    if (userId && anonymousId) {
      await this.linkIdentity(auth.project_id, anonymousId, userId);
    }
    if (userId && sessionId) {
      await this.backfillSessionIdentities(auth.project_id, [sessionId]);
    }

    // Merge traits onto user profile if identified (never a `$group` event's account traits).
    if (userId && eventName !== '$group' && (eventName === '$identify' || input.properties?.traits)) {
      const rawTraits = (input.properties?.traits ?? (eventName === '$identify' ? input.properties : {})) as Record<string, unknown>;
      const sanitized = sanitizeIngestedTraits(rawTraits);
      if (sanitized && Object.keys(sanitized).length > 0) {
        void this.database.query(
          `UPDATE users SET traits = COALESCE(traits, '{}'::jsonb) || $3::jsonb, updated_at = now() WHERE project_id = $1 AND id = $2`,
          [auth.project_id, userId, JSON.stringify(sanitized)]
        );
      }
    }

    const networkInfo = this.buildNetworkInfo(input.networkInfo, meta);
    const eventId = `evt_${randomUUID()}`;
    const requestRecords =
      eventName === API_REQUEST_EVENT
        ? await this.buildApiRequestRecords(auth, [
            {
              eventId,
              eventName,
              occurredAt,
              sessionId: sessionId ?? undefined,
              anonymousId,
              userId,
              rawProperties,
              context: input.context ?? {}
            }
          ])
        : [];

    const consumption = await this.database.transaction(async (client) => {
      const usage = await this.usage.consumeProjectEvents(client, auth.organization_id, auth.project_id, 1);
      await client.query(`
        INSERT INTO events (
          id,
          organization_id,
          project_id,
          user_id,
          anonymous_id,
          session_id,
          event_name,
          properties,
          device_info,
          network_info,
          context,
          occurred_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, $12)
      `, [
        eventId,
        auth.organization_id,
        auth.project_id,
        userId,
        anonymousId,
        sessionId,
        eventName,
        JSON.stringify(input.properties ?? {}),
        JSON.stringify(input.deviceInfo ?? {}),
        JSON.stringify(networkInfo),
        JSON.stringify(input.context ?? {}),
        occurredAt.toISOString()
      ]);
      await this.requests?.insertRecords(client, requestRecords);
      return usage;
    });

    this.mirrorToLogs(auth.project_id, [
      {
        eventId,
        eventName,
        occurredAt,
        properties: input.properties,
        sessionId,
        distinctId: this.optionalString(input.userId) ?? anonymousId,
        route: pageRoute(input.context)
      }
    ]);

    // Forward to outbound webhooks without blocking the ingest response — delivery
    // is best-effort and must never fail or slow down an event write.
    void this.webhooks.deliverForEvent(auth.project_id, {
      id: eventId,
      eventName,
      userId,
      anonymousId: anonymousId ?? null,
      sessionId,
      properties: input.properties ?? {},
      occurredAt: occurredAt.toISOString()
    });

    // Match against pending verification sessions
    const resolvedProjectId = auth.project_id ?? (auth as { projectId?: string }).projectId;
    if (resolvedProjectId) {
      void this.setupVerifications?.recordVerificationIfMatching(
        resolvedProjectId,
        {
          eventName,
          properties: input.properties,
          context: input.context,
          deviceInfo: input.deviceInfo,
          networkInfo,
          userId,
          anonymousId
        },
        meta,
        eventId
      );
    }

    // Opt-in Linear auto-create: returns at once and never fails the ingest.
    if (eventName === EXCEPTION_EVENT) {
      this.linearAutoCreate?.onExceptionsIngested(auth.project_id, [exceptionFingerprint(input.properties)]);
    }

    // Re-evaluate workspace achievements without blocking the ingest response.
    void this.achievements.afterProjectIngest(auth.project_id);

    return {
      accepted: true,
      eventId,
      ...(consumption.warningThreshold ? { usageWarningPercentage: consumption.warningThreshold } : {})
    };
  }

  // App events and exceptions also appear in Logs, so "what did this user do" can be
  // answered from one timeline. Fire-and-forget: Logs must never slow or fail ingest.
  private mirrorToLogs(projectId: string, events: EventLogInput[]): void {
    if (!this.observability) return;
    void this.observability.recordEventLogs(projectId, events).catch(() => undefined);
  }

  async listDashboardRecentEvents(user: DashboardUser, limit = 50) {
    const safeLimit = Math.min(Math.max(Number.isFinite(limit) ? Math.trunc(limit) : 50, 1), 100);
    const result = await this.database.query(
      `
        SELECT
          p.id,
          p.name,
          p.slug,
          o.id AS "organizationId",
          o.name AS "organizationName",
          om.role
        FROM organization_members om
        JOIN organizations o ON o.id = om.organization_id
        JOIN projects p ON p.organization_id = o.id
        WHERE om.user_id = $1
        ORDER BY (p.id = $2) DESC NULLS LAST, o.created_at ASC, p.created_at ASC
        LIMIT 1
      `,
      [user.id, getPreferredProjectId()]
    );

    const project = result.rows[0];

    if (!project) {
      return {
        project: null,
        events: []
      };
    }

    const [events, summary] = await Promise.all([
      this.queryRecentEvents(project.id as string, safeLimit),
      this.queryEventsSummary(project.id as string)
    ]);

    return {
      project,
      events,
      summary
    };
  }

  /**
   * Totals for the Events page cards and charts. They cover the last 7 days of the whole
   * project, so they are not capped by how many rows the list below loads.
   */
  private async queryEventsSummary(projectId: string) {
    const actor = 'COALESCE(u.external_id, e.user_id::text, e.anonymous_id)';
    const base = `FROM events e LEFT JOIN users u ON u.id = e.user_id WHERE e.project_id = $1 AND e.occurred_at >= now() - interval '7 days'`;
    const [totals, topEvents, hours, devices, topUsers] = await Promise.all([
      this.database.query<{ total: number; types: number; users: number; last24h: number }>(
        `SELECT count(*)::int AS total,
                count(DISTINCT e.event_name)::int AS types,
                count(DISTINCT COALESCE(e.user_id::text, e.anonymous_id))::int AS users,
                count(*) FILTER (WHERE e.occurred_at >= now() - interval '24 hours')::int AS "last24h"
         ${base}`,
        [projectId]
      ),
      this.database.query<{ label: string; value: number }>(
        `SELECT e.event_name AS label, count(*)::int AS value ${base} GROUP BY 1 ORDER BY value DESC LIMIT 8`,
        [projectId]
      ),
      this.database.query<{ hour: number; value: number }>(
        `SELECT extract(hour FROM e.occurred_at AT TIME ZONE 'UTC')::int AS hour, count(*)::int AS value
         ${base} AND e.occurred_at >= now() - interval '24 hours' GROUP BY 1`,
        [projectId]
      ),
      this.database.query<{ label: string; value: number }>(
        `SELECT COALESCE(NULLIF(e.device_info->>'deviceType', ''), NULLIF(e.device_info->>'browser', ''), 'unknown') AS label,
                count(*)::int AS value
         ${base} GROUP BY 1 ORDER BY value DESC LIMIT 7`,
        [projectId]
      ),
      this.database.query<{ label: string; total: number }>(
        `SELECT ${actor} AS label, count(*)::int AS total ${base} AND ${actor} IS NOT NULL GROUP BY 1 ORDER BY total DESC LIMIT 6`,
        [projectId]
      )
    ]);

    const hourCounts = new Array<number>(24).fill(0);
    for (const row of hours.rows) hourCounts[row.hour] = row.value;
    const row = totals.rows[0];
    return {
      windowDays: 7,
      total: row?.total ?? 0,
      eventTypes: row?.types ?? 0,
      users: row?.users ?? 0,
      last24h: row?.last24h ?? 0,
      topEvents: topEvents.rows,
      hourCounts,
      devices: devices.rows,
      topUsers: topUsers.rows
    };
  }

  private async queryRecentEvents(projectId: string, limit: number) {
    const result = await this.database.query(
      `
        SELECT
          e.id,
          e.project_id AS "projectId",
          e.user_id AS "userId",
          u.external_id AS "externalUserId",
          e.anonymous_id AS "anonymousId",
          e.session_id AS "sessionId",
          e.event_name AS "eventName",
          e.properties,
          e.device_info AS "deviceInfo",
          e.network_info AS "networkInfo",
          e.context,
          e.occurred_at AS "occurredAt",
          e.received_at AS "receivedAt"
        FROM events e
        LEFT JOIN users u ON u.id = e.user_id
        WHERE e.project_id = $1
        ORDER BY e.received_at DESC
        LIMIT $2
      `,
      [projectId, limit]
    );

    return result.rows;
  }

  async authenticateWriteKey(writeKey: string, projectId: string): Promise<WriteKeyRecord> {
    const keyHash = this.sha256(writeKey);
    const cacheKey = `${projectId}:${keyHash}`;
    const cached = this.writeKeyCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      const scheduled = await this.database.query(
        `
          SELECT 1 FROM account_lifecycle_requests
          WHERE target_type = 'organization' AND target_id = $1 AND status = 'pending'
          LIMIT 1
        `,
        [cached.record.organization_id]
      );
      if (scheduled.rows.length) {
        throw new UnauthorizedException('This organization is scheduled for deletion and no longer accepts events.');
      }
      return cached.record;
    }

    const result = await this.database.query<WriteKeyRecord>(
      `
        SELECT
          pwk.project_id,
          p.organization_id
        FROM project_write_keys pwk
        JOIN projects p ON p.id = pwk.project_id
        WHERE pwk.key_hash = $1
          AND pwk.project_id = $2
          AND pwk.revoked_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM account_lifecycle_requests r
            WHERE r.target_type = 'organization' AND r.target_id = p.organization_id AND r.status = 'pending'
          )
        LIMIT 1
      `,
      [keyHash, projectId]
    );

    const record = result.rows[0];
    if (!record) {
      throw new UnauthorizedException('Invalid projectId or write key.');
    }

    this.writeKeyCache.set(cacheKey, { record, expiresAt: Date.now() + WRITE_KEY_TTL_MS });
    return record;
  }

  // `active` is false for events the SDK sends on its own (see PASSIVE_EVENTS): they
  // create the user if needed but never move an existing user's last_seen_at.
  private async ensureUser(
    projectId: string,
    externalId: string | undefined,
    anonymousId: string | undefined,
    occurredAt: Date,
    active: boolean
  ): Promise<string | null> {
    const safeExternalId = this.optionalString(externalId);
    if (!safeExternalId) {
      return null;
    }

    const userId = `usr_${randomUUID()}`;
    const result = await this.database.query<UserRecord>(
      `
        INSERT INTO users (id, project_id, external_id, anonymous_id, first_seen_at, last_seen_at)
        VALUES ($1, $2, $3, $4, $5::timestamptz, $5::timestamptz)
        ON CONFLICT (project_id, external_id)
        WHERE external_id IS NOT NULL
        DO UPDATE
        SET anonymous_id = COALESCE(users.anonymous_id, EXCLUDED.anonymous_id),
            last_seen_at = CASE WHEN $6::boolean THEN GREATEST(users.last_seen_at, $5::timestamptz) ELSE users.last_seen_at END,
            updated_at = now()
        RETURNING id
      `,
      [userId, projectId, safeExternalId, anonymousId ?? null, occurredAt.toISOString(), active]
    );

    return result.rows[0]?.id ?? userId;
  }

  private async ensureSession(
    projectId: string,
    sessionId?: string,
    userId?: string | null,
    anonymousId?: string,
    context: JsonObject = {}
  ): Promise<string | null> {
    const safeSessionId = this.optionalString(sessionId);
    if (!safeSessionId) {
      return null;
    }

    await this.upsertSessions(
      ['($1, $2, $3, $4, $5::jsonb)'],
      [safeSessionId, projectId, userId ?? null, anonymousId ?? null, JSON.stringify(context)]
    );

    return safeSessionId;
  }

  // Links an anonymous_id to a user the first time we see the pairing, then backfills
  // the user's pre-identify anonymous events + sessions. Wrapped in a transaction so a
  // failed backfill doesn't record the link (it retries on the next event).
  private async linkIdentity(projectId: string, anonymousId: string, userId: string): Promise<void> {
    // Fast path: we've already stitched this anonymous_id in this process — the DB
    // work would be a no-op, so skip the whole transaction.
    const cacheKey = `${projectId}:${anonymousId}`;
    if (this.linkedIdentities.has(cacheKey)) {
      return;
    }

    await this.database.transaction(async (client) => {
      const linked = await client.query(
        `
          INSERT INTO identity_links (project_id, anonymous_id, user_id)
          VALUES ($1, $2, $3)
          ON CONFLICT (project_id, anonymous_id) DO NOTHING
        `,
        [projectId, anonymousId, userId]
      );

      // Already linked — nothing to backfill.
      if (linked.rowCount === 0) {
        return;
      }

      await client.query(
        `UPDATE events SET user_id = $3 WHERE project_id = $1 AND anonymous_id = $2 AND user_id IS NULL`,
        [projectId, anonymousId, userId]
      );
      await client.query(
        `UPDATE sessions SET user_id = $3 WHERE project_id = $1 AND anonymous_id = $2 AND user_id IS NULL`,
        [projectId, anonymousId, userId]
      );
      await client.query(
        `UPDATE session_replays SET user_id = $3, updated_at = now()
          WHERE project_id = $1 AND anonymous_id = $2 AND user_id IS NULL AND deleted_at IS NULL`,
        [projectId, anonymousId, userId]
      );
    });

    // Remember the pairing so later events skip straight past this. Bounded so a
    // long-lived process with many anonymous ids can't grow the set forever.
    if (this.linkedIdentities.size >= MAX_LINK_CACHE) {
      this.linkedIdentities.clear();
    }
    this.linkedIdentities.add(cacheKey);
  }

  private async backfillSessionIdentities(projectId: string, sessionIds: string[]): Promise<void> {
    if (sessionIds.length === 0) {
      return;
    }

    await this.database.query(
      `UPDATE events e
        SET user_id = s.user_id
        FROM sessions s
        WHERE e.project_id = $1
          AND e.session_id = ANY($2)
          AND e.user_id IS NULL
          AND e.anonymous_id IS NOT NULL
          AND s.id = e.session_id
          AND s.user_id IS NOT NULL
          AND s.anonymous_id = e.anonymous_id`,
      [projectId, sessionIds]
    );
    await this.database.query(
      `UPDATE session_replays r
        SET user_id = s.user_id, updated_at = now()
        FROM sessions s
        WHERE r.project_id = $1
          AND r.session_id = ANY($2)
          AND r.user_id IS NULL
          AND r.session_id = s.id
          AND r.project_id = s.project_id
          AND s.user_id IS NOT NULL
          AND r.deleted_at IS NULL`,
      [projectId, sessionIds]
    );
  }

  private buildNetworkInfo(clientNetworkInfo: JsonObject | undefined, meta: IngestMeta): JsonObject {
    const clientIp = extractClientIp(meta.forwardedFor, meta.ip, meta.realIp);
    const geo = resolveGeo(clientIp, meta.headers ?? {});
    // Server-resolved IP + geo win over anything the (untrusted) client sent.
    return {
      ...(clientNetworkInfo ?? {}),
      ...geo
    };
  }

  private parseTimestamp(timestamp?: string): Date {
    if (!timestamp) {
      return new Date();
    }

    const parsed = new Date(timestamp);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException('timestamp must be a valid ISO date string.');
    }

    const now = Date.now();
    if (parsed.getTime() > now + MAX_FUTURE_SKEW_MS) {
      return new Date(now);
    }

    return parsed;
  }

  private requiredString(value: unknown, fieldName: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new BadRequestException(`${fieldName} is required.`);
    }

    return value.trim();
  }

  private optionalString(value: unknown): string | undefined {
    if (typeof value !== 'string') {
      return undefined;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  private sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }
}

/** The fingerprint stamped on an `$exception` event at ingest. */
function exceptionFingerprint(properties: JsonObject | undefined): string | undefined {
  const value = properties?.[FINGERPRINT_PROPERTY];
  return typeof value === 'string' && value ? value : undefined;
}

/**
 * A browser `$api_request` to another analytics, tracking or error-reporting
 * service (Clarity, Umami, Google Analytics, ...). Older browser SDKs recorded
 * these beacons as the app's own API calls, spending the customer's allowance.
 */
export function isThirdPartyApiRequest(eventName: string, properties: unknown): boolean {
  if (eventName !== API_REQUEST_EVENT || !properties || typeof properties !== 'object') return false;
  const props = properties as Record<string, unknown>;
  const path = typeof props.path === 'string' ? props.path : undefined;
  if (typeof props.host === 'string') return isThirdPartyTelemetryHost(props.host, path);
  if (typeof props.url === 'string') {
    try {
      const url = new URL(props.url);
      return isThirdPartyTelemetryHost(url.host, url.pathname);
    } catch {
      return false;
    }
  }
  return false;
}
