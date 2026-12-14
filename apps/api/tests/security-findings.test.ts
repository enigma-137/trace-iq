import { BadRequestException, NotFoundException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CapturedSample,
  EndpointBucket,
  NotFoundBucket,
  SensitiveRouteHit,
  anonymousEndpoints,
  detectEndpointBursts,
  detectExposedRoutes,
  detectInSample,
  detectMissingCredentials,
  detectMissingHeaders,
  detectProbing,
  errorDetailKind,
  hasCredentialHeader,
  mergeFindings,
  secretParams,
  withoutServerDuplicates
} from '../src/modules/security/detection-rules';
import { DetectionService, MAX_FINDINGS_PER_PROJECT, detectionProjects } from '../src/modules/security/detection.service';
import { FindingsService } from '../src/modules/security/findings.service';
import { SecurityController } from '../src/modules/security/security.controller';
import { empty, mockDatabase, rows } from './helpers/mock-db';

const at = new Date('2026-12-14T10:00:00.000Z');
const later = new Date('2026-12-14T10:03:00.000Z');

function sample(overrides: Partial<CapturedSample> = {}): CapturedSample {
  return {
    id: 'req_1',
    occurredAt: at,
    service: 'api',
    method: 'GET',
    route: '/orders',
    statusCode: 200,
    userId: null,
    requestHeaders: { accept: '*/*' },
    responseHeaders: { 'x-content-type-options': 'nosniff' },
    query: null,
    responseType: 'application/json',
    errorBody: null,
    ...overrides
  };
}

const ruleIds = (findings: Array<{ ruleId: string }>) => findings.map((finding) => finding.ruleId);

describe('bursts', () => {
  const bucket = (overrides: Partial<EndpointBucket>): EndpointBucket => ({
    service: 'api', method: 'POST', route: '/login', total: 40,
    authFailures: 0, authFirst: at, authLast: later, authSample: 'req_a',
    serverErrors: 0, errorFirst: at, errorLast: later, errorSample: 'req_e',
    ...overrides
  });

  it('flags an endpoint that mostly rejects requests, and raises severity with volume', () => {
    expect(detectEndpointBursts([bucket({ authFailures: 35 })])).toMatchObject([
      { ruleId: 'auth_failure_burst', severity: 'medium', occurrences: 35, sampleRequestId: 'req_a', route: '/login' }
    ]);
    expect(detectEndpointBursts([bucket({ total: 400, authFailures: 390 })])[0].severity).toBe('high');
  });

  it('ignores few rejections, and rejections that are a small share of traffic', () => {
    expect(detectEndpointBursts([bucket({ total: 29, authFailures: 29 })])).toEqual([]);
    expect(detectEndpointBursts([bucket({ total: 1000, authFailures: 100 })])).toEqual([]);
  });

  it('flags a burst of 5xx but not occasional ones', () => {
    expect(ruleIds(detectEndpointBursts([bucket({ serverErrors: 20 })]))).toEqual(['server_error_burst']);
    expect(detectEndpointBursts([bucket({ serverErrors: 5 })])).toEqual([]);
    expect(detectEndpointBursts([bucket({ total: 1000, serverErrors: 30 })])).toEqual([]);
  });

  it('rates browser bursts lower, and lowest when one session caused them', () => {
    const inBrowser = (authSessions: number) =>
      detectEndpointBursts([bucket({ total: 400, authFailures: 390, browser: { authSessions, errorSessions: 0 } })])[0];
    expect(inBrowser(5)).toMatchObject({ severity: 'medium', evidence: { seenIn: 'browser', sessions: 5 } });
    expect(inBrowser(1).severity).toBe('low');
  });

  it('keeps browser and server findings apart, and drops the browser copy of a server one', () => {
    const [server] = detectEndpointBursts([bucket({ authFailures: 35 })]);
    const [browser] = detectEndpointBursts([bucket({ authFailures: 35, browser: { authSessions: 2, errorSessions: 0 } })]);
    const [other] = detectEndpointBursts([bucket({ route: '/pay', authFailures: 35, browser: { authSessions: 2, errorSessions: 0 } })]);
    expect(browser.fingerprint).not.toBe(server.fingerprint);
    expect(withoutServerDuplicates([browser, other], [server])).toEqual([other]);
  });
});

