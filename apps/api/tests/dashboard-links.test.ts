import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dashboardLinks, type DashboardLinkName } from '../src/modules/ai/dashboard-links';
import { dashboardLink, linkedTools } from '../../../packages/mcp-server/src/links';

/**
 * Guards against links to dashboard pages that don't exist. The dashboard's pages are
 * files (apps/dashboard/src/app/**\/page.tsx), so every /dashboard path we generate or
 * write by hand must match one of them. When this fails, either fix the link or, if the
 * page really moved, update the link to its new route.
 */

const repoRoot = resolve(__dirname, '../../..');
const appDir = join(repoRoot, 'apps/dashboard/src/app');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === '.next') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/** One matcher per page or route handler, built from its folder path. */
const routes = walk(appDir)
  .filter((file) => /[\\/](page|route)\.(tsx?|jsx?)$/.test(file))
  .map((file) => {
    const segments = relative(appDir, file)
      .split(sep)
      .slice(0, -1)
      .filter((segment) => !/^\(.*\)$/.test(segment)); // route groups don't appear in the URL
    const pattern = segments
      .map((segment) => {
        if (/^\[\[\.\.\..+\]\]$/.test(segment)) return '(?:/.+)?';
        if (/^\[\.\.\..+\]$/.test(segment)) return '/.+';
        if (/^\[.+\]$/.test(segment)) return '/[^/]+';
        return `/${segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`;
      })
      .join('');
    const dynamic = segments.some((segment) => segment.startsWith('['));
    return { route: `/${segments.join('/')}`, regex: new RegExp(`^${pattern || '/'}$`), dynamic };
  });

/**
 * Whether a page serves this path. A fixed path (no IDs in it) must match a fixed page:
 * `/dashboard/insights/trends` would otherwise pass as an insight with the ID "trends",
 * which is how a broken link slipped through before. Pass `hasId` when the path holds a
 * real dynamic value, such as `/dashboard/funnels/<id>`.
 */
function pageExists(path: string, hasId = false): boolean {
  const pathname = path.split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  return routes.some((r) => (hasId || !r.dynamic) && r.regex.test(pathname));
}

describe('dashboard route list', () => {
  it('finds the dashboard pages', () => {
    // Sanity check, so a moved app directory can't make every other test pass vacuously.
    expect(routes.length).toBeGreaterThan(20);
    expect(pageExists('/dashboard')).toBe(true);
    expect(pageExists('/dashboard/funnels/abc', true)).toBe(true);
    expect(pageExists('/dashboard/monitoring')).toBe(false);
    expect(pageExists('/dashboard/insights/trends')).toBe(false);
  });
});

describe('Ask TraceIQ link builders', () => {
  // Every builder needs a sample call; adding a builder without one fails below.
  const samples: Record<DashboardLinkName, () => string> = {
    home: () => dashboardLinks.home(),
    funnel: () => dashboardLinks.funnel('sample-id'),
    newInsight: () => dashboardLinks.newInsight(),
    insight: () => dashboardLinks.insight('sample-id'),
    errorIssue: () => dashboardLinks.errorIssue('TypeError', 'x is undefined'),
    requestsForEndpoint: () => dashboardLinks.requestsForEndpoint({ method: 'post', path: '/api/auth/refresh-token', days: '7' }),
    flag: () => dashboardLinks.flag('sample-id'),
    user: () => dashboardLinks.user('user/with space'),
    replay: () => dashboardLinks.replay('sample-id'),
    dashboard: () => dashboardLinks.dashboard('sample-id'),
    webhooks: () => dashboardLinks.webhooks(),
    alerts: () => dashboardLinks.alerts(),
    retention: () => dashboardLinks.retention(),
    cohorts: () => dashboardLinks.cohorts()
  };

  it('has a sample for every builder', () => {
    expect(Object.keys(samples).sort()).toEqual(Object.keys(dashboardLinks).sort());
  });

  it.each(Object.entries(samples))('%s links to a page that exists', (name, build) => {
    const url = build();
    const takesId = dashboardLinks[name as DashboardLinkName].length > 0;
    expect(pageExists(url, takesId), `${url} matches no page in apps/dashboard/src/app`).toBe(true);
  });

  it('scopes endpoint links to the endpoint', () => {
    const url = new URL(dashboardLinks.requestsForEndpoint({ method: 'post', path: '/api/a b', days: '30' }), 'https://x');
    expect(url.pathname).toBe('/dashboard/requests');
    expect(Object.fromEntries(url.searchParams)).toEqual({ range: '30d', method: 'POST', route: '/api/a b' });
  });
});

