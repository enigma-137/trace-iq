// Passive API security rules.
//
// Pure functions: the detection job reads request records and hands them here; each
// rule returns the findings it can support. Two things shape every rule:
//
// - Request telemetry can be forged by anyone holding a project's write key, and paths
//   and Host headers are chosen by whoever sends the request. Findings are therefore
//   leads to check, never proof. Nothing here keys a finding on the host, and problems
//   that span paths are reported once per service.
// - Evidence carries counts, paths and header names. Never header values, query values
//   or body text, even though stored payloads are already redacted.

import { createHash } from 'node:crypto';
import { REDACTED } from '../requests/request-capture';

export type FindingSeverity = 'low' | 'medium' | 'high' | 'critical';
export const SEVERITY_RANK: Record<FindingSeverity, number> = { low: 1, medium: 2, high: 3, critical: 4 };

/** A severity column as its rank, for comparing and sorting in SQL. */
export function severityRankSql(expression: string): string {
  const ranks = Object.entries(SEVERITY_RANK).map(([name, rank]) => `WHEN '${name}' THEN ${rank}`);
  return `(CASE ${expression} ${ranks.join(' ')} ELSE -1 END)`;
}

/** What a rule needs: recorded metadata, or captured headers / bodies. */
export type RuleRequirement = 'metadata' | 'headers' | 'bodies';

export interface RuleDefinition {
  title: string;
  description: string;
  fix: string;
  requires: RuleRequirement;
  /** Also runs on requests recorded in the browser, which carry no headers, query or bodies. */
  browser?: boolean;
}

export const RULES = {
  auth_failure_burst: {
    title: 'Burst of rejected requests',
    description: 'One endpoint rejected many requests in five minutes: 401, 403, or a sign-in refused by Supabase. This can be password or token guessing, or a client stuck with an expired credential.',
    fix: 'Check who is sending the requests. Rate-limit the endpoint per account and per IP address, and lock or slow repeated sign-in failures.',
    requires: 'metadata',
    browser: true
  },
  path_probing: {
    title: 'Possible probing for hidden paths',
    description: 'Many different paths returned 404 in five minutes, or paths that scanners commonly try were requested.',
    fix: 'Usually automated scanning. Confirm none of the listed paths exist on your servers, and consider rate-limiting or blocking the source at your proxy or firewall.',
    requires: 'metadata'
  },
  exposed_sensitive_route: {
    title: 'Sensitive path returned a success response',
    description: 'A path that normally exposes configuration, source code or diagnostics answered with a 2xx status.',
    fix: 'Open the path yourself. If it returns real content, block it at your proxy or require authentication, and rotate any secret it exposed.',
    requires: 'metadata'
  },
  server_error_burst: {
    title: 'Burst of server errors',
    description: 'A large share of requests to one endpoint failed with a 5xx status in five minutes. Malformed or hostile input can cause this, as can an ordinary outage.',
    fix: 'Look at the failing requests and their errors. Validate input before using it, and return a 4xx status for bad input.',
    requires: 'metadata',
    browser: true
  },
  missing_security_headers: {
    title: 'Security headers missing',
    description: 'No sampled response from this service carried the listed headers. A proxy in front of the service may add them after TraceIQ records the response.',
    fix: 'Send "X-Content-Type-Options: nosniff", and "Strict-Transport-Security" over HTTPS, from the service or your proxy. Ignore this finding if your proxy already does.',
    requires: 'headers'
  },
  risky_cors: {
    title: 'Risky CORS configuration',
    description: 'Responses allow credentials together with a wildcard or "null" origin.',
    fix: 'Return only origins from an explicit allowlist when credentials are allowed. Never allow the "null" origin: sandboxed pages from any site can use it.',
    requires: 'headers'
  },
  secret_in_query: {
    title: 'Possible secret in the query string',
    description: 'Requests carried a parameter named like a password, key or token in the URL. URLs end up in logs, browser history and Referer headers.',
    fix: 'Send secrets in the Authorization header or the request body, and rotate long-lived ones that were sent this way.',
    requires: 'headers'
  },
  error_details_exposed: {
    title: 'Internal error details in a response',
    description: 'An error response contained what looks like a stack trace or database error, which helps an attacker map your system.',
    fix: 'Return a generic message and an error id to clients, and keep the details in your logs. Check that debug mode is off in production.',
    requires: 'bodies'
  },
  missing_credentials: {
    title: 'Endpoint succeeded without credentials',
    description: 'Most requests to this endpoint carry credentials, but some without any also succeeded.',
    fix: 'Call the endpoint with no credentials. If it returns data it should not, enforce authentication on the server for every request.',
    requires: 'headers'
  },
  open_admin_route: {
    title: 'Admin endpoint succeeded without credentials',
    description: 'An endpoint under an admin or internal path returned JSON to a request with no credentials or cookies.',
    fix: 'Call the endpoint with no credentials. If it answers, require authentication and an admin role on the server.',
    requires: 'headers'
  }
} as const satisfies Record<string, RuleDefinition>;

