# Deployment and self-hosting

This guide documents the repository's current, verified deployment shape. It deliberately keeps production database and cache ports private.

## Supported topology

```text
Dashboard host (Vercel or Node.js)
              |
              v
API domain -> host Caddy -> 127.0.0.1:4000
                              |
                         Docker Compose
                         |- NestJS API
                         |- PostgreSQL 18
                         `- Redis 7
```

PostgreSQL uses the PostgreSQL 18 volume layout at `/var/lib/postgresql`. Authentication can use private single-user local mode or Supabase Auth.

## One-command private installation

For a private instance on your own machine:

```bash
docker compose -f compose.local.yml up -d --build
```

Open `http://localhost:3000`. This stack runs migrations automatically and binds the dashboard and API to loopback. It uses `AUTH_MODE=local`, project ID `proj_local`, and development write key `trq_local_development_only`.

Do not expose this configuration through a public proxy. Use Supabase mode for shared or public installations.

## Environment

Copy `.env.example` to `.env` and replace every placeholder needed by your installation. Never commit `.env`.

TraceIQ defaults to unrestricted self-hosted mode. Keep this setting for every
Community deployment, including shared installations using Supabase Auth:

```dotenv
TRACEIQ_DEPLOYMENT_MODE=self_hosted
```

`cloud` is reserved for the TraceIQ-managed service. It enables commercial
plan enforcement and requires complete Bachs billing configuration. Community
installations do not need Bachs credentials and do not call Bachs.

### Secret encryption key

`TRACEIQ_SECRET_ENCRYPTION_KEY` encrypts synthetic monitor secrets and integration
tokens. It is required in production: Compose and the API both refuse to start without
it. For a new installation, generate one and keep a copy somewhere safe:

```bash
openssl rand -hex 32
```

Earlier versions started without it and used the first of these that was set:
`TRACEIQ_WRITE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or a default published in this
repository. If your installation ran that way, a new key cannot read the existing
values. After setting it, save each synthetic monitor secret again and reconnect Linear.
If the published default was in use, also replace those credentials where they were
issued. The check only looks at whether a private key is set, not whether it matches
the stored data, so do this in the same maintenance window.

The private installation above (`compose.local.yml`) uses a public development value,
which is accepted only with `AUTH_MODE=local`.

### Session Replay storage

Choose replay object storage independently from the deployment mode:

```dotenv
# Self-hosted and local development
REPLAY_STORAGE_DRIVER=filesystem
TRACEIQ_REPLAY_STORAGE_DIR=/var/lib/traceiq/session-replays
```

The filesystem driver is the self-hosted/local default and does not require any
Supabase replay credential. Persist the directory and grant the API process
read/write access.

TraceIQ Cloud defaults to the Supabase driver. Configure it explicitly before
enabling replay for any project:

```dotenv
REPLAY_STORAGE_DRIVER=supabase
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-server-only-service-role-key
REPLAY_STORAGE_BUCKET=session-replays
```

Keep `SUPABASE_SERVICE_ROLE_KEY` on the API process only; never use a
`NEXT_PUBLIC_*` variable for it. The bucket must already exist and remain
private. Starting the API with replay disabled does not initialize this backend.
Missing values produce a configuration error when replay is enabled or an
enabled project first requests an upload grant.

Flow-targeted Replay requires additive migration
`0032_replay_funnel_targeting.sql` after the existing replay and billing
migrations. It adds project-confined funnel selection/match tables and does not
rewrite existing funnels, replay settings, or replay payloads. Review and apply
it through the normal migration process before deploying code that reads those
tables; no automatic production migration is performed by this change.

In TraceIQ Cloud, Session Replay and Alerts resolve automatically from the
organization plan: Pro has access, Free does not. Self-hosted mode bypasses
these commercial feature gates. Optional zero-valued `sessionReplay` or
`alerts` overrides remain emergency kill switches for Cloud Pro organizations;
positive overrides are not required to provision paid customers.

The API runs a bounded retention sweep every six hours. Self-hosted projects use
their configured `data_retention_days`; TraceIQ Cloud uses the organization's
plan entitlement. Set `RETENTION_SWEEP_INTERVAL_MS` to change the cadence. Event
deletion never reduces the immutable monthly usage counters used for Cloud plan
enforcement.

API security detection is off by default. Set `SECURITY_DETECTION_PROJECTS` to a
comma-separated list of project ids, or `all`, to have the API check recorded
requests every five minutes and store findings in `security_findings`. The first
run looks back 24 hours. Checks that read headers or bodies only work where the
project's payload capture is on. Requests from the browser SDK are checked only for
bursts of rejected requests and server errors, because it records no headers, URL
parameters or bodies; the other checks need a server SDK. Findings are available from
`GET /v1/dashboard/security/findings` (tokens need `security:read`), and an alert can report new
ones by email, chat or webhook.

In Cloud mode, active Bachs subscriptions are reconciled every six hours to
repair missed webhook deliveries. `BILLING_RECONCILIATION_INTERVAL_MS` changes
that cadence; webhook delivery remains the real-time path.

### Bachs sandbox E2E with a local dashboard

Keep the sandbox API and database isolated while exercising the real signed-in
dashboard flow. The public API is also used as a redirect relay because Bachs
does not accept `localhost` as a checkout success URL.

On the temporary API deployment, configure:

```dotenv
TRACEIQ_DEPLOYMENT_MODE=cloud
CORS_ORIGINS=https://traceiq.run,http://localhost:3000,http://127.0.0.1:3000
BILLING_DASHBOARD_RETURN_URL=http://localhost:3000
BILLING_PUBLIC_API_URL=https://billing-test.traceiq.run
```

Use only Bachs sandbox credentials and product IDs there. Configure the Bachs
webhook endpoint as
`https://billing-test.traceiq.run/v1/billing/webhooks/bachs` and subscribe to:

