import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { CliError, FetchLike } from '../manage/api-client.js';

/**
 * Browser sign-in for the setup wizard, the way MCP clients connect: the CLI listens on a
 * loopback port, opens the TraceIQ consent page, and the person picks a project there.
 * The API sends back a one-time code, which the CLI trades (with its PKCE verifier) for
 * an access token plus the project's ID and a newly created write key.
 */

export const CLI_CLIENT_NAME = 'TraceIQ CLI';
/** Registered without a port: the API accepts any port on a loopback redirect (RFC 8252). */
export const CLI_REDIRECT_URI = 'http://127.0.0.1/callback';
/** Enough for `traceiq logs`, `events`, `errors` and `status` to work after setup. */
export const CLI_SETUP_SCOPES = ['projects:read', 'analytics:read', 'errors:read'];
export const SDK_SETUP_INTENT = 'sdk_setup';

export interface BrowserSetupResult {
  token: string;
  scopes: string[];
  clientId: string;
  projectId: string;
  projectName: string;
  organizationId?: string;
  organizationName?: string;
  writeKey: string;
}

export interface BrowserSetupOptions {
  apiUrl: string;
  /** A project to preselect on the consent page, e.g. the one already in .env. */
  projectHint?: string;
  /** A client ID saved from an earlier sign-in against the same API. */
  clientId?: string;
  fetchImpl?: FetchLike;
  /** Called once the sign-in URL is ready. Resolve to open it (e.g. after Enter); the callback may arrive at any time. */
  onAuthorizeUrl: (url: string) => Promise<void> | void;
  timeoutMs?: number;
}

export function createPkcePair() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export async function browserSetupLogin(options: BrowserSetupOptions): Promise<BrowserSetupResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const apiUrl = options.apiUrl.replace(/\/+$/, '');
  const state = randomBytes(16).toString('base64url');
  const pkce = createPkcePair();

  const callback = await listenForCallback(state, options.timeoutMs ?? 10 * 60_000);
  try {
    const redirectUri = `http://127.0.0.1:${callback.port}/callback`;
    const authorizeUrl = (clientId: string) => {
      const url = new URL(`${apiUrl}/oauth/authorize`);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('code_challenge', pkce.challenge);
      url.searchParams.set('code_challenge_method', 'S256');
      url.searchParams.set('scope', CLI_SETUP_SCOPES.join(' '));
      url.searchParams.set('state', state);
      url.searchParams.set('intent', SDK_SETUP_INTENT);
      if (options.projectHint) url.searchParams.set('project_id', options.projectHint);
      return url.toString();
    };

    // Reuse a saved client when the API still knows it, so each run doesn't register a new one.
    let clientId = options.clientId;
    if (!clientId || !(await authorizeWorks(fetchImpl, authorizeUrl(clientId)))) {
      clientId = await registerClient(fetchImpl, apiUrl);
    }

    await options.onAuthorizeUrl(authorizeUrl(clientId));
    const code = await callback.code;
    return await exchangeCode(fetchImpl, apiUrl, { clientId, code, redirectUri, verifier: pkce.verifier });
  } finally {
    callback.close();
  }
}