export type RuleId = keyof typeof RULES;

export interface DetectedFinding {
  ruleId: RuleId;
  fingerprint: string;
  severity: FindingSeverity;
  service: string | null;
  method: string | null;
  route: string | null;
  evidence: Record<string, unknown>;
  sampleRequestId: string | null;
  occurrences: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
}

type Place = { service: string | null; method?: string | null; route?: string | null };

function finding(
  ruleId: RuleId,
  place: Place,
  rest: Pick<DetectedFinding, 'severity' | 'evidence' | 'sampleRequestId' | 'occurrences' | 'firstSeenAt' | 'lastSeenAt'>
): DetectedFinding {
  const method = place.method ?? null;
  const route = place.route ?? null;
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([ruleId, place.service, method, route, ...(rest.evidence.seenIn === 'browser' ? ['browser'] : [])]))
    .digest('hex')
    .slice(0, 32);
  return { ruleId, fingerprint, service: place.service, method, route, ...rest };
}

/**
 * Collapses findings for the same problem into one: counts add up, the time range
 * widens, the highest severity wins and the latest evidence is kept.
 */
export function mergeFindings(findings: DetectedFinding[]): DetectedFinding[] {
  const merged = new Map<string, DetectedFinding>();
  for (const next of findings) {
    const current = merged.get(next.fingerprint);
    if (!current) {
      merged.set(next.fingerprint, next);
      continue;
    }
    const latest = next.lastSeenAt >= current.lastSeenAt ? next : current;
    merged.set(next.fingerprint, {
      ...latest,
      severity: SEVERITY_RANK[next.severity] > SEVERITY_RANK[current.severity] ? next.severity : current.severity,
      occurrences: current.occurrences + next.occurrences,
      firstSeenAt: next.firstSeenAt < current.firstSeenAt ? next.firstSeenAt : current.firstSeenAt
    });
  }
  return [...merged.values()];
}

// ─── Rules on recorded metadata ──────────────────────────────────────────────

export const BUCKET_MS = 5 * 60 * 1000;

export const AUTH_FAILURE_MIN = 30;
export const AUTH_FAILURE_HIGH = 300;
export const AUTH_FAILURE_SHARE = 0.5;
export const SERVER_ERROR_MIN = 20;
export const SERVER_ERROR_SHARE = 0.25;

/** One endpoint's traffic in one five-minute bucket. */
export interface EndpointBucket {
  service: string | null;
  method: string;
  route: string;
  total: number;
  authFailures: number;
  authFirst: Date | null;
  authLast: Date | null;
  authSample: string | null;
  serverErrors: number;
  errorFirst: Date | null;
  errorLast: Date | null;
  errorSample: string | null;
  /**
   * Set for requests recorded in the browser. They show what visitors' browsers saw, so a
   * finding from them is weaker than one from the server. `service` is then the host called.
   */
  browser?: { authSessions: number; errorSessions: number };
}

function authSeverity(bucket: EndpointBucket): FindingSeverity {
  // One browser session rejected over and over is most often an expired sign-in being retried.
  if (bucket.browser) return bucket.browser.authSessions > 1 ? 'medium' : 'low';
  return bucket.authFailures >= AUTH_FAILURE_HIGH ? 'high' : 'medium';
}