- `checkout.completed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`

`checkout.completed` carries the checkout metadata and safely binds the Bachs
customer/subscription to the TraceIQ organization. The subscription events then
keep its status current.

Point the local dashboard at the temporary API before starting Next.js:

```dotenv
NEXT_PUBLIC_API_URL=https://billing-test.traceiq.run
```

Automatic deploys migrate `traceiq_billing_test` along with production. To do it by
hand, run `docker compose run --rm --no-deps sandbox-migrate` on the VPS. Migration `0029_billing_subscription_period.sql`
must not be edited after application; `0030` is additive on top of it. Then sign in locally, complete Setup, and use
Settings -> Billing -> Upgrade monthly. The success relay returns to
`http://localhost:3000/billing/success`; that page polls briefly for the
authoritative webhook update before confirming that Pro is active. With
`BILLING_DASHBOARD_RETURN_URL=https://traceiq.run`, the same code returns to
`https://traceiq.run/billing/success` in production.

Required for the Compose API stack:

```dotenv
AUTH_MODE=supabase
POSTGRES_PASSWORD=generate-a-unique-password
VPS_DATABASE_URL=postgresql://traceiq:the-same-password@postgres:5432/traceiq
DATABASE_SSL=false
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
CORS_ORIGINS=https://analytics.example.com
DASHBOARD_URL=https://analytics.example.com
NEXT_PUBLIC_API_URL=https://api.example.com
```

With Supabase Auth in production, send its emails (sign-up confirmation, password reset, invites) through your own email provider: Supabase's built-in sender only allows a few emails an hour. See [Sending Supabase Auth emails through Resend](supabase-auth-email/README.md).

`VPS_DATABASE_URL` uses `postgres`, the Compose service hostname. Do not use `localhost` from inside the API container. Set `CENCORI_API_KEY`, `RESEND_API_KEY`, and `RESEND_FROM` only when those optional features are required.

The dashboard host needs:

```dotenv
NEXT_PUBLIC_AUTH_MODE=supabase
NEXT_PUBLIC_API_URL=https://api.example.com
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
NEXT_PUBLIC_WAITLIST_ONLY=false
```

Configure the production dashboard callback URL in Supabase Auth.

## First deployment

From the checked-out repository on the server:

```bash
docker compose up -d postgres redis
docker compose build api
docker compose run --rm api npm run migrate --workspace=@traceiq/api
docker compose up -d api
docker compose ps
curl http://127.0.0.1:4000/health
```

The API image uses Node.js 22 and installs with `--legacy-peer-deps` because the React Native workspace currently has an unrelated peer-dependency conflict.

## Reverse proxy and TLS

The production-tested approach installs Caddy on the VPS host instead of adding a second proxy container:

```caddy
api.example.com {
    reverse_proxy 127.0.0.1:4000
}
```

Point the API DNS record at the VPS, reload Caddy, and verify `https://api.example.com/health`. The Compose API port is bound to `127.0.0.1`; PostgreSQL and Redis do not publish ports to the host.

## Dashboard deployment

Deploy `apps/dashboard` as a Next.js application. The currently verified production arrangement uses Vercel, while local development uses `npm run dev --workspace=@traceiq/dashboard`.

Build it independently with:

```bash
npm ci --legacy-peer-deps
npm run build --workspace=@traceiq/dashboard
```

Set the dashboard environment values on the hosting platform and make sure `CORS_ORIGINS` on the API contains the dashboard origin.

## Safe upgrades

Back up PostgreSQL before migrations or major upgrades. A minimal logical backup is:

```bash
docker compose exec -T postgres pg_dump -U traceiq -d traceiq --no-owner --no-acl > traceiq-backup.sql
```

Store backups outside the Compose volume and test restoration periodically. Then update without tearing down data services:

```bash
git pull --ff-only
docker compose build api
docker compose run --rm api npm run migrate --workspace=@traceiq/api
docker compose up -d api
docker compose ps
curl http://127.0.0.1:4000/health
```

### Moving to the PostgreSQL 18 volume mount

