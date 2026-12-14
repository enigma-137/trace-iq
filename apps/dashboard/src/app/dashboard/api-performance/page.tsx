import Link from 'next/link';
import { redirect } from 'next/navigation';
import { DashboardShell } from '../DashboardShell';
import { withProjectId } from '../nav';
import { dashboardGet, requireDashboardSession } from '@/lib/dashboard';
import { requestsHrefForEndpoint, type RequestSort } from '@/lib/requests';
import { DEFAULT_FINDING_FILTERS, findingsApiQuery, type FindingsResponse, type SecurityFinding } from '@/lib/security';
import { DashCard, KpiStrip, RangeTabs, type Kpi } from '@/components/dashboard/DashCard';
import { EndpointList } from './EndpointList';
import { SecurityFindings } from './SecurityFindings';

export const dynamic = 'force-dynamic';

interface EndpointRow {
  method: string;
  path: string;
  count: number;
  avg: number;
  p95: number;
  status: number;
  errors: number;
}

interface ErrorRow {
  method: string;
  path: string;
  status: number;
  count: number;
}

type TimingSource = 'server' | 'client' | 'all';

interface ApiPerformanceResponse {
  project: { id: string; name: string } | null;
  days: number;
  source?: TimingSource;
  sources?: { server: number; client: number };
  summary: { totalRequests: number; errorCount: number; networkErrorCount?: number; errorRate: number; p95: number };
  highestLatency: EndpointRow[];
  highestError: ErrorRow[];
}

const SOURCES: Array<{ label: string; value: TimingSource }> = [
  { label: 'Server', value: 'server' },
  { label: 'Browser', value: 'client' },
  { label: 'All', value: 'all' }
];

const RANGES = [
  { label: '24h', value: '1' },
  { label: '7d', value: '7' },
  { label: '14d', value: '14' },
  { label: '30d', value: '30' }
];

