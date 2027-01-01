'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { createSupabaseBrowserClient } from '@/lib/supabase/browser';
import { Checkbox } from '@traceiq/ui';
import { DatePicker } from '@traceiq/ui';
import { DashboardDialog } from '../DashboardDialog';
import { Skeleton } from '@/components/Skeleton';
import { HugeiconsIcon } from '@hugeicons/react';
import Key01Icon from '@hugeicons/core-free-icons/Key01Icon';
import PlusSignIcon from '@hugeicons/core-free-icons/PlusSignIcon';
import RefreshIcon from '@hugeicons/core-free-icons/RefreshIcon';
import {
  CopyButton,
  Notice,
  SettingsCard,
  SettingsSection,
  StatusPill,
  dangerButton,
  fieldLabelClass,
  inputClass,
  primaryButton,
  secondaryButton
} from './SettingsUI';
import { retryAfterStepUp } from '@/lib/step-up';
import { isExpired, type AccessToken } from '@/lib/ai-apps';

const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

type CreateTokenResponse = AccessToken & {
  token: string;
};

/**
 * Mirrors ALLOWED_SCOPES in apps/api/src/modules/auth/scopes.ts.
 * Keep the two lists in sync — the API rejects anything it does not recognise.
 *
 * `mcp: false` marks scopes the API enforces but that no MCP tool uses (status pages
 * are managed in the dashboard; source maps are uploaded by build tools).
 */
type ScopeGroup = {
  key: string;
  label: string;
  read?: string;
  write?: string;
  mcp: boolean;
};

const SCOPE_GROUPS: ScopeGroup[] = [
  { key: 'projects', label: 'Projects', read: 'projects:read', mcp: true },
  { key: 'analytics', label: 'Analytics', read: 'analytics:read', write: 'analytics:write', mcp: true },
  { key: 'insights', label: 'Insights', read: 'insights:read', write: 'insights:write', mcp: true },
  { key: 'funnels', label: 'Funnels', read: 'funnels:read', write: 'funnels:write', mcp: true },
  { key: 'users', label: 'Users', read: 'users:read', mcp: true },
  { key: 'errors', label: 'Errors', read: 'errors:read', write: 'errors:write', mcp: true },
  { key: 'security', label: 'API security findings', read: 'security:read', write: 'security:write', mcp: true },
  { key: 'flags', label: 'Feature flags', read: 'flags:read', write: 'flags:write', mcp: true },
  { key: 'alerts', label: 'Alerts', read: 'alerts:read', write: 'alerts:write', mcp: true },
  { key: 'links', label: 'Short links', read: 'links:read', write: 'links:write', mcp: true },
  { key: 'dashboards', label: 'Dashboards', read: 'dashboards:read', write: 'dashboards:write', mcp: true },
  { key: 'experiments', label: 'Experiments', read: 'experiments:read', write: 'experiments:write', mcp: true },
  { key: 'surveys', label: 'Surveys', read: 'surveys:read', write: 'surveys:write', mcp: true },
  { key: 'cohorts', label: 'Cohorts', read: 'cohorts:read', write: 'cohorts:write', mcp: true },
  { key: 'replays', label: 'Session replays', read: 'replays:read', write: 'replays:write', mcp: true },
  { key: 'webhooks', label: 'Webhooks', read: 'webhooks:read', write: 'webhooks:write', mcp: true },
  {
    key: 'synthetic',
    label: 'Synthetic monitors',
    read: 'synthetic_monitors:read',
    write: 'synthetic_monitors:write',
    mcp: true
  },
  { key: 'status_pages', label: 'Status page', read: 'status_pages:read', write: 'status_pages:write', mcp: false },
  { key: 'exports', label: 'Exports', read: 'exports:read', mcp: true },
  { key: 'imports', label: 'Imports (CLI and MCP event imports)', write: 'imports:write', mcp: true },
  { key: 'sourcemaps', label: 'Source map uploads', write: 'sourcemaps:write', mcp: false }
];