describe('probing and exposed paths', () => {
  const notFound = (overrides: Partial<NotFoundBucket>): NotFoundBucket => ({
    service: 'api', notFound: 30, routes: 5, knownRoutes: 0, sampleRoutes: ['/a'], first: at, last: later, sample: 'req_1', ...overrides
  });
  const hit = (route: string): SensitiveRouteHit => ({
    service: 'api', method: 'GET', route, statusCode: 200, count: 1, first: at, last: at, sample: 'req_1'
  });

  it('reports probing once per service, and leaves ordinary 404s alone', () => {
    const [found] = detectProbing([notFound({ routes: 60 })]);
    expect(found).toMatchObject({ ruleId: 'path_probing', method: null, route: null, occurrences: 30 });
    expect(detectProbing([notFound({ knownRoutes: 3 })])).toHaveLength(1);
    expect(detectProbing([notFound({ notFound: 5000 })])).toEqual([]);
  });

  it.each([
    ['/.env', 'critical'], ['/app/.env.production', 'critical'], ['/.git/config', 'critical'], ['/actuator/heapdump', 'high'], ['/debug/pprof/', 'high']
  ])('flags %s', (route, severity) => {
    expect(detectExposedRoutes([hit(route)])).toMatchObject([{ ruleId: 'exposed_sensitive_route', severity }]);
  });

  it.each(['/environment', '/actuator/health', '/users/.environment', '/database', '/git/config'])('leaves %s alone', (route) => {
    expect(detectExposedRoutes([hit(route)])).toEqual([]);
  });

  it('lowers severity when a service answers every path', () => {
    const found = detectExposedRoutes(['/.env', '/.git/config', '/phpinfo.php', '/backup.sql', '/id_rsa'].map(hit));
    expect(found).toHaveLength(5);
    expect(found.every((item) => item.severity === 'low' && item.evidence.likelyCatchAll === true)).toBe(true);
  });
});

describe('rules on captured requests', () => {
  it('finds nothing in an ordinary request', () => {
    expect(detectInSample(sample())).toEqual([]);
  });

  it('flags credentials with a null or wildcard origin only', () => {
    const cors = (origin: string, credentials = 'true') =>
      detectInSample(sample({ responseHeaders: { 'access-control-allow-origin': origin, 'access-control-allow-credentials': credentials } }));
    expect(cors('null')).toMatchObject([{ ruleId: 'risky_cors', severity: 'high', route: null }]);
    expect(cors('*')).toMatchObject([{ ruleId: 'risky_cors', severity: 'low' }]);
    expect(cors('https://app.example.com')).toEqual([]);
    expect(cors('*', '')).toEqual([]);
  });

  it('names secret parameters without copying their values', () => {
    const [found] = detectInSample(sample({ query: { api_key: 'sk_live_value', page: '2' } }));
    expect(found).toMatchObject({ ruleId: 'secret_in_query', evidence: { parameters: ['api_key'] } });
    expect(JSON.stringify(found)).not.toContain('sk_live_value');
    expect(secretParams({ page_token: 'x', csrf_token: 'x', next: 'x', token: '' })).toEqual([]);
  });

  it('recognizes error details, including newlines escaped inside JSON', () => {
    expect(errorDetailKind(JSON.stringify({ stack: 'Error: x\n    at load (/srv/app/db.js:10:5)' }))).toBe('JavaScript stack trace');
    expect(errorDetailKind('Traceback (most recent call last):\n  File "a.py"')).toBe('Python traceback');
    expect(errorDetailKind('java.lang.NullPointerException\n\tat com.acme.Api.get(Api.java:12)')).toBe('Java stack trace');
    expect(errorDetailKind('SQLSTATE[42S02]: Base table not found')).toBe('database error');
    expect(errorDetailKind('{"message":"Meet at 10:30:15 at the office"}')).toBeNull();
    expect(errorDetailKind('{"error":"Not found"}')).toBeNull();
  });

  it('reports error details on error responses, without the body', () => {
    const errorBody = 'Error: secret-host\n    at load (/srv/app/db.js:10:5)';
    const [found] = detectInSample(sample({ statusCode: 500, errorBody }));
    expect(found).toMatchObject({ ruleId: 'error_details_exposed', route: '/orders' });
    expect(JSON.stringify(found)).not.toContain('secret-host');
    expect(detectInSample(sample({ statusCode: 200, errorBody }))).toEqual([]);
  });

  it('groups findings on 404s by service, so invented paths cannot multiply them', () => {
    const errorBody = 'SQLSTATE[1]';
    const found = ['/x1', '/x2'].flatMap((route) => detectInSample(sample({ route, statusCode: 404, errorBody })));
    expect(mergeFindings(found)).toMatchObject([{ route: null, occurrences: 2 }]);
  });

  it('flags an admin endpoint only when the caller was anonymous', () => {
    const admin = (overrides: Partial<CapturedSample>) => ruleIds(detectInSample(sample({ route: '/api/admin/users', ...overrides })));
    expect(admin({})).toEqual(['open_admin_route']);
    expect(admin({ requestHeaders: { authorization: '[REDACTED]' } })).toEqual([]);
    expect(admin({ requestHeaders: { cookie: '[REDACTED]' } })).toEqual([]);
    expect(admin({ userId: 'u1' })).toEqual([]);
    expect(admin({ requestHeaders: null })).toEqual([]);
    expect(admin({ statusCode: 401 })).toEqual([]);
    expect(admin({ route: '/admin/login' })).toEqual([]);
    expect(admin({ responseType: 'text/html' })).toEqual([]);
  });

  it('counts custom secret headers as credentials, but not cookies or CSRF tokens', () => {
    expect(hasCredentialHeader({ 'x-internal-token': '[REDACTED]' })).toBe(true);
    expect(hasCredentialHeader({ cookie: '[REDACTED]', 'x-csrf-token': '[REDACTED]' })).toBe(false);
  });

  it('reports missing headers once per service, only when every response lacks them', () => {
    const bare = Array.from({ length: 5 }, (_, i) => sample({ id: `req_${i}`, route: `/r${i}`, responseHeaders: {} }));
    expect(detectMissingHeaders(bare)).toMatchObject([
      { ruleId: 'missing_security_headers', route: null, evidence: { missing: ['x-content-type-options'] } }
    ]);
    expect(detectMissingHeaders([...bare, sample()])).toEqual([]);
    expect(detectMissingHeaders(bare.slice(0, 4))).toEqual([]);
    const https = bare.map((item) => ({ ...item, requestHeaders: { 'x-forwarded-proto': 'https' } }));
    expect(detectMissingHeaders(https)[0].evidence.missing).toEqual(['x-content-type-options', 'strict-transport-security']);
  });

  it('flags an anonymous success only where requests normally carry credentials', () => {
    const [endpoint] = anonymousEndpoints([sample(), sample({ id: 'req_2', occurredAt: later })]);
    const withKey = Array.from({ length: 24 }, () => ({ authorization: '[REDACTED]' }));
    expect(detectMissingCredentials(endpoint, [...withKey, {}, {}])).toMatchObject({
      ruleId: 'missing_credentials', severity: 'high', occurrences: 2, sampleRequestId: 'req_2'
    });
    expect(detectMissingCredentials(endpoint, withKey.slice(0, 10))).toBeNull();
    expect(detectMissingCredentials(endpoint, Array.from({ length: 30 }, () => ({})))).toBeNull();
    expect(anonymousEndpoints([sample({ statusCode: 401 }), sample({ method: 'OPTIONS' }), sample({ userId: 'u1' })])).toEqual([]);
  });
});

