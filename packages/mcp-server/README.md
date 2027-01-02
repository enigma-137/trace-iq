# TraceIQ MCP Server

The official Model Context Protocol (MCP) server for TraceIQ.

Connect AI assistants like Claude Desktop, Cursor, VS Code, and other MCP-compatible clients directly to your TraceIQ workspace. Ask questions about product usage, funnels, retention, errors, feature flags, and user behavior in natural language.

The server provides secure, scope-based access to your analytics and includes intelligent tools that summarize and explain your data instead of simply exposing raw API responses.

---

## Features

- 📊 Analytics overview and web traffic insights
- 📈 Event trends and retention analysis
- 🎯 Funnel exploration and AI-powered drop-off summaries
- 👤 User timelines and behavior inspection
- 🐞 Error monitoring and issue investigation
- 🚩 Feature flag management
- 🚨 Alert management
- 🧠 High-level analytics tools that explain changes in plain English
- 🔒 Personal Access Token (PAT) scope enforcement
- ⚡ Automatic retries, request timeouts, and LLM-friendly response shaping

---

## Remote server (no install)

TraceIQ hosts the server at:

```
https://api.traceiq.run/mcp
```

Add it as a custom connector (Claude: Settings → Connectors → Add custom connector; ChatGPT,
Cursor and VS Code have the same option). The app opens TraceIQ, you sign in and choose whether it
may only read or also make changes, and you're connected. No token to copy.

Codex (desktop app, CLI and IDE extension share one config):

```bash
codex mcp add traceiq --url https://api.traceiq.run/mcp
```