/**
 * Browser findings the server did not already report. With both SDKs installed, each
 * request is recorded twice and the server's view is the better one.
 */
export function withoutServerDuplicates(browser: DetectedFinding[], server: DetectedFinding[]): DetectedFinding[] {
  const key = (item: DetectedFinding) => JSON.stringify([item.ruleId, item.method, item.route]);
  const reported = new Set(server.map(key));
  return browser.filter((item) => !reported.has(key(item)));
}

export function detectEndpointBursts(buckets: EndpointBucket[]): DetectedFinding[] {
  const out: DetectedFinding[] = [];
  for (const bucket of buckets) {
    if (
      bucket.authFailures >= AUTH_FAILURE_MIN &&
      bucket.authFailures / bucket.total >= AUTH_FAILURE_SHARE &&
      bucket.authFirst &&
      bucket.authLast
    ) {
      out.push(
        finding('auth_failure_burst', bucket, {
          severity: authSeverity(bucket),
          evidence: {
            rejected: bucket.authFailures,
            total: bucket.total,
            windowMinutes: BUCKET_MS / 60_000,
            ...(bucket.browser ? { seenIn: 'browser', sessions: bucket.browser.authSessions } : {})
          },
          sampleRequestId: bucket.authSample,
          occurrences: bucket.authFailures,
          firstSeenAt: bucket.authFirst,
          lastSeenAt: bucket.authLast
        })
      );
    }
    if (
      bucket.serverErrors >= SERVER_ERROR_MIN &&
      bucket.serverErrors / bucket.total >= SERVER_ERROR_SHARE &&
      bucket.errorFirst &&
      bucket.errorLast
    ) {
      out.push(
        finding('server_error_burst', bucket, {
          severity: 'low',
          evidence: {
            failed: bucket.serverErrors,
            total: bucket.total,
            windowMinutes: BUCKET_MS / 60_000,
            ...(bucket.browser ? { seenIn: 'browser', sessions: bucket.browser.errorSessions } : {})
          },
          sampleRequestId: bucket.errorSample,
          occurrences: bucket.serverErrors,
          firstSeenAt: bucket.errorFirst,
          lastSeenAt: bucket.errorLast
        })
      );
    }
  }
  return out;
}

// Patterns are shared with SQL (`~*`), so keep to syntax JavaScript and Postgres agree on.
const SENSITIVE_ROUTES: ReadonlyArray<{ kind: string; severity: FindingSeverity; pattern: string }> = [
  { kind: 'environment file', severity: 'critical', pattern: '/[.]env([.][a-z]+)?$' },
  { kind: 'Git repository', severity: 'critical', pattern: '/[.]git/(config|head|index)$' },
  { kind: 'cloud credentials', severity: 'critical', pattern: '/[.]aws/credentials$' },
  { kind: 'private key', severity: 'critical', pattern: '/id_rsa$' },
  { kind: 'database backup', severity: 'high', pattern: '/(backup|dump|database|db)[.](sql|zip|tar[.]gz)$' },
  { kind: 'Spring Actuator', severity: 'high', pattern: '/actuator/(env|heapdump|configprops|mappings)$' },
  { kind: 'Go profiler', severity: 'high', pattern: '/debug/pprof(/[a-z]*)?$' },
  { kind: 'PHP information page', severity: 'medium', pattern: '/phpinfo([.]php)?$' },
  { kind: 'web server status', severity: 'medium', pattern: '/server-(status|info)$' }
];

// Paths scanners try that no ordinary client of an API asks for.
const PROBE_ONLY_ROUTES = ['/wp-login[.]php$', '/xmlrpc[.]php$', '/wp-admin(/|$)', '/phpmyadmin(/|$)', '/cgi-bin/'];

export const SENSITIVE_ROUTE_REGEX = SENSITIVE_ROUTES.map(({ pattern }) => `(${pattern})`).join('|');
export const PROBE_ROUTE_REGEX = `${SENSITIVE_ROUTE_REGEX}|${PROBE_ONLY_ROUTES.map((pattern) => `(${pattern})`).join('|')}`;