describe('DetectionService', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is off until projects are configured', () => {
    expect(detectionProjects('')).toEqual([]);
    expect(detectionProjects(' p1, p2 ,')).toEqual(['p1', 'p2']);
    expect(detectionProjects('all')).toBe('all');
  });

  it('keeps checking other projects when one fails, without moving its position', async () => {
    vi.stubEnv('SECURITY_DETECTION_PROJECTS', 'p1,p2');
    const db = mockDatabase((text, values) => {
      if (/FROM projects p/.test(text)) {
        const processedUntil = new Date('2026-12-14T10:00:00Z');
        return rows([{ id: 'p1', organizationId: 'o', processedUntil }, { id: 'p2', organizationId: 'o', processedUntil }]);
      }
      if (/WITH candidates/.test(text) && values[0] === 'p1') throw new Error('timeout');
      return empty();
    });
    await new DetectionService(db as never).run(new Date('2026-12-14T10:11:30Z'));
    const moved = db.queryCalls('INSERT INTO security_detection_state');
    expect(moved.map((call) => call.values)).toEqual([['p2', new Date('2026-12-14T10:00:00Z'), new Date('2026-12-14T10:10:00Z')]]);
  });

  it('stops adding findings at the project cap but still updates known ones', async () => {
    vi.stubEnv('SECURITY_DETECTION_PROJECTS', 'p1');
    const [known] = detectExposedRoutes([
      { service: null, method: 'GET', route: '/.env', statusCode: 200, count: 1, first: at, last: at, sample: 'r' }
    ]);
    const db = mockDatabase((text) => {
      if (/FROM projects p/.test(text)) return rows([{ id: 'p1', organizationId: 'o', processedUntil: at }]);
      if (/BETWEEN 200 AND 299\s+AND r.method IN/.test(text)) {
        return rows(['/.env', '/.git/config'].map((route) => ({ service: null, method: 'GET', route, statusCode: 200, count: 1, first: at, last: at, sample: 'r' })));
      }
      if (/SELECT fingerprint/.test(text)) {
        return rows([known.fingerprint, ...Array.from({ length: MAX_FINDINGS_PER_PROJECT - 1 }, (_, i) => `f${i}`)].map((fingerprint) => ({ fingerprint })));
      }
      return empty();
    });
    await new DetectionService(db as never).run(new Date('2026-12-14T10:06:30Z'));
    expect(db.queryCalls('INSERT INTO security_findings').map((call) => call.values[4])).toEqual([known.fingerprint]);
  });
});

