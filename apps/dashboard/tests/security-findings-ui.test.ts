import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FINDING_FILTERS,
  describeEvidence,
  findingHref,
  findingsApiQuery,
  isSeenInBrowser,
  sampleRequestHref
} from '../src/lib/security';

describe('security finding links and queries', () => {
  it('links to a finding in the Security section of the API page', () => {
    expect(findingHref('sf_1', 'proj_1')).toBe('/dashboard/api-performance?projectId=proj_1&finding=sf_1#security');
  });

  it('asks the API for one page at a time', () => {
    const first = new URLSearchParams(findingsApiQuery(DEFAULT_FINDING_FILTERS));
    expect(Object.fromEntries(first)).toEqual({ status: 'open', limit: '10' });
    const third = new URLSearchParams(findingsApiQuery({ status: 'all', severity: 'high', rule: 'risky_cors', page: 3 }, 'proj_1'));
    expect(Object.fromEntries(third)).toEqual({
      status: 'all', limit: '10', projectId: 'proj_1', severity: 'high', rule: 'risky_cors', offset: '20'
    });
  });

  it('links to the sample request', () => {
    expect(sampleRequestHref('req_1', 'proj_1')).toBe('/dashboard/requests?projectId=proj_1&range=30d&request=req_1');
  });
});

describe('describeEvidence', () => {
  it('says when a burst was seen in browsers, and by how many sessions', () => {
    const evidence = { rejected: 45, total: 45, windowMinutes: 5, seenIn: 'browser', sessions: 9 };
    expect(isSeenInBrowser({ evidence })).toBe(true);
    expect(describeEvidence({ ruleId: 'auth_failure_burst', evidence }).text).toContain('9 browser sessions');
    expect(describeEvidence({ ruleId: 'auth_failure_burst', evidence: { ...evidence, sessions: 1 } }).text).toContain('one browser session');
    expect(describeEvidence({ ruleId: 'auth_failure_burst', evidence: { rejected: 45, total: 45, windowMinutes: 5 } }).text).not.toContain('browser');
  });

  it('puts counts in words', () => {
    expect(describeEvidence({ ruleId: 'auth_failure_burst', evidence: { rejected: 1200, total: 1300, windowMinutes: 5 } }).text).toBe(
      '1,200 of 1,300 requests were rejected within 5 minutes.'
    );
  });

  it('lists names separately and warns about services that answer everything', () => {
    expect(describeEvidence({ ruleId: 'secret_in_query', evidence: { parameters: ['api_key'] } }).items).toEqual(['api_key']);
    const exposed = (likelyCatchAll: boolean) =>
      describeEvidence({ ruleId: 'exposed_sensitive_route', evidence: { kind: 'environment file', statusCode: 200, likelyCatchAll } }).text;
    expect(exposed(true)).toMatch(/may simply answer every path/);
    expect(exposed(false)).not.toMatch(/every path/);
  });

  it('copes with missing evidence and rules it does not know', () => {
    expect(describeEvidence({ ruleId: 'path_probing', evidence: {} }).items).toEqual([]);
    expect(describeEvidence({ ruleId: 'added_later', evidence: {} }).text).toBe('See the sample request for details.');
  });
});
