import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CLI_REDIRECT_URI, CLI_SETUP_SCOPES, browserSetupLogin } from '../src/auth/browser-setup';
import { plainTraceArt, traceMascotLines } from '../src/terminal/mascot';

const API = 'https://api.example.test';

/**
 * A fake TraceIQ API. `authorize` stands in for the person approving in the browser:
 * it sends their browser to the CLI's loopback callback, like the consent page does.
 */
function fakeApi(options: { knownClient?: string; browser?: (authorizeUrl: URL) => Promise<void> } = {}) {
  const calls: { method: string; url: string; body?: string }[] = [];
  let challenge = '';
  const fetchImpl = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    calls.push({ method: init.method ?? 'GET', url: input, body: init.body as string | undefined });

    if (url.pathname === '/oauth/register') {
      const body = JSON.parse(init.body as string);
      expect(body).toEqual({ client_name: 'TraceIQ CLI', redirect_uris: [CLI_REDIRECT_URI] });
      return Response.json({ client_id: 'tiq_client_new' }, { status: 201 });
    }
    if (url.pathname === '/oauth/authorize') {
      const known = url.searchParams.get('client_id') === options.knownClient;
      return new Response(null, { status: known ? 302 : 401, headers: known ? { location: 'https://dash.example.test/dashboard/connect' } : {} });
    }
    if (url.pathname === '/oauth/token') {
      const form = new URLSearchParams(init.body as string);
      expect(form.get('code')).toBe('the-code');
      const verifier = form.get('code_verifier')!;
      expect(createHash('sha256').update(verifier).digest('base64url')).toBe(challenge);
      return Response.json({
        access_token: 'tiq_pat_cli',
        token_type: 'Bearer',
        scope: CLI_SETUP_SCOPES.join(' '),
        traceiq_setup: { project_id: 'proj_1', project_name: 'Web app', organization_id: 'org_1', organization_name: 'Acme', write_key: 'trq_live_secret' }
      });
    }
    throw new Error(`unexpected request ${input}`);
  }) as typeof fetch;

  const approve = async (authorizeUrl: string) => {
    const url = new URL(authorizeUrl);
    challenge = url.searchParams.get('code_challenge')!;
    const back = new URL(url.searchParams.get('redirect_uri')!);
    if (options.browser) return options.browser(url);
    back.searchParams.set('code', 'the-code');
    back.searchParams.set('state', url.searchParams.get('state')!);
    const page = await fetch(back);
    expect(page.status).toBe(200);
  };

  return { fetchImpl, calls, approve };
}

describe('browser setup sign-in', () => {
  it('registers, sends the person to the consent page, and returns the project keys', async () => {
    const api = fakeApi();
    let authorizeUrl = '';
    const result = await browserSetupLogin({
      apiUrl: API,
      projectHint: 'proj_1',
      fetchImpl: api.fetchImpl,
      onAuthorizeUrl: (url) => {
        authorizeUrl = url;
        void api.approve(url);
      }
    });

    expect(result).toEqual({
      token: 'tiq_pat_cli',
      scopes: CLI_SETUP_SCOPES,
      clientId: 'tiq_client_new',
      projectId: 'proj_1',
      projectName: 'Web app',
      organizationId: 'org_1',
      organizationName: 'Acme',
      writeKey: 'trq_live_secret'
    });

    const url = new URL(authorizeUrl);
    expect(url.origin + url.pathname).toBe(`${API}/oauth/authorize`);
    expect(url.searchParams.get('intent')).toBe('sdk_setup');
    expect(url.searchParams.get('project_id')).toBe('proj_1');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
  });

  it('reuses a saved client the API still knows', async () => {
    const api = fakeApi({ knownClient: 'tiq_client_saved' });
    const result = await browserSetupLogin({ apiUrl: API, clientId: 'tiq_client_saved', fetchImpl: api.fetchImpl, onAuthorizeUrl: (url) => void api.approve(url) });
    expect(result.clientId).toBe('tiq_client_saved');
    expect(api.calls.some((call) => call.url.endsWith('/oauth/register'))).toBe(false);
  });

  it('registers again when the saved client is gone', async () => {
    const api = fakeApi();
    const result = await browserSetupLogin({ apiUrl: API, clientId: 'tiq_client_deleted', fetchImpl: api.fetchImpl, onAuthorizeUrl: (url) => void api.approve(url) });
    expect(result.clientId).toBe('tiq_client_new');
  });

  it('stops when the person cancels in the browser', async () => {
    const api = fakeApi({
      browser: async (url) => {
        const back = new URL(url.searchParams.get('redirect_uri')!);
        back.searchParams.set('error', 'access_denied');
        back.searchParams.set('state', url.searchParams.get('state')!);
        await fetch(back);
      }
    });
    await expect(browserSetupLogin({ apiUrl: API, fetchImpl: api.fetchImpl, onAuthorizeUrl: (url) => void api.approve(url) })).rejects.toThrow(
      'cancelled'
    );
  });

  it('ignores a callback with the wrong state', async () => {
    const api = fakeApi({
      browser: async (url) => {
        const back = new URL(url.searchParams.get('redirect_uri')!);
        back.searchParams.set('code', 'the-code');
        back.searchParams.set('state', 'forged');
        expect((await fetch(back)).status).toBe(400);
      }
    });
    await expect(
      browserSetupLogin({ apiUrl: API, fetchImpl: api.fetchImpl, timeoutMs: 300, onAuthorizeUrl: (url) => void api.approve(url) })
    ).rejects.toThrow('Timed out');
  });
});

describe('Trace mascot', () => {
  it('puts the speech bubble beside the art, aligned', () => {
    const lines = traceMascotLines(['All set!', 'Your first event just landed.']).map((line) =>
      // Strip colour codes when the test runs in a colour terminal.
      line.replace(/\x1b\[[0-9;]*m/g, '')
    );
    expect(lines).toHaveLength(plainTraceArt().length);
    const bubbleStart = lines[2].indexOf('< All set!');
    expect(bubbleStart).toBeGreaterThan(0);
    expect(lines[1].lastIndexOf(' .---')).toBe(bubbleStart);
    expect(lines[3].indexOf('| Your first event just landed. |')).toBe(bubbleStart);
    expect(lines.join('\n')).not.toMatch(/<\/?[epl]>/);
  });
});
