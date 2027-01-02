import type { ReactNode } from 'react';
import Link from 'next/link';
import { DocsLayout } from './DocsLayout';
import { CodeBlock } from './CodeBlock';
import { SessionReplayDocs } from './SessionReplayDocs';
import { sdkDocsSections } from './sdk-docs';
import { SDK_VERSIONS } from '@/lib/sdkVersions';
import { buildRevenueSetupPrompt } from '@/lib/revenue-setup-prompt';

export const docsSections = [
  { id: 'welcome', label: 'Welcome', category: 'Getting started' },
  { id: 'quickstart', label: 'Quickstart', category: 'Getting started' },
  { id: 'methods', label: 'SDK methods', category: 'Getting started' },
  { id: 'config', label: 'Configuration', category: 'Getting started' },
  { id: 'autocapture', label: 'Autocapture', category: 'Getting started' },
  { id: 'migrate-posthog', label: 'Migrate from PostHog', category: 'Getting started' },
  { id: 'self-hosting', label: 'Self-hosting', category: 'Deployment' },
  ...sdkDocsSections,
  { id: 'web-analytics', label: 'Web analytics', category: 'Features' },
  { id: 'session-replay', label: 'Session Replay', category: 'Features' },
  { id: 'insights', label: 'Insights', category: 'Features' },
  { id: 'funnels', label: 'Funnels', category: 'Features' },
  { id: 'retention', label: 'Retention', category: 'Features' },
  { id: 'cohorts', label: 'Cohorts', category: 'Features' },
  { id: 'flags', label: 'Feature flags', category: 'Features' },
  { id: 'experiments', label: 'Experiments', category: 'Features' },
  { id: 'surveys', label: 'Surveys', category: 'Features' },
  { id: 'synthetic-monitors', label: 'Synthetic monitors', category: 'Features' },
  { id: 'status-pages', label: 'Status pages', category: 'Features' },
  { id: 'alerts', label: 'Alerts', category: 'Features' },
  { id: 'dashboards', label: 'Dashboards', category: 'Features' },
  { id: 'public-sharing', label: 'Public sharing', category: 'Features' },
  { id: 'api-performance', label: 'API performance', category: 'Features' },
  { id: 'api-security', label: 'API security', category: 'Features' },
  { id: 'source-maps', label: 'Source maps', category: 'Features' },
  { id: 'logs', label: 'Logs', category: 'Features' },
  { id: 'revenue', label: 'Revenue', category: 'Features' },
  { id: 'links', label: 'Short links', category: 'Features' },
  { id: 'webhooks', label: 'Webhooks', category: 'Features' },
  { id: 'export', label: 'Data export', category: 'Features' },
  { id: 'achievements', label: 'Achievements', category: 'Features' },
  { id: 'events', label: 'Reserved events', category: 'Features' },
  { id: 'features', label: 'Feature guide', category: 'Features' },
  { id: 'ingestion', label: 'Server-side ingestion', category: 'Reference' },
  { id: 'cli', label: 'CLI', category: 'Reference' },
  { id: 'mcp', label: 'MCP server', category: 'Reference' }
];

export const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export const FALLBACK_PROJECT_ID = 'YOUR_PROJECT_ID';

export const FALLBACK_SNIPPET = `import { traceiq } from 'traceiq-sdk-js';

traceiq.initialize({
  projectId: 'YOUR_PROJECT_ID',
  writeKey: 'YOUR_PROJECT_WRITE_KEY',
  endpoint: '${apiBaseUrl}',
});

traceiq.track('signup_completed', { plan: 'pro' });`;

export function resolveActiveId(searchParams: { [key: string]: string | string[] | undefined } | undefined): string {
  const raw = Array.isArray(searchParams?.page) ? searchParams?.page[0] : searchParams?.page;
  return raw || 'welcome';
}

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 border-b border-neutral-200 py-8 first:pt-0 last:border-0 dark:border-slate-800">
      <h2 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-white">{title}</h2>
      <div className="mt-3 grid gap-3">{children}</div>
    </section>
  );
}

export function P({ children }: { children: ReactNode }) {
  return <p className="text-sm leading-6 text-neutral-600 dark:text-slate-400">{children}</p>;
}

export function Mono({ children }: { children: ReactNode }) {
  return (
    <code className="rounded border border-neutral-200 bg-neutral-100 px-1 py-0.5 font-mono text-xs text-neutral-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
      {children}
    </code>
  );
}

export function Code({ children, lang = 'ts' }: { children: string; lang?: string }) {
  return <CodeBlock codeText={children} lang={lang} />;
}

export function Bullets({ items }: { items: Array<[string, string]> }) {
  return (
    <ul className="grid gap-2">
      {items.map(([term, desc]) => (
        <li key={term} className="text-sm leading-6 text-neutral-600 dark:text-slate-400">
          <Mono>{term}</Mono> — {desc}
        </li>
      ))}
    </ul>
  );
}