Earlier versions of `docker-compose.yml` mounted `postgres_data` at `/var/lib/postgresql/data`. PostgreSQL 18 keeps its data in `/var/lib/postgresql/18/docker`, so the mount is now `/var/lib/postgresql`. The next `docker compose up` (or automatic deploy) recreates the `postgres` container once, which takes the database offline for a few seconds.

Before updating, check where your data is:

```bash
docker compose exec -T postgres psql -U traceiq -d traceiq -Atc "SHOW data_directory"
docker inspect "$(docker compose ps -q postgres)" --format '{{range .Mounts}}{{.Name}} -> {{.Destination}}{{println}}{{end}}'
```

It is safe to update when the first command prints `/var/lib/postgresql/18/docker` and the second lists your `..._postgres_data` volume at `/var/lib/postgresql`. In any other case stop: the data is somewhere the new mount does not look. If another volume is at `/var/lib/postgresql`, take the backup above, update, then restore the backup into the new empty database. If the data directory is from PostgreSQL 17 or older, the new container refuses to start and changes nothing; follow the PostgreSQL major upgrade steps first.

Take a backup either way. Afterwards, check that the data is there:

```bash
docker compose ps postgres
docker compose exec -T postgres psql -U traceiq -d traceiq -Atc "SELECT count(*) FROM projects"
```

To go back, restore the old line in `docker-compose.yml` and run `docker compose up -d postgres`. Compose carries the `/var/lib/postgresql` mount over from the container it replaces, so do not remove the container first.

### Automatic deploys

`.github/workflows/deploy.yml` deploys `main` to the VPS after CI passes, and can also be run from the Actions tab. It first builds the images in Actions and pushes them to GHCR tagged with the commit SHA: `trace-iq-api` (the API with Playwright Chromium, used by `api` and `sandbox-api`), `trace-iq-api-slim` (the same build without a browser, used by `migrate`) and `trace-iq-mcp`. Then, after the `production` environment approval, over SSH it checks that at least 10 GB of disk is free, backs up PostgreSQL to `/opt/traceiq-backups` (keeping the 14 most recent), fast-forwards `/opt/traceiq` to the commit CI tested, pulls the three images, applies migrations with the new `migrate` image, tags the images `current` and runs `docker compose up -d --no-build --remove-orphans`. The VPS never builds, so a deploy needs neither its CPU nor build-cache disk space. After the API is healthy it migrates the sandbox database (`sandbox-migrate`, only a warning if it fails) and removes TraceIQ images no container uses and any build cache. Migrations run before any container is replaced, so a failed one fails the job with its output in the log and leaves the previous version running. Migrations that had already been applied in that run stay applied, so each one must also work with the previous version of the code. The job then waits for `/health`.

Setup:

1. On the VPS, create a deploy key for the user that owns `/opt/traceiq`: `ssh-keygen -t ed25519 -f traceiq-deploy -N ""`, then append `traceiq-deploy.pub` to that user's `~/.ssh/authorized_keys`.
2. Run `ssh-keyscan -H <vps-host>` from a trusted machine.
3. In GitHub, add the repository secrets `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` (the private key) and `VPS_KNOWN_HOSTS` (the ssh-keyscan output), plus `VPS_PORT` if SSH is not on port 22.
4. Optionally add required reviewers to the `production` environment to approve each deploy.

Do not run `docker compose down -v`; the `-v` flag removes the PostgreSQL volume. The historical `migrate-to-vps.sh` script is a one-time Neon migration utility and must not be part of an ordinary deployment.

### Disk space

A full disk stops PostgreSQL and takes the API down with it. Two things keep it in check. Set both up once on the VPS, from `/opt/traceiq`.

Container logs: Docker does not limit them, so logrotate does. It runs daily and keeps three compressed copies of each log, without restarting any container:

```bash
sudo install -o root -g root -m 644 scripts/docker-logs.logrotate /etc/logrotate.d/docker-containers
sudo logrotate --debug /etc/logrotate.d/docker-containers
```

Old images and build cache: `scripts/vps-cleanup.sh` removes TraceIQ images no container uses and build cache, once they are over 7 days old. It leaves volumes, databases and backups alone (each deploy already trims backups to the 14 most recent). To run it every Sunday at 04:00, add this with `crontab -e` as the user that owns `/opt/traceiq`:

```cron
0 4 * * 0 /opt/traceiq/scripts/vps-cleanup.sh >> "$HOME/traceiq-cleanup.log" 2>&1
```

The log ends with a warning when the disk is still over 80% full. Nobody is notified of that, so also set a disk usage alert in your server monitoring.

## Local development

Follow the repository [local quickstart](../README.md#local-quickstart). It uses the same PostgreSQL 18, Redis 7, and API containers while the dashboard runs with the Next.js development server.

## Operational checklist

- Use unique, randomly generated database credentials.
- Keep `.env`, database dumps, access tokens, and event payloads out of Git.
- Expose only the TLS proxy publicly.
- Back up PostgreSQL before migrations and test restores.
- Rotate Supabase, email, AI, and project write keys when exposed.
- Monitor disk usage, API health, database capacity, and container restarts.
- Pin and review dependency and container-image updates.