/** Different sensitive paths a service must answer before it looks like it answers everything. */
export const CATCH_ALL_MIN_ROUTES = 5;

export interface SensitiveRouteHit {
  service: string | null;
  method: string;
  route: string;
  statusCode: number;
  count: number;
  first: Date;
  last: Date;
  sample: string;
}

export function detectExposedRoutes(hits: SensitiveRouteHit[]): DetectedFinding[] {
  const routesByService = new Map<string | null, Set<string>>();
  for (const hit of hits) {
    const routes = routesByService.get(hit.service) ?? new Set<string>();
    routes.add(hit.route.toLowerCase());
    routesByService.set(hit.service, routes);
  }
  const out: DetectedFinding[] = [];
  for (const hit of hits) {
    const match = SENSITIVE_ROUTES.find(({ pattern }) => new RegExp(pattern, 'i').test(hit.route));
    if (!match) continue;
    // A single-page app fallback returns 200 for every path, real or not.
    const likelyCatchAll = (routesByService.get(hit.service)?.size ?? 0) >= CATCH_ALL_MIN_ROUTES;
    out.push(
      finding('exposed_sensitive_route', hit, {
        severity: likelyCatchAll ? 'low' : match.severity,
        evidence: { kind: match.kind, statusCode: hit.statusCode, likelyCatchAll },
        sampleRequestId: hit.sample,
        occurrences: hit.count,
        firstSeenAt: hit.first,
        lastSeenAt: hit.last
      })
    );
  }
  return out;
}

export const PROBING_MIN_ROUTES = 25;
export const PROBING_MIN_KNOWN = 3;

/** One service's 404s in one five-minute bucket. */
export interface NotFoundBucket {
  service: string | null;
  notFound: number;
  routes: number;
  knownRoutes: number;
  sampleRoutes: string[];
  first: Date;
  last: Date;
  sample: string;
}

export function detectProbing(buckets: NotFoundBucket[]): DetectedFinding[] {
  return buckets
    .filter((bucket) => bucket.routes >= PROBING_MIN_ROUTES || bucket.knownRoutes >= PROBING_MIN_KNOWN)
    .map((bucket) =>
      finding('path_probing', { service: bucket.service }, {
        severity: 'low',
        evidence: {
          notFound: bucket.notFound,
          differentPaths: bucket.routes,
          knownScannerPaths: bucket.knownRoutes,
          samplePaths: bucket.sampleRoutes.slice(0, 10),
          windowMinutes: BUCKET_MS / 60_000
        },
        sampleRequestId: bucket.sample,
        occurrences: bucket.notFound,
        firstSeenAt: bucket.first,
        lastSeenAt: bucket.last
      })
    );
}

// ─── Rules on captured payloads ──────────────────────────────────────────────

type Headers = Record<string, unknown>;

/**
 * A captured request, sampled per endpoint. Occurrence counts from these rules count
 * sampled requests, so they are a lower bound.
 */
export interface CapturedSample {
  id: string;
  occurredAt: Date;
  service: string | null;
  method: string;
  route: string;
  statusCode: number;
  userId: string | null;
  /** Null when the project does not capture headers. */
  requestHeaders: Headers | null;
  responseHeaders: Headers | null;
  query: Record<string, unknown> | null;
  responseType: string | null;
  /** Body text of error responses only. */
  errorBody: string | null;
}

export const CREDENTIAL_HEADERS: ReadonlySet<string> = new Set(['authorization', 'proxy-authorization', 'x-api-key', 'x-auth-token', 'x-access-token', 'x-goog-api-key']);
const NOT_CREDENTIALS = /cookie|csrf|xsrf/;

/**
 * True when the request carried a credential header. Cookies do not count: analytics
 * cookies reach public endpoints too. Any other header that redaction blanked was
 * named like a secret, which covers custom token headers.
 */
export function hasCredentialHeader(headers: Headers): boolean {
  return Object.entries(headers).some(([name, value]) => {
    if (value === '' || value === null) return false;
    return CREDENTIAL_HEADERS.has(name) || (value === REDACTED && !NOT_CREDENTIALS.test(name));
  });
}