async function registerClient(fetchImpl: FetchLike, apiUrl: string): Promise<string> {
  let response: Response;
  try {
    response = await fetchImpl(`${apiUrl}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_name: CLI_CLIENT_NAME, redirect_uris: [CLI_REDIRECT_URI] })
    });
  } catch (error) {
    throw new CliError(`Could not reach the TraceIQ API at ${apiUrl}.`, error instanceof Error ? error.message : undefined);
  }
  if (response.status === 404) {
    throw new CliError('This TraceIQ server does not support browser sign-in yet.', 'Paste your Project ID and write key instead.');
  }
  const body = (await response.json().catch(() => ({}))) as { client_id?: string; error_description?: string };
  if (!response.ok || !body.client_id) {
    throw new CliError(`Could not start browser sign-in: ${body.error_description ?? `HTTP ${response.status}`}`);
  }
  return body.client_id;
}

/** The API redirects a good request to the consent page and answers an unknown client with an error. */
async function authorizeWorks(fetchImpl: FetchLike, url: string): Promise<boolean> {
  try {
    const response = await fetchImpl(url, { method: 'GET', redirect: 'manual' });
    return response.status >= 300 && response.status < 400;
  } catch {
    return false;
  }
}

async function exchangeCode(
  fetchImpl: FetchLike,
  apiUrl: string,
  input: { clientId: string; code: string; redirectUri: string; verifier: string }
): Promise<BrowserSetupResult> {
  const response = await fetchImpl(`${apiUrl}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: input.code,
      client_id: input.clientId,
      redirect_uri: input.redirectUri,
      code_verifier: input.verifier
    }).toString()
  });
  const body = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    scope?: string;
    error_description?: string;
    traceiq_setup?: {
      project_id?: string;
      project_name?: string;
      organization_id?: string;
      organization_name?: string;
      write_key?: string;
    };
  };
  if (!response.ok || !body.access_token) {
    throw new CliError(`Sign-in failed: ${body.error_description ?? `HTTP ${response.status}`}`, 'Run the setup again to retry.');
  }
  const setup = body.traceiq_setup;
  if (!setup?.project_id || !setup.write_key) {
    throw new CliError('Signed in, but the server did not return a project and write key.', 'Update your TraceIQ server, or paste the keys instead.');
  }
  return {
    token: body.access_token,
    scopes: body.scope ? body.scope.split(' ') : [],
    clientId: input.clientId,
    projectId: setup.project_id,
    projectName: setup.project_name ?? setup.project_id,
    organizationId: setup.organization_id,
    organizationName: setup.organization_name,
    writeKey: setup.write_key
  };
}

interface CallbackListener {
  port: number;
  code: Promise<string>;
  close: () => void;
}

/** A one-shot HTTP server on 127.0.0.1 that waits for the browser to come back with a code. */
export function listenForCallback(expectedState: string, timeoutMs: number): Promise<CallbackListener> {
  let settle!: { resolve: (code: string) => void; reject: (error: Error) => void };
  const code = new Promise<string>((resolve, reject) => (settle = { resolve, reject }));
  // Avoid an unhandled rejection if the caller fails before awaiting the code.
  code.catch(() => {});

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/callback') {
      res.writeHead(404).end();
      return;
    }
    const error = url.searchParams.get('error');
    const value = url.searchParams.get('code');
    if (url.searchParams.get('state') !== expectedState) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' }).end(page('This sign-in link is out of date', 'Go back to your terminal and run the setup again.'));
      return;
    }
    if (error || !value) {
      const denied = error === 'access_denied';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(
        page(denied ? 'Setup cancelled' : 'Sign-in failed', 'You can close this tab and go back to your terminal.')
      );
      settle.reject(
        new CliError(
          denied ? 'Sign-in was cancelled in the browser.' : `Sign-in failed: ${url.searchParams.get('error_description') ?? error ?? 'no code returned'}`
        )
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(
      page('You’re connected', 'TraceIQ is finishing the setup in your terminal. You can close this tab.')
    );
    settle.resolve(value);
  });

  const timer = setTimeout(() => settle.reject(new CliError('Timed out waiting for the browser sign-in.', 'Run the setup again to retry.')), timeoutMs);
  timer.unref();

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: (server.address() as AddressInfo).port,
        code,
        close: () => {
          clearTimeout(timer);
          server.closeAllConnections?.();
          server.close();
        }
      });
    });
  });
}

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title} · TraceIQ</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a}
main{text-align:center;padding:2rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{color:#475569;margin:0}
@media (prefers-color-scheme:dark){body{background:#020617;color:#f8fafc}p{color:#94a3b8}}</style></head>
<body><main><h1>${title}</h1><p>${body}</p></main></body></html>`;
}
