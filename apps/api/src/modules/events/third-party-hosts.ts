/**
 * Hosts of analytics, tracking, session-recording and error-reporting services.
 * A browser `$api_request` to one of them is another tool's telemetry, not the
 * customer's API, so live ingestion drops it before it is stored or counted
 * against the plan. This covers SDK versions released before the browser SDK
 * learned to skip them itself.
 *
 * Mirrors `packages/sdk-js/src/core/third-party-hosts.ts`; keep both lists equal
 * (`tests/third-party-requests.test.ts` checks).
 * A host matches itself and any subdomain (`clarity.ms` covers `k.clarity.ms`).
 */
export const THIRD_PARTY_TELEMETRY_HOSTS: readonly string[] = [
  // Product analytics and session recording
  'clarity.ms',
  'umami.is',
  'google-analytics.com',
  'analytics.google.com',
  'googletagmanager.com',
  'doubleclick.net',
  'hotjar.com',
  'hotjar.io',
  'segment.io',
  'segment.com',
  'mixpanel.com',
  'posthog.com',
  'amplitude.com',
  'heapanalytics.com',
  'fullstory.com',
  'plausible.io',
  'logrocket.io',
  'lr-ingest.io',
  'lr-in-prod.com',
  'mouseflow.com',
  'smartlook.com',
  'cloudflareinsights.com',
  'vercel-insights.com',
  // Ads and marketing pixels
  'connect.facebook.net',
  'bat.bing.com',
  'px.ads.linkedin.com',
  'snap.licdn.com',
  'analytics.tiktok.com',
  'ct.pinterest.com',
  // Error reporting, RUM and support widgets
  'sentry.io',
  'browser-intake-datadoghq.com',
  'browser-intake-datadoghq.eu',
  'nr-data.net',
  'bugsnag.com',
  'intercom.io',
  'intercomcdn.com'
];

/** Paths on otherwise ordinary hosts that are tracking pixels. */
export const THIRD_PARTY_TELEMETRY_PATHS: ReadonlyArray<{ host: string; path: string }> = [
  { host: 'facebook.com', path: '/tr' }
];

/** True when `host` (optionally with a port) belongs to a known telemetry service. */
export function isThirdPartyTelemetryHost(host: string | undefined | null, path?: string | null): boolean {
  if (!host) return false;
  const hostname = host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  const matches = (domain: string) => hostname === domain || hostname.endsWith(`.${domain}`);
  if (THIRD_PARTY_TELEMETRY_HOSTS.some(matches)) return true;
  if (!path) return false;
  return THIRD_PARTY_TELEMETRY_PATHS.some((rule) =>
    matches(rule.host) && (path === rule.path || path.startsWith(`${rule.path}/`) || path.startsWith(`${rule.path}?`)));
}