Approve the sign-in link Codex shows (run `codex mcp login traceiq` if it doesn't), then start a new
Codex chat; chats that were already open don't load the new tools.

The connection is a personal access token named after the app (for example "Claude (connected
app)"). It lasts 90 days and you can revoke it any time under Settings → Personal access tokens.

Clients that only take a URL plus a header can also send an existing token:
`Authorization: Bearer tiq_pat_...`.

### Self-hosting the remote server

`traceiq-mcp-http` (or `node dist/http.js`) serves Streamable HTTP. Put it behind your proxy at
`/mcp` and `/.well-known/oauth-protected-resource*` on the API's host; the TraceIQ API is the OAuth
authorization server.

| Variable | Description |
|----------|-------------|
| `PORT` | Port to listen on (default `8787`) |
| `TRACEIQ_API_URL` | The API, as the MCP server reaches it (e.g. `http://api:4000`) |
| `TRACEIQ_MCP_PUBLIC_URL` | Public URL of the endpoint (e.g. `https://api.traceiq.run/mcp`) |
| `TRACEIQ_OAUTH_ISSUER` | Public URL of the API (defaults to the endpoint's origin) |
| `TRACEIQ_DASHBOARD_URL` | Dashboard for "Open in TraceIQ" links |

The API needs `TRACEIQ_PUBLIC_API_URL` (its public URL, the OAuth issuer) and `DASHBOARD_URL`
(where the consent page lives).

---

## Installation (local, stdio)

```bash
npm install -g traceiq-mcp-server
```

Or run directly with:

```bash
npx traceiq-mcp-server
```

### No token to copy if you use the TraceIQ CLI

If you've run the setup wizard (`npx traceiq-cli`) or `npx traceiq-cli login` on this machine, the
server uses that login. It's saved in `~/.traceiq/config.json` (or `TRACEIQ_CONFIG_DIR`), so you can
leave `TRACEIQ_API_KEY` out:

```json
{ "mcpServers": { "traceiq": { "command": "npx", "args": ["-y", "traceiq-mcp-server"] } } }
```

The API URL and default project come from that login too; environment variables still override them.
The setup wizard's login can only read data. For tools that make changes (flags, alerts, funnels, …),
set `TRACEIQ_API_KEY` to a personal access token with the write scopes, or use the remote server.

---

## Configuration

Set the following environment variables:

```bash
TRACEIQ_API_KEY=tiq_pat_your_token_here
TRACEIQ_API_URL=http://localhost:4000
TRACEIQ_MCP_TIMEOUT_MS=30000
TRACEIQ_MCP_RETRIES=2
TRACEIQ_PROJECT_ID=
TRACEIQ_DASHBOARD_URL=
```

| Variable | Required | Description |
|----------|----------|-------------|
| `TRACEIQ_API_KEY` | ✅ unless you're signed in with the TraceIQ CLI | Personal Access Token used to authenticate requests |
| `TRACEIQ_API_URL` | No | TraceIQ API URL (defaults to the CLI login's API, else `http://localhost:4000`) |
| `TRACEIQ_MCP_TIMEOUT_MS` | No | Request timeout in milliseconds |
| `TRACEIQ_MCP_RETRIES` | No | Number of retries for transient failures |
| `TRACEIQ_PROJECT_ID` | No | Project used when a tool call names none (otherwise the token's first project) |
| `TRACEIQ_DASHBOARD_URL` | No | Where "Open in TraceIQ" links point (defaults to the API URL without `api.`) |

---

## Authorization

Every MCP tool requires one or more Personal Access Token scopes.

Create tokens with only the permissions your AI client actually needs.

Examples:

| Scope | Allows |
|-------|--------|
| `projects:read` | View projects |
| `analytics:read` | Analytics dashboards |
| `insights:read` | Events, trends, retention |
| `funnels:read` | Inspect funnels |
| `funnels:write` | Create, update, and delete funnels |
| `users:read` | User profiles and timelines |
| `errors:read` | Error monitoring |
| `alerts:read` | View alerts |
| `alerts:write` | Manage alerts |
| `analytics:write` | Connect, pause and reschedule chat channels, and send briefs |
| `flags:read` | View feature flags |
| `flags:write` | Toggle feature flags |
| `errors:write` | Resolve, ignore or reopen error issues |
| `security:read` / `security:write` | API security findings / resolve, ignore or reopen them |
| `replays:read` | List session replays |
| `dashboards:read` / `dashboards:write` | View dashboards / create dashboards and widgets |
| `experiments:read` / `experiments:write` | Experiment results / create, start, pause or finish experiments |
| `surveys:read` / `surveys:write` | Survey results / publish, pause or close surveys |
| `cohorts:read` / `cohorts:write` | View / create and delete cohorts |
| `synthetic_monitors:read` / `synthetic_monitors:write` | Monitor runs / run, pause and resume monitors |
| `webhooks:read` / `webhooks:write` | Webhook deliveries / retry deliveries and send test events |

Read-only tokens cannot perform mutations.

---

# Available Tools

## Projects and account

- `list_projects`
- `whoami`: who the token belongs to, its scopes, its projects, and the tools it cannot use
- `setup_project`: everything a coding assistant needs to install TraceIQ in the repo it has open (see below)

### Set up TraceIQ in a repo

Connected to Claude Code, Cursor or another coding assistant, you can say *"set up TraceIQ for this project"*.
The server cannot touch your files (the hosted one runs on our servers), so `setup_project` does not install
anything. It:

1. Picks the project: the `projectId` you pass, or your only project. With several it returns the list so the
   assistant asks you; with none it returns a dashboard link to create one.
2. Adds a write key to that project, named "MCP setup". Existing keys keep working. Only owners and admins can,
   and in clients that support it the server asks you to confirm first.
3. Returns the command for the assistant to run in your repo, where you see and approve it:

   ```bash
   npx -y traceiq-cli@latest setup --yes --skip-verify --project-id <id> --write-key <key>
   ```

   The CLI detects Next.js, Vite + React or Node, installs `traceiq-sdk-js`, adds the provider or init code and
   writes the env vars: `NEXT_PUBLIC_TRACEIQ_*`, `VITE_TRACEIQ_*` or `TRACEIQ_*` (`PROJECT_ID`, `WRITE_KEY`,
   `API_URL`). `--yes` means it never prompts, even in a terminal.
4. Returns `npx -y traceiq-cli@latest verify --probe --timeout 60`, which sends a test event with the new keys
   and exits 0 once TraceIQ receives it.

It needs only `projects:read`: write keys are publishable (they ship in client bundles and can only send data
in), as with the CLI's browser sign-in. The `setup-traceiq` prompt runs the whole flow.

---

## Analytics

- `get_analytics_overview` (optional `range`: `24h`, `7d` or `30d`; default `7d`)
- `get_web_analytics`
- `get_api_performance`

---

## Insights

- `list_event_names`
- `get_trends`
- `get_retention`

---

## Funnels

- `list_funnels`
- `get_funnel`
- `get_funnel_results`
- `get_funnel_step_users`
- `summarize_funnel_dropoff`
- `create_funnel`: 2 to 12 steps, each an event name or `{ eventName, label }`
- `update_funnel`: rename, replace steps, or both; anything left out is kept
- `delete_funnel`

---

## Users

- `list_users`
- `get_user`
- `get_user_timeline`

---

## Errors

- `list_error_issues`
- `get_error_issue`
- `update_error_issue` (resolve, ignore or reopen; needs `errors:write`)

---

## API security

- `list_security_findings`: possible problems seen in recorded requests, how to fix them, and which checks are running (needs `security:read`)
- `update_security_finding` (resolve, ignore or reopen; needs `security:write`)

---

## Incidents and debugging

- `get_today_story`: the plain-English story of the last 24 hours, including whether the backend recovered
- `get_project_health`: operational, degraded, outage or idle, from recent data
- `investigate_incident`: health, failing endpoints, error logs, top issues and replays for one window, with next steps
- `search_logs` / `get_log`: search log lines and follow a trace
- `search_requests` / `get_request`: captured API requests, with timeline and related requests
- `list_replays`: session replays for a user, visitor or session (needs `replays:read`)

---

## Feature Flags

- `list_feature_flags`
- `create_feature_flag`: key, rollout percentage, environment and targeting; starts off unless `enabled` is true
- `update_feature_flag`: change rollout, targeting, on/off, name or description
- `toggle_feature_flag`

---

## Alerts

- `list_alerts`
- `create_alert`: watch an event and notify at least one destination: `emailRecipients`, `webhookUrl`,
  `notificationGroupIds` or `chatChannelIds` (`list_alerts` returns the ids for the last two). Asks you to confirm
  the destination. With `kind: "security"` it reports new API security findings at `minSeverity` or higher
  (default high) instead of watching an event; the token also needs `security:read`.
- `set_alert_enabled`
- `delete_alert`

---

## Chat channels

The Telegram and WhatsApp chats, and Slack and Discord channels, that alerts and the daily brief go to.

- `list_chat_channels`: what is connected, whether it is on, and when its brief is sent
- `connect_chat_channel`: a one-time link for you to open and approve; it expires in 15 minutes
- `update_chat_channel`: pause, resume or reschedule a channel. A paused channel gets no brief and no alerts
- `send_brief_now`

To disconnect a channel, use Alerts → Daily brief in the dashboard.

---

## Short Links

- `list_links`
- `get_link_stats`
- `create_link`

---

## AI Intelligence Tools

These tools combine multiple TraceIQ endpoints to answer higher-level product questions.

- `explain_conversion_drop`
- `summarize_api_health`
- `show_retention_changes`
- `find_users_who_failed_checkout`

Rather than returning raw API payloads, these tools generate concise, structured summaries designed for AI assistants.

---

## Ad-hoc queries

- `run_insight_query`: any trend (count, unique, sum or average of an event, broken down by a property), top events, retention, funnel, web, API or error report, with filters and a custom window

---

## Dashboards

- `list_dashboards`, `get_dashboard`
- `create_dashboard`, `add_dashboard_widget` (from a saved insight or a new one)

---

## Experiments and surveys

- `list_experiments`, `get_experiment_results`, `create_experiment`, `set_experiment_status`
- `list_surveys`, `get_survey_results`, `set_survey_status`

---

## Cohorts

- `list_cohorts`, `create_cohort`, `delete_cohort`

---

## Synthetic monitors

- `list_synthetic_monitors`, `get_synthetic_monitor_runs`
- `run_synthetic_monitor`, `set_synthetic_monitor_paused`

---

## Webhooks

- `list_webhooks`, `list_webhook_deliveries`
- `retry_webhook_delivery`, `test_webhook`

---

## Export and import

- `export_events`: raw events for a date range (and optionally one event), up to 1,000 rows (`exports:read`)
- `email_export`: the full export, up to 50,000 rows, as a CSV or JSON email attachment (`exports:read`).
  Sending it to an address other than your own asks you to confirm.
- `import_events`: import up to 500 events per call, in TraceIQ or PostHog format (`imports:write`). Asks you to confirm.
- `list_import_jobs`, `cancel_import_job`: follow or stop imports started from the dashboard or CLI (`imports:write`)

File uploads and PostHog imports stay in the dashboard and the CLI: a file can't be sent as tool arguments, and a
PostHog import would pass your PostHog API key through the assistant.

---

## Prompts

The server also ships prompts, which clients such as Claude show as slash commands:

| Prompt | What it does |
|--------|--------------|
| `incident-review` | Finds what is broken (or was), who it hit, the likely cause and next actions |
| `daily-standup` | A short summary of the last 24 hours for the team standup |
| `weekly-report` | Usage, conversion, retention, reliability and errors for the week |
| `experiment-readout` | Which variant is winning, by how much, and whether to ship it |
| `funnel-audit` | Where users drop out of a funnel, who they are, and what to fix |
| `setup-traceiq` | Installs TraceIQ in the repo you have open with `setup_project` and the CLI, then verifies events arrive |

---

## Resources

Clients that support MCP resources can attach these as context without a tool call:

| Resource | Contents |
|----------|----------|
| `traceiq://projects` | Projects the token can see |
| `traceiq://me` | The same account summary as `whoami` |
| `traceiq://tools` | Every tool and the scopes it needs |
| `traceiq://projects/{projectId}/event-names` | Event names tracked in a project |
| `traceiq://projects/{projectId}/funnels` | Saved funnels |
| `traceiq://projects/{projectId}/dashboards` | Custom dashboards |

---

## Results and links

Tool results come back as JSON text and as `structuredContent`. When there is a matching page in the
TraceIQ dashboard, the result also carries an **Open in TraceIQ** `resource_link` (and
`_links.dashboard` in the structured content), with the project kept selected.

---

## Inline charts (MCP Apps)

In hosts that support [MCP Apps](https://github.com/modelcontextprotocol/ext-apps), these tools show an
interactive view under the answer instead of only text:

| Tool | View |
|------|------|
| `get_project_health` | Status (operational, degraded, outage), requests, failures, top error and failing request |
| `get_trends` | Line chart with hover values, or totals per value when broken down |
| `get_funnel_results` | Users per step, with the biggest drop highlighted |
| `get_experiment_results` | Conversion rate per variant, lift, confidence and the winner |

Each view has an **Open in TraceIQ** button and follows the host's light or dark theme. The view is the
`ui://traceiq/view.html` resource (`text/html;profile=mcp-app`). It makes no network requests and draws
only `structuredContent._view` from the tool result. Hosts without MCP Apps show the usual text.

---

## Safety

Mutating tools require explicit write scopes.

Destructive operations are annotated so MCP clients can distinguish them from read-only tools.

In clients that support elicitation, the server also asks you to confirm before it deletes a funnel,
alert or cohort, creates an alert that sends data to the destination you gave, connects, pauses or resumes a chat channel, sends a brief, toggles a feature flag, or
changes an experiment's or survey's status. If you decline,
nothing is changed.

When a call fails for lack of a scope, the error names the scopes the tool needs and where to create a
token that has them (Settings → Personal access tokens).

Administrative operations such as:

- Organization management
- Write key regeneration
- Personal Access Token management

are intentionally **not exposed** through the MCP server.

---

# Claude Desktop

```json
{
  "mcpServers": {
    "traceiq": {
      "command": "npx",
      "args": ["-y", "traceiq-mcp-server"],
      "env": {
        "TRACEIQ_API_KEY": "tiq_pat_your_token_here",
        "TRACEIQ_API_URL": "https://api.traceiq.run"
      }
    }
  }
}
```

---

## Example Questions

Once connected, you can ask:

- "Why did conversions drop yesterday?"
- "Show me the users who abandoned checkout."
- "Which API endpoints have the highest latency?"
- "Summarize our retention over the past eight weeks."
- "What are the top events this month?"
- "Are any feature flags currently enabled?"
- "Explain this funnel's biggest drop-off."

The MCP server combines TraceIQ's analytics with AI reasoning to provide concise, actionable answers instead of raw dashboard data.

# TraceIQ MCP Server

![npm](https://img.shields.io/npm/v/traceiq-mcp-server)
![npm downloads](https://img.shields.io/npm/dm/traceiq-mcp-server)
![License](https://img.shields.io/npm/l/traceiq-mcp-server)
![Node](https://img.shields.io/node/v/traceiq-mcp-server)