const ALL_SCOPES = SCOPE_GROUPS.flatMap((group) => [group.read, group.write].filter(Boolean) as string[]);

/** Mirrors MCP_READ_SCOPES / MCP_WRITE_SCOPES in apps/api/src/modules/auth/scopes.ts. */
const MCP_READ_SCOPES = [
  'projects:read',
  'analytics:read',
  'insights:read',
  'funnels:read',
  'users:read',
  'errors:read',
  'security:read',
  'flags:read',
  'alerts:read',
  'links:read',
  'cohorts:read',
  'dashboards:read',
  'experiments:read',
  'surveys:read',
  'replays:read',
  'webhooks:read',
  'synthetic_monitors:read',
  'exports:read'
];

const MCP_WRITE_SCOPES = [
  'analytics:write',
  'funnels:write',
  'errors:write',
  'security:write',
  'flags:write',
  'alerts:write',
  'links:write',
  'cohorts:write',
  'dashboards:write',
  'experiments:write',
  'surveys:write',
  'webhooks:write',
  'synthetic_monitors:write',
  'imports:write'
];

const presets = [
  {
    id: 'mcp-read',
    label: 'MCP read-only',
    scopes: MCP_READ_SCOPES,
    hint: 'Every read tool the MCP server exposes. No changes.'
  },
  {
    id: 'mcp-full',
    label: 'MCP full',
    scopes: [...MCP_READ_SCOPES, ...MCP_WRITE_SCOPES],
    hint: 'Every MCP tool, including ones that create, change or delete things.'
  },
  {
    id: 'flags',
    label: 'Flags only',
    scopes: ['projects:read', 'flags:read', 'flags:write'],
    hint: 'Feature-flag assistant only.'
  }
];

function sameScopeSet(a: string[], b: string[]) {
  return a.length === b.length && [...a].sort().join() === [...b].sort().join();
}

