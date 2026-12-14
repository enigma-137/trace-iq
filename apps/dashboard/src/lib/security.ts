// Shared types and pure helpers for API security findings. Kept free of React so the
// link and evidence logic can be unit-tested.

export type FindingSeverity = 'low' | 'medium' | 'high' | 'critical';
export type FindingStatus = 'open' | 'regressed' | 'resolved' | 'ignored';
export type FindingStatusFilter = 'open' | 'resolved' | 'ignored' | 'all';

export interface SecurityFinding {
  id: string;
  source: 'passive' | 'active';
  ruleId: string;
  title: string;
  description: string;
  fix: string;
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

export interface SecurityCheck {
  id: string;
  title: string;
  /** What the check needs. `server`: requests recorded by a server SDK, and none has arrived lately. */
  requires: 'metadata' | 'headers' | 'bodies' | 'server';
  active: boolean;
}

export interface FindingsResponse {
  project: { id: string; name: string } | null;
  detectionEnabled: boolean;
  findings: SecurityFinding[];
  /** Findings matching the filters, across every page. */
  total: number;
  counts: Record<FindingStatus | 'all', number>;
  /** For the chosen status and check, whatever severity is chosen. */
  severityCounts: Record<FindingSeverity, number>;
  checks: SecurityCheck[];
}

export const STATUS_TABS: Array<{ value: FindingStatusFilter; label: string }> = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'ignored', label: 'Ignored' },
  { value: 'all', label: 'All' }
];
export const SEVERITIES: FindingSeverity[] = ['critical', 'high', 'medium', 'low'];
export const PAGE_SIZE = 10;

export interface FindingFilters {
  status: FindingStatusFilter;
  severity: FindingSeverity | '';
  rule: string;
  page: number;
}

export const DEFAULT_FINDING_FILTERS: FindingFilters = { status: 'open', severity: '', rule: '', page: 1 };

/** Link to one finding, expanded, in the Security section of the API page. */
export function findingHref(id: string, projectId?: string | null): string {
  const params = new URLSearchParams();
  if (projectId) params.set('projectId', projectId);
  params.set('finding', id);
  return `/dashboard/api-performance?${params.toString()}#security`;
}

export function findingsApiQuery(filters: FindingFilters, projectId?: string | null): string {
  const params = new URLSearchParams({ status: filters.status, limit: String(PAGE_SIZE) });
  if (projectId) params.set('projectId', projectId);
  if (filters.severity) params.set('severity', filters.severity);
  if (filters.rule) params.set('rule', filters.rule);
  if (filters.page > 1) params.set('offset', String((filters.page - 1) * PAGE_SIZE));
  return params.toString();
}

/** The recorded request that best shows the problem. */
export function sampleRequestHref(requestId: string, projectId?: string | null): string {
  const params = new URLSearchParams();
  if (projectId) params.set('projectId', projectId);
  params.set('range', '30d');
  params.set('request', requestId);
  return `/dashboard/requests?${params.toString()}`;
}

const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('en') : '0');
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

/** True when the finding comes from browser requests, which is weaker evidence than a server's. */
export function isSeenInBrowser({ evidence }: Pick<SecurityFinding, 'evidence'>): boolean {
  return evidence.seenIn === 'browser';
}

function browserNote(evidence: Record<string, unknown>): string {
  if (evidence.seenIn !== 'browser') return '';
  if (evidence.sessions === 1) return ' All came from one browser session, which is often an expired sign-in being retried.';
  return ` They came from ${count(evidence.sessions)} browser sessions.`;
}

/** What was seen, in a sentence or two, with any paths or names listed separately. */
export function describeEvidence({ ruleId, evidence }: Pick<SecurityFinding, 'ruleId' | 'evidence'>): { text: string; items: string[] } {
  const minutes = count(evidence.windowMinutes);
  switch (ruleId) {
    case 'auth_failure_burst':
      return { text: `${count(evidence.rejected)} of ${count(evidence.total)} requests were rejected within ${minutes} minutes.${browserNote(evidence)}`, items: [] };
    case 'server_error_burst':
      return { text: `${count(evidence.failed)} of ${count(evidence.total)} requests failed with a 5xx status within ${minutes} minutes.${evidence.seenIn === 'browser' ? ` They came from ${count(evidence.sessions)} browser ${evidence.sessions === 1 ? 'session' : 'sessions'}.` : ''}`, items: [] };
    case 'path_probing':
      return {
        text: `${count(evidence.notFound)} requests to ${count(evidence.differentPaths)} different paths returned 404 within ${minutes} minutes. Some of the paths:`,
        items: strings(evidence.samplePaths)
      };
    case 'exposed_sensitive_route':
      return {
        text:
          `A request for this path (${String(evidence.kind ?? 'sensitive path')}) returned status ${String(evidence.statusCode ?? '2xx')}.` +
          (evidence.likelyCatchAll ? ' This service also returned success for several other sensitive paths, so it may simply answer every path.' : ''),
        items: []
      };
    case 'missing_security_headers':
      return { text: `Missing from all ${count(evidence.sampledResponses)} sampled responses:`, items: strings(evidence.missing) };
    case 'risky_cors':
      return {
        text: 'A response allowed credentials with this origin:',
        items: [
          `Access-Control-Allow-Origin: ${String(evidence.allowedOrigin ?? '')}`,
          ...(evidence.samplePath ? [`Path: ${String(evidence.samplePath)}`] : [])
        ]
      };
    case 'secret_in_query':
      return { text: 'Parameters sent in the URL:', items: strings(evidence.parameters) };
    case 'error_details_exposed':
      return { text: `A ${String(evidence.statusCode ?? 'failed')} response contained: ${String(evidence.kind ?? 'error details')}.`, items: [] };
    case 'missing_credentials':
      return {
        text: `${count(evidence.withCredentials)} of the last ${count(evidence.recentRequests)} successful requests carried credentials. At least one that succeeded did not.`,
        items: []
      };
    case 'open_admin_route':
      return { text: `A request with no credentials or cookies returned status ${String(evidence.statusCode ?? '2xx')}.`, items: [] };
    default:
      return { text: 'See the sample request for details.', items: [] };
  }
}
