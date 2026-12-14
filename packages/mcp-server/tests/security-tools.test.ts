import { afterEach, describe, expect, it, vi } from 'vitest';
import { dashboardLink } from '../src/links.js';
import { MCP_SCOPES } from '../src/scopes.js';
import { tools } from '../src/tools.js';
import { JsonObject } from '../src/types.js';
import { validateArgs } from '../src/validate.js';

const call = (name: string, args: JsonObject = {}) => {
  const tool = tools.find((candidate) => candidate.name === name)!;
  return tool.handler(validateArgs(tool.schema, args));
};

function stubApi(body: unknown) {
  const calls: Array<{ method: string; url: URL; body: unknown }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: URL | string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', url: new URL(String(input)), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return new Response(JSON.stringify(body), { status: 200 });
  }));
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('security tools', () => {
  it('lists open findings by default, with the filters given', async () => {
    const calls = stubApi({ project: { id: 'p' }, detectionEnabled: true, findings: [] });
    const result = (await call('list_security_findings', { severity: 'high', limit: 500, projectId: 'p' })) as JsonObject;
    expect(calls[0].url.pathname).toBe('/v1/dashboard/security/findings');
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ status: 'open', severity: 'high', limit: '100', offset: '0', projectId: 'p' });
    expect(result.note).toBeUndefined();
  });

  it('says when checks are off, so an empty list is not read as a clean result', async () => {
    stubApi({ project: { id: 'p' }, detectionEnabled: false, findings: [] });
    expect((await call('list_security_findings')) as JsonObject).toMatchObject({ note: expect.stringContaining('off for this project') });
  });

  it('updates a finding by id', async () => {
    const calls = stubApi({ finding: { id: 'sf/1', status: 'resolved' } });
    await call('update_security_finding', { findingId: 'sf/1', status: 'resolved' });
    expect(calls[0]).toMatchObject({ method: 'PATCH', body: { status: 'resolved' } });
    expect(calls[0].url.pathname).toBe('/v1/dashboard/security/findings/sf%2F1');
    expect(() => call('update_security_finding', { findingId: 'sf_1', status: 'deleted' })).toThrow();
  });

  it('asks for the security scopes and links to the finding', () => {
    expect(MCP_SCOPES).toEqual(expect.arrayContaining(['security:read', 'security:write']));
    expect(dashboardLink('update_security_finding', { findingId: 'sf_1' }, {}, 'https://traceiq.run')).toBe(
      'https://traceiq.run/dashboard/api-performance?finding=sf_1#security'
    );
  });
});