export function OptionsTable({
  rows,
  headers = ['Option', 'Default', 'Description']
}: {
  rows: Array<[string, string, string]>;
  headers?: [string, string, string];
}) {
  return (
    <div className="overflow-hidden rounded-md border border-neutral-200 dark:border-slate-800">
      <div className="hidden grid-cols-[minmax(120px,.7fr)_minmax(110px,.8fr)_minmax(0,1.5fr)] gap-4 border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-neutral-400 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-500 md:grid">
        {headers.map((header) => (
          <span key={header}>{header}</span>
        ))}
      </div>
      <div className="divide-y divide-neutral-200 dark:divide-slate-800">
        {rows.map(([name, def, desc]) => (
          <div key={name} className="grid min-w-0 gap-1 px-4 py-3 md:grid-cols-[minmax(120px,.7fr)_minmax(110px,.8fr)_minmax(0,1.5fr)] md:gap-4">
            <span className="min-w-0 break-words font-mono text-xs text-neutral-900 dark:text-white">{name}</span>
            <span className="min-w-0 break-all font-mono text-xs text-neutral-500 dark:text-slate-400">{def}</span>
            <span className="min-w-0 break-words text-sm leading-5 text-neutral-600 dark:text-slate-400">{desc}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface DocsSectionBodyProps {
  id: string;
  projectId: string;
  apiBaseUrl: string;
  snippet: string;
}

export function DocsSectionBody({ id, projectId, apiBaseUrl, snippet }: DocsSectionBodyProps) {
  if (id === 'welcome') {
    return (
      <div className="space-y-8">
        {/* Docs Hero Header */}
        <div className="rounded-2xl border border-neutral-200 bg-white p-6 sm:p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/20 px-3 py-1 font-mono text-xs font-semibold text-blue-600 dark:border-cyan-400/20  dark:text-cyan-300">

              TraceIQ Documentation
            </span>
            <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-neutral-900 dark:text-white sm:text-4xl">
              TraceIQ Docs
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-neutral-600 dark:text-slate-300 sm:text-base">
              Instrument behavior telemetry, track conversion funnels, configure percentage feature flags, and run real-time user analytics across your web, mobile, and server applications.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                href="/docs?page=self-hosting"
                className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
              >
                Self-host TraceIQ
                <span aria-hidden>→</span>
              </Link>
              <Link
                href="/docs?page=quickstart"
                className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Start integration
                <span aria-hidden>→</span>
              </Link>
              <Link
                href="/docs?page=javascript"
                className="inline-flex h-9 items-center justify-center rounded-lg border border-neutral-300 bg-white px-4 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Browse SDKs
              </Link>
            </div>
          </div>
        </div>

        {/* Callout Box */}
        <div className="rounded-xl border-l-4 border-cyan-500 p-5 dark:border-cyan-400 dark:bg-cyan-950/30">
          <div className="flex items-center gap-2 text-sm font-bold text-cyan-700 dark:text-cyan-300">

            <span>Start with a clean setup</span>
          </div>
          <p className="mt-2 text-xs leading-5 text-neutral-700 dark:text-slate-300">
            TraceIQ is built for developer efficiency. Have your <code className="rounded border border-cyan-500/20 dark:bg-cyan-500/10 px-1 py-0.5 font-mono text-[11px] text-cyan-800 dark:text-cyan-200">Write Key</code> ready from Settings to begin capturing events, user identity timelines, and retention cohorts right away.
          </p>
        </div>

        {/* Choose Your Path Grid */}
        <PathCardsGrid basePath="/docs" />

        {/* Overview Details */}
        <Section id="welcome-details" title="Before You Install">
          <P>
            TraceIQ SDKs auto-batch telemetry payloads, handle offline retry logic, and support both client-side autocapture and server-side HTTP ingestion.
          </P>
          <Bullets
            items={[
              ['Getting started', 'Quickstart, SDK methods, configuration options, and automatic event capture.'],
              ['Deployment', 'One-command private setup, production topology, authentication modes, backups, migrations, and safe upgrades.'],
              ['SDKs', 'JavaScript, Flutter, React Native, Node.js, Go, Python, Swift, Kotlin, Rust, and PHP.'],
              ['Features', 'Web analytics, Web Vitals, public sharing, flags, alerts, dashboards, webhooks, and export.'],
              ['Reference', 'Direct REST ingestion over HTTP and the Model Context Protocol (MCP) server copilot.']
            ]}
          />
        </Section>
      </div>
    );
  }

  if (id === 'self-hosting') {
    return (
      <div className="space-y-8">
        <div className="rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 sm:p-8">
          <span className="inline-flex rounded-full border border-blue-500/20 px-3 py-1 font-mono text-xs font-semibold text-blue-600 dark:border-cyan-400/20 dark:text-cyan-300">
            Open source · your infrastructure
          </span>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-neutral-900 dark:text-white">Self-host TraceIQ</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-neutral-600 dark:text-slate-300 sm:text-base">
            Run a private local instance with one command, or deploy the API, PostgreSQL, Redis, and dashboard on infrastructure you control. Local authentication needs no hosted identity provider; Supabase remains available for shared installations that need accounts, teams, invitations, and 2FA.
          </p>
        </div>

        <Section id="local-install" title="One-command private installation">
          <P>Install Docker with Docker Compose, clone the repository, and start the complete local stack:</P>
          <Code lang="bash">{`docker compose -f compose.local.yml up -d --build`}</Code>
          <P>
            Open <Mono>http://localhost:3000</Mono>. Compose starts PostgreSQL 18, runs every pending migration, starts Redis and the API, then starts the dashboard. No TraceIQ account or Supabase project is required.
          </P>
          <OptionsTable rows={[
            ['Project ID', 'proj_local', 'The project created automatically for local mode.'],
            ['Write key', 'trq_local_development_only', 'Development key for browser, mobile, server, and HTTP ingestion.'],
            ['API URL', 'http://localhost:4000', 'Loopback-bound API endpoint used by the SDK and dashboard.']
          ]} />
          <Code lang="bash">{`docker compose -f compose.local.yml ps
curl http://localhost:4000/health`}</Code>
          <div className="rounded-lg border border-amber-300 p-4 text-sm leading-6 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            Local mode is designed for one operator on their own machine. Both HTTP services bind to loopback, and PostgreSQL and Redis are not published. Do not expose this configuration through a public reverse proxy.
          </div>
          <P>Stop the containers without deleting PostgreSQL data:</P>
          <Code lang="bash">{`docker compose -f compose.local.yml down`}</Code>
        </Section>

        <Section id="auth-modes" title="Choose an authentication mode">
          <P>Supabase is not required. Choose the path that matches who can reach the dashboard:</P>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border-2 border-blue-500 p-5 dark:border-cyan-500 dark:bg-cyan-500/10">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-cyan-300">No hosted auth</span>
              <h3 className="mt-2 text-base font-bold text-neutral-900 dark:text-white">Private local mode</h3>
              <p className="mt-2 text-sm leading-6 text-neutral-600 dark:text-slate-300">No login, Supabase project, or external identity service. Intended for one operator on localhost, a private machine, or a trusted private network.</p>
              <code className="mt-4 block rounded-md bg-slate-950 p-3 font-mono text-xs text-slate-200">AUTH_MODE=local<br />NEXT_PUBLIC_AUTH_MODE=local</code>
            </div>
            <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900/70">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-slate-400">Team authentication</span>
              <h3 className="mt-2 text-base font-bold text-neutral-900 dark:text-white">Supabase mode</h3>
              <p className="mt-2 text-sm leading-6 text-neutral-600 dark:text-slate-300">Use when multiple people need accounts, organizations, invitations, team permissions, and two-factor authentication.</p>
              <code className="mt-4 block rounded-md bg-slate-950 p-3 font-mono text-xs text-slate-200">AUTH_MODE=supabase<br />NEXT_PUBLIC_AUTH_MODE=supabase</code>
            </div>
          </div>
          <P>
            The API and dashboard modes must match. Supabase variables are read only in Supabase mode. Local mode contains no login boundary, so never expose its dashboard directly to the public internet; keep it loopback-bound, behind a VPN, or protected by a trusted access proxy.
          </P>
        </Section>

        <Section id="production-topology" title="Production topology">
          <P>The verified production shape keeps the public dashboard and API deployment independent:</P>
          <Code lang="text">{`Dashboard host (Vercel or Node.js)
              |
              v
API domain -> Caddy -> 127.0.0.1:4000
                         |
                    Docker Compose
                    |- NestJS API
                    |- PostgreSQL 18
                    \\- Redis 7`}</Code>
          <Bullets items={[
            ['Dashboard', 'Deploy apps/dashboard as a Next.js application and set its NEXT_PUBLIC_* values at build time.'],
            ['API', 'Bind port 4000 to loopback and expose it only through a TLS reverse proxy such as Caddy.'],
            ['PostgreSQL and Redis', 'Keep both services on the private Compose network; do not publish their ports.'],
            ['CORS', 'Set CORS_ORIGINS to the exact dashboard and instrumented website origins that should reach the API.']
          ]} />
        </Section>

        <Section id="production-environment" title="Production environment">
          <P>Copy <Mono>.env.example</Mono> to <Mono>.env</Mono>, replace every placeholder, and keep the file out of Git. Begin with the values common to both authentication modes:</P>
          <Code lang="dotenv">{`DATABASE_URL=postgresql://traceiq:UNIQUE_PASSWORD@postgres:5432/traceiq?sslmode=disable
DATABASE_SSL=false
REDIS_URL=redis://redis:6379
CORS_ORIGINS=https://analytics.example.com,https://www.example.com
NEXT_PUBLIC_API_URL=https://api.example.com
NEXT_PUBLIC_WAITLIST_ONLY=false`}</Code>
          <h3 className="pt-2 text-base font-bold text-neutral-900 dark:text-white">Option A: private local authentication</h3>
          <Code lang="dotenv">{`AUTH_MODE=local
NEXT_PUBLIC_AUTH_MODE=local
LOCAL_PROJECT_WRITE_KEY=replace-with-a-random-write-key

# Required only when the API container binds beyond loopback internally.
# Keep the host port loopback-only or privately protected.
LOCAL_AUTH_ALLOW_NETWORK=true`}</Code>
          <P>No <Mono>SUPABASE_*</Mono> or <Mono>NEXT_PUBLIC_SUPABASE_*</Mono> values are needed for this path.</P>
          <h3 className="pt-2 text-base font-bold text-neutral-900 dark:text-white">Option B: Supabase authentication</h3>
          <Code lang="dotenv">{`AUTH_MODE=supabase
NEXT_PUBLIC_AUTH_MODE=supabase

SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_ANON_KEY=YOUR_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY

NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_ANON_KEY`}</Code>
          <P>
            Inside Compose, use <Mono>postgres</Mono> rather than <Mono>localhost</Mono> as the database hostname. Only Supabase-mode installations need to configure the production dashboard callback URL in Supabase Auth. Never expose <Mono>SUPABASE_SERVICE_ROLE_KEY</Mono> to the dashboard or browser.
          </P>
        </Section>

        <Section id="first-deployment" title="First VPS deployment">
          <Code lang="bash">{`docker compose up -d postgres redis
docker compose build api
docker compose run --rm api npm run migrate --workspace=@traceiq/api
docker compose up -d api
docker compose ps
curl http://127.0.0.1:4000/health`}</Code>
          <P>Point the API DNS record to the VPS and proxy the public API hostname to the loopback API:</P>
          <Code lang="caddy">{`api.example.com {
  reverse_proxy 127.0.0.1:4000
}`}</Code>
          <P>Then build or deploy the dashboard with its production environment values and verify that its origin is included in <Mono>CORS_ORIGINS</Mono>.</P>
        </Section>

        <Section id="backups-upgrades" title="Backups, migrations, and safe upgrades">
          <P>Back up PostgreSQL before migrations or major upgrades. Store the dump outside the Compose volume and test restoration periodically.</P>
          <Code lang="bash">{`docker compose exec -T postgres pg_dump -U traceiq -d traceiq --no-owner --no-acl > traceiq-backup.sql`}</Code>
          <Code lang="bash">{`git pull --ff-only
docker compose build api
docker compose run --rm api npm run migrate --workspace=@traceiq/api
docker compose up -d api
docker compose ps
curl http://127.0.0.1:4000/health`}</Code>
          <div className="rounded-lg border border-red-300 p-4 text-sm leading-6 text-red-900 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
            Never use <Mono>docker compose down -v</Mono> during an upgrade. The <Mono>-v</Mono> flag removes the PostgreSQL volume and can permanently delete analytics data.
          </div>
        </Section>

        <Section id="operations-checklist" title="Operational checklist">
          <Bullets items={[
            ['Credentials', 'Use unique database passwords and rotate exposed Supabase, project, email, AI, and access-token secrets.'],
            ['Backups', 'Back up before migrations, keep copies outside the VPS, and test restoration.'],
            ['Network', 'Expose only the TLS proxy; keep API, PostgreSQL, and Redis ports private or loopback-bound.'],
            ['Monitoring', 'Watch API health, disk capacity, PostgreSQL growth, backup completion, and container restarts.'],
            ['Updates', 'Review dependency and container-image changes before deploying them.']
          ]} />
        </Section>
      </div>
    );
  }

  if (id === 'quickstart') {
    return (
      <Section id="quickstart" title="Quickstart">
        <P>
          Install the latest browser SDK (currently <Mono>v{SDK_VERSIONS.javascript}</Mono>) and initialize it with
          your project credentials from Settings.
        </P>
        <Code lang="bash">{`npm install traceiq-sdk-js@latest`}</Code>
        <Code lang="ts">{snippet}</Code>
        <P>
          That&apos;s it — events start flowing to <Mono>Events</Mono> within seconds. Grab your write key from{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/settings">
            Settings
          </a>
          .
        </P>
        <P>
          Prefer a guided setup? <Mono>npx traceiq-cli</Mono> detects your framework, installs the SDK, writes the env
          vars and confirms the first event arrives. See the{' '}
          <Link className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/docs?page=cli">
            CLI
          </Link>{' '}
          guide.
        </P>
      </Section>
    );
  }

  if (id === 'methods') {
    const h3 = 'pt-2 text-base font-semibold text-neutral-900 dark:text-white';
    return (
      <div className="space-y-8">
        <Section id="methods" title="SDK methods">
          <P>
            Every SDK has the same small set of methods. The examples use the browser SDK (the <Mono>traceiq</Mono>{' '}
            singleton from <Mono>traceiq-sdk-js</Mono>); the last section lists the names in the other SDKs.
          </P>
          <OptionsTable
            headers={['Method', 'Answers', 'What it does']}
            rows={[
              ['identify()', 'Who is this?', 'Ties events to a signed-in person and saves their traits to a profile.'],
              ['track()', 'What did they do?', 'Records an action, such as checkout_started, with its details.'],
              ['page()', 'Where are they?', 'Records a page view. Single-page apps call it on every route change.'],
              ['group()', 'Which account are they in?', 'Puts the person in a company, team, school or department.'],
              ['alias()', 'Same person, new ID?', 'Links an old ID (for example a guest ID) to the new one.'],
              ['captureException()', 'What broke?', 'Reports an error you caught. Uncaught errors are captured for you.'],
              ['log()', 'What happened inside?', 'Sends a structured log line to Logs.']
            ]}
          />
        </Section>

        <Section id="methods-people" title="How TraceIQ tracks a person">
          <P>
            On the first visit the SDK creates an <strong>anonymous ID</strong> and keeps it in{' '}
            <Mono>localStorage</Mono>, so every event from that browser is connected even before sign-in. When you call{' '}
            <Mono>identify()</Mono>, the events that follow carry your user ID, and TraceIQ links the anonymous history
            to the same profile.
          </P>
          <P>
            The signed-in user and their group live in memory, not in storage. Call <Mono>identify()</Mono> and{' '}
            <Mono>group()</Mono> <strong>every time your app loads</strong> with a signed-in user (for example where
            your auth state resolves), not only on the sign-in screen. Otherwise events after a page refresh are
            recorded as anonymous.
          </P>
          <Code lang="ts">{`// e.g. in your auth provider, once the session is known
if (session?.user) {
  traceiq.identify({
    userId: session.user.id,
    traits: { email: session.user.email, name: session.user.name, plan: session.user.plan }
  });
  traceiq.group({
    organizationId: session.user.departmentId,
    traits: { name: session.user.departmentName }
  });
}`}</Code>
        </Section>

        <Section id="methods-identify" title="identify()">
          <Code lang="ts">{`traceiq.identify({ userId: 'user_123', traits: { email: 'ada@example.com', name: 'Ada', plan: 'pro' } });`}</Code>
          <OptionsTable
            headers={['Parameter', 'Required', 'Description']}
            rows={[
              ['userId', 'required', 'Your own stable ID for the person, such as the database ID. Avoid email addresses: they change.'],
              ['traits', 'optional', 'Facts about the person (name, email, plan, role). Shown on their profile in Users.']
            ]}
          />
          <P>
            The first call creates the person&apos;s profile in <strong>Users</strong>; later calls merge new traits into
            it, so a trait you send again replaces the old value and traits you leave out are kept. Traits that look
            like secrets (<Mono>password</Mono>, <Mono>token</Mono>, <Mono>api_key</Mono>, card details) are dropped
            before they are stored. Calling <Mono>identify()</Mono> again with the same ID is cheap, so it is safe to
            call on every load.
          </P>
        </Section>

        <Section id="methods-track" title="track()">
          <Code lang="ts">{`traceiq.track('checkout_started', { cartValue: 4200, currency: 'NGN', items: 3 });`}</Code>
          <OptionsTable
            headers={['Parameter', 'Required', 'Description']}
            rows={[
              ['eventName', 'required', 'What happened, in object_action form: signup_completed, result_viewed, course_registered.'],
              ['properties', 'optional', 'Details you want to filter or break down by later. Keep values flat: strings, numbers, booleans.']
            ]}
          />
          <P>
            Events appear in <strong>Events</strong> within seconds and can be counted in Insights, chained in Funnels
            and compared in Retention. Pick names once and keep them stable, because a renamed event starts a new
            series. Names starting with <Mono>$</Mono> are reserved for events the SDK sends itself (
            <Mono>$page</Mono>, <Mono>$identify</Mono>, <Mono>$group</Mono>, <Mono>$exception</Mono>,{' '}
            <Mono>$api_request</Mono>).
          </P>
        </Section>

        <Section id="methods-page" title="page()">
          <Code lang="ts">{`traceiq.page();                         // uses document.title
traceiq.page('Pricing', { plan: 'pro' }); // custom name and extra properties`}</Code>
          <P>
            Sends a <Mono>$page</Mono> event with the URL, path, referrer and title; it powers Web analytics and page
            breakdowns elsewhere. <Mono>autoTrackPageViews: true</Mono> only records the first page, so single-page
            apps (React, Next.js, Vue) should also call <Mono>page()</Mono> when the route changes:
          </P>
          <Code lang="tsx">{`'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { traceiq } from 'traceiq-sdk-js';

export function PageViews() {
  const pathname = usePathname();
  useEffect(() => { traceiq.page(); }, [pathname]);
  return null;
}`}</Code>
        </Section>

        <Section id="methods-group" title="group()">
          <P>
            A <strong>group</strong> is the account a person belongs to: the company in a B2B product, a team, a school,
            or a department in a university portal. <Mono>group()</Mono> tells TraceIQ which group the signed-in person
            is in, so you can see activity per account and not only per person.
          </P>
          <Code lang="ts">{`traceiq.group({
  organizationId: 'dept_csc',              // your stable ID for the account
  traits: { name: 'Computer Science', faculty: 'COLPHYS', plan: 'campus' }
});`}</Code>
          <OptionsTable
            headers={['Parameter', 'Required', 'Description']}
            rows={[
              ['organizationId', 'required', 'Your own stable ID for the account (database ID or slug). The same account must always send the same ID.'],
              ['traits', 'optional', 'Facts about the account. name labels it on the Groups page; any other traits are shown with it.']
            ]}
          />

          <h3 className={h3}>What you get</h3>
          <P>
            Each group appears on the <strong>Groups</strong> page (under Analytics) as soon as its first{' '}
            <Mono>group()</Mono> call arrives. The list shows its members, how many were active in the chosen range,
            their event count and when they were last active. Opening a group shows its traits, a daily activity chart,
            its top events and every member, linked to their user timeline.
          </P>

          <h3 className={h3}>How it works</h3>
          <Bullets
            items={[
              ['Members', 'Anyone who called group() for that organizationId becomes a member. Call identify() first, so the member is the signed-in user and not an anonymous ID.'],
              ['Activity', 'Every event a member sends counts toward the group: their page views, tracked events, errors and API calls. The $group, $identify and $alias events themselves are not counted.'],
              ['Traits', 'The group shows the traits from its most recent group() call that included any. They describe the account and never change the person’s own profile.'],
              ['Several groups', 'A person can be in more than one group: call group() once for each. Their activity then counts toward each of them.']
            ]}
          />

          <h3 className={h3}>Setting it up</h3>
          <ol className="ml-5 list-decimal space-y-1.5 text-sm leading-6 text-neutral-600 dark:text-slate-300">
            <li>Decide what an account is in your product (company, team, department) and which ID identifies it.</li>
            <li>Where your app learns who is signed in, call <Mono>identify()</Mono> and then <Mono>group()</Mono>, on every load.</li>
            <li>Pass a <Mono>name</Mono> trait, or the Groups page shows the raw ID.</li>
            <li>Open Groups and check the account is listed, then open it to see its members.</li>
          </ol>

          <h3 className={h3}>From a server or another SDK</h3>
          <P>
            Server SDKs have no session, so pass the person as well. This is also how to backfill memberships for people
            who will not open the app soon:
          </P>
          <Code lang="ts">{`// traceiq-node
traceiq.group({ organizationId: 'dept_csc', userId: 'user_123', traits: { name: 'Computer Science' } });`}</Code>
          <Code lang="python">{`# traceiq-py
client.group("dept_csc", user_id="user_123", traits={"name": "Computer Science"})`}</Code>
          <P>
            The Flutter SDK has no <Mono>group()</Mono> yet. Send the same event with <Mono>track()</Mono>; TraceIQ
            reads it the same way:
          </P>
          <Code lang="dart">{`await TraceIQ.track(r'$group', properties: {
  'organizationId': 'dept_csc',
  'traits': {'name': 'Computer Science'},
});`}</Code>
        </Section>

        <Section id="methods-alias" title="alias()">
          <Code lang="ts">{`traceiq.alias('user_123', 'guest_8f2c'); // the new ID first, then the old one`}</Code>
          <P>
            <Mono>identify()</Mono> already links the browser&apos;s anonymous ID, so most apps never need{' '}
            <Mono>alias()</Mono>. Use it when one person has had two of <em>your</em> user IDs, such as a guest checkout
            ID that later becomes an account. <Mono>previousId</Mono> defaults to the current ID in the browser; server
            SDKs take both IDs. TraceIQ records the link as an <Mono>$alias</Mono> event today; merging the two profiles
            in reports is coming in a later release.
          </P>
        </Section>

        <Section id="methods-errors" title="captureException()">
          <Code lang="ts">{`try {
  await pay(order);
} catch (error) {
  traceiq.captureException(error, { orderId: order.id });
  showPaymentError();
}`}</Code>
          <P>
            Uncaught errors and unhandled promise rejections are captured automatically (
            <Mono>autoCaptureExceptions</Mono>). Use <Mono>captureException()</Mono> for errors you catch and handle,
            which would otherwise go unseen. Each one becomes a <Mono>$exception</Mono> event, grouped into issues on
            the <strong>Errors</strong> page; the extra properties show on each occurrence. Set the{' '}
            <Mono>release</Mono> option and upload{' '}
            <Link className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/docs?page=source-maps">
              source maps
            </Link>{' '}
            to see the original code in stack traces.
          </P>
        </Section>

        <Section id="methods-log" title="log()">
          <Code lang="ts">{`traceiq.log('warn', 'Payment provider slow', { provider: 'paystack', ms: 4200 });
traceiq.log('error', 'Result upload failed', { error, courseId: 'CSC201' });`}</Code>
          <P>
            Sends a structured line to <strong>Logs</strong>, tagged with the session and user. Levels are{' '}
            <Mono>debug</Mono>, <Mono>info</Mono>, <Mono>warn</Mono> and <Mono>error</Mono>. Lines are sent in small
            batches, and any left are flushed when the page is hidden. Pass <Mono>error</Mono> to attach its stack, or <Mono>service</Mono> to name the
            source.
          </P>
        </Section>

        <Section id="methods-other-sdks" title="Names in other SDKs">
          <OptionsTable
            headers={['SDK', 'Methods', 'Notes']}
            rows={[
              ['Node, Python, Rust', 'capture(), identify(), group(), alias()', 'No session or stored user: pass userId (or anonymousId) on every call.'],
              ['Go', 'Capture(), Identify(), CaptureError()', 'Events are queued and flushed by a background goroutine; call Shutdown before exit.'],
              ['Kotlin, Swift', 'capture(), identify(), group()', 'Same payloads as the other SDKs; pass userId to group().'],
              ['React Native', 'capture(), screen(), identify(), group(), alias(), reset()', 'screen() replaces page(). reset() on sign-out.'],
              ['Flutter', 'track(), screen(), identify(), alias(), captureException(), reset()', 'No group() yet: track the $group event as shown above.']
            ]}
          />
          <P>
            Feature flags, experiments, surveys and session replay have their own pages in the sidebar.
          </P>
        </Section>
      </div>
    );
  }

  if (id === 'config') {
    return (
      <Section id="config" title="Configuration">
        <P>
          Options passed to <Mono>initialize()</Mono>:
        </P>
        <OptionsTable
          rows={[
            ['projectId', 'required', 'Your project ID.'],
            ['writeKey', 'required', 'SDK write key (safe to expose in the browser).'],
            ['endpoint', '', 'TraceIQ API base URL.'],
            ['release', '', 'Your app version or build (e.g. a git SHA). Error tracking shows the release each error was first and last seen in, and lets you filter by it.'],
            ['autoTrackPageViews', 'false', 'Send a $page event automatically on initialize.'],
            ['autoCaptureExceptions', 'true', 'Capture uncaught errors and unhandled promise rejections.'],
            ['autoCaptureRageClicks', 'true', 'Detect rage clicks (3+ rapid clicks in one spot).'],
            ['maxRetries', '3', 'Retries after a network error, 429 or 5xx, with exponential backoff. Sends wait while the browser is offline.'],
            ['persistUndeliveredEvents', 'true', 'Keep delayed events (offline or failed first attempt) in localStorage and resend them on the next page load. Up to 100 events for 24 hours.'],
            ['propagateTraceHeaders', 'same-origin', 'Send a W3C traceparent on captured API calls so backend requests join the trace. Pass allowed cross-origin URLs, or false.'],
            ['debug', 'false', 'Log SDK warnings to the console.']
          ]}
        />
      </Section>
    );
  }

  if (id === 'autocapture') {
    return (
      <Section id="autocapture" title="Autocapture">
        <P>With defaults on, TraceIQ captures these without extra code:</P>
        <Bullets
          items={[
            ['$page', 'Page views (URL, path, referrer, title) — when autoTrackPageViews is on or page() is called.'],
            ['$exception', 'Uncaught errors + unhandled rejections + captureException() calls (type, message, stack).'],
            ['$rageclick', 'Rage clicks — 3+ rapid clicks clustered within ~1s.'],
            ['device', 'OS, device type, and browser parsed from the user agent (iOS / Android / Windows / macOS / …).'],
            ['location', 'Country / region / city resolved server-side from the request IP (GeoIP). Needs public-IP traffic.']
          ]}
        />
      </Section>
    );
  }

  if (id === 'migrate-posthog') {
    return (
      <Section id="migrate-posthog" title="Migrate from PostHog">
        <P>
          The calls map almost one to one, so most apps switch in an afternoon. A safe path: add TraceIQ next to
          PostHog, compare the numbers for a week, import your history, then remove PostHog.
        </P>

        <h3 className="mt-2 text-base font-semibold text-neutral-900 dark:text-white">1. Swap the SDK calls</h3>
        <OptionsTable
          headers={['PostHog', 'TraceIQ', 'Notes']}
          rows={[
            ["posthog.init(key, { api_host })", 'traceiq.initialize({ projectId, writeKey, endpoint })', 'Page views, errors and Web Vitals are captured by default.'],
            ['posthog.capture(event, props)', 'traceiq.track(event, props)', 'Same event names and properties.'],
            ['posthog.capture(\'$pageview\')', 'traceiq.page(name?)', 'Automatic when autoTrackPageViews is on.'],
            ['posthog.identify(id, $set)', 'traceiq.identify({ userId, traits })', 'Earlier anonymous events are linked to the user.'],
            ['posthog.alias(alias)', 'traceiq.alias(userId, previousId)', ''],
            ['posthog.group(type, key, props)', 'traceiq.group({ organizationId, traits })', 'One account per user rather than several group types.'],
            ['posthog.captureException(err)', 'traceiq.captureException(err)', 'Powers Error tracking.'],
            ['posthog.isFeatureEnabled(key)', 'traceiq.flags.isEnabled(key)', 'Call await traceiq.flags.load() once after identify().'],
            ['posthog.getFeatureFlagPayload(key)', 'traceiq.flags.getPayload(key)', ''],
            ['posthog.register(props)', '—', 'No super properties: pass shared properties with each track() call.'],
            ['posthog.reset()', '—', 'No equivalent yet.']
          ]}
        />
        <P>On the server, posthog-node maps to traceiq-node:</P>
        <Code>{`// Before
posthog.capture({ distinctId: user.id, event: 'payout_succeeded', properties: { amount } });
await posthog.shutdown();

// After
import { TraceIQ } from 'traceiq-node';

const traceiq = new TraceIQ({ projectId: '${projectId}', writeKey: process.env.TRACEIQ_WRITE_KEY!, endpoint: '${apiBaseUrl}' });
traceiq.capture({ userId: user.id, event: 'payout_succeeded', properties: { amount } });
await traceiq.shutdown();`}</Code>

        <h3 className="mt-2 text-base font-semibold text-neutral-900 dark:text-white">2. Import your history</h3>
        <P>
          TraceIQ can pull your events straight from PostHog. In PostHog, create a personal API key with the{' '}
          <Mono>batch_export:read</Mono> and <Mono>batch_export:write</Mono> scopes, and note your project ID (the
          number after <Mono>/project/</Mono> in the PostHog URL). Events keep their original timestamps and
          locations, so funnels, retention and trends cover the period before you switched.
        </P>
        <P>
          <strong>From the dashboard:</strong> open <Link className="text-blue-600 underline dark:text-cyan-400" href="/dashboard/import">Import</Link>{' '}
          (under Integrations), choose your PostHog region, paste the project ID and key, pick a date range, and click{' '}
          <em>Check connection</em>, then <em>Start import</em>. The import runs on TraceIQ’s servers, so you can close
          the page; progress shows on the Import page. The PostHog key is used only while the import runs and is never
          stored. If an import stops, <em>Continue from</em> fills in the form from where it got to.
        </P>
        <P>
          <strong>From the terminal:</strong> log in with a personal access token that has the{' '}
          <Mono>imports:write</Mono> scope, then:
        </P>
        <Code lang="bash">{`npx traceiq-cli login
export POSTHOG_PERSONAL_API_KEY=phx_...
npx traceiq-cli import posthog --project ${projectId} --posthog-project 12345 --posthog-host us --since 2025-01-01 --dry-run
npx traceiq-cli import posthog --project ${projectId} --posthog-project 12345 --posthog-host us --since 2025-01-01`}</Code>
        <P>
          Either way, TraceIQ asks PostHog for a file download export of each week in the range (PostHog’s limit per
          export), waits for it, downloads it and imports it. Use the EU region (<Mono>--posthog-host eu</Mono>) or your
          own URL if you self-host. PostHog bills these exports per exported row, so events TraceIQ would skip anyway
          are left out of the export. <Mono>--dry-run</Mono> and <em>Check connection</em> verify the key and project
          without starting an export.
        </P>
        <P>
          Already have an export file? Upload it on the Import page, or run{' '}
          <Mono>npx traceiq-cli import posthog events.jsonl</Mono>. JSON Lines (gzipped or not), a JSON array of
          events, and TraceIQ’s own JSON export are all accepted.
        </P>
        <Bullets
          items={[
            ['$pageview, $screen', 'Imported as $page, with URL, path, referrer, title and UTM tags.'],
            ['$identify, $set', 'Imported as $identify; person properties become traits.'],
            ['$create_alias', 'Imported as $alias.'],
            ['your own events', 'Imported under the same name. PostHog’s $-prefixed metadata properties are dropped; browser, OS and device go to device info.'],
            ['skipped', '$autocapture, $pageleave, $feature_flag_called, $exception and other PostHog-internal events. Old exceptions are skipped so they don’t reopen issues or fire alerts. The CLI lists everything it skipped.']
          ]}
        />
        <P>
          Imported events count toward your monthly event allowance. They don’t trigger webhooks, and they keep
          PostHog’s location data rather than the location of whoever runs the import. Only owners and admins can
          import. Imports are not de-duplicated: importing the same date range twice stores its events twice. If you run
          both SDKs side by side first, export PostHog only up to the day TraceIQ went live.
        </P>

        <h3 className="mt-2 text-base font-semibold text-neutral-900 dark:text-white">3. Recreate what isn’t data</h3>
        <P>
          Dashboards, insights, funnels, cohorts, feature flags, experiments and surveys are definitions, not events,
          so the importer does not move them. Recreate the ones you still use (the <Link className="text-blue-600 underline dark:text-cyan-400" href="?page=mcp">MCP server</Link> can
          create funnels, cohorts, flags and dashboards for you). Session recordings stay in PostHog.
        </P>
      </Section>
    );
  }

  if (id === 'javascript') {
    return (
      <div className="space-y-8">
        <Section id="javascript" title="JavaScript SDK">
          <P>
            The browser SDK (currently <Mono>v{SDK_VERSIONS.javascript}</Mono>) tracks events, identities, page
            views, exceptions, Web Vitals, and optional session replay. It uses the project write key intended for
            client-side ingestion.
          </P>
          <Code lang="bash">{`npm install traceiq-sdk-js@latest`}</Code>
          <Code lang="ts">{snippet}</Code>
        </Section>
        <Section id="javascript-methods" title="Core methods">
          <Code lang="ts">{`traceiq.identify({ userId: 'user_123', traits: { plan: 'pro' } });
traceiq.track('checkout_started', { cartValue: 4200, currency: 'NGN' });
traceiq.page('Checkout');
traceiq.group({ organizationId: 'org_123', traits: { plan: 'growth' } });
traceiq.captureException(new Error('Payment failed'), { orderId: 'ord_1' });`}</Code>
          <P>
            See Configuration and Autocapture for initialization options, automatic error handling, page views,
            rage clicks, request timing, Web Vitals, and replay controls.
          </P>
        </Section>
      </div>
    );
  }

  if (id === 'flutter') {
    return (
      <div className="space-y-8">
        <Section id="flutter" title="Flutter SDK">
          <P>
            <Mono>traceiq_flutter</Mono> supports Android, iOS, web, macOS, Windows, and Linux with persistent
            anonymous identity, sessions, an offline queue, batching, retries, lifecycle flushing, navigation
            tracking, and chained Flutter error handlers.
          </P>
          <P>
            Install it from{' '}
            <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="https://pub.dev/packages/traceiq_flutter" target="_blank" rel="noreferrer">
              pub.dev
            </a>{' '}
            (currently <Mono>v{SDK_VERSIONS.flutter}</Mono>):
          </P>
          <Code lang="bash">{`flutter pub add traceiq_flutter`}</Code>
          <Code lang="dart">{`await TraceIQ.initialize(
  projectId: '${projectId}',
  apiKey: 'YOUR_PROJECT_WRITE_KEY',
  apiUrl: '${apiBaseUrl}',
);

await TraceIQ.identify('user_123', traits: {'plan': 'pro'});
await TraceIQ.track('checkout_started', properties: {'cart_value': 4200});
await TraceIQ.screen('Checkout');
await TraceIQ.revenue(amount: 3500, currency: 'NGN');`}</Code>
        </Section>
        <Section id="flutter-navigation" title="Navigation and errors">
          <Code lang="dart">{`MaterialApp(
  navigatorObservers: [TraceIQNavigatorObserver()],
);

try {
  await checkout();
} catch (error, stackTrace) {
  await TraceIQ.captureException(error, stackTrace);
}`}</Code>
          <P>
            Call <Mono>TraceIQ.reset()</Mono> on logout and <Mono>TraceIQ.setTrackingEnabled(false)</Mono> when
            consent is withdrawn. Disabling tracking clears the persisted event queue.
          </P>
        </Section>
      </div>
    );
  }

  if (id === 'node') {
    return (
      <div className="space-y-8">
        <Section id="node" title="Server-side SDK (Node.js)">
          <P>
            For backend events — payments, payouts, settlements, jobs — use <Mono>traceiq-node</Mono>. Server events
            are the most trustworthy source of revenue: the <Mono>amount</Mono> comes from your systems, not the
            browser. Events are queued and flushed in batches, so request handlers never block on the network.
          </P>
          <P>
            Package on npm:{' '}
            <a
              className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white"
              href="https://www.npmjs.com/package/traceiq-node"
              target="_blank"
              rel="noreferrer"
            >
              npm (traceiq-node)
            </a>{' '}
            (currently <Mono>v{SDK_VERSIONS.node}</Mono>)
          </P>
          <Code lang="bash">{`npm install traceiq-node`}</Code>
          <Code lang="ts">{`import { TraceIQ } from 'traceiq-node';

const traceiq = new TraceIQ({
  projectId: '${projectId}',
  writeKey: process.env.TRACEIQ_WRITE_KEY, // keep server keys secret
  endpoint: '${apiBaseUrl}',
});

// A trustworthy revenue event, straight from your payments service:
traceiq.capture({
  event: 'payout_succeeded',
  userId: 'user_123',
  properties: { amount: 50000, currency: 'NGN', channel: 'bank_transfer' },
});

traceiq.identify({ userId: 'user_123', traits: { kyc_tier: 2, email: 'user@example.com' } });
traceiq.group({ organizationId: 'org_9', userId: 'user_123', traits: { plan: 'growth' } });

// Flush before a short-lived process or serverless function exits:
await traceiq.shutdown();`}</Code>
          <P>
            Events flush automatically by size (<Mono>flushAt</Mono>) or on a timer (<Mono>flushIntervalMs</Mono>).
            Call <Mono>shutdown()</Mono> in scripts and serverless functions so nothing is lost on exit.
          </P>
        </Section>

        <Section id="node-middleware" title="Request telemetry & API performance">
          <P>
            <Mono>traceiq.middleware()</Mono> records every request as a <Mono>$api_request</Mono> event, powering the <strong>API Performance</strong> dashboard and the <strong>Requests</strong> explorer.
          </P>
          <Code lang="ts">{`import express from 'express';
import { TraceIQ } from 'traceiq-node';

const app = express();
const traceiq = new TraceIQ({
  projectId: '${projectId}',
  writeKey: process.env.TRACEIQ_WRITE_KEY,
  endpoint: '${apiBaseUrl}',
});

// Automatic endpoint latency, status code, and error capture:
app.use(traceiq.middleware({
  service: 'billing-api',
  environment: process.env.NODE_ENV || 'production',
  resolveUserId: (req) => req.user?.id,
  ignore: (req) => req.path === '/health',
}));`}</Code>
          <P>
            Any <Mono>capture()</Mono> call made while a request is handled — like an exception or conversion — is automatically stamped with the same distributed <Mono>requestId</Mono> and <Mono>traceId</Mono>.
          </P>
        </Section>

        <Section id="node-feature-flags" title="Server-side feature flags">
          <P>
            Evaluate feature flags deterministically on your backend or worker with safe local fallbacks:
          </P>
          <Code lang="ts">{`// Check if a flag is active for a user:
const isEnabled = await traceiq.isFeatureEnabled('new-billing-flow', userId, {
  defaultValue: false,
  environment: 'production',
  properties: { plan: 'pro', country: 'NG' }
});

// Fetch configuration payload:
const payload = await traceiq.getFeatureFlagPayload('new-billing-flow', userId, {
  environment: 'production'
});`}</Code>
        </Section>

        <Section id="node-options" title="Configuration options">
          <OptionsTable
            rows={[
              ['projectId', 'required', 'Your TraceIQ project identifier.'],
              ['writeKey', 'required', 'Secret write key for authenticated backend ingestion.'],
              ['endpoint', 'http://localhost:4000', 'TraceIQ API base URL.'],
              ['flushAt', '20', 'Flush once this many events are queued.'],
              ['flushIntervalMs', '10000', 'Periodic background flush timer in milliseconds (0 disables).'],
              ['maxRetries', '3', 'Retry attempts for network dropouts with exponential backoff.'],
              ['timeoutMs', '10000', 'Per-request network timeout.'],
              ['debug', 'false', 'Enable diagnostic debug logs in stdout.'],
              ['captureConsole', 'false', 'Forward console.log/info/warn/error to TraceIQ Logs.']
            ]}
          />
        </Section>
      </div>
    );
  }

  if (id === 'go') {
    return (
      <div className="space-y-8">
        <Section id="go" title="Go SDK">
          <P>
            <Mono>traceiq</Mono> for Go 1.22+ — standard library only, with a background goroutine that
            batches events. Request handlers never wait on the network.
          </P>
          <Code lang="bash">{`go get github.com/enigma-137/trace-iq/sdks/go`}</Code>
          <Code lang="go">{`package main

import (
  "context"
  "log"

  traceiq "github.com/enigma-137/trace-iq/sdks/go"
)

func main() {
  client, err := traceiq.New(
    "${projectId}",
    "YOUR_WRITE_KEY", // keep server write keys secret
    traceiq.WithEndpoint("${apiBaseUrl}"),
  )
  if err != nil {
    log.Fatal(err)
  }
  defer client.Shutdown(context.Background())

  ctx := context.Background()
  _ = client.Capture(ctx, traceiq.Event{
    Name:       "payout_succeeded",
    UserID:     "user_123",
    Properties: map[string]any{"amount": 50000, "currency": "NGN"},
  })
  _ = client.Identify(ctx, "user_123", map[string]any{"kyc_tier": 2})
}`}</Code>
        </Section>
        <Section id="go-http" title="net/http servers">
          <P>
            Pass the request context to <Mono>Capture</Mono> and <Mono>CaptureError</Mono>, then call{' '}
            <Mono>Shutdown</Mono> after the HTTP server stops so queued events flush.
          </P>
          <Code lang="go">{`mux.HandleFunc("POST /checkout", func(w http.ResponseWriter, r *http.Request) {
  if err := checkout(r.Context()); err != nil {
    _ = client.CaptureError(r.Context(), err, traceiq.ErrorOptions{
      UserID: "user_123",
    })
    http.Error(w, "checkout failed", http.StatusInternalServerError)
    return
  }
  _ = client.Capture(r.Context(), traceiq.Event{
    Name:   "checkout_completed",
    UserID: "user_123",
  })
  w.WriteHeader(http.StatusNoContent)
})`}</Code>
          <P>
            The same pattern works with chi, gorilla/mux, Gin, Echo, and Fiber. Keep the write key in
            an environment variable and call <Mono>Shutdown</Mono> before the process exits.
          </P>
        </Section>
      </div>
    );
  }

  if (id === 'react-native') {
    return (
      <Section id="react-native" title="React Native / Expo SDK">
        <P>
          <Mono>traceiq-react-native</Mono> tracks screens and events with device info, persists the anonymous
          id across launches, and flushes when the app backgrounds. Published on{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="https://www.npmjs.com/package/traceiq-react-native" target="_blank" rel="noreferrer">
            npm
          </a>{' '}
          (currently <Mono>v{SDK_VERSIONS.reactNative}</Mono>).
        </P>
        <Code lang="bash">{`npm install traceiq-react-native
# optional, to persist the anonymous id across launches:
npm install @react-native-async-storage/async-storage`}</Code>
        <Code lang="ts">{`import { traceiq } from 'traceiq-react-native';

traceiq.initialize({
  projectId: '${projectId}',
  writeKey: 'YOUR_WRITE_KEY',
  endpoint: '${apiBaseUrl}',
  appVersion: '1.4.0',
});

traceiq.identify({ userId: 'user_123', traits: { kyc_tier: 2 } });
traceiq.screen('Wallet');
traceiq.capture({ event: 'transfer_started', properties: { amount: 5000, currency: 'NGN' } });`}</Code>
        <P>
          For opt-in iOS/Android structural session replay, see the{' '}
          <Link className="font-semibold text-blue-600 hover:underline dark:text-cyan-400" href="/docs?page=session-replay#replay-react-native">
            React Native session replay guide
          </Link>. It requires <Mono>traceiq-react-native@0.2.0</Mono> or later;
          verify that release is available before installing. No rrweb, screenshots,
          or input contents are captured by the mobile recorder.
        </P>
      </Section>
    );
  }

  if (id === 'python') {
    return (
      <Section id="python" title="Python SDK">
        <P>
          <Mono>traceiq</Mono> for Python (3.9+) — standard library only, with a background flush thread.
        </P>
        <Code lang="bash">{`pip install traceiq-py`}</Code>
        <P>
          Package links: <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href={`https://pypi.org/project/traceiq-py/${SDK_VERSIONS.python}/`} target="_blank" rel="noreferrer">PyPI</a>,{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="https://crates.io/crates/traceiq" target="_blank" rel="noreferrer">crates.io</a>,{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="https://pub.dev/packages/traceiq_flutter" target="_blank" rel="noreferrer">pub.dev (Flutter)</a>,{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="https://www.npmjs.com/package/traceiq-node" target="_blank" rel="noreferrer">npm (Node)</a>,{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="https://www.npmjs.com/package/traceiq-sdk-js" target="_blank" rel="noreferrer">npm (JS SDK)</a>,{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="https://www.npmjs.com/package/traceiq-react-native" target="_blank" rel="noreferrer">npm (React Native)</a>,{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="https://www.npmjs.com/package/traceiq-mcp-server" target="_blank" rel="noreferrer">npm (MCP server)</a>.
        </P>
        <Code lang="python">{`from traceiq import Client

traceiq = Client(
    project_id="${projectId}",
    write_key="YOUR_WRITE_KEY",
    endpoint="${apiBaseUrl}",
)

traceiq.capture("payout_succeeded", user_id="user_123",
                properties={"amount": 50000, "currency": "NGN"})
traceiq.shutdown()  # flush before exit`}</Code>
        <P>
          Structured logs and feature flags. Flag calls are synchronous requests, so evaluate once per request
          (for example with <Mono>evaluate_flags()</Mono>) and reuse the result.
        </P>
        <Code lang="python">{`traceiq.log("error", "Payout provider timed out", provider="stripe", error=exc)

if traceiq.is_feature_enabled("new-payouts", "user_123", properties={"plan": "pro"}):
    ...

limits = traceiq.get_feature_flag_payload("payout-limits", "user_123", default={})`}</Code>
      </Section>
    );
  }

  if (id === 'swift') {
    return (
      <Section id="swift" title="Swift SDK">
        <P>
          <Mono>TraceIQ</Mono> for Apple platforms (iOS 13+, macOS 10.15+) and server-side Swift. Foundation-only.
        </P>
        <P>
          The Swift package is not published yet: Swift Package Manager installs from a repository with{' '}
          <Mono>Package.swift</Mono> at its root, and it lives in <Mono>sdks/swift</Mono>. Until then, clone the
          TraceIQ repository and add <Mono>sdks/swift</Mono> as a local package (Xcode: File → Add Package
          Dependencies → Add Local), then:
        </P>
        <Code lang="swift">{`import TraceIQ

let traceiq = TraceIQ(config: .init(
  projectId: "${projectId}",
  writeKey: "YOUR_WRITE_KEY",
  endpoint: "${apiBaseUrl}"
))

traceiq.identify(userId: "user_123", traits: ["kyc_tier": 2])
traceiq.capture("transfer_started", userId: "user_123", properties: ["amount": 5000])`}</Code>
      </Section>
    );
  }

  if (id === 'kotlin') {
    return (
      <Section id="kotlin" title="Kotlin / Android SDK">
        <P>
          <Mono>run.traceiq:traceiq</Mono> for JVM servers and Android (API 21+). No third-party dependencies.
          On Android, add the <Mono>INTERNET</Mono> permission.
        </P>
        <P>
          It is not on Maven Central yet. Until then, build it into your local Maven repository from a clone of the
          TraceIQ repository (<Mono>cd sdks/kotlin && gradle publishToMavenLocal</Mono>), then add{' '}
          <Mono>mavenLocal()</Mono> to your repositories and:
        </P>
        <Code lang="kotlin">{`implementation("run.traceiq:traceiq:0.1.0")`}</Code>
        <Code lang="kotlin">{`import com.traceiq.TraceIQ
import com.traceiq.TraceIQConfig

val traceiq = TraceIQ(TraceIQConfig(
  projectId = "${projectId}",
  writeKey = "YOUR_WRITE_KEY",
  endpoint = "${apiBaseUrl}",
))

traceiq.identify("user_123", traits = mapOf("kyc_tier" to 2))
traceiq.capture("transfer_started", userId = "user_123",
                properties = mapOf("amount" to 5000, "currency" to "NGN"))`}</Code>
      </Section>
    );
  }

  if (id === 'rust') {
    return (
      <Section id="rust" title="Rust SDK">
        <P>
          <Mono>traceiq</Mono> for Rust — events are queued and flushed in batches by a background thread.
          Uses <Mono>serde</Mono>, <Mono>ureq</Mono>, and <Mono>chrono</Mono>.
        </P>
        <Code lang="toml">{`# Cargo.toml
[dependencies]
traceiq = "${SDK_VERSIONS.rust}"`}</Code>
        <Code lang="rust">{`use traceiq::Client;

let mut traceiq = Client::new("${projectId}", "YOUR_WRITE_KEY");

traceiq.capture("payout_succeeded", Some("user_123"), None,
    Some(serde_json::json!({"amount": 50000, "currency": "NGN"})),
    None, None);

traceiq.shutdown(); // flush before exit`}</Code>
      </Section>
    );
  }

  if (id === 'php') {
    return (
      <Section id="php" title="PHP SDK">
        <P>
          <Mono>traceiq/traceiq-php</Mono> for PHP 8.1+ — a zero-dependency Composer package. Events are queued
          and flushed in batches; PHP has no background threads, so flushing is synchronous at <Mono>flush_at</Mono>{' '}
          and on request shutdown.
        </P>
        <Code lang="bash">{`composer require traceiq/traceiq-php`}</Code>
        <Code lang="php">{`use TraceIQ\\Client;

$traceiq = new Client(
    projectId: "${projectId}",
    writeKey: "YOUR_WRITE_KEY",
    endpoint: "${apiBaseUrl}",
);

$traceiq->capture(
    event: "payout_succeeded",
    userId: "user_123",
    properties: ["amount" => 50000, "currency" => "NGN"],
);

$traceiq->shutdown(); // flush before a short-lived process exits`}</Code>
        <P>
          Structured logs are queued and flushed with events. Flag calls are synchronous requests, so evaluate
          once per request with <Mono>evaluateFlags()</Mono> when you check several flags.
        </P>
        <Code lang="php">{`$traceiq->log('error', 'Payout provider timed out', ['provider' => 'stripe', 'error' => $e]);

if ($traceiq->isFeatureEnabled('new-payouts', 'user_123', properties: ['plan' => 'pro'])) {
    // ...
}`}</Code>
      </Section>
    );
  }

  if (id === 'ingestion') {
    return (
      <Section id="ingestion" title="Server-side ingestion (HTTP)">
        <P>
          For backend or non-browser events, POST directly to the ingestion endpoint with your write key in the{' '}
          <Mono>x-traceiq-write-key</Mono> header.
        </P>
        <Code lang="bash">{`curl -X POST ${apiBaseUrl}/v1/events \\
  -H 'content-type: application/json' \\
  -H 'x-traceiq-write-key: YOUR_PROJECT_WRITE_KEY' \\
  -d '{
    "projectId": "${projectId}",
    "userId": "user_123",
    "sessionId": "sess_1",
    "eventName": "purchase",
    "properties": { "amount": 49 },
    "timestamp": "2026-07-18T10:00:00.000Z"
  }'`}</Code>
        <P>Response:</P>
        <Code lang="json">{`{ "accepted": true, "eventId": "evt_..." }`}</Code>
        <P>
          To send many events in one request, POST to <Mono>/v1/events/batch</Mono> with a{' '}
          <Mono>{'{ projectId, batch: [...] }'}</Mono> body (up to 500 events). Each event is validated
          independently — one bad event fails only itself. This is what <Mono>traceiq-node</Mono> uses.
        </P>
      </Section>
    );
  }

  if (id === 'web-analytics') {
    return (
      <div className="space-y-8">
        <Section id="web-analytics" title="Web analytics">
          <P>
            The Web Analytics page combines acquisition, engagement, experience, and navigation data from <Mono>$page</Mono>, <Mono>$web_vital</Mono>, <Mono>$rageclick</Mono>, and related events. Use the date range and reusable filters to apply the same segment across every panel.
          </P>
          <Bullets items={[
            ['Realtime', 'Current visitors and recent activity for the selected project.'],
            ['Acquisition', 'Top paths, referrer domains, traffic channels, and UTM source, medium, and campaign values.'],
            ['Technology', 'Device type, browser, operating system, country, and active-hour breakdowns.'],
            ['Engagement', 'Visitors, page views, sessions, bounce rate, visit duration, goals, and conversion rates.'],
            ['Journeys', 'Observed page-to-page transitions reconstructed from real session sequences.'],
            ['Experience', 'Core Web Vitals distributions and frustrating pages with errors or rage clicks.']
          ]} />
        </Section>
        <Section id="web-vitals" title="Collect Web Vitals">
          <P>The JavaScript SDK collects CLS, INP, LCP, FCP, and TTFB by default and sends each measurement as a <Mono>$web_vital</Mono> event.</P>
          <Code>{`traceiq.initialize({
  projectId: 'YOUR_PROJECT_ID',
  writeKey: 'YOUR_WRITE_KEY',
  endpoint: 'https://api.example.com',
  autoCaptureWebVitals: true,
});`}</Code>
          <P>Set <Mono>autoCaptureWebVitals: false</Mono> when another integration owns performance collection or when your consent configuration requires it.</P>
        </Section>
        <Section id="web-filters-goals" title="Filters and goals">
          <P>
            Filters support path, referrer, browser, operating system, device type, country, and UTM dimensions with equality, exclusion, containment, and presence operators. Save a filter set when your team repeatedly inspects the same audience.
          </P>
          <P>
            Goals can match either a page path or a custom event. TraceIQ reports qualifying visitors, occurrences, and the conversion rate against visitors in the selected period.
          </P>
        </Section>
      </div>
    );
  }

  if (id === 'session-replay') {
    return <SessionReplayDocs projectId={projectId} apiBaseUrl={apiBaseUrl} />;
  }

  if (id === 'flags') {
    return (
      <Section id="flags" title="Feature flags & remote config">
        <P>
          TraceIQ Feature Flags give you deterministic rollouts, targeting segments, remote configuration,
          real-time debug testing, exposure tracking, and downstream impact analytics connected directly to your
          events, user timelines, and errors. Manage flags under{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/flags">
            Feature flags
          </a>
          .
        </P>

        <P>
          <strong>Product Philosophy:</strong> Feature flags in TraceIQ are not isolated switches. When an
          application evaluates a flag and exposes a user to a feature, TraceIQ records that exposure. You can
          then inspect the user&apos;s chronological timeline, monitor error spikes, and measure whether conversion
          improved between exposed and control users.
        </P>

        <P>
          <strong>Deterministic &amp; Sticky Rollout:</strong> Hashing uses SHA-256 over <Mono>key:distinctId</Mono> mapped into buckets 0–99. Raising a rollout from 25% → 50% guarantees that everyone already receiving the feature stays in, adding only new users.
        </P>

        <P><strong>1. JavaScript &amp; TypeScript (Browser SDK):</strong></P>
        <Code lang="ts">{`import { traceiq } from 'traceiq-sdk-js';

// Load flags once at initialization (or after identify)
await traceiq.loadFeatureFlags({ plan: 'premium', country: 'NG' });

// Check flag with deterministic sticky assignment
if (traceiq.flags.isEnabled('nuwell-new-add-meal')) {
  renderNewMealFlow(traceiq.flags.getPayload('nuwell-new-add-meal'));
}`}</Code>

        <P><strong>2. React &amp; Next.js:</strong></P>
        <Code lang="tsx">{`import { useEffect, useState } from 'react';
import { traceiq } from 'traceiq-sdk-js';

export function AddMealButton() {
  const [useNewFlow, setUseNewFlow] = useState(false);

  useEffect(() => {
    void traceiq.loadFeatureFlags().then(() => {
      setUseNewFlow(traceiq.flags.isEnabled('nuwell-new-add-meal'));
    });
  }, []);

  if (useNewFlow) {
    return <NewAddMealModal config={traceiq.flags.getPayload('nuwell-new-add-meal')} />;
  }
  return <LegacyAddMealButton />;
}`}</Code>

        <P><strong>3. Node.js (Server SDK):</strong></P>
        <Code lang="ts">{`import { TraceIQ } from 'traceiq-node';

const traceiq = new TraceIQ({
  projectId: process.env.TRACEIQ_PROJECT_ID!,
  writeKey: process.env.TRACEIQ_WRITE_KEY!
});

// Server-side evaluation with safe fallback
const isEnabled = await traceiq.isFeatureEnabled('nuwell-new-add-meal', userId, {
  defaultValue: false,
  properties: { plan: 'premium', country: 'NG' },
  environment: 'production'
});`}</Code>

        <P><strong>4. Python &amp; Other Backend Services:</strong></P>
        <Code lang="python">{`import requests

response = requests.post(
    "${apiBaseUrl}/v1/flags/evaluate",
    headers={"x-traceiq-write-key": WRITE_KEY, "Content-Type": "application/json"},
    json={
        "projectId": PROJECT_ID,
        "distinctId": user_id,
        "environment": "production",
        "properties": {"plan": "premium", "country": "NG"}
    }
)
data = response.json()
is_enabled = data.get("flags", {}).get("nuwell-new-add-meal", False)
payload = data.get("payloads", {}).get("nuwell-new-add-meal")`}</Code>

        <P><strong>5. HTTP REST API:</strong></P>
        <Code lang="bash">{`curl -X POST ${apiBaseUrl}/v1/flags/evaluate \\
  -H 'Content-Type: application/json' \\
  -H 'x-traceiq-write-key: YOUR_PROJECT_WRITE_KEY' \\
  -d '{
    "projectId": "${projectId}",
    "distinctId": "emmanuel",
    "environment": "production",
    "properties": { "plan": "premium", "country": "NG" }
  }'`}</Code>

        <P>Response:</P>
        <Code lang="json">{`{
  "flags": { "nuwell-new-add-meal": true },
  "payloads": { "nuwell-new-add-meal": { "dailyScanLimit": 5, "showVoiceInput": true } },
  "details": { "nuwell-new-add-meal": { "enabled": true, "reason": "matched_targeting_group_1", "revision": 3 } },
  "environment": "production"
}`}</Code>

        <P><strong>Targeting Operators:</strong></P>
        <Bullets
          items={[
            ['equals / does not equal', 'Exact matching for strings, numbers, or booleans.'],
            ['contains / does not contain', 'Case-insensitive substring match (e.g. email contains "@traceiq.run").'],
            ['greater than / less than', 'Numeric boundary comparisons (e.g. scanCount >= 5).'],
            ['exists / does not exist', 'Tests whether a property trait is present on the user identity.'],
            ['is one of', 'Matches comma-separated values (e.g. plan in "pro, enterprise, beta").'],
            ['Targeting Groups (OR)', 'Create multiple groups where any matching group qualifies the user. Rules within a group are combined with AND.']
          ]}
        />

        <P><strong>Safe Kill Switch:</strong></P>
        <P>
          Disabling a flag instantly returns fallback/off values on future evaluations across all SDKs.
          Targeting rules, rollout percentage, remote configuration JSON, and historical telemetry are strictly
          preserved.
        </P>
      </Section>
    );
  }
  if (id === 'insights') {
    return (
      <Section id="insights" title="Insights">
        <P>
          An insight is a saved chart: how often an event happens, how many people do it, or the sum or average of one of
          its numbers, over a date range. Build them under{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/insights">
            Insights
          </a>{' '}
          and pin the ones you check often to a{' '}
          <Link className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/docs?page=dashboards">
            dashboard
          </Link>
          .
        </P>

        <P><strong>Build an insight</strong></P>
        <Bullets
          items={[
            ['Type', 'Trend over time, KPI (one big number), funnel, retention, event breakdown, web traffic, errors, API latency or a data table.'],
            ['Event', 'Any event your app sends, or * for all events.'],
            ['Measure', 'Total events, unique users, or the sum or average of a numeric property such as amount.'],
            ['Breakdown by', 'Split the chart by a property, for example plan or country, to compare groups side by side.'],
            ['Date range and interval', 'Last 24 hours up to the last 90 days, grouped hourly, daily or weekly.'],
            ['Compare with previous period', 'Shows the same range just before it, so you can see whether things went up or down.']
          ]}
        />
        <P>
          Pick a chart style (line, area, bar, donut, KPI or table), then <Mono>Save insight</Mono>. Saved insights
          appear in the Insights library, where you can search them, filter by type and see which dashboards use them.{' '}
          <Mono>+ Add to dashboard</Mono> saves the insight and puts it on a dashboard in one step.
        </P>
        <P>
          Insights only chart events your app already sends. If an event is missing from the list, check the{' '}
          <Link className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/docs?page=quickstart">
            quickstart
          </Link>{' '}
          and send it with <Mono>traceiq.track()</Mono>.
        </P>
      </Section>
    );
  }

  if (id === 'funnels') {
    return (
      <Section id="funnels" title="Funnels">
        <P>
          A funnel shows how many people get through a series of steps in order, such as viewing a product, starting
          checkout and paying, and where the rest give up. Create funnels under{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/funnels">
            Funnels
          </a>
          .
        </P>

        <P><strong>1. Create a funnel</strong></P>
        <P>
          Click <Mono>Create Your First Funnel</Mono> (or start from one of the templates), give it a name, and add each
          step as an event name, in the order people should do them. Event names are case-sensitive and must match what
          your app sends.
        </P>

        <P><strong>2. How people are counted</strong></P>
        <Bullets
          items={[
            ['Step 1', 'Everyone who did the first event in the chosen range (7, 30 or 90 days).'],
            ['Later steps', 'People who did that event at the same time as or after they reached the previous step. Other events in between don’t matter.'],
            ['People', 'Each person counts once per step, by their user ID, or their anonymous ID before they are identified. Call identify() so a visit before and after sign-in counts as one person.'],
            ['Drop-off', 'The people who reached a step but not the next one.']
          ]}
        />

        <P><strong>3. Dig into the result</strong></P>
        <Bullets
          items={[
            ['Who reached or dropped', 'Click a step’s bar to list the people who reached it, or its dropped count to list who fell off, with links to their timelines.'],
            ['Debug', 'If a step shows zero, Debug lists how many raw events with that exact name exist and every event name the project has received, so you can spot a typo or a missing track() call.'],
            ['Convert to Synthetic Monitor', 'Turns the funnel’s steps into a scheduled browser check of the same journey.'],
            ['Add to dashboard', 'Puts the funnel on a dashboard next to your other charts.']
          ]}
        />
      </Section>
    );
  }

  if (id === 'retention') {
    return (
      <Section id="retention" title="Retention">
        <P>
          Retention answers &ldquo;do people come back?&rdquo;. Open{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/retention">
            Retention
          </a>
          ; there is nothing to set up. It works from the events your app already sends.
        </P>

        <P><strong>How the grid works</strong></P>
        <Bullets
          items={[
            ['Rows', 'Each row is a weekly cohort: the people whose first event in your project happened that week (weeks start on Monday, UTC).'],
            ['W0', 'The week they arrived, always 100%.'],
            ['W1, W2, …', 'The share of that cohort who did something again 1, 2, … weeks later. Events the SDK sends on its own ($api_request, $web_vital, $exception) don\'t count, so a tab left open in the background doesn\'t make anyone \u201ccome back\u201d.'],
            ['People', 'Identified users (the default) counts only people your app passed to identify(), so the total lines up with the Users page. Everyone also counts anonymous visitors, one per browser or device that never signed in, so it is usually much larger.'],
            ['Average row', 'The average return rate for each week across all cohorts.'],
            ['Range', 'Show the last 8, 12 or 26 weeks of cohorts.']
          ]}
        />
        <P>
          Read across a row to see one cohort fade over time; read down a column to see whether newer cohorts come back
          more than older ones. A curve that flattens out means people who stay, stay. One that keeps falling toward
          zero points at a problem early in their first weeks.
        </P>

        <P><strong>Filter to a segment</strong></P>
        <P>
          Use <Mono>Filter / Segment</Mono> to only count events that match conditions such as{' '}
          <Mono>country is Nigeria</Mono> or <Mono>plan is pro</Mono>, or load a saved{' '}
          <Link className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/docs?page=cohorts">
            cohort
          </Link>
          . People are counted by user ID, or anonymous ID before they are identified, so call <Mono>identify()</Mono>{' '}
          to follow the same person across devices.
        </P>
      </Section>
    );
  }

  if (id === 'cohorts') {
    return (
      <Section id="cohorts" title="Cohorts">
        <P>
          A cohort is a saved set of filters that describes a group of your users, such as &ldquo;Pro plan users in
          Nigeria on mobile&rdquo;. Save it once under{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/cohorts">
            Cohorts
          </a>{' '}
          and reuse it instead of re-entering the same filters.
        </P>

        <P><strong>Create a cohort</strong></P>
        <P>
          Give it a name and add one or more conditions. A person&apos;s events must match <strong>all</strong>{' '}
          conditions to count.
        </P>
        <OptionsTable
          headers={['Part', 'Options', 'Notes']}
          rows={[
            ['Built-in field', 'country, region, city, device_type, os, browser, platform', 'Recorded by TraceIQ for every event.'],
            ['Property field', 'Any event property', 'Type its name, for example plan or amount. It matches the property on the event.'],
            ['Operator', 'is, is not, contains, is set, is not set', '“is set” matches when the field has any value.'],
            ['Value', 'Text', 'Not needed for “is set” and “is not set”.']
          ]}
        />

        <P><strong>Use a cohort</strong></P>
        <P>
          Click <Mono>Retention</Mono> on a cohort to open the retention grid filtered to it, or pick it from{' '}
          <Mono>Filter / Segment</Mono> on the Retention page. Properties you pass with <Mono>track()</Mono> and{' '}
          <Mono>identify()</Mono> are what make fields like plan available, so send the traits you want to segment by.
        </P>
      </Section>
    );
  }

  if (id === 'achievements') {
    return (
      <Section id="achievements" title="Achievements">
        <P>
          Achievements are milestones your workspace unlocks as it uses TraceIQ: your first events, growing numbers of
          identified users, building funnels and dashboards, and staying with us over time. See them under{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/achievements">
            Achievements
          </a>
          . There is nothing to set up; they unlock on their own.
        </P>
        <Bullets
          items={[
            ['Workspace', 'Projects created in your organization, from 1 up to 100.'],
            ['Data', 'Events received by the current project, from 100 up to 10 million.'],
            ['People', 'Users identified in the current project, from 1 up to 10,000.'],
            ['Craft', 'Feature flags, alerts, webhooks, funnels, dashboards and cohorts you create.'],
            ['Loyalty', 'How long your organization has used TraceIQ, from one month to two years.']
          ]}
        />
        <P>
          Locked achievements show your progress, for example <Mono>7,032 / 10,000 events</Mono>. Event and user
          milestones are checked as events arrive (within about five minutes); the rest are checked when you open the
          page. Members of your organization get an email when a new one unlocks. Open an unlocked achievement to see
          when it was earned and download a share card image.
        </P>
      </Section>
    );
  }

  if (id === 'experiments') {
    return (
      <Section id="experiments" title="Experiments (A/B tests)">
        <P>
          An experiment splits people between two or more variants of something in your app and measures which one
          gets more of them to do a goal event, such as <Mono>checkout_completed</Mono>. Create experiments under{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/experiments">
            Experiments
          </a>
          ; your app asks the SDK which variant to show.
        </P>

        <P><strong>1. Create the experiment</strong></P>
        <Bullets
          items={[
            ['Name and key', 'The key (for example checkout-cta-color) is what your code passes to the SDK. It cannot change once the experiment exists.'],
            ['Environment', 'Production, staging or development. Only apps initialized with the same environment get variants; the SDK defaults to production.'],
            ['Primary success metric', 'The event that counts as a conversion. It must be an event your app already tracks.'],
            ['Variants and traffic split', 'At least two variants with weights that add up to 100. One is the control, the version you have today.']
          ]}
        />
        <P>
          New experiments start as drafts. Click <Mono>Start Experiment</Mono> on its page when your code is deployed.
          Until then, and after it is paused or completed, every person gets the control.
        </P>

        <P><strong>2. Show the variant in your app</strong></P>
        <Code lang="ts">{`import { traceiq } from 'traceiq-sdk-js';

const { variantKey, isEligible } = await traceiq.experiments.getVariant('checkout-cta-color');

if (variantKey === 'variant_b') {
  renderHighContrastButton();
} else {
  renderCurrentButton(); // control, or the experiment isn't running
}`}</Code>
        <P>
          Call <Mono>identify()</Mono> first when you know who the person is, so the same person sees the same variant
          on every device. Assignment is deterministic: TraceIQ hashes the experiment and the person&apos;s id, so
          asking again always returns the same variant.
        </P>
        <P>
          <Mono>getVariant()</Mono> records an <strong>exposure</strong> for the person the first time it returns a
          variant. Only exposed people count in the results. If you fetch the variant early but show it later, pass{' '}
          <Mono>{'{ trackExposure: false }'}</Mono> and call{' '}
          <Mono>traceiq.experiments.recordExposure(key, variantKey)</Mono> at the moment it is on screen.
        </P>
        <P>
          Experiments are built into the browser SDK. From other platforms, call the HTTP API with your write key:{' '}
          <Mono>POST /v1/experiments/evaluate</Mono> with <Mono>projectId</Mono>, <Mono>experimentKey</Mono> and{' '}
          <Mono>distinctId</Mono>, then <Mono>POST /v1/experiments/exposure</Mono> with the returned{' '}
          <Mono>variantKey</Mono>.
        </P>

        <P><strong>3. Read the results</strong></P>
        <Bullets
          items={[
            ['Conversion', 'A person converts when they send the goal event after their exposure. Each person counts once.'],
            ['Uplift', 'How much higher or lower each variant’s conversion rate is than the control’s.'],
            ['Significance', 'Once both the control and a variant have at least 30 exposed people, TraceIQ runs a two-tailed z-test. Below p = 0.05 the difference is marked significant; until then it shows as collecting or not significant.'],
            ['Finishing', 'Use Complete & Declare Winner to stop the experiment and record which variant won, then ship that variant to everyone in code.']
          ]}
        />
        <P>
          Need a plain on/off rollout rather than a comparison? Use{' '}
          <Link className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/docs?page=flags">
            feature flags
          </Link>
          .
        </P>
      </Section>
    );
  }

  if (id === 'surveys') {
    return (
      <Section id="surveys" title="Surveys">
        <P>
          Surveys ask people questions inside your app: an NPS score after onboarding, a rating after checkout, or an
          open question about a new feature. Build them under{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/surveys">
            Surveys
          </a>
          . The SDK tells your app which surveys a person should see, and your app shows them in its own UI.
        </P>

        <P><strong>1. Build the survey</strong></P>
        <Bullets
          items={[
            ['Questions', 'Single choice, multiple choice, NPS (0–10), rating (1–5), short text or long text. Mark any question as required.'],
            ['Environment', 'Production, staging or development; it must match the environment your app initializes the SDK with.'],
            ['All Users', 'Everyone is eligible.'],
            ['Matching User Property', 'Only people whose property equals a value, for example plan = pro. TraceIQ compares against the properties you pass, or the person’s identify() traits.'],
            ['Trigger on Specific Event', 'Only shown when your app asks for surveys right after that event, by passing its name.']
          ]}
        />
        <P>
          <Mono>Save Draft</Mono> keeps it hidden. <Mono>Publish Survey</Mono> makes it live. A person who answers or
          dismisses a survey is never offered it again.
        </P>

        <P><strong>2. Show it in your app</strong></P>
        <Code lang="ts">{`import { traceiq } from 'traceiq-sdk-js';

// After onboarding finishes, for example
const [survey] = await traceiq.surveys.getEligibleSurveys({ eventName: 'onboarding_finished' });

if (survey) {
  openSurveyModal(survey); // render survey.questions with your own components
  traceiq.surveys.recordImpression(survey.id);
}

// When the person closes it without answering
traceiq.surveys.recordDismissal(survey.id);

// When they submit
await traceiq.surveys.submitResponse(survey.id, [
  { questionId: 'q_nps', questionType: 'nps', prompt: 'How likely are you to recommend us?', score: 9 },
  { questionId: 'q_why', questionType: 'long_text', prompt: 'What could be better?', answerText: 'Faster exports' }
]);`}</Code>
        <OptionsTable
          headers={['Question type', 'Answer field', 'Example']}
          rows={[
            ['single_choice', 'selectedOptions', "['monthly'] — one option value"],
            ['multiple_choice', 'selectedOptions', "['exports', 'alerts']"],
            ['nps', 'score', '0 to 10'],
            ['rating_scale', 'rating', '1 to 5'],
            ['short_text, long_text', 'answerText', 'Free text']
          ]}
        />
        <P>
          Call <Mono>identify()</Mono> before asking for surveys so property targeting can use the person&apos;s traits
          and their answers are linked to their profile. Surveys are built into the browser SDK; from other platforms
          use <Mono>POST /v1/surveys/eligible</Mono>, <Mono>/impression</Mono>, <Mono>/dismiss</Mono> and{' '}
          <Mono>/response</Mono> with your write key.
        </P>

        <P><strong>3. Read the results</strong></P>
        <P>
          Each survey&apos;s page shows impressions, responses and the response rate, a breakdown per question (option
          counts, the average rating, the NPS score with promoters, passives and detractors) and the latest text
          answers.
        </P>
      </Section>
    );
  }

  if (id === 'synthetic-monitors') {
    return (
      <Section id="synthetic-monitors" title="Synthetic monitors">
        <P>
          A synthetic monitor is a scripted visit to your app that runs on a schedule in a real headless browser
          (Playwright). It signs up, logs in or checks out like a user would, and tells you which step broke, before a
          real user finds out. Create monitors under{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/synthetic-monitors">
            Synthetic monitors
          </a>
          . No SDK is needed.
        </P>

        <P><strong>1. Create a monitor</strong></P>
        <Bullets
          items={[
            ['Monitor name and base URL', 'The address the journey starts from, for example https://app.example.com.'],
            ['Frequency', 'Every 5, 15 or 30 minutes, hourly, every 6 hours, daily, or manual only.'],
            ['Browser engine', 'Chromium, Firefox or WebKit (Safari).'],
            ['Viewport', 'Desktop (1280 × 720), Full HD, mobile (390 × 844) or tablet.'],
            ['Steps', 'The journey, in order. Each step that targets an element uses a CSS selector such as button[type=submit] or [data-testid=signup-btn].']
          ]}
        />
        <OptionsTable
          headers={['Step', 'Fields', 'What it does']}
          rows={[
            ['Navigate', 'URL or path', 'Opens a page, relative to the base URL or as a full address.'],
            ['Click Element', 'Selector', 'Clicks a button, link or other element.'],
            ['Fill Input', 'Selector, value', 'Types into an input. Use {{SECRET_NAME}} for credentials.'],
            ['Wait for Element/Delay', 'Selector or ms', 'Waits for an element to appear, or for a fixed time.'],
            ['Assert Element Visible', 'Selector', 'Fails the run if the element is not visible.'],
            ['Assert Text Contains', 'Selector, text', 'Fails the run if the element’s text does not contain the value.'],
            ['Assert URL Path', 'Text', 'Fails the run if the page URL does not contain the value.'],
            ['Wait for HTTP Response', 'URL, status', 'Waits for a matching API response (and status code, if set), so the next step sees fresh data.']
          ]}
        />
        <P>
          <strong>Shortcut:</strong> open a funnel or a session replay and click <Mono>Convert to Synthetic Monitor</Mono>{' '}
          to start from its steps. Emails and passwords typed in the replay become placeholders.
        </P>

        <P><strong>2. Run it and read the result</strong></P>
        <P>
          Save the monitor and click <Mono>Run Now</Mono> to try it. Every run records pass or fail, how long each step
          took and which step failed, along with the browser console messages, the network requests the page made (with
          failures flagged) and a screenshot of the page at the moment of failure. Pause a monitor to stop its schedule without deleting it.
        </P>

        <P><strong>3. Keep logins secret</strong></P>
        <P>
          Store credentials as project secrets and write <Mono>{'{{SYNTHETIC_EMAIL}}'}</Mono> or{' '}
          <Mono>{'{{SYNTHETIC_PASSWORD}}'}</Mono> in a step instead of the real value. Secrets are encrypted at rest,
          filled in only while the run executes, and redacted from logs and error messages. Create one with a personal
          access token (Settings → AI access) that has the <Mono>synthetic_monitors:write</Mono> scope:
        </P>
        <Code lang="bash">{`curl -X POST ${apiBaseUrl}/v1/dashboard/synthetic-secrets \\
  -H "Authorization: Bearer tiq_pat_..." \\
  -H "content-type: application/json" \\
  -d '{ "projectId": "${projectId}", "name": "SYNTHETIC_PASSWORD", "value": "your-test-password" }'`}</Code>
        <P>Use a dedicated test account, not a real customer&apos;s login.</P>

        <P><strong>4. Run monitors on pull requests</strong></P>
        <P>
          Run chosen monitors against a pull request&apos;s preview deployment instead of their base URL, and fail the
          check if a journey breaks. Your production schedule is not affected. Add this step to a GitHub Actions job
          that runs after your preview deploys, with a personal access token (<Mono>tiq_pat_</Mono>) saved as the{' '}
          <Mono>TRACEIQ_API_KEY</Mono> secret. Project write keys are public, so CI runs don&apos;t accept them:
        </P>
        <Code lang="yaml">{`- name: Run TraceIQ synthetic monitors
  env:
    TRACEIQ_API_URL: ${apiBaseUrl}
    TRACEIQ_API_KEY: \${{ secrets.TRACEIQ_API_KEY }}
    TRACEIQ_PROJECT_ID: ${projectId}
    PREVIEW_URL: \${{ steps.preview.outputs.url }}   # your preview deployment's URL
    MONITOR_IDS: '["sym_...", "sym_..."]'          # IDs from each monitor's page URL
  run: |
    body=$(jq -n --arg p "$TRACEIQ_PROJECT_ID" --arg u "$PREVIEW_URL" --argjson m "$MONITOR_IDS" \\
      --arg k "$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" \\
      '{projectId: $p, monitorIds: $m, baseUrl: $u, environment: "preview", idempotencyKey: $k}')
    group=$(curl -fsS -X POST "$TRACEIQ_API_URL/v1/synthetic/ci-runs" \\
      -H "x-traceiq-api-key: $TRACEIQ_API_KEY" -H "content-type: application/json" \\
      -d "$body" | jq -r .runGroupId)
    for attempt in $(seq 1 120); do
      status=$(curl -fsS "$TRACEIQ_API_URL/v1/synthetic/ci-runs/$group?projectId=$TRACEIQ_PROJECT_ID" \\
        -H "x-traceiq-api-key: $TRACEIQ_API_KEY" | jq -r .group.status)
      echo "TraceIQ: $status"
      case "$status" in passed) exit 0 ;; failed|timed_out) exit 1 ;; esac
      sleep 5
    done
    exit 1`}</Code>
        <P>
          The preview URL must be publicly reachable; private and internal addresses are rejected. Mark the job as a
          required status check in your branch protection rules to block merging when a journey fails.
        </P>
      </Section>
    );
  }

  if (id === 'status-pages') {
    return (
      <Section id="status-pages" title="Status pages">
        <P>
          Give your customers a public page that shows whether your services are up: current status, 90 days of
          uptime, active incidents, scheduled maintenance and recent incident history. Status pages are free on every
          plan.
        </P>
        <P>
          Set one up under <Link className="text-blue-600 underline dark:text-cyan-400" href="/dashboard/status-page">Observability → Status page</Link>.
          Pick an address (your page lives at <Mono>traceiq.run/status/your-name</Mono>), choose which{' '}
          <Link className="text-blue-600 underline dark:text-cyan-400" href="?page=synthetic-monitors">synthetic monitors</Link> to show,
          and give each a public name. Then publish. Only owners and admins can change the page or post incidents.
        </P>
        <Bullets
          items={[
            ['Component status', 'From the latest monitor runs: the last run passed → Operational; one failure → Degraded; two failures in a row → Outage. A paused monitor shows Unknown.'],
            ['Uptime bars', 'One bar per UTC day: green when every run passed, orange at 95% or more, red below that, grey with no runs.'],
            ['Incidents', 'Report an incident with an impact (minor, major, critical) and the affected components, then post updates as it moves through Investigating, Identified, Monitoring and Resolved. An open incident lowers the status of the components it affects.'],
            ['Maintenance', 'Schedule a window with a start and end. It shows as upcoming, switches to In progress at the start time and to Completed at the end, on its own.'],
            ['Email updates', 'Visitors can click Get updates on the page and confirm their address from an email. When you report an incident, schedule maintenance or post an update, subscribers get an email; untick Email subscribers before posting to skip it. Every email has a one-click unsubscribe link, and the page settings show how many people are subscribed.'],
            ['Privacy', 'The public page shows only the names, descriptions and messages you write, plus uptime. Monitor names, URLs, errors, screenshots and network logs never appear.']
          ]}
        />
        <P>
          The page refreshes every minute and changes appear within about 30 seconds. Custom domains (for example{' '}
          <Mono>status.yourcompany.com</Mono>) are planned for paid plans.
        </P>
      </Section>
    );
  }

  if (id === 'alerts') {
    return (
      <Section id="alerts" title="Alerts">
        <P>
          Watch a metric on a rolling window and get told the moment it crosses a line — instead of staring at a chart.
          Create alerts under{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/alerts">
            Alerts
          </a>
          .
        </P>
        <P>
          Alerts are included with TraceIQ Cloud Pro. Cloud Free keeps existing alert definitions visible but pauses evaluation and delivery; upgrading resumes normal use. Self-hosted installations do not require TraceIQ billing and continue to use their configured email and webhook infrastructure.
        </P>
        <P>A alert watches one event with a measure (count, unique users, sum/avg of a numeric property):</P>
        <Bullets
          items={[
            ['above / below', 'Fire when the metric crosses a fixed threshold (e.g. "checkout_started count above 500").'],
            ['drops_by / spikes_by', 'Fire when the metric changes by ≥ N% versus the previous window of the same length.'],
            ['Rolling window', 'The metric is computed over a rolling 1h–7d window, checked automatically in the background.'],
            ['Edge-triggered', 'A firing is recorded once when the alert transitions into the triggered state, so you are not paged every check while it stays fired.']
          ]}
        />
        <P>
          An alert can also report new{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/docs?page=api-security">
            API security findings
          </a>{' '}
          instead of watching an event: choose <strong>New API security findings</strong> in the form and the lowest
          severity you want to hear about.
        </P>
        <P>When an alert fires you can be reached through any of these channels:</P>
        <Bullets
          items={[
            ['Telegram, WhatsApp, Slack or Discord', 'A message in a chat you have already connected under Alerts → Daily brief. Pick it in the alert form under "Telegram, WhatsApp, Slack and Discord"; no URL to paste. An alert can only use its own project\'s chats. If the chat blocks the bot the Slack channel is archived or the Discord webhook is deleted, TraceIQ switches that chat off and shows why, and a chat you have paused is skipped. WhatsApp messages have a monthly limit per organization: 30 on Free and 300 on Pro, alerts and briefs together. Reply STOP in the chat to end them.'],
            ['Webhook', 'A POST with the alert details to any URL (Slack, ops tools, …).'],
            ['Email', 'A formatted email to any list of recipients, or to the members of a saved notification group. Groups live under Alerts, so you can attach an on-call list to many alerts and edit it once.']
          ]}
        />
        <P>
          Every firing records a delivery row per recipient, and the Alerts page shows who was emailed, which chats were
          messaged and whether the webhook was posted, with whether each one succeeded. Use <Mono>Test</Mono> on an
          alert to evaluate it once without firing.
        </P>
      </Section>
    );
  }

  if (id === 'dashboards') {
    return (
      <Section id="dashboards" title="Dashboards">
        <P>
          Save any Insights view as a dashboard and pin the views your team looks at daily, without building a custom
          chart grid. Create them from the{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/dashboards">
            Dashboards
          </a>{' '}
          page or the <Mono>Save view</Mono> button on Insights.
        </P>
        <Bullets
          items={[
            ['One view per dashboard', 'A dashboard captures a metric, measure, interval, and segment — the URL of an Insights view.'],
            ['Mine / Shared', 'Dashboards are private unless you mark them shared, which makes them visible to your team.'],
            ['Compare side-by-side', 'Open two dashboards at once to eyeball this period versus the previous one, or one metric versus another.'],
            ['Custom date ranges', 'Insights accepts free-form from / to dates (or a preset like last 7/30/90 days) instead of only fixed presets — the comparison window follows the exact range you pick.']
          ]}
        />
        <P>
          Dashboards are per-user and intentionally simple: one saved query each, surfaced everywhere a saved metric
          should be. If you need tiles, Export the raw view and build it in your own BI tool.
        </P>
      </Section>
    );
  }

  if (id === 'cli') {
    return (
      <Section id="cli" title="CLI">
        <P>
          <Mono>traceiq-cli</Mono> sets up TraceIQ in your app and lets you work with your projects from the terminal:
          switch projects, write env files, and read logs, events and errors. Run it with <Mono>npx</Mono>, or install it
          globally to get the shorter <Mono>traceiq</Mono> command.
        </P>
        <Code lang="bash">{`npx traceiq-cli            # setup wizard
npx traceiq-cli help       # every command

npm install -g traceiq-cli
traceiq help logs          # flags for one command`}</Code>

        <h3 className="pt-2 text-base font-semibold text-neutral-900 dark:text-white">Setup wizard</h3>
        <P>
          With no command, the CLI detects your framework (Next.js, Vite + React, Node), installs the SDK, writes your
          project ID and write key to the env file, and waits until the first real event reaches TraceIQ.
        </P>
        <Bullets
          items={[
            ['traceiq', 'Install and verify. Flags: --project-id, --write-key, --api-url, --dry-run, --skip-verify.'],
            ['traceiq audit', 'Check the instrumentation already in this project (alias: doctor).'],
            ['traceiq verify', 'Wait for a live event using the credentials in your .env file.']
          ]}
        />

        <h3 className="pt-2 text-base font-semibold text-neutral-900 dark:text-white">Log in</h3>
        <P>
          Every other command uses a personal access token. Create one in{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/settings/ai-access">
            Settings
          </a>{' '}
          under <Mono>AI access</Mono> with <Mono>projects:read</Mono>, <Mono>analytics:read</Mono> and{' '}
          <Mono>errors:read</Mono>, then log in. The token is saved to <Mono>~/.traceiq/config.json</Mono>, readable only
          by you.
        </P>
        <Code lang="bash">{`traceiq login                       # prompts for the token (input hidden)
traceiq login --token tiq_pat_...   # non-interactive
traceiq login --api-url ${apiBaseUrl}   # a self-hosted or local API
traceiq whoami
traceiq logout`}</Code>
        <P>
          In CI, set <Mono>TRACEIQ_TOKEN</Mono> instead of logging in. <Mono>logout</Mono> only forgets the token
          locally; revoke it in Settings to disable it.
        </P>

        <h3 className="pt-2 text-base font-semibold text-neutral-900 dark:text-white">Projects and env files</h3>
        <Code lang="bash">{`traceiq projects list
traceiq projects use              # pick from a list
traceiq projects use my-app       # by id, slug or name

traceiq env pull                  # writes .env.local (or your existing .env file)
traceiq env pull --print          # print instead of writing
traceiq env pull --write-key trq_...`}</Code>
        <P>
          Logs, events, errors, status and <Mono>env pull</Mono> use the active project; pass{' '}
          <Mono>--project &lt;id&gt;</Mono> to use another one for a single run. <Mono>env pull</Mono> writes{' '}
          <Mono>TRACEIQ_PROJECT_ID</Mono>, <Mono>TRACEIQ_API_URL</Mono> and <Mono>TRACEIQ_WRITE_KEY</Mono> with the
          prefix your framework needs (<Mono>NEXT_PUBLIC_</Mono>, <Mono>VITE_</Mono>, or none for Node) and keeps the
          rest of the file. Write keys are stored hashed, so the CLI keeps the key already in your env file for that
          project, or uses <Mono>--write-key</Mono>.
        </P>

        <h3 className="pt-2 text-base font-semibold text-neutral-900 dark:text-white">Logs, events and errors</h3>
        <Code lang="bash">{`traceiq logs                              # last hour, oldest first
traceiq logs --level error --since 24h
traceiq logs -s checkout --follow         # stream new logs until Ctrl+C
traceiq logs --trace 4bf92f35... --json   # one JSON object per line

traceiq events --follow
traceiq events --name signup_completed -n 50

traceiq errors --days 30

traceiq sourcemaps upload --release 1.4.2 --dir dist   # see Source maps
traceiq sourcemaps list`}</Code>
        <OptionsTable
          rows={[
            ['-l, --level', 'all', 'debug, info, warn or error.'],
            ['-s, --search', '—', 'Matches message, route, service, trace or request ID, and user ID.'],
            ['--source', 'all', 'api, sdk, ai, webhook, job, …'],
            ['--status', 'all', 'success, warning or error (comma-separated for several).'],
            ['--trace', '—', 'Only logs for one trace.'],
            ['--since', '1h', 'A window such as 15m, 2h, 7d, or an ISO date.'],
            ['-n, --limit', '50', 'How many to show first (max 200; events max 100).'],
            ['-f, --follow', 'off', 'Keep polling for new entries. --interval sets the seconds between polls (default 2).'],
            ['--json', 'off', 'Newline-delimited JSON, for piping into jq or a file.']
          ]}
        />

        <h3 className="pt-2 text-base font-semibold text-neutral-900 dark:text-white">Status and the dashboard</h3>
        <Code lang="bash">{`traceiq status             # API health, last event, last log, event counts
traceiq open logs          # also: events, errors, users, web, api, flags, replays, alerts, settings
traceiq open logs --print  # print the URL instead of opening a browser`}</Code>
        <P>
          <Mono>status</Mono> exits with code 1 when the API can&apos;t be reached, so it also works as a CI check.
        </P>

        <h3 className="pt-2 text-base font-semibold text-neutral-900 dark:text-white">Configuration</h3>
        <OptionsTable
          rows={[
            ['--api-url / TRACEIQ_API_URL', "'https://api.traceiq.run'", 'API to talk to. login --api-url saves it.'],
            ['--token / TRACEIQ_TOKEN', 'saved by login', 'Personal access token (tiq_pat_...).'],
            ['-p, --project', 'saved by projects use', 'Project for this run.'],
            ['--dashboard-url / TRACEIQ_DASHBOARD_URL', 'from the API URL', 'Where open sends you. A localhost API maps to http://localhost:3000.'],
            ['TRACEIQ_CONFIG_DIR', '~/.traceiq', 'Where the token and active project are stored.']
          ]}
        />
        <P>
          Flags win over environment variables, which win over the saved config. Creating, renaming or deleting
          projects and showing or rotating write keys need a signed-in dashboard session, so they stay in Settings;
          the CLI points you there if you try them.
        </P>
      </Section>
    );
  }

  if (id === 'mcp') {
    const h3 = 'pt-2 text-base font-semibold text-neutral-900 dark:text-white';
    const link = 'font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white';
    const steps = 'grid list-decimal gap-1.5 pl-5 text-sm leading-6 text-neutral-600 dark:text-slate-400';
    const mcpUrl = `${apiBaseUrl}/mcp`;
    return (
      <Section id="mcp" title="MCP server">
        <P>
          Connect Claude, ChatGPT, Cursor, VS Code or any other MCP client to TraceIQ and ask about your product in plain
          language: what is broken right now, why conversion dropped, which experiment variant is winning, who a user is
          and what they did. With your permission the assistant can also make changes, such as toggling a flag, creating
          a dashboard or resolving an error.
        </P>
        <P>There are two ways to connect. Use the remote server unless your client only supports local servers.</P>

        <h3 className={h3}>Remote server (recommended)</h3>
        <P>
          Nothing to install and no token to copy. Open{' '}
          <a className={link} href="/dashboard/settings/ai-access">
            Settings → AI access
          </a>{' '}
          and click Connect on your app. Claude, Cursor and VS Code open with TraceIQ filled in; ChatGPT, Grok and Muse show
          short steps. Or add this URL yourself:
        </P>
        <Code lang="text">{mcpUrl}</Code>
        <ol className={steps}>
          <li>
            <strong>Claude</strong> (web and desktop): Settings → Connectors → Add custom connector, then paste the URL.
          </li>
          <li>
            <strong>Claude Code</strong>: <Mono>{`claude mcp add --transport http traceiq ${mcpUrl}`}</Mono>
          </li>
          <li>
            <strong>Codex</strong> (desktop app, CLI and IDE extension share one config): run{' '}
            <Mono>{`codex mcp add traceiq --url ${mcpUrl}`}</Mono> in a terminal. Codex prints a sign-in link (or opens
            your browser); approve it on the same computer so the browser can hand the sign-in back to Codex. If it
            doesn&apos;t, run <Mono>codex mcp login traceiq</Mono>. Then start a new Codex chat and ask{' '}
            <Mono>Use TraceIQ to list my projects</Mono>; chats that were already open don&apos;t load the new tools.
          </li>
          <li>
            <strong>Cursor</strong>: add <Mono>{`"traceiq": { "url": "${mcpUrl}" }`}</Mono> under <Mono>mcpServers</Mono> in{' '}
            <Mono>~/.cursor/mcp.json</Mono>.
          </li>
          <li>
            <strong>VS Code</strong>: add <Mono>{`"traceiq": { "type": "http", "url": "${mcpUrl}" }`}</Mono> under{' '}
            <Mono>servers</Mono> in <Mono>.vscode/mcp.json</Mono>.
          </li>
          <li>
            <strong>ChatGPT</strong>: open{' '}
            <a className={link} href="https://chatgpt.com/plugins">
              Plugins
            </a>
            , click the plus button, choose Add custom MCP server, then paste the URL and choose OAuth.
          </li>
          <li>
            <strong>Grok</strong>: open{' '}
            <a className={link} href="https://grok.com/connectors">
              connectors
            </a>
            , click New Connector, choose Custom, then paste the URL.
          </li>
          <li>
            <strong>Other apps</strong>: add it wherever the app lets you connect a remote MCP server.
          </li>
        </ol>
        <P>
          The app opens TraceIQ, you sign in, and a consent page shows what the app will be able to read. It is read-only
          unless you tick <Mono>Also allow changes</Mono>. Click <Mono>Allow access</Mono> and you are connected.
        </P>
        <P>
          Behind the scenes the connection is a personal access token named after the app, for example{' '}
          <Mono>Claude (connected app)</Mono>. It lasts 90 days and you can revoke it any time under{' '}
          <a className={link} href="/dashboard/settings/ai-access">
            Settings
          </a>{' '}
          → AI access. Connecting an app needs the owner or admin role, and asks for your second factor if
          you use two-factor authentication.
        </P>
        <P>
          Clients that take a URL plus headers instead of signing in can send an existing token:{' '}
          <Mono>Authorization: Bearer tiq_pat_...</Mono>.
        </P>

        <h3 className={h3}>Local server (npm)</h3>
        <P>
          Run the <Mono>traceiq-mcp-server</Mono> npm package on your machine. Create a personal access token in{' '}
          <a className={link} href="/dashboard/settings/ai-access">
            Settings
          </a>{' '}
          → AI access (the <Mono>MCP read-only</Mono> and <Mono>MCP full</Mono> presets pick the right
          scopes), then add it to your client. The dashboard shows the token once and stores only a SHA-256 hash.
        </P>
        <P>Claude Desktop config:</P>
        <Code lang="json">{`{
  "mcpServers": {
    "traceiq": {
      "command": "npx",
      "args": ["-y", "traceiq-mcp-server"],
      "env": {
        "TRACEIQ_API_KEY": "tiq_pat_your_token_here",
        "TRACEIQ_API_URL": "${apiBaseUrl}"
      }
    }
  }
}`}</Code>
        <P>Cursor and other clients can run the same command:</P>
        <Code lang="bash">{`npx -y traceiq-mcp-server`}</Code>
        <OptionsTable
          rows={[
            ['TRACEIQ_API_KEY', 'required', 'A personal access token that starts with tiq_pat_.'],
            ['TRACEIQ_API_URL', `'${apiBaseUrl}'`, 'TraceIQ API base URL.'],
            ['TRACEIQ_PROJECT_ID', 'first project', 'Project used when a request does not name one.'],
            ['TRACEIQ_DASHBOARD_URL', 'API host without api.', 'Where "Open in TraceIQ" links point.'],
            ['TRACEIQ_MCP_TIMEOUT_MS', '30000', 'Per-request timeout in milliseconds.'],
            ['TRACEIQ_MCP_RETRIES', '2', 'Retries for 408/429/5xx responses (exponential backoff).']
          ]}
        />

        <h3 className={h3}>What the assistant can do</h3>
        <P>
          The server has 80 tools. Each one needs the matching scope (for example <Mono>funnels:read</Mono> or{' '}
          <Mono>flags:write</Mono>); ask the assistant to run <Mono>whoami</Mono> to see which tools your connection can
          use.
        </P>
        <Bullets
          items={[
            ['Incidents', 'investigate_incident, get_project_health, get_today_story, search_logs, get_log, search_requests, get_request, list_replays, update_error_issue'],
            ['Analytics', 'get_analytics_overview, get_web_analytics, get_api_performance, summarize_api_health, get_trends, get_retention, show_retention_changes, list_event_names, run_insight_query'],
            ['Funnels', 'list_funnels, get_funnel, get_funnel_results, get_funnel_step_users, summarize_funnel_dropoff, explain_conversion_drop, find_users_who_failed_checkout, create_funnel, update_funnel, delete_funnel'],
            ['Users and errors', 'list_users, get_user, get_user_timeline, list_error_issues, get_error_issue'],
            ['API security', 'list_security_findings, update_security_finding'],
            ['Experiments and surveys', 'list_experiments, get_experiment_results, create_experiment, set_experiment_status, list_surveys, get_survey_results, set_survey_status'],
            ['Dashboards and cohorts', 'list_dashboards, get_dashboard, create_dashboard, add_dashboard_widget, list_cohorts, create_cohort, delete_cohort'],
            ['Chat channels', 'list_chat_channels, connect_chat_channel, update_chat_channel, send_brief_now'],
            ['Flags, alerts and links', 'list_feature_flags, create_feature_flag, update_feature_flag, toggle_feature_flag, list_alerts, create_alert, set_alert_enabled, delete_alert, list_links, get_link_stats, create_link'],
            ['Monitors and webhooks', 'list_synthetic_monitors, get_synthetic_monitor_runs, run_synthetic_monitor, set_synthetic_monitor_paused, list_webhooks, list_webhook_deliveries, retry_webhook_delivery, test_webhook'],
            ['Export and import', 'export_events, email_export, import_events, list_import_jobs, cancel_import_job'],
            ['Account and setup', 'list_projects, whoami, setup_project']
          ]}
        />

        <h3 className={h3}>Prompts, charts and context</h3>
        <Bullets
          items={[
            ['Prompts', 'Ready-made workflows that clients show as slash commands: incident-review, daily-standup, weekly-report, experiment-readout, funnel-audit and setup-traceiq.'],
            ['Set up a repo', 'Ask your coding assistant to "set up TraceIQ for this project". setup_project picks the project, adds a write key and returns an npx traceiq-cli setup --yes command; the assistant runs it in your repo, where you see and approve it, then checks events arrive with traceiq-cli verify. The server never touches your files.'],
            ['Inline charts', 'In apps that support MCP Apps, project health, trends, funnel results and experiment results appear as interactive charts under the answer.'],
            ['Dashboard links', 'Results include an Open in TraceIQ link to the matching dashboard page.'],
            ['Resources', 'Attach your projects, account, event names, funnels or dashboards as context (traceiq://projects, traceiq://me, traceiq://projects/{projectId}/funnels and more).']
          ]}
        />

        <h3 className={h3}>Safety</h3>
        <P>
          Reads never change anything. Tools that change data say so, and in apps that support it the server asks you to
          confirm before it deletes a funnel, alert or cohort, toggles a feature flag, or changes an experiment or survey
          status, imports events, stops an import, emails an export to someone other than you, or adds a write key for setup_project. If you decline, nothing changes. Organization settings, personal access
          tokens and revoking or rotating write keys are not available through MCP. When a call fails for lack of a scope, the error names the scopes the tool needs.
        </P>
      </Section>
    );
  }

  if (id === 'public-sharing') {
    return (
      <Section id="public-sharing" title="Permission-scoped public sharing">
        <P>
          Share a saved dashboard without giving the viewer an account or access to the rest of the workspace. Public links use opaque tokens and expose only the permissions selected when the link is created.
        </P>
        <OptionsTable rows={[
          ['summary', 'Optional', 'Headline totals and the saved dashboard summary.'],
          ['chart', 'Optional', 'Rendered chart data for the shared dashboard.'],
          ['definition', 'Optional', 'Saved dashboard metadata and metric definitions.']
        ]} />
        <Bullets items={[
          ['Least privilege', 'Select only the information the recipient needs; permissions are not automatically expanded.'],
          ['Revocation', 'Disable or delete the share link when access is no longer required.'],
          ['Token handling', 'Treat the URL as a secret: anyone holding an active link can view its permitted content.'],
          ['No workspace access', 'A public link does not grant project, event, user, settings, or team access.']
        ]} />
      </Section>
    );
  }

  if (id === 'api-security') {
    const h3 = 'pt-2 text-base font-semibold text-neutral-900 dark:text-white';
    return (
      <Section id="api-security" title="API security">
        <P>
          TraceIQ looks through the API requests it already records for signs of security problems, and lists them under{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/api-performance#security">
            API performance &amp; security
          </a>
          . It sends nothing to your API. Each finding names the endpoint, what was seen and how to fix it, and most link
          to a sample request.
        </P>
        <P>
          A finding is a sign worth checking, not proof of a vulnerability. An empty list is not proof that an API is
          secure either: only the problems below are looked for, and only in traffic TraceIQ has recorded.
        </P>

        <h3 className={h3}>What is checked</h3>
        <OptionsTable
          headers={['Check', 'Needs', 'What it means']}
          rows={[
            ['Burst of rejected requests', 'Server or browser SDK', 'At least 30 requests to one endpoint, and half or more of its traffic, rejected within 5 minutes. Password or token guessing, or an app retrying an expired sign-in.'],
            ['Burst of server errors', 'Server or browser SDK', 'At least 20 requests to one endpoint, and a quarter or more of its traffic, failed with a 5xx within 5 minutes.'],
            ['Possible probing', 'Server SDK', 'Many different paths returned 404 in 5 minutes, or someone asked for paths that scanners commonly try.'],
            ['Sensitive path exposed', 'Server SDK', 'A path such as /.env or /.git/config answered with a success status.'],
            ['Security headers missing', 'Header capture', 'No sampled response from a service carried the listed headers. A proxy may still add them later.'],
            ['Risky CORS', 'Header capture', 'Responses allow credentials together with a wildcard or "null" origin.'],
            ['Secret in the query string', 'Header capture', 'A URL parameter is named like a password, key or token. Only the name is kept, never the value.'],
            ['Succeeded without credentials', 'Header capture', 'Most requests to an endpoint carry credentials, but some without any also succeeded.'],
            ['Open admin endpoint', 'Header capture', 'An admin or internal path returned JSON to a request with no credentials or cookies.'],
            ['Internal error details', 'Body capture', 'An error response contained what looks like a stack trace or database error.']
          ]}
        />
        <P>
          Recorded requests are checked every 5 minutes, and the first check looks back 24 hours. Requests marked with a
          development or test environment are skipped. Header and body capture need a server SDK with{' '}
          <Mono>capturePayloads</Mono>, and Capture settings turned on from the{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/requests">
            Requests
          </a>{' '}
          page. Open <strong>What gets checked</strong> below the findings to see what is running for your project.
        </P>

        <h3 className={h3}>Findings from the browser</h3>
        <P>
          The browser SDK records the method, path, status and timing of a call, but no headers, URL parameters or
          bodies, so only the two burst checks can use it. A password refused by Supabase counts as a rejected request.
          These findings are marked <strong>Seen in browser</strong> and are never rated above medium. Add a{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/docs?page=api-performance">
            server SDK
          </a>{' '}
          to your backend to run the rest.
        </P>

        <h3 className={h3}>Working through findings</h3>
        <Bullets
          items={[
            ['Resolve', 'Use this once it is fixed. If it is seen again, the finding comes back as regressed.'],
            ['Ignore', 'Use this when it is expected. It stays out of the open list and no alert is sent about it.'],
            ['Reopen', 'Puts a resolved or ignored finding back in the open list.']
          ]}
        />

        <h3 className={h3}>Getting told</h3>
        <P>
          Choose <strong>Get alerts</strong> in the Security section, or{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/docs?page=alerts">
            create an alert
          </a>{' '}
          on new API security findings. Pick the lowest severity to report and where to send it. You get one message when
          a finding is new, comes back after being resolved, or becomes more severe, not one for every request. Findings
          that already existed when you create the alert are not sent. Expect a message within about 15 minutes.
        </P>

        <h3 className={h3}>API and assistants</h3>
        <P>
          Read findings with <Mono>GET /v1/dashboard/security/findings</Mono> (scope <Mono>security:read</Mono>) and
          change one with <Mono>{'PATCH /v1/dashboard/security/findings/:id'}</Mono> and a <Mono>status</Mono> of{' '}
          <Mono>open</Mono>, <Mono>resolved</Mono> or <Mono>ignored</Mono> (scope <Mono>security:write</Mono>). In the{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/docs?page=mcp">
            MCP server
          </a>
          , use <Mono>list_security_findings</Mono> and <Mono>update_security_finding</Mono>.
        </P>

        <h3 className={h3}>Self-hosting</h3>
        <P>
          The checks are off until you set <Mono>SECURITY_DETECTION_PROJECTS</Mono> on the API to <Mono>all</Mono>, or to
          a comma-separated list of project ids.
        </P>
      </Section>
    );
  }

  if (id === 'api-performance') {
    return (
      <Section id="api-performance" title="API performance">
        <P>
          Track the latency, errors, and traffic of <strong>your own API endpoints</strong>. Each request becomes a
          reserved <Mono>$api_request</Mono> event, and the{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/api-performance">
            API performance &amp; security
          </a>{' '}
          page ranks your slowest (by p95) and most error-prone endpoints, and lists possible{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/docs?page=api-security">
            security problems
          </a>{' '}
          seen in the same requests.
        </P>
        <P>
          <strong>Backend (Node/Express)</strong> — one line of middleware times every request:
        </P>
        <Code lang="ts">{`import { TraceIQ } from 'traceiq-node';

const traceiq = new TraceIQ({
  projectId: '${projectId}',
  writeKey: process.env.TRACEIQ_WRITE_KEY,
  endpoint: '${apiBaseUrl}',
});

// Emits $api_request { method, path, status, durationMs } per request.
app.use(traceiq.middleware({
  resolveUserId: (req) => req.user?.id,      // optional
  ignore: (req) => req.path === '/health',   // optional
}));`}</Code>
        <P>
          Paths use the matched route template (<Mono>/users/:id</Mono>), so requests group cleanly instead of
          exploding per id.
        </P>
        <P>
          <strong>Backend (Python)</strong> — <Mono>traceiq-py</Mono> 0.3 times requests the same way for Django,
          Flask (any WSGI app) and FastAPI (any ASGI app). These are server timings:
        </P>
        <Code lang="python">{`# Django: settings.py
from traceiq import Client

TRACEIQ_CLIENT = Client(
    project_id="${projectId}",
    write_key="YOUR_WRITE_KEY",
    endpoint="${apiBaseUrl}",
    service_name="my-api",
)
TRACEIQ_MIDDLEWARE = {  # optional
    "resolve_user_id": lambda request: request.user.email if request.user.is_authenticated else None,
    "ignore": lambda request: request.path == "/health/",
}
MIDDLEWARE = [
    "traceiq.middleware.DjangoMiddleware",  # near the top, so it times the middleware below it
    # ...
]

# Flask or any WSGI app
from traceiq.middleware import WSGIMiddleware
app.wsgi_app = WSGIMiddleware(app.wsgi_app, traceiq)

# FastAPI, Starlette or any ASGI app
from traceiq.middleware import ASGIMiddleware
app.add_middleware(ASGIMiddleware, client=traceiq)`}</Code>
        <P>
          Django and FastAPI report their own route template (<Mono>/api/pay/verify/:ref/</Mono>). Flask and other
          WSGI apps don&apos;t expose one, so ids are collapsed (<Mono>/orders/42</Mono> becomes{' '}
          <Mono>/orders/:id</Mono>) unless you pass <Mono>route=</Mono>. Have <Mono>resolve_user_id</Mono> return the
          same id your frontend passes to <Mono>identify()</Mono>.
        </P>
        <P>
          <strong>Browser</strong> — opt in and the SDK wraps <Mono>fetch</Mono> and <Mono>XMLHttpRequest</Mono>{' '}
          (so axios and other XHR clients are included) to time each call. Its own calls to TraceIQ are skipped, and so
          are beacons to other analytics, tracking and error-reporting tools (Clarity, Umami, Google Analytics, the Meta
          pixel, Sentry and similar), which would otherwise spend your event allowance. List one in{' '}
          <Mono>include</Mono> to record it anyway:
        </P>
        <Code lang="ts">{`traceiq.initialize({
  projectId: '${projectId}',
  writeKey: 'YOUR_WRITE_KEY',
  endpoint: '${apiBaseUrl}',
  autoCaptureRequests: true, // capture outgoing fetch() and XHR as $api_request
  // Or narrow it to your backend:
  // autoCaptureRequests: { include: ['https://api.example.com'], exclude: [/\\/health$/] },
});`}</Code>
        <P>
          <strong>What browser capture can&apos;t see.</strong> Only calls made through <Mono>window.fetch</Mono> or{' '}
          <Mono>XMLHttpRequest</Mono> after <Mono>initialize()</Mono> runs are recorded. WebSockets (including Supabase
          Realtime), <Mono>navigator.sendBeacon</Mono>, server actions and server-side fetches never show up. Some
          clients keep their own copy of <Mono>fetch</Mono> from when they were created (older <Mono>supabase-js</Mono>{' '}
          releases did), so if such a client is created before TraceIQ initializes, none of its calls are captured.
          Either initialize TraceIQ first, or hand the client a wrapper that looks up <Mono>fetch</Mono> on every call:
        </P>
        <Code lang="ts">{`export const supabase = createClient(url, anonKey, {
  global: { fetch: (...args) => fetch(...args) }
});`}</Code>
        <P>
          Only API calls are recorded. Page loads are skipped on both sides: Next.js navigations and prefetches (RSC
          requests), dev-server/HMR traffic, static assets, and any response that is an HTML page. Pass{' '}
          <Mono>includePageRequests: true</Mono> (browser option object, or the middleware option) to record them too.
        </P>
        <P>
          <strong>Server vs browser timings.</strong> The middleware measures how long your handler took, which is the
          number your host (Railway, Render, Fly…) reports. A browser timing is the full round trip from the
          visitor&apos;s device: DNS, TLS, the network distance to your host&apos;s region, and the server time. So a
          5 ms endpoint can easily show 300–700 ms from a browser on another continent. API performance shows server
          timings by default whenever your backend sends any; switch to <em>Browser</em> to see what users actually
          wait for. The Requests explorer has the same filter.
        </P>
        <P>
          <strong>Browser to backend traces.</strong> Captured browser calls carry a W3C <Mono>traceparent</Mono>{' '}
          header, so when the backend uses <Mono>traceiq.middleware()</Mono> its record joins the same trace and nests
          under the browser request in the Requests waterfall. The header is sent to same-origin requests only: on a
          cross-origin request it triggers a CORS preflight, which fails unless your API allows the{' '}
          <Mono>traceparent</Mono> header. Once it does, list it, e.g.{' '}
          <Mono>{"propagateTraceHeaders: ['https://api.example.com']"}</Mono>, or pass <Mono>false</Mono> to turn
          propagation off.
        </P>
        <P>
          <strong>Service to service.</strong> To follow a request into the services your backend calls, send the
          same header on outgoing calls. In <Mono>traceiq-node</Mono>, set{' '}
          <Mono>{"propagateTraceHeaders: ['http://orders.internal']"}</Mono> to add it to <Mono>fetch()</Mono> calls
          made while handling a request, or pass <Mono>traceiq.traceHeaders()</Mono> to any other client. Each
          downstream service that runs the middleware then nests under the request that called it.
        </P>
        <P>
          WebSocket messages (multiplayer, live updates) aren&apos;t HTTP requests, so they never show up here. Record
          them with <Mono>traceiq.track()</Mono> or <Mono>traceiq.log()</Mono>; both appear in Logs.
        </P>
        <P>
          Anything else (gRPC, background jobs) can report directly by sending an <Mono>$api_request</Mono> event
          with <Mono>method</Mono>, <Mono>path</Mono>, <Mono>status</Mono>, and <Mono>durationMs</Mono> properties.
        </P>
      </Section>
    );
  }

  if (id === 'source-maps') {
    return (
      <Section id="source-maps" title="Source maps">
        <P>
          Production JavaScript is minified, so error stacks point at lines like <Mono>index-3f2a9c1b.js:1:48213</Mono>.
          Upload your build&apos;s source maps for each release and Error tracking shows the original file, line, function
          name and the surrounding code instead. Stored events are never changed: stacks are mapped when you open an
          issue, so maps uploaded after a deploy also apply to errors already captured from that release.
        </P>

        <h3 className="pt-2 text-base font-semibold text-neutral-900 dark:text-white">1. Tag events with a release</h3>
        <Code lang="ts">{`traceiq.initialize({
  projectId: 'YOUR_PROJECT_ID',
  writeKey: 'YOUR_PROJECT_WRITE_KEY',
  release: process.env.NEXT_PUBLIC_RELEASE, // e.g. the git SHA or 1.4.2
});`}</Code>
        <P>
          Use the same value when you upload. Mobile SDKs report the app version, which is used when no release is set.
        </P>

        <h3 className="pt-2 text-base font-semibold text-neutral-900 dark:text-white">2. Build with source maps</h3>
        <OptionsTable
          rows={[
            ['Vite', "build.sourcemap: 'hidden'", 'Writes .map files without a sourceMappingURL comment, so browsers never fetch them.'],
            ['Next.js', 'productionBrowserSourceMaps: true', 'Then upload from .next (frames under /_next/static/... match).'],
            ['webpack', "devtool: 'hidden-source-map'", 'Same as Vite’s hidden option.'],
            ['esbuild', '--sourcemap=external', 'Writes .map files without a comment.']
          ]}
        />

        <h3 className="pt-2 text-base font-semibold text-neutral-900 dark:text-white">3. Upload from CI</h3>
        <P>
          Create a personal access token with only the <Mono>sourcemaps:write</Mono> scope (Settings → AI access) and store it as a CI secret. Then, after the build:
        </P>
        <Code lang="yaml">{`- name: Upload source maps to TraceIQ
  run: npx traceiq-cli sourcemaps upload --release \${{ github.sha }} --dir dist --delete-after
  env:
    TRACEIQ_TOKEN: \${{ secrets.TRACEIQ_TOKEN }}
    TRACEIQ_PROJECT_ID: YOUR_PROJECT_ID`}</Code>
        <OptionsTable
          rows={[
            ['--release', 'TRACEIQ_RELEASE', 'Required. Must equal the SDK release option.'],
            ['--dir', 'dist', 'Build output folder. Every *.js.map under it is uploaded, gzipped.'],
            ['--delete-after', 'off', 'Delete the local .map files after a successful upload so they are not deployed.'],
            ['--dry-run', 'off', 'List the maps that would be uploaded.']
          ]}
        />
        <P>
          Each map is stored under the path of the file next to it (<Mono>dist/assets/index.js.map</Mono> →{' '}
          <Mono>assets/index.js</Mono>) and matches stack frames whose URL path ends with that path, so it does not
          matter which domain or CDN serves the bundle. Uploading the same release again replaces its maps. Maps can be up
          to 25 MB each; <Mono>traceiq sourcemaps list</Mono> shows what has been uploaded.
        </P>
      </Section>
    );
  }

  if (id === 'logs') {
    return (
      <Section id="logs" title="Logs">
        <P>
          Send structured log lines from your app to the{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/logs">
            Logs
          </a>{' '}
          page. Logs show what your app sends with <Mono>traceiq.log()</Mono>, every custom event you{' '}
          <Mono>track()</Mono> (as <em>User actions</em>: the event name plus its first few properties, linked to the
          session, user and request), exceptions, and a warning whenever TraceIQ rejects one of your SDK deliveries
          (for example an invalid write key), so you know data isn&apos;t arriving.
        </P>
        <P>
          Already logging with <Mono>console.log</Mono>? Turn on <Mono>autoCaptureConsole: true</Mono> in the browser
          SDK (or <Mono>captureConsole: true</Mono> in the Node SDK) and console output is forwarded to Logs as well;
          the console still prints as usual.
        </P>
        <P>
          <strong>Browser / games</strong>: entries are buffered, sent in batches, and tagged with the current session
          (so they link to its replay) and user:
        </P>
        <Code lang="ts">{`traceiq.log('info', 'Level 3 started', { level: 3 });
traceiq.log('error', 'Level 3 assets failed to load', {
  service: 'game-client',   // optional, defaults to "web-client"
  error,                    // optional Error: its stack is attached
  level: 3,                 // anything else becomes searchable metadata
});`}</Code>
        <P>
          <strong>Node</strong>: inside <Mono>traceiq.middleware()</Mono> each log carries the current request&apos;s
          request and trace IDs, so it appears on that request in the Requests explorer:
        </P>
        <Code lang="ts">{`const traceiq = new TraceIQ({ projectId: '${projectId}', writeKey, serviceName: 'game-server' });

traceiq.log('warn', 'Matchmaking queue is backing up', { queued: 412 });
await traceiq.shutdown(); // flushes events and logs`}</Code>
        <OptionsTable rows={[
          ['level', 'Required', 'debug, info, warn, error or fatal.'],
          ['message', 'Required', 'Up to 4,000 characters.'],
          ['service', 'Optional', 'Groups and filters logs by component.'],
          ['error', 'Optional', 'An Error whose name, message and stack are attached.'],
          ['…other keys', 'Optional', 'Stored as metadata (up to 16 KB); keys like password or token are redacted.']
        ]} />
        <P>
          Any other runtime can post directly to <Mono>POST {apiBaseUrl}/v1/logs/batch</Mono> with the{' '}
          <Mono>x-traceiq-write-key</Mono> header and a body of <Mono>{'{ projectId, logs: [{ level, message, … }] }'}</Mono>{' '}
          (up to 100 entries).
        </P>
        <P>
          To read logs from the terminal, use the{' '}
          <Link className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/docs?page=cli">
            CLI
          </Link>
          :
        </P>
        <Code lang="bash">{`traceiq logs --level error --since 24h
traceiq logs --search checkout --follow`}</Code>
      </Section>
    );
  }

  if (id === 'revenue') {
    return (
      <Section id="revenue" title="Revenue">
        <P>
          Revenue tracking is opt-in. You choose which events mean a payment went through and which mean it failed, and TraceIQ
          sums the amount on the successful ones. Projects that never set it up don&rsquo;t see a Revenue card at all.
        </P>
        <P><strong>1. Send payment events</strong></P>
        <P>
          Send one event when a payment succeeds and one when it fails. Any names work; these are the ones we suggest:
        </P>
        <Bullets
          items={[
            ['payment_succeeded', 'The provider confirmed the payment. Carries amount, currency, provider and reference.'],
            ['payment_failed', 'The charge was declined or verification failed. Same properties, plus reason.']
          ]}
        />
        <Bullets
          items={[
            ['amount', 'A number in the main currency unit: naira, not kobo; dollars, not cents. Paystack and Stripe send the smallest unit, so divide by 100.'],
            ['currency', 'An ISO code such as NGN or USD. Send every amount in the currency you pick in settings.'],
            ['reference', "The provider's transaction reference, so you can match an event to a payment."],
            ['reason', 'On failures, the provider message or code (for example "Insufficient funds").']
          ]}
        />
        <P><strong>2. Send them from your backend</strong></P>
        <P>
          Send payment events where your payment provider confirms them: in its webhook handler, or after your server verifies the
          transaction. A browser event fires only if the customer comes back to your site after paying, so closing the tab loses
          the sale, and a decline on the provider&rsquo;s page sends nothing at all.
        </P>
        <Code lang="ts">{`// Paystack webhook (Express). Check x-paystack-signature first.
import { TraceIQ } from 'traceiq-node';

const traceiq = new TraceIQ({
  projectId: process.env.TRACEIQ_PROJECT_ID!, // ${projectId}
  writeKey: process.env.TRACEIQ_WRITE_KEY!
});

app.post('/webhooks/paystack', verifyPaystackSignature, (req, res) => {
  const { event, data } = req.body;
  const payment = {
    amount: data.amount / 100, // kobo to naira
    currency: data.currency,
    provider: 'paystack',
    reference: data.reference,
    plan: data.metadata?.plan
  };

  if (event === 'charge.success') {
    traceiq.capture({ event: 'payment_succeeded', userId: data.metadata?.userId, properties: payment });
  }
  if (event === 'charge.failed') {
    traceiq.capture({
      event: 'payment_failed',
      userId: data.metadata?.userId,
      properties: { ...payment, reason: data.gateway_response }
    });
  }
  res.sendStatus(200);
});`}</Code>
        <P>
          Use the same <Mono>userId</Mono> your frontend passes to <Mono>identify</Mono>, so payments join the rest of that
          person&rsquo;s activity. Webhooks are retried, so record each reference once. Stripe works the same way with{' '}
          <Mono>payment_intent.succeeded</Mono> and <Mono>payment_intent.payment_failed</Mono>; Flutterwave with{' '}
          <Mono>charge.completed</Mono> and its <Mono>status</Mono>.
        </P>
        <P>
          Keep your frontend checkout events (<Mono>checkout_started</Mono>, <Mono>plan_selected</Mono>) as funnel steps, but
          don&rsquo;t put an <Mono>amount</Mono> on them. Call it <Mono>price</Mono> instead.
        </P>
        <P><strong>3. Turn it on</strong></P>
        <P>
          Open{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/settings/revenue">
            Settings → Revenue
          </a>
          . Mark your events as <strong>Paid</strong> or <strong>Failed</strong>, check the currency and amount property, switch
          revenue on and save. The page lists your recent events, pre-selects ones that look like payments, and shows the last 30
          days with your settings so you can compare them with your provider&rsquo;s dashboard.
        </P>
        <Bullets
          items={[
            ['Overview', 'A Revenue card with the total, successful and failed payments, and the change from the previous period.'],
            ['Weekly digest', 'Revenue for the week, for projects that turned it on.'],
            ['Funnels', 'Add payment_succeeded as the last step of your checkout funnel to see who actually paid.'],
            ['Alerts', 'Alert on a spike in payment_failed.']
          ]}
        />
        <P><strong>Set it up with AI</strong></P>
        <P>
          Paste this prompt into Claude Code, Cursor or another coding assistant inside your app&rsquo;s repository. It finds
          your payment provider, adds both events in the webhook handler, and tells you the event names to select. This one
          is for a Node.js backend. Settings → Revenue has the same prompt for Python (Django, Flask, FastAPI), PHP, Rust
          or any other language over the HTTP API, filled in with your settings.
        </P>
        <Code lang="text">{buildRevenueSetupPrompt({ projectId })}</Code>
      </Section>
    );
  }

  if (id === 'links') {
    return (
      <Section id="links" title="Short links">
        <P>
          Short links redirect from <Mono>/l/&lt;slug&gt;</Mono> to any URL and record each click as a{' '}
          <Mono>$link_click</Mono> event in your project. Create them on the{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/links">
            Short links
          </a>{' '}
          page, or from an MCP client with <Mono>create_link</Mono>.
        </P>
        <P><strong>What a click records</strong></P>
        <Bullets
          items={[
            ['Properties', 'linkId, slug, title, destination, referrerHost, and any utm_* tags set on the link.'],
            ['Device', 'browser, os and deviceType, read from the user agent.'],
            ['Location', 'country, region and city. The IP address itself is not stored for link clicks.'],
            ['Identity', 'An anonymous id that is stable for one visitor and one day, so you can count unique clickers without cookies.']
          ]}
        />
        <P>
          Clicks count toward your monthly event quota. Link-preview bots (Slack, X, Facebook and similar) and repeat clicks from the same
          visitor within 10 seconds are redirected but not recorded. If your quota is used up, links keep redirecting; only the
          tracking stops.
        </P>
        <P><strong>UTM tags</strong></P>
        <P>
          UTM tags set on a link are added to the destination when someone clicks, unless the destination URL already sets that tag.
        </P>
        <P><strong>Follow a click to a conversion</strong></P>
        <P>
          A click is recorded before the visitor reaches your site, so it isn&rsquo;t yet joined to that person&rsquo;s later events.
          To see which link drove signups, set UTM tags on the link and break your signup or purchase event down by{' '}
          <Mono>utm_campaign</Mono> or <Mono>utm_source</Mono>.
        </P>
        <P><strong>Archive, expire and delete</strong></P>
        <Bullets
          items={[
            ['Archive', 'The link stops redirecting and shows a not-found page. Restore it any time.'],
            ['Expiry', 'After the date you set, the link shows an expired page.'],
            ['Delete', 'Removes the link and frees the slug. Past $link_click events stay in your project.']
          ]}
        />
        <P><strong>REST API</strong></P>
        <P>
          Manage links with a personal access token that has <Mono>links:read</Mono> or <Mono>links:write</Mono>. Endpoints act on
          your active project.
        </P>
        <Bullets
          items={[
            ['GET /v1/dashboard/links', 'List links with click counts and 7-day totals.'],
            ['GET /v1/dashboard/links/:id?days=30', 'One link with daily clicks, top referrers, countries and devices.'],
            ['POST /v1/dashboard/links', 'Create a link: destinationUrl, plus optional slug, title, utmSource … utmContent and expiresAt.'],
            ['PATCH /v1/dashboard/links/:id', 'Change the destination, title, UTM tags or expiry.'],
            ['POST /v1/dashboard/links/:id/archive · /restore', 'Stop or resume redirecting.'],
            ['DELETE /v1/dashboard/links/:id', 'Delete the link and free its slug.']
          ]}
        />
        <Code lang="bash">{`curl -X POST ${apiBaseUrl}/v1/dashboard/links \\
  -H "Authorization: Bearer tiq_pat_..." \\
  -H "Content-Type: application/json" \\
  -d '{"destinationUrl":"https://example.com/pricing","slug":"launch","utmSource":"twitter","utmCampaign":"launch"}'`}</Code>
        <P><strong>Self-hosting</strong></P>
        <P>
          Links are served by the dashboard at <Mono>/l/&lt;slug&gt;</Mono>. Short URLs shown in the dashboard use{' '}
          <Mono>SHORT_LINK_BASE_URL</Mono>, falling back to <Mono>DASHBOARD_URL</Mono>, on the API.
        </P>
      </Section>
    );
  }

  if (id === 'webhooks') {
    return (
      <Section id="webhooks" title="Webhooks">
        <P>
          TraceIQ Webhooks forward events in real time to external HTTP endpoints as JSON payloads.
          Manage endpoints, monitor deliveries, inspect failure logs, and test endpoints from the{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/webhooks">
            Webhooks
          </a>{' '}
          page.
        </P>

        <P><strong>Request Headers</strong></P>
        <P>Every webhook POST request includes standard metadata headers and an HMAC-SHA256 signature:</P>
        <Bullets
          items={[
            ['X-TraceIQ-Event', 'The name of the event being delivered (e.g. order_completed, $identify).'],
            ['X-TraceIQ-Delivery-ID', 'Unique UUID for this specific delivery attempt.'],
            ['X-TraceIQ-Timestamp', 'Unix timestamp in seconds when the webhook was signed.'],
            ['X-TraceIQ-Signature', 'HMAC-SHA256 signature in format "sha256=<hex_digest>" computed over `${timestamp}.${rawBody}`.'],
            ['User-Agent', 'TraceIQ-Webhooks/2.0']
          ]}
        />

        <P><strong>Verifying Signatures</strong></P>
        <P>
          To prevent replay attacks and verify authenticity, always verify the signature against the raw request body and timestamp before processing.
        </P>

        <P><strong>Node.js (Express / Fastify):</strong></P>
        <Code lang="ts">{`import crypto from 'crypto';

export function verifyWebhook(rawBody: string, signatureHeader: string, timestampHeader: string, secret: string) {
  const [scheme, signature] = signatureHeader.split('=');
  if (scheme !== 'sha256' || !signature) return false;

  // Prevent replay attacks (tolerance: 5 minutes)
  const timestamp = parseInt(timestampHeader, 10);
  if (isNaN(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 300) {
    return false;
  }

  const payloadToSign = \`\${timestampHeader}.\${rawBody}\`;
  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(payloadToSign)
    .digest('hex');

  return crypto.timingSafeEqual(
    Buffer.from(signature, 'hex'),
    Buffer.from(expectedSignature, 'hex')
  );
}`}</Code>

        <P><strong>Python (FastAPI / Flask):</strong></P>
        <Code lang="python">{`import hmac
import hashlib
import time

def verify_webhook(raw_body: bytes, signature_header: str, timestamp_header: str, secret: str) -> bool:
    try:
        scheme, signature = signature_header.split('=', 1)
        if scheme != 'sha256':
            return False
        
        # Check timestamp freshness (5 minutes tolerance)
        ts = int(timestamp_header)
        if abs(time.time() - ts) > 300:
            return False
            
        payload = f"{timestamp_header}.".encode('utf-8') + raw_body
        expected = hmac.new(secret.encode('utf-8'), payload, hashlib.sha256).hexdigest()
        return hmac.compare_digest(signature, expected)
    except Exception:
        return False`}</Code>

        <P><strong>Retry Policy</strong></P>
        <P>
          Deliveries timeout after 10 seconds. On transient failures (HTTP 408, 425, 429, 500, 502, 503, 504, or connection timeouts), TraceIQ automatically retries up to 5 times with exponential backoff:
        </P>
        <Bullets
          items={[
            ['Attempt 1 → 2', '~60 seconds'],
            ['Attempt 2 → 3', '~5 minutes'],
            ['Attempt 3 → 4', '~30 minutes'],
            ['Attempt 4 → 5', '~2 hours']
          ]}
        />
        <P>
          Client errors (400, 401, 403, 404, 422) are treated as permanent failures and will not be retried automatically. You can always manually retry any delivery from the webhook detail drawer.
        </P>
      </Section>
    );
  }

  if (id === 'export') {
    return (
      <Section id="export" title="Data export">
        <P>
          Pull raw events out as CSV or JSON — for a spreadsheet, a notebook, or loading into your own warehouse.
          The{' '}
          <a className="font-semibold text-neutral-900 underline-offset-4 hover:underline dark:text-white" href="/dashboard/export">
            Export
          </a>{' '}
          page downloads a date range (optionally one event) with a row cap; CSV flattens the top-level fields and
          includes the full <Mono>properties</Mono> object as a JSON column.
        </P>
        <P>Or call the API directly with your dashboard token:</P>
        <Code lang="bash">{`curl '${apiBaseUrl}/v1/dashboard/export/events?from=2026-07-01&to=2026-07-18&event=purchase&limit=10000' \\
  -H 'Authorization: Bearer YOUR_DASHBOARD_TOKEN'`}</Code>
        <P>
          Returns <Mono>{'{ count, truncated, events: [...] }'}</Mono>. Up to 50,000 rows per request — if{' '}
          <Mono>truncated</Mono> is true, narrow the date range to fetch the rest.
        </P>
      </Section>
    );
  }

  if (id === 'events') {
    return (
      <Section id="events" title="Reserved events">
        <P>
          Event names prefixed with <Mono>$</Mono> are emitted by the SDK — avoid reusing them for custom events.
        </P>
        <Bullets
          items={[
            ['$page', 'A page view.'],
            ['$identify', 'Emitted by identify().'],
            ['$alias', 'Emitted by alias(); properties.previousId is the other ID for the same person.'],
            ['$group', 'Emitted by group().'],
            ['$exception', 'An error occurrence (powers Error tracking).'],
            ['$rageclick', 'A rage click (powers Frustrating pages).'],
            ['$api_request', 'An API request — method, path, status, durationMs (powers API performance).'],
            ['$link_click', 'A short-link click — linkId, slug, referrerHost and the link’s utm_* tags (powers Short links).']
          ]}
        />
      </Section>
    );
  }

  if (id === 'features') {
    return (
      <Section id="features" title="Feature guide">
        <Bullets
          items={[
            ['Insights', 'Saved charts of event counts, unique users, or sums and averages of a property, with breakdowns, period comparison and nine insight types.'],
            ['Funnels', 'Ordered-event conversion with per-step drop-off; click a step to see who reached it or dropped off.'],
            ['Retention', 'Weekly cohort × week-offset grid — of the people who first showed up in a week, how many came back in later weeks. The core "is it sticky?" view.'],
            ['Cohorts', 'Saved, named sets of filters (country, device, plan or any event property) you can apply to Retention in one click.'],
            ['Users', 'Identified people and their chronological timelines, device, and location.'],
            ['Web analytics', 'Visitors, sessions, bounce rate, top paths, sources, devices, geography, active hours, and frustrating pages.'],
            ['Session Replay', 'Consent-aware, sanitized rrweb session reconstruction with project sampling, separate retention, and isolated playback.'],
            ['Errors', 'Grouped exceptions with occurrences, affected users, stack traces, and browser/OS breakdown.'],
            ['API performance', 'Per-endpoint latency (p95), error rate, and traffic from $api_request events: the slowest and most error-prone routes.'],
            ['Alerts', 'Watch a metric on a rolling window and fire when it crosses a threshold or drops/spikes vs. the previous period; firings can POST to a webhook and/or email recipients or notification groups, with per-recipient delivery status.'],
            ['Feature flags', 'Deterministic percentage rollouts, per-user overrides, property-targeting segments, and JSON payloads (remote config) evaluated by the SDK.'],
            ['Experiments', 'A/B and multivariate tests: weighted, sticky variant assignment from the SDK, exposure tracking, and per-variant conversion, uplift and significance against a goal event.'],
            ['Surveys', 'In-app NPS, rating, choice and text questions, targeted to everyone, a user property or an event, with per-question results.'],
            ['Synthetic monitors', 'Scheduled Playwright journeys that report which step failed, with console logs, network failures and a screenshot; can also run on pull-request previews.'],
            ['MCP server', 'Connect Claude, ChatGPT, Cursor or any MCP client with one URL and a sign-in, or run it locally from npm. Investigate incidents, read funnels, experiments, retention, errors and users, and make changes when you allow it.'],
            ['Revenue', 'Opt-in revenue from the payment events you choose: total, successful and failed payments, and success rate.'],
            ['Short links', 'Branded /l/<slug> redirects that record each click with referrer, country and device, plus UTM tagging.'],
            ['Webhooks', 'Forward matching events to an external URL in real time, optionally HMAC-signed.'],
            ['Achievements', 'Milestones that unlock automatically as your workspace grows, with progress and downloadable share cards.'],
            ['Export', 'Download raw events as CSV or JSON for a date range, or via the export API.'],
            ['Identity stitching', 'When an anonymous visitor later identifies, their earlier anonymous events are merged onto the user automatically — one person everywhere.'],
            ['Segmentation', 'Most views accept filters (os, device, country, region, city, and event properties) so you can slice any metric to a segment.']
          ]}
        />
      </Section>
    );
  }

  return null;
}

export function PathCardsGrid({ basePath }: { basePath: string }) {
  const paths = [
    {
      title: 'Self-host TraceIQ',
      desc: 'One-command private setup plus production VPS, authentication, backup, and upgrade guidance.',
      href: `${basePath}?page=self-hosting`
    },
    {
      title: 'Install TraceIQ JS',
      desc: 'npm install traceiq-sdk-js and start capturing events in minutes.',
      href: `${basePath}?page=javascript`
    },
    {
      title: 'Browser Autocapture',
      desc: 'Automatic click tracking, rage clicks, and page view sessions.',
      href: `${basePath}?page=autocapture`
    },
    {
      title: 'Session Replay',
      desc: 'Consent-aware rrweb capture, privacy controls, retention, and playback.',
      href: `${basePath}?page=session-replay`
    },
    {
      title: 'All SDK Guides',
      desc: 'Flutter, React Native, Node.js, Python, Swift, Kotlin, Rust, and PHP integrations.',
      href: `${basePath}?page=flutter`
    },
    {
      title: 'Feature Flags',
      desc: 'Percentage rollouts, per-user overrides, and JSON remote config.',
      href: `${basePath}?page=flags`
    },
    {
      title: 'Alerts & Webhooks',
      desc: 'Set rolling metric threshold alerts and dispatch real-time webhooks.',
      href: `${basePath}?page=alerts`
    },
    {
      title: 'MCP Copilot Server',
      desc: 'Connect Claude, ChatGPT or Cursor to TraceIQ with one URL.',
      href: `${basePath}?page=mcp`
    }
  ];

  return (
    <div className="mt-8 space-y-4">
      <h3 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-white">Choose Your Path</h3>
      <div className="grid gap-3.5 sm:grid-cols-2">
        {paths.map((p) => (
          <Link
            key={p.title}
            href={p.href}
            className="group flex flex-col justify-between rounded-xl border border-neutral-200 bg-white p-4 shadow-sm transition-all hover:border-neutral-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-700 dark:hover:bg-slate-900"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-neutral-900 transition group-hover:text-blue-600 dark:text-white dark:group-hover:text-cyan-400">
                  {p.title}
                </span>
                <span className="text-neutral-400 transition-transform group-hover:translate-x-1 group-hover:text-blue-600 dark:text-slate-500 dark:group-hover:text-cyan-400">
                  →
                </span>
              </div>
              <p className="mt-1.5 text-xs text-neutral-500 dark:text-slate-400">{p.desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

interface DocsExplorerProps {
  activeId: string;
  basePath: string;
  projectId: string;
  apiBaseUrl: string;
  snippet: string;
  onOpenSearch?: () => void;
}

export function DocsExplorer({ activeId, basePath, projectId, apiBaseUrl, snippet, onOpenSearch }: DocsExplorerProps) {
  const activeSectionIndex = docsSections.findIndex((s) => s.id === activeId);
  const currentSection = activeSectionIndex !== -1 ? docsSections[activeSectionIndex] : docsSections[0];
  const currentId = currentSection.id;

  return (
    <DocsLayout sections={docsSections} currentId={currentId} basePath={basePath} onOpenSearch={onOpenSearch}>
      <div className="min-w-0 flex-1">
        <DocsSectionBody id={currentId} projectId={projectId} apiBaseUrl={apiBaseUrl} snippet={snippet} />

        {/* Pagination Controls */}
        <div className="mt-12 flex items-center justify-between border-t border-neutral-200 pt-6 dark:border-slate-800">
          {activeSectionIndex > 0 ? (
            <Link
              href={`${basePath}?page=${docsSections[activeSectionIndex - 1].id}`}
              className="group flex flex-col items-start gap-1 rounded-lg border border-neutral-200 px-4 py-3 transition hover:bg-neutral-50 dark:border-slate-800 dark:hover:bg-slate-900/40"
            >
              <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-neutral-400 dark:text-slate-500">
                Previous
              </span>
              <span className="text-sm font-semibold text-neutral-900 transition group-hover:text-neutral-700 dark:text-white dark:group-hover:text-slate-200">
                ← {docsSections[activeSectionIndex - 1].label}
              </span>
            </Link>
          ) : (
            <div />
          )}

          {activeSectionIndex < docsSections.length - 1 ? (
            <Link
              href={`${basePath}?page=${docsSections[activeSectionIndex + 1].id}`}
              className="group flex flex-col items-end gap-1 rounded-lg border border-neutral-200 px-4 py-3 transition hover:bg-neutral-50 dark:border-slate-800 dark:hover:bg-slate-900/40"
            >
              <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-neutral-400 dark:text-slate-500">
                Next
              </span>
              <span className="text-sm font-semibold text-neutral-900 transition group-hover:text-neutral-700 dark:text-white dark:group-hover:text-slate-200">
                {docsSections[activeSectionIndex + 1].label} →
              </span>
            </Link>
          ) : (
            <div />
          )}
        </div>
      </div>
    </DocsLayout>
  );
}