// Compared after lowercasing and removing punctuation. An exact list, not fragments:
// `page_token` and `csrf_token` are fine in a URL.
const SECRET_PARAMS = new Set([
  'password', 'passwd', 'pwd', 'secret', 'clientsecret', 'token', 'accesstoken', 'refreshtoken', 'authtoken',
  'idtoken', 'sessiontoken', 'apikey', 'apisecret', 'privatekey', 'authorization', 'jwt'
]);

export function secretParams(query: Record<string, unknown> | null): string[] {
  return Object.entries(query ?? {})
    .filter(([name, value]) => value !== '' && value !== null && SECRET_PARAMS.has(name.toLowerCase().replace(/[^a-z0-9]/g, '')))
    .map(([name]) => name);
}

/** True when nothing recorded about the request identifies a caller. */
export function isAnonymous(sample: CapturedSample): boolean {
  if (!sample.requestHeaders || sample.userId) return false;
  if (sample.requestHeaders.cookie) return false;
  return !hasCredentialHeader(sample.requestHeaders) && secretParams(sample.query).length === 0;
}

// `(\n|\\n)`: JSON bodies are stored serialized, so their newlines are escaped.
const ERROR_DETAIL_PATTERNS: ReadonlyArray<{ kind: string; pattern: RegExp }> = [
  { kind: 'JavaScript stack trace', pattern: /(\n|\\n)\s*at [^\n]{0,200}?:\d+:\d+\)?/ },
  { kind: 'Python traceback', pattern: /Traceback \(most recent call last\)/ },
  { kind: 'Java stack trace', pattern: /(\n|\\n|\\t|\s)at [\w$.]{3,200}\([\w$]+\.(java|kt|scala):\d+\)/ },
  { kind: 'PHP stack trace', pattern: /Stack trace:(\s|\\n)*#0 / },
  { kind: 'Go panic', pattern: /goroutine \d+ \[running\]/ },
  { kind: 'database error', pattern: /SQLSTATE\[|syntax error at or near|You have an error in your SQL syntax|ORA-\d{5}|SQLITE_ERROR/ }
];

export function errorDetailKind(body: string | null): string | null {
  if (!body) return null;
  return ERROR_DETAIL_PATTERNS.find(({ pattern }) => pattern.test(body))?.kind ?? null;
}

const isSuccess = (sample: CapturedSample) => sample.statusCode >= 200 && sample.statusCode < 300;
const isPreflight = (sample: CapturedSample) => sample.method === 'OPTIONS';

function fromSample(
  ruleId: RuleId,
  place: Place,
  sample: CapturedSample,
  severity: FindingSeverity,
  evidence: Record<string, unknown>
): DetectedFinding {
  return finding(ruleId, place, {
    severity,
    evidence,
    sampleRequestId: sample.id,
    occurrences: 1,
    firstSeenAt: sample.occurredAt,
    lastSeenAt: sample.occurredAt
  });
}

const ADMIN_ROUTE = /\/(admin|internal)(\/|$)/i;
const PUBLIC_ADMIN_ROUTE = /\/(login|signin|sign-in|auth|health|healthz|ping|status|version)(\/|$)/i;

/** Rules that can judge one captured request on its own. */
export function detectInSample(sample: CapturedSample): DetectedFinding[] {
  const out: DetectedFinding[] = [];
  const endpoint: Place = { service: sample.service, method: sample.method, route: sample.route };
  // Anyone can invent paths that 404, so those are grouped by service, not by path.
  const place: Place = sample.statusCode === 404 ? { service: sample.service } : endpoint;

  const cors = sample.responseHeaders;
  if (cors && String(cors['access-control-allow-credentials'] ?? '').toLowerCase() === 'true') {
    const origin = String(cors['access-control-allow-origin'] ?? '').trim().toLowerCase();
    if (origin === 'null' || origin === '*') {
      // Browsers refuse "*" with credentials, so it is a mistake rather than a hole.
      out.push(
        fromSample('risky_cors', { service: sample.service }, sample, origin === 'null' ? 'high' : 'low', {
          allowedOrigin: origin,
          samplePath: sample.route
        })
      );
    }
  }

  const params = secretParams(sample.query);
  if (params.length > 0) {
    out.push(fromSample('secret_in_query', place, sample, 'medium', { parameters: params.slice(0, 10) }));
  }

  if (sample.statusCode >= 400) {
    const kind = errorDetailKind(sample.errorBody);
    if (kind) {
      out.push(fromSample('error_details_exposed', place, sample, 'medium', { kind, statusCode: sample.statusCode }));
    }
  }

  if (
    isSuccess(sample) &&
    !isPreflight(sample) &&
    ADMIN_ROUTE.test(sample.route) &&
    !PUBLIC_ADMIN_ROUTE.test(sample.route) &&
    /[/+]json\b/i.test(sample.responseType ?? '') &&
    isAnonymous(sample)
  ) {
    out.push(fromSample('open_admin_route', endpoint, sample, 'high', { statusCode: sample.statusCode }));
  }
  return out;
}

export const HEADERS_MIN_SAMPLES = 5;

/** Reports a header only when every sampled response from the service lacked it. */
export function detectMissingHeaders(samples: CapturedSample[]): DetectedFinding[] {
  const byService = new Map<string | null, CapturedSample[]>();
  for (const sample of samples) {
    if (!sample.responseHeaders || isPreflight(sample)) continue;
    byService.set(sample.service, [...(byService.get(sample.service) ?? []), sample]);
  }

  const out: DetectedFinding[] = [];
  for (const [service, group] of byService) {
    const overHttps = group.filter((sample) =>
      String(sample.requestHeaders?.['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase() === 'https'
    );
    const lacks = (list: CapturedSample[], name: string) =>
      list.length >= HEADERS_MIN_SAMPLES && list.every((sample) => !sample.responseHeaders?.[name]);

    const missing: string[] = [];
    if (lacks(group, 'x-content-type-options')) missing.push('x-content-type-options');
    if (lacks(overHttps, 'strict-transport-security')) missing.push('strict-transport-security');
    if (missing.length === 0) continue;

    const times = group.map((sample) => sample.occurredAt.getTime());
    const latest = group.reduce((a, b) => (b.occurredAt > a.occurredAt ? b : a));
    out.push(
      finding('missing_security_headers', { service }, {
        severity: 'low',
        evidence: { missing, sampledResponses: group.length },
        sampleRequestId: latest.id,
        occurrences: group.length,
        firstSeenAt: new Date(Math.min(...times)),
        lastSeenAt: latest.occurredAt
      })
    );
  }
  return out;
}

export const CREDENTIALS_MIN_HISTORY = 20;
export const CREDENTIALS_SHARE = 0.8;

export interface AnonymousEndpoint {
  service: string | null;
  method: string;
  route: string;
  samples: CapturedSample[];
}

/** Endpoints that answered an anonymous request, to be compared with their recent history. */
export function anonymousEndpoints(samples: CapturedSample[]): AnonymousEndpoint[] {
  const groups = new Map<string, AnonymousEndpoint>();
  for (const sample of samples) {
    if (!isSuccess(sample) || isPreflight(sample) || sample.method === 'HEAD' || !isAnonymous(sample)) continue;
    const key = JSON.stringify([sample.service, sample.method, sample.route]);
    const group = groups.get(key) ?? { service: sample.service, method: sample.method, route: sample.route, samples: [] };
    group.samples.push(sample);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** `history`: request headers of the endpoint's recent successful requests. */
export function detectMissingCredentials(endpoint: AnonymousEndpoint, history: Headers[]): DetectedFinding | null {
  if (history.length < CREDENTIALS_MIN_HISTORY) return null;
  const withCredentials = history.filter(hasCredentialHeader).length;
  if (withCredentials / history.length < CREDENTIALS_SHARE) return null;
  const evidence = { recentRequests: history.length, withCredentials };
  return mergeFindings(
    endpoint.samples.map((sample) => fromSample('missing_credentials', endpoint, sample, 'high', evidence))
  )[0] ?? null;
}
