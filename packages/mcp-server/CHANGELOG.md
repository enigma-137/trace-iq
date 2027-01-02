# Changelog

## Unreleased

- `connect_chat_channel` can connect a WhatsApp chat (`service: "whatsapp"`) on servers that have WhatsApp set up.

## 0.14.0

- Chat channels from your assistant:
  - `connect_chat_channel` returns a one-time link to connect Telegram, Slack or Discord. You approve it in your
    browser; the assistant can't connect a channel by itself. Needs `analytics:write`.
  - `list_chat_channels` shows what is connected, whether it is on, and when its brief is sent. Needs `analytics:read`.
  - `update_chat_channel` pauses, resumes or reschedules a channel, and `send_brief_now` posts a brief right away.
    Both need `analytics:write`.
- Connecting a channel, turning one on or off, and sending a brief ask you to confirm in clients that support it.
- `create_alert` warns when a chosen channel is paused, because a paused channel gets no alerts.
- The hosted server can now be granted `analytics:write` (when you allow changes), which also covers goals and revenue
  settings in the API. Apps connected before this release need to reconnect to use the new tools that change things.

## 0.13.0

- `create_alert` can now say where the alert goes: `emailRecipients`, `webhookUrl`, `notificationGroupIds` and
  `chatChannelIds` (connected Telegram chats and Slack channels). TraceIQ requires at least one, and the tool had no
  way to give it, so every call failed. `list_alerts` returns the groups and channels with their ids.
- Alerts send data out of TraceIQ, so `create_alert` asks you to confirm the destination in clients that support it.
- `create_alert` also makes security alerts: `kind: "security"` with `minSeverity` (default high) reports new API
  security findings. A token also needs `security:read` for these.
- Creating an alert with an access token needs a TraceIQ API from this release or later; older ones refuse it.

## 0.12.0

- API security findings from your assistant:
  - `list_security_findings` returns possible problems seen in recorded requests, most severe first, with the
    endpoint, how to fix each one, and which checks are running. Needs `security:read`.
  - `update_security_finding` resolves, ignores or reopens one. Needs `security:write`.
- The hosted server can now be granted `security:read` (with read access) and `security:write` (when you allow
  changes). Apps connected before this release need to reconnect to use these tools.

## 0.11.0

- Export and import events from your assistant:
  - `export_events` returns raw events for a date range, optionally one event, up to 1,000 rows. Needs `exports:read`.
  - `email_export` emails the full export (up to 50,000 rows) as a CSV or JSON attachment. It goes to your own
    email unless you name another address, which asks you to confirm. Needs `exports:read`.
  - `import_events` imports up to 500 events per call in TraceIQ or PostHog format, and asks you to confirm.
    Needs `imports:write`.
  - `list_import_jobs` and `cancel_import_job` follow or stop imports started from the dashboard or CLI.
    Needs `imports:write`.
- File uploads and PostHog imports stay in the dashboard and CLI.
- The hosted server can now be granted `exports:read` (with read access) and `imports:write` (when you allow
  changes). Apps connected before this release need to reconnect to use these tools.

## 0.10.0

- New `setup_project` tool, so you can ask a coding assistant to "set up TraceIQ for this project". The server
  cannot touch your files, so it doesn't install anything: it picks the project (or returns a dashboard link to
  create one), adds a write key, and returns the `npx traceiq-cli setup --yes ...` command for the assistant to
  run in your repo, the env var names per framework, and a `traceiq-cli verify` command to confirm events
  arrive. Needs `projects:read`, and asks you to confirm before adding the key in clients that support it.
- New `setup-traceiq` prompt that runs the whole setup.

## 0.9.0

- Fix `npx traceiq-mcp-server` failing with "could not determine executable to run", which MCP
  clients show as "Connection closed" (MCP error -32000). Since 0.7 added the `traceiq-mcp-http`
  command, npx could not tell which command to run. The package now has a `traceiq-mcp-server` command,
  so the documented `npx -y traceiq-mcp-server` config works again.
- The local (stdio) server uses your TraceIQ CLI login when `TRACEIQ_API_KEY` is not set, so after
  `npx traceiq-cli` or `traceiq login` there is no token to copy. It also takes the login's API URL and
  project; `TRACEIQ_API_URL`, `TRACEIQ_DASHBOARD_URL` and `TRACEIQ_PROJECT_ID` still override them. The
  hosted server is unchanged: it only uses each caller's own token.

## 0.8.1

- The package now declares its license (MIT), so npm shows it.
- First release published from GitHub Actions with npm provenance.

## 0.8.0