describe('MCP server links', () => {
  const sampleArgs = {
    projectId: 'project-1',
    funnelId: 'sample-id',
    userId: 'sample-id',
    flagId: 'sample-id',
    dashboardId: 'sample-id',
    experimentId: 'sample-id',
    surveyId: 'sample-id',
    monitorId: 'sample-id',
    issueId: 'sample-id',
    logId: 'sample-id',
    requestId: 'sample-id',
    type: 'TypeError',
    message: 'x is undefined'
  };

  it.each(linkedTools)('%s links to a page that exists', (tool) => {
    for (const args of [{}, sampleArgs]) {
      const url = dashboardLink(tool, args, { id: 'sample-id' }, 'https://dashboard.example');
      if (!url) continue;
      const { pathname } = new URL(url);
      expect(pageExists(pathname, pathname.includes('sample-id')), `${tool} -> ${pathname} matches no page in apps/dashboard/src/app`).toBe(true);
    }
  });
});

describe('hand-written /dashboard links', () => {
  const sourceDirs = ['apps/api/src', 'packages/mcp-server/src', 'apps/dashboard/src'];

  /** Replaces each `${...}` (with nested braces) by `:param`, so a template becomes a path. */
  function flattenTemplates(text: string): string {
    let out = '';
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '$' && text[i + 1] === '{') {
        let depth = 1;
        let j = i + 2;
        for (; j < text.length && depth > 0; j++) {
          if (text[j] === '{') depth++;
          else if (text[j] === '}') depth--;
        }
        out += ':param';
        i = j - 1;
      } else {
        out += text[i];
      }
    }
    return out;
  }

  const found: Array<{ where: string; path: string }> = [];
  for (const dir of sourceDirs) {
    for (const file of walk(join(repoRoot, dir))) {
      if (!/\.(tsx?|jsx?)$/.test(file) || /\.(test|spec)\./.test(file)) continue;
      const lines = flattenTemplates(readFileSync(file, 'utf8')).split('\n');
      lines.forEach((line, index) => {
        // A path starting at a quote, backtick or `:param` (a base URL); `v1/dashboard` API routes are skipped.
        for (const match of line.matchAll(/(?<=['"`]|:param)\/dashboard(?:\/[^'"`?#\s<>)\\,]*)?/g)) {
          found.push({ where: `${relative(repoRoot, file)}:${index + 1}`, path: match[0] });
        }
      });
    }
  }

  it('finds the links it checks', () => {
    expect(found.length).toBeGreaterThan(50);
  });

  it('all point to pages that exist', () => {
    const broken = found
      .filter(({ path }) => !path.includes(':path*')) // Next.js middleware matcher syntax, not a link
      .filter(({ path }) => {
        const concrete = path
          .replace(/(?<!\/):param.*$/, '') // `/dashboard/surveys${query}`: a suffix glued to a segment is a query string
          .replace(/\/:param[^/]*/g, '/x'); // `/dashboard/funnels/${id}`: a whole segment is a dynamic value
        return !pageExists(concrete, concrete.includes('/x'));
      });
    expect(broken.map(({ where, path }) => `${where}  ${path}`)).toEqual([]);
  });
});