/** `onTokens` hears about every change to the list, or 'error' when it couldn't be loaded. */
export function PersonalAccessTokensPanel({ onTokens }: { onTokens?: (tokens: AccessToken[] | 'error') => void }) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [tokens, setTokens] = useState<AccessToken[]>([]);
  const [name, setName] = useState('Claude Desktop');
  // Default to read-only MCP coverage: immediately useful for a Claude Desktop
  // or Cursor client, with no write capability until it is chosen explicitly.
  const [scopes, setScopes] = useState<string[]>(MCP_READ_SCOPES);
  const [expiresAt, setExpiresAt] = useState('');
  const [createdToken, setCreatedToken] = useState<CreateTokenResponse | null>(null);
  const [tokenToRevoke, setTokenToRevoke] = useState<AccessToken | null>(null);
  const [status, setStatus] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRevoking, setIsRevoking] = useState(false);

  useEffect(() => {
    void loadTokens();
  }, []);

  useEffect(() => {
    if (!isLoading) onTokens?.(loadFailed ? 'error' : tokens);
  }, [isLoading, loadFailed, tokens, onTokens]);

  // Connecting an app happens in another tab or window, so look again on the way back.
  // Quietly: no loading state, and a failed check keeps what's on screen.
  useEffect(() => {
    async function recheck() {
      if (document.visibilityState !== 'visible') return;
      const access = await getAccessToken();
      if (!access) return;
      const response = await fetch(`${apiBaseUrl}/v1/dashboard/personal-access-tokens`, { headers: { Authorization: `Bearer ${access}` } }).catch(() => null);
      if (!response?.ok) return;
      setTokens(((await response.json()) as { tokens: AccessToken[] }).tokens);
      setLoadFailed(false);
    }
    window.addEventListener('focus', recheck);
    return () => window.removeEventListener('focus', recheck);
  }, []);

  async function getAccessToken() {
    const {
      data: { session }
    } = await supabase.auth.getSession();
    return session?.access_token;
  }

  // Actions that need a recent 2FA check prompt for a code and retry once.
  async function authFetch(path: string, init: RequestInit = {}) {
    const response = await sendAuthed(path, init);
    return response ? retryAfterStepUp(response, () => sendAuthed(path, init)) : null;
  }

  async function sendAuthed(path: string, init: RequestInit) {
    const token = await getAccessToken();
    if (!token) {
      setStatus({ tone: 'error', message: 'Your dashboard session expired. Sign in again.' });
      return null;
    }

    return fetch(`${apiBaseUrl}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) }
    });
  }

  async function loadTokens() {
    setIsLoading(true);
    setStatus(null);
    const response = await authFetch('/v1/dashboard/personal-access-tokens').catch(() => null);
    setLoadFailed(!response?.ok);
    setIsLoading(false);
    if (!response) return;
    if (!response.ok) {
      setStatus({ tone: 'error', message: await readError(response) });
      return;
    }
    const body = (await response.json()) as { tokens: AccessToken[] };
    setTokens(body.tokens);
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus(null);
    setCreatedToken(null);
    if (scopes.length === 0) {
      setStatus({ tone: 'error', message: 'Choose at least one scope.' });
      return;
    }

    setIsSubmitting(true);
    const response = await authFetch('/v1/dashboard/personal-access-tokens', {
      method: 'POST',
      body: JSON.stringify({
        name: name.trim() || 'MCP token',
        scopes,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null
      })
    });
    setIsSubmitting(false);
    if (!response) return;
    if (!response.ok) {
      setStatus({ tone: 'error', message: await readError(response) });
      return;
    }

    const body = (await response.json()) as CreateTokenResponse;
    setCreatedToken(body);
    setTokens((current) => [body, ...current]);
    setStatus({ tone: 'success', message: 'Token created. Copy it now; it will be hidden after you leave this panel.' });
  }

  async function handleRevoke() {
    if (!tokenToRevoke) return;
    setIsRevoking(true);
    setStatus(null);
    const response = await authFetch(`/v1/dashboard/personal-access-tokens/${tokenToRevoke.id}`, { method: 'DELETE' });
    setIsRevoking(false);
    if (!response) return;
    if (!response.ok) {
      setStatus({ tone: 'error', message: await readError(response) });
      return;
    }
    setTokens((current) => current.map((token) => (token.id === tokenToRevoke.id ? { ...token, revokedAt: new Date().toISOString() } : token)));
    setTokenToRevoke(null);
    setStatus({ tone: 'success', message: 'Token revoked.' });
  }

  function toggleScope(scope: string) {
    setScopes((current) => (current.includes(scope) ? current.filter((value) => value !== scope) : [...current, scope]));
  }

  return (
    <SettingsSection
      id="api-access"
      title="Personal access tokens"
      description="For apps that can’t sign in, the TraceIQ CLI and direct API calls. Connected apps are listed here too, so you can revoke them."
    >
      {status ? <Notice tone={status.tone}>{status.message}</Notice> : null}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <SettingsCard icon={PlusSignIcon} title="Create token" description="Grant only what the client needs. Tokens are rejected outside their scopes.">
          <form className="grid gap-5 p-5" onSubmit={handleCreate}>
            <label className={fieldLabelClass} htmlFor="patName">
              Token name
              <input id="patName" className={inputClass} value={name} onChange={(event) => setName(event.target.value)} maxLength={80} />
            </label>

            <fieldset className="grid gap-2.5">
              <legend className="mb-2.5 text-sm font-medium text-neutral-700 dark:text-slate-300">Scopes</legend>

              <div className="flex flex-wrap gap-1.5">
                {presets.map((preset) => {
                  const isActive = sameScopeSet(scopes, preset.scopes);
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setScopes(preset.scopes)}
                      aria-pressed={isActive}
                      className={`h-7 rounded-full border px-3 text-xs font-medium transition ${
                        isActive
                          ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-slate-950'
                          : 'border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300 hover:text-neutral-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs leading-5 text-neutral-500 dark:text-slate-400">
                {presets.find((preset) => sameScopeSet(scopes, preset.scopes))?.hint ?? 'Custom selection.'}
              </p>

              <div className="overflow-hidden rounded-lg border border-neutral-200 dark:border-slate-800">
                <div className="grid grid-cols-[1fr_3rem_3rem] items-center gap-2 border-b border-neutral-200 bg-neutral-50 px-3 py-2 text-[11px] font-medium text-neutral-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                  <span>Resource</span>
                  <span className="text-center">Read</span>
                  <span className="text-center">Write</span>
                </div>
                {SCOPE_GROUPS.map((group) => (
                  <div
                    key={group.key}
                    className="grid grid-cols-[1fr_3rem_3rem] items-center gap-2 border-b border-neutral-100 px-3 py-1.5 last:border-b-0 dark:border-slate-800/60"
                  >
                    <span className="text-sm text-neutral-700 dark:text-slate-300">
                      {group.label}
                      {!group.mcp ? (
                        <span
                          className="ml-1.5 text-[10px] font-medium uppercase tracking-wide text-neutral-400 dark:text-slate-500"
                          title="Enforced by the API, but no MCP tool uses this scope yet."
                        >
                          API only
                        </span>
                      ) : null}
                    </span>
                    {(['read', 'write'] as const).map((access) => {
                      const scope = group[access];
                      return (
                        <div key={access} className="flex justify-center">
                          {scope ? (
                            <Checkbox
                              checked={scopes.includes(scope)}
                              onCheckedChange={() => toggleScope(scope)}
                              aria-label={`${group.label} ${access}`}
                            />
                          ) : (
                            <span className="text-neutral-300 dark:text-slate-700" aria-hidden="true">
                              &mdash;
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>

              <p className="text-xs text-neutral-500 dark:text-slate-400">
                {scopes.length} of {ALL_SCOPES.length} scopes selected
              </p>
            </fieldset>

            <label className={fieldLabelClass} htmlFor="patExpires">
              <span>
                Expiry date <span className="font-normal text-neutral-400 dark:text-slate-500">(optional)</span>
              </span>
              <DatePicker value={expiresAt || undefined} onChange={(value) => setExpiresAt(value)} placeholder="No expiry" id="patExpires" />
            </label>

            <button className={`${primaryButton} w-full`} type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Creating…' : 'Create token'}
            </button>
          </form>
        </SettingsCard>

        <SettingsCard
          icon={Key01Icon}
          title="Your tokens"
          description={isLoading ? 'Loading…' : `${tokens.filter((token) => !token.revokedAt && !isExpired(token.expiresAt)).length} active of ${tokens.length}`}
          actions={
            <button className={secondaryButton} type="button" onClick={() => void loadTokens()} disabled={isLoading}>
              <HugeiconsIcon icon={RefreshIcon} size={14} strokeWidth={1.8} />
              Refresh
            </button>
          }
        >
          {createdToken ? <CreatedTokenCard token={createdToken} /> : null}

          {isLoading ? (
            <div className="grid gap-3 p-5">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : tokens.length === 0 ? (
            <div className="grid place-items-center gap-2 px-5 py-12 text-center">
              <HugeiconsIcon icon={Key01Icon} size={22} strokeWidth={1.6} className="text-neutral-400 dark:text-slate-500" />
              <p className="text-sm font-medium text-neutral-900 dark:text-white">No tokens yet</p>
              <p className="max-w-xs text-sm text-neutral-500 dark:text-slate-400">Connect an app above, or create a token here.</p>
            </div>
          ) : (
            <ul className="divide-y divide-neutral-100 dark:divide-slate-800">
              {tokens.map((token) => (
                <li key={token.id} className="grid gap-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-neutral-900 dark:text-white">{token.name}</p>
                      <code className="rounded-md border border-neutral-200 px-1.5 py-0.5 font-mono text-[11px] text-neutral-600 dark:border-slate-700 dark:text-slate-400">
                        {token.tokenPrefix}…
                      </code>
                      {token.revokedAt ? (
                        <StatusPill tone="neutral">Revoked</StatusPill>
                      ) : isExpired(token.expiresAt) ? (
                        <StatusPill tone="danger">Expired</StatusPill>
                      ) : (
                        <StatusPill tone="success">Active</StatusPill>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-5 text-neutral-500 dark:text-slate-400">
                      Created {formatDate(token.createdAt)} · Last used {formatDate(token.lastUsedAt)}
                      {token.expiresAt ? ` · Expires ${formatDate(token.expiresAt)}` : ''}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-neutral-400 dark:text-slate-500" title={token.scopes.join(', ')}>
                      {token.scopes.join(', ')}
                    </p>
                  </div>
                  {token.revokedAt ? null : (
                    <button className={dangerButton} type="button" disabled={isRevoking} onClick={() => setTokenToRevoke(token)}>
                      Revoke
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </SettingsCard>
      </div>

      <DashboardDialog
        open={Boolean(tokenToRevoke)}
        title="Revoke token?"
        description={tokenToRevoke ? `${tokenToRevoke.name} stops working immediately. MCP clients using it will lose access until you create a new token.` : undefined}
        onClose={() => {
          if (!isRevoking) setTokenToRevoke(null);
        }}
        footer={
          <>
            <button className={secondaryButton} type="button" disabled={isRevoking} onClick={() => setTokenToRevoke(null)}>
              Cancel
            </button>
            <button className={dangerButton} type="button" disabled={isRevoking} onClick={handleRevoke}>
              {isRevoking ? 'Revoking…' : 'Revoke token'}
            </button>
          </>
        }
      />
    </SettingsSection>
  );
}

function CreatedTokenCard({ token }: { token: CreateTokenResponse }) {
  const claudeConfig = JSON.stringify(
    {
      mcpServers: {
        traceiq: {
          command: 'npx',
          args: ['-y', 'traceiq-mcp-server'],
          env: {
            TRACEIQ_API_KEY: token.token,
            TRACEIQ_API_URL: apiBaseUrl
          }
        }
      }
    },
    null,
    2
  );

  return (
    <div className="grid gap-4 border-b border-neutral-100 p-5 dark:border-slate-800">
      <div className="grid gap-2">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h4 className="text-sm font-semibold text-neutral-900 dark:text-white">Copy this token now</h4>
            <p className="mt-0.5 text-sm text-neutral-500 dark:text-slate-400">TraceIQ will not show the full value again.</p>
          </div>
          <CopyButton value={token.token} label="Copy token" />
        </div>
        <pre className="overflow-x-auto rounded-lg border border-neutral-200 bg-neutral-50 p-3 font-mono text-xs leading-6 text-neutral-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
          <code>{token.token}</code>
        </pre>
      </div>
      <div className="grid gap-2">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h4 className="text-sm font-semibold text-neutral-900 dark:text-white">Claude Desktop config</h4>
            <p className="mt-0.5 text-sm text-neutral-500 dark:text-slate-400">Paste this into your MCP client config.</p>
          </div>
          <CopyButton value={claudeConfig} label="Copy config" />
        </div>
        <pre className="overflow-x-auto rounded-lg border border-neutral-200 bg-neutral-50 p-3 font-mono text-xs leading-6 text-neutral-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
          <code>{claudeConfig}</code>
        </pre>
      </div>
    </div>
  );
}

function formatDate(value: string | null) {
  if (!value) return 'Never';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

async function readError(response: Response) {
  try {
    const body = (await response.json()) as { message?: string };
    return body.message ?? `Request failed with ${response.status}`;
  } catch {
    return `Request failed with ${response.status}`;
  }
}