describe('FindingsService', () => {
  const project = { id: 'proj_1', organizationId: 'org_1' };
  const user = { id: 'user_1', authMethod: 'supabase' } as never;
  const make = (onQuery: Parameters<typeof mockDatabase>[0], capture: unknown = null) => {
    const db = mockDatabase(onQuery);
    const projects = {
      resolveActiveProject: async () => project,
      requireActiveProject: async () => project,
      requireWritableProject: async () => project
    };
    return { db, service: new FindingsService(db as never, projects as never, { captureSettingsFor: async () => capture } as never) };
  };

  it('adds guidance, counts regressions as open, and says which checks can run', async () => {
    const { service } = make(
      (text) => /GROUP BY 1/.test(text)
        ? rows([
            { status: 'open', severity: 'high', ruleId: 'risky_cors', total: 2 },
            { status: 'regressed', severity: 'low', ruleId: 'path_probing', total: 1 },
            { status: 'resolved', severity: 'high', ruleId: 'risky_cors', total: 4 }
          ])
        : rows([{ id: 'sf_1', ruleId: 'risky_cors' }]),
      { enabled: true, captureHeaders: true, captureBodies: false }
    );
    const result = await service.list(user, {});
    expect(result.counts).toMatchObject({ all: 7, open: 3, regressed: 1, resolved: 4 });
    // The total follows every filter; severity counts follow all but the severity one.
    expect(await service.list(user, { status: 'open' })).toMatchObject({ total: 3, severityCounts: { critical: 0, high: 2, low: 1 } });
    expect(await service.list(user, { status: 'open', severity: 'low' })).toMatchObject({ total: 1, severityCounts: { high: 2, low: 1 } });
    expect(await service.list(user, { rule: 'risky_cors' })).toMatchObject({ total: 6, severityCounts: { high: 6, low: 0 } });
    expect(result.findings[0]).toMatchObject({ title: 'Risky CORS configuration', fix: expect.any(String) });
    const active = Object.fromEntries(result.checks.map((check) => [check.requires, check.active]));
    expect(active).toEqual({ metadata: true, headers: true, bodies: false });
  });

  it('says which checks need a server SDK when only browser requests arrive', async () => {
    const checksWith = async (hasServer?: boolean) => {
      const { service } = make((text) => (/server_seen_at/.test(text) && hasServer !== undefined ? rows([{ hasServer }]) : empty()));
      return (await service.list(user, {})).checks;
    };
    const browserOnly = await checksWith(false);
    expect(browserOnly.filter((check) => check.active).map((check) => check.id)).toEqual(['auth_failure_burst', 'server_error_burst']);
    expect(browserOnly.filter((check) => check.requires === 'server')).toHaveLength(8);
    for (const checks of [await checksWith(true), await checksWith()]) {
      expect(checks.some((check) => check.requires === 'server')).toBe(false);
    }
  });

  it('rejects unknown filters and statuses', async () => {
    const { service } = make(() => empty());
    await expect(service.list(user, { status: 'closed' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.list(user, { severity: 'urgent' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.list(user, { limit: '-1' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.update(user, 'sf_1', { status: 'regressed' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('only updates findings in the caller’s project', async () => {
    const { db, service } = make(() => empty());
    await expect(service.update(user, 'sf_other', { status: 'resolved' })).rejects.toBeInstanceOf(NotFoundException);
    expect(db.calls[0].text).toContain('WHERE project_id = $1 AND id = $2');
    expect(db.calls[0].values).toEqual(['proj_1', 'sf_other', 'resolved', 'user_1']);
  });

  it('requires the security scopes', async () => {
    const requireScope = vi.fn();
    const auth = { getDashboardUser: async () => user, requireScope };
    const findings = { list: async () => ({}), get: async () => ({}), update: async () => ({}) };
    const controller = new SecurityController(auth as never, findings as never);
    await controller.list('Bearer x');
    await controller.get('sf_1', 'Bearer x');
    await controller.update('sf_1', { status: 'ignored' }, 'Bearer x');
    expect(requireScope.mock.calls.map((call) => call[1])).toEqual(['security:read', 'security:read', 'security:write']);
  });
});