- `create_feature_flag`: create a flag with a key, name, description, rollout percentage, environment
  and targeting groups. It starts off unless `enabled` is true; turning it on at creation asks the
  user to confirm.
- `update_feature_flag`: change a flag's rollout, targeting, on/off state, name or description.
  Fields left out are kept. Changes to who gets the flag ask the user to confirm; renames do not.
- `create_funnel` and `update_funnel` accept steps with a readable label: `{ eventName, label }`.
- Fixed: `update_funnel` failed when given only a new name or only new steps, because the API
  replaces the whole funnel. It now fills in the missing part from the saved funnel.

## 0.7.0

- Inline charts with MCP Apps: `get_project_health`, `get_trends`, `get_funnel_results` and
  `get_experiment_results` declare `_meta.ui.resourceUri` and render in the `ui://traceiq/view.html`
  view (status and stat tiles, a line chart with hover, ranked bars). It follows the host theme, resizes
  itself, and opens the matching dashboard page.
- Those tools' `structuredContent` includes `_view`, the summarized data the view draws.

## 0.6.0

- Remote MCP over Streamable HTTP: `traceiq-mcp-http`, hosted at `https://api.traceiq.run/mcp`.
  Every request carries the caller's own token, and each tool call runs with it.
- OAuth sign-in: the server publishes protected resource metadata and answers 401 with a
  `resource_metadata` challenge, so clients such as Claude and ChatGPT can connect with a click. The
  TraceIQ API is the authorization server (dynamic client registration, PKCE S256), and the access
  token it issues is an ordinary personal access token that lasts 90 days.
- Personal access tokens can now carry the `experiments`, `surveys` and `replays` scopes. The API
  checked them but did not allow them on tokens, so the experiment, survey and replay tools always
  failed with a permission error.

## 0.5.0

- Resources: `traceiq://projects`, `traceiq://me`, `traceiq://tools`, and per-project templates for
  event names, funnels and dashboards.
- Results now include `structuredContent` and, where a dashboard page exists, an "Open in TraceIQ"
  `resource_link`. Set `TRACEIQ_DASHBOARD_URL` if the dashboard is not the API host without `api.`.
- Confirmations: in clients with elicitation, deleting a funnel, alert or cohort, toggling a flag, or
  changing an experiment or survey status asks the user first.
- New `whoami` tool: account, scopes, projects, and the tools the token cannot use.
- `TRACEIQ_PROJECT_ID` sets a default project for every tool that takes one.
- 401 and 403 errors now say which scopes the tool needs and where to create a token.
- Server setup moved into `createServer()` so other transports can reuse it. The server also sends
  short usage instructions to clients.
- The API's `/v1/dashboard/me` returns the token's `scopes` (null for browser sessions).

## 0.4.0

- `run_insight_query`: ad-hoc trends (count, unique, sum or average, with breakdowns and filters), top
  events, retention, funnels, and web, API and error reports through the dashboard insight engine.
- Dashboards: `list_dashboards`, `get_dashboard`, `create_dashboard`, `add_dashboard_widget`.
- Experiments: `list_experiments`, `get_experiment_results`, `create_experiment`, `set_experiment_status`.
- Surveys: `list_surveys`, `get_survey_results`, `set_survey_status`.
- Cohorts: `list_cohorts`, `create_cohort`, `delete_cohort`.
- Synthetic monitors: `list_synthetic_monitors`, `get_synthetic_monitor_runs`, `run_synthetic_monitor`,
  `set_synthetic_monitor_paused`.
- Webhooks: `list_webhooks`, `list_webhook_deliveries`, `retry_webhook_delivery`, `test_webhook`.
- New prompt: `experiment-readout`.

## 0.3.0

- New incident and debugging tools: `get_today_story`, `get_project_health`, `investigate_incident`,
  `search_logs`, `get_log`, `search_requests`, `get_request`, `update_error_issue` and `list_replays`.
  `investigate_incident` gathers health, failing endpoints, error logs, top issues and replays for one
  window in a single call, and skips (with a note) any part the token has no scope for.
- Prompts: `incident-review`, `daily-standup`, `weekly-report` and `funnel-audit`, shown as slash
  commands in clients that support MCP prompts.
- `list_error_issues` now says that each issue's `id` is what `update_error_issue` takes.

## 0.2.2

- `get_analytics_overview` takes an optional `range` (`24h`, `7d` or `30d`, default `7d`), matching the
  dashboard's Overview time range. Its description now says which window the numbers cover; it used to
  claim 30 days for every figure.
- The server now reports its real version to MCP clients (it said 0.2.0).