/** How many endpoints each list can page through. */
const ENDPOINTS_LISTED = '50';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ApiPerformancePage({
  searchParams
}: {
  searchParams: { [key: string]: string | string[] | undefined };
}) {
  const { user, token } = await requireDashboardSession('/dashboard/api-performance');
  const days = firstParam(searchParams.days) ?? '7';
  const projectId = firstParam(searchParams.projectId);
  const requestedSource = firstParam(searchParams.source);
  const findingId = firstParam(searchParams.finding);
  const apiParams = new URLSearchParams({ days, endpoints: ENDPOINTS_LISTED });
  if (projectId) apiParams.set('projectId', projectId);
  if (requestedSource) apiParams.set('source', requestedSource);

  // Either half can fail without taking the other down.
  const [{ data, error }, security, linked] = await Promise.all([
    dashboardGet<ApiPerformanceResponse>(`/v1/dashboard/api-performance?${apiParams.toString()}`, token),
    dashboardGet<FindingsResponse>(`/v1/dashboard/security/findings?${findingsApiQuery(DEFAULT_FINDING_FILTERS, projectId)}`, token),
    findingId
      ? dashboardGet<{ finding: SecurityFinding }>(
          `/v1/dashboard/security/findings/${encodeURIComponent(findingId)}${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`,
          token
        )
      : null
  ]);

  if (!projectId && data?.project?.id) {
    const params = new URLSearchParams({ days, projectId: data.project.id });
    if (requestedSource) params.set('source', requestedSource);
    if (findingId) params.set('finding', findingId);
    redirect(`/dashboard/api-performance?${params.toString()}`);
  }

  const canonicalProjectId = data?.project?.id ?? projectId ?? null;
  const source: TimingSource = data?.source ?? 'all';
  const sourceCounts = data?.sources ?? { server: 0, client: 0 };
  const pageHref = (params: { days?: string; source?: string }) => {
    const query = new URLSearchParams({ days: params.days ?? days });
    const nextSource = params.source ?? requestedSource;
    if (nextSource) query.set('source', nextSource);
    return withProjectId(`/dashboard/api-performance?${query.toString()}`, canonicalProjectId);
  };

  const summary = data?.summary;
  const hasData = (summary?.totalRequests ?? 0) > 0;
  const link = { days, projectId: canonicalProjectId, source };

  return (
    <DashboardShell active="api-performance" title="API performance & security" userEmail={user.email} projectId={canonicalProjectId}>
      <div className="grid gap-12 pb-10">
        <section aria-labelledby="performance" className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="performance" className="text-xl font-semibold tracking-tight text-neutral-900 dark:text-white">
              Performance
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {sourceCounts.server > 0 && sourceCounts.client > 0 ? (
                <RangeTabs ranges={SOURCES} active={source} hrefFor={(value) => pageHref({ source: value })} />
              ) : null}
              <RangeTabs ranges={RANGES} active={days} hrefFor={(value) => pageHref({ days: value })} />
            </div>
          </div>

          {error ? (
            <div className="rounded-lg border border-red-200 px-4 py-2.5 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
              {error}
            </div>
          ) : !hasData ? (
            <DashCard title="No API requests in this period">
              <p className="text-sm text-neutral-500 dark:text-slate-400">
                Add <code className="font-mono text-xs">traceiq.middleware()</code> to your server, or enable{' '}
                <code className="font-mono text-xs">autoCaptureRequests</code> in the browser SDK.{' '}
                <Link className="font-medium text-neutral-900 underline underline-offset-2 dark:text-white" href="/docs?page=api-performance">
                  Read the docs
                </Link>
              </p>
            </DashCard>
          ) : (
            <>
              <KpiStrip items={kpis(summary as ApiPerformanceResponse['summary'], days, security.data)} />
              {source !== 'server' && sourceCounts.client > 0 ? (
                <p className="text-xs text-neutral-500 dark:text-slate-400">
                  {source === 'client' ? 'These are' : 'This includes'} browser timings. They cover the full trip from the visitor&apos;s
                  device, so they run higher than your server&apos;s own response times.
                  {sourceCounts.server === 0 ? (
                    <>
                      {' '}
                      Add <code className="font-mono">traceiq.middleware()</code> to your server to see those.
                    </>
                  ) : null}
                </p>
              ) : null}
              <div className="grid gap-4 lg:grid-cols-2">
                <EndpointList
                  key={`Slowest endpoints ${days} ${source}`}
                  title="Slowest endpoints"
                  valueHeader="p95"
                  rows={(data?.highestLatency ?? []).map((row) => ({
                    method: row.method,
                    path: row.path,
                    status: row.status,
                    value: formatMs(row.p95),
                    href: requestsHrefForEndpoint({ ...link, method: row.method, path: row.path, sort: 'duration' as RequestSort })
                  }))}
                />
                <EndpointList
                  key={`Most errors ${days} ${source}`}
                  title="Most errors"
                  valueHeader="Count"
                  empty="No failed requests in this period."
                  rows={(data?.highestError ?? []).map((row) => ({
                    method: row.method,
                    path: row.path,
                    status: row.status,
                    value: row.count.toLocaleString('en'),
                    href: requestsHrefForEndpoint({
                      ...link,
                      method: row.method,
                      path: row.path,
                      status: row.status ? String(row.status) : undefined
                    })
                  }))}
                />
              </div>
            </>
          )}
        </section>

        <section id="security" aria-labelledby="security-heading" className="scroll-mt-20 border-t border-neutral-200 pt-10 dark:border-slate-800">
          {security.data ? (
            <SecurityFindings
              key={`${canonicalProjectId}:${findingId ?? ''}`}
              projectId={canonicalProjectId}
              initial={security.data}
              linked={linked?.data?.finding ?? null}
            />
          ) : (
            <>
              <h2 id="security-heading" className="text-xl font-semibold tracking-tight text-neutral-900 dark:text-white">
                Security
              </h2>
              <p className="mt-2 text-sm text-neutral-500 dark:text-slate-400">{security.error ?? 'Could not load security findings.'}</p>
            </>
          )}
        </section>
      </div>
    </DashboardShell>
  );
}

function kpis(summary: ApiPerformanceResponse['summary'], days: string, security: FindingsResponse | null): Kpi[] {
  const failed = summary.errorCount.toLocaleString('en');
  const items: Kpi[] = [
    { label: 'Requests', value: summary.totalRequests.toLocaleString('en'), hint: `Last ${rangeLabel(days)}` },
    {
      label: 'Error rate',
      value: `${summary.errorRate}%`,
      hint: summary.networkErrorCount
        ? `${failed} failed · ${summary.networkErrorCount.toLocaleString('en')} got no response`
        : `${failed} failed (4xx/5xx or no response)`
    },
    { label: 'p95 latency', value: formatMs(summary.p95), hint: '95% of requests are faster' }
  ];
  // A zero here would read as "safe", so say nothing while the checks are off.
  if (security && (security.detectionEnabled || security.counts.open > 0)) {
    items.push({
      label: 'Security findings',
      value: security.counts.open.toLocaleString('en'),
      hint: (
        <a href="#security" className="underline underline-offset-2">
          View open findings
        </a>
      )
    });
  }
  return items;
}

function rangeLabel(days: string): string {
  return RANGES.find((range) => range.value === days)?.label ?? `${days}d`;
}

function formatMs(value: number): string {
  if (!value) return '0 ms';
  // Trim a trailing .0 so 21.0 reads as 21.
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} ms`;
}
