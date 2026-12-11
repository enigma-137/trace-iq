/**
 * Dashboard paths that Ask TraceIQ links to ("View in TraceIQ" evidence cards and
 * action results). Build every chat link here, never as a hand-written string, so a
 * renamed or deleted page breaks in one place. tests/dashboard-links.test.ts checks
 * each builder against the dashboard's real pages (apps/dashboard/src/app).
 */

const enc = encodeURIComponent;

// Lookback days -> the Requests explorer's range presets (dashboard lib/requests.ts).
const REQUEST_RANGES: Record<string, string> = { '1': '24h', '7': '7d', '30': '30d' };

export const dashboardLinks = {
  home: () => '/dashboard',
  funnel: (id: string) => `/dashboard/funnels/${enc(id)}`,
  newInsight: () => '/dashboard/insights/new',
  insight: (id: string) => `/dashboard/insights/${enc(id)}`,
  errorIssue: (type: string, message: string) => `/dashboard/errors?${new URLSearchParams({ type, message })}`,
  /** The Requests explorer filtered to one endpoint over the same lookback. */
  requestsForEndpoint: (endpoint: { method?: string; path: string; days?: string }) => {
    const params = new URLSearchParams({ range: REQUEST_RANGES[endpoint.days ?? '7'] ?? '7d' });
    if (endpoint.method) params.set('method', endpoint.method.toUpperCase());
    params.set('route', endpoint.path);
    return `/dashboard/requests?${params}`;
  },
  flag: (id: string) => `/dashboard/flags/${enc(id)}`,
  user: (id: string) => `/dashboard/users/${enc(id)}`,
  replay: (id: string) => `/dashboard/replays/${enc(id)}`,
  dashboard: (id: string) => `/dashboard/dashboards/${enc(id)}`,
  webhooks: () => '/dashboard/webhooks',
  alerts: () => '/dashboard/alerts',
  retention: () => '/dashboard/retention',
  cohorts: () => '/dashboard/cohorts'
};

export type DashboardLinkName = keyof typeof dashboardLinks;
