import { describe, expect, it, vi } from 'vitest';
import { EventsService, isThirdPartyApiRequest } from '../src/modules/events/events.service';
import * as apiHosts from '../src/modules/events/third-party-hosts';
import * as sdkHosts from '../../../packages/sdk-js/src/core/third-party-hosts';
import { affected, mockDatabase, rows } from './helpers/mock-db';

vi.mock('../src/common/geo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/common/geo')>()),
  resolveGeo: (ip?: string) => (ip ? { ipAddress: ip } : {})
}));

function eventsService() {
  const db = mockDatabase((text) => {
    if (text.includes('FROM project_write_keys pwk')) return rows([{ project_id: 'proj_1', organization_id: 'org_1' }]);
    if (text.includes('INSERT INTO users')) return rows([{ external_id: 'u1', id: 'usr_1' }]);
    return affected(1);
  });
  const usage = { consumeProjectEvents: vi.fn().mockResolvedValue({ warningThreshold: null }) };
  const service = new EventsService(
    db as never,
    { deliverForEvent: vi.fn().mockResolvedValue(undefined) } as never,
    { afterProjectIngest: vi.fn().mockResolvedValue(undefined) } as never,
    usage as never
  );
  return { db, service, usage };
}

const base = { writeKey: 'key_abc', projectId: 'proj_1' };
const request = (host: string, path = '/collect') =>
  ({ method: 'POST', path, status: 204, durationMs: 40, instrumentation: 'browser', host });

describe('third-party telemetry hosts', () => {
  it('keeps the API list identical to the browser SDK list', () => {
    expect(apiHosts.THIRD_PARTY_TELEMETRY_HOSTS).toEqual(sdkHosts.THIRD_PARTY_TELEMETRY_HOSTS);
    expect(apiHosts.THIRD_PARTY_TELEMETRY_PATHS).toEqual(sdkHosts.THIRD_PARTY_TELEMETRY_PATHS);
  });

  it('recognises analytics beacons and leaves the customer API alone', () => {
    expect(isThirdPartyApiRequest('$api_request', request('k.clarity.ms'))).toBe(true);
    expect(isThirdPartyApiRequest('$api_request', request('gateway.umami.is', '/api/send'))).toBe(true);
    expect(isThirdPartyApiRequest('$api_request', request('www.facebook.com', '/tr'))).toBe(true);
    expect(isThirdPartyApiRequest('$api_request', request('www.GOOGLE-analytics.com:443', '/g/collect'))).toBe(true);
    expect(isThirdPartyApiRequest('$api_request', { url: 'https://o1.ingest.sentry.io/api/1/envelope/' })).toBe(true);

    expect(isThirdPartyApiRequest('$api_request', request('gamms.app', '/api/auth/session'))).toBe(false);
    expect(isThirdPartyApiRequest('$api_request', request('graph.facebook.com', '/v19.0/me'))).toBe(false);
    expect(isThirdPartyApiRequest('$api_request', request('notclarity.ms'))).toBe(false);
    expect(isThirdPartyApiRequest('$api_request', { method: 'GET', path: '/orders', status: 200 })).toBe(false);
    expect(isThirdPartyApiRequest('clarity_opened', request('k.clarity.ms'))).toBe(false);
  });
});

describe('ingestion drops third-party requests', () => {
  it('single ingest: stores and counts nothing for a Clarity beacon', async () => {
    const { db, service, usage } = eventsService();
    const result = await service.ingest({ ...base, eventName: '$api_request', anonymousId: 'a1', properties: request('k.clarity.ms') });

    expect(result).toEqual({ accepted: true, skipped: 'third_party_request' });
    expect(usage.consumeProjectEvents).not.toHaveBeenCalled();
    expect(db.queryCalls('INSERT INTO events')).toHaveLength(0);
  });

  it('batch ingest: skips beacons, counts and stores only the rest', async () => {
    const { db, service, usage } = eventsService();
    const response = await service.ingestBatch('key_abc', 'proj_1', [
      { eventName: '$api_request', anonymousId: 'a1', properties: request('k.clarity.ms') },
      { eventName: '$api_request', anonymousId: 'a1', properties: request('gamms.app', '/api/me/profile') },
      { eventName: '$api_request', anonymousId: 'a1', properties: request('gateway.umami.is', '/api/send') },
      { eventName: '$page', anonymousId: 'a1' }
    ]);

    expect(response.results[0]).toEqual({ accepted: true, skipped: 'third_party_request' });
    expect(response.results[2]).toEqual({ accepted: true, skipped: 'third_party_request' });
    expect(response.results[1]).toMatchObject({ accepted: true, eventId: expect.any(String) });
    expect(response.results[3]).toMatchObject({ accepted: true, eventId: expect.any(String) });
    expect(usage.consumeProjectEvents).toHaveBeenCalledWith(expect.anything(), 'org_1', 'proj_1', 2);
    expect(db.queryCalls('INSERT INTO events')).toHaveLength(1);
  });
});
