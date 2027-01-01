import { describe, expect, it } from 'vitest';
import { aiAppOf, aiAppState, aiApps, isPublicServer, type AccessToken, type AiAppId } from '../src/lib/ai-apps';

const SERVER = 'https://api.traceiq.run/mcp';
const now = Date.parse('2027-01-10T00:00:00Z');
const app = (id: AiAppId) => aiApps(SERVER).find((item) => item.id === id)!;
const token = (overrides: Partial<AccessToken> = {}): AccessToken => ({
  id: 'pat_1',
  name: 'Claude (connected app)',
  tokenPrefix: 'tiq_pat_abc',
  scopes: ['projects:read'],
  createdAt: '2027-01-01T00:00:00Z',
  lastUsedAt: null,
  expiresAt: '2027-04-01T00:00:00Z',
  revokedAt: null,
  oauthClientId: 'tiq_client_1',
  ...overrides
});

describe('connect links', () => {
  it('prefills Claude, Cursor and VS Code with the server address', () => {
    const claude = new URL(app('claude').directUrl!);
    expect(claude.origin + claude.pathname).toBe('https://claude.ai/customize/connectors');
    expect(Object.fromEntries(claude.searchParams)).toEqual({ modal: 'add-custom-connector', connectorName: 'TraceIQ', connectorUrl: SERVER });

    const cursor = new URL(app('cursor').directUrl!);
    expect(JSON.parse(atob(cursor.searchParams.get('config')!))).toEqual({ url: SERVER });

    const vscode = app('vscode').directUrl!;
    expect(vscode.startsWith('vscode:mcp/install?')).toBe(true);
    expect(JSON.parse(decodeURIComponent(vscode.split('?')[1]))).toEqual({ name: 'traceiq', type: 'http', url: SERVER });
  });

  it('opens the connections page for ChatGPT and Grok, and only gives a message for Muse', () => {
    expect(app('chatgpt').openUrl).toBe('https://chatgpt.com/plugins');
    expect(app('grok').openUrl).toBe('https://grok.com/connectors');
    expect(app('chatgpt').directUrl ?? app('grok').directUrl).toBeUndefined();
    expect(app('muse').openUrl ?? app('muse').directUrl).toBeUndefined();
    expect(app('muse').message).toContain(SERVER);
  });
});

describe('aiAppOf', () => {
  it('goes by where the app gets its sign-in, then by name', () => {
    expect(aiAppOf(token({ name: 'MCP client (connected app)', oauthRedirectUris: ['https://claude.ai/api/mcp/auth_callback'] }))).toBe('claude');
    expect(aiAppOf(token({ name: 'x', oauthRedirectUris: ['https://chatgpt.com/connector/oauth/abc'] }))).toBe('chatgpt');
    expect(aiAppOf(token({ name: 'x', oauthRedirectUris: ['https://grok.com/connectors-oauth-exchange-code/'] }))).toBe('grok');
    expect(aiAppOf(token({ name: 'x', oauthRedirectUris: ['cursor://anysphere.cursor-mcp/oauth/callback'] }))).toBe('cursor');
    expect(aiAppOf(token({ name: 'x', oauthRedirectUris: ['http://127.0.0.1:33418', 'https://vscode.dev/redirect'] }))).toBe('vscode');
    expect(aiAppOf(token({ name: 'Claude Code (traceiq) (connected app)', oauthRedirectUris: ['http://localhost:5000/callback'] }))).toBe('claude-code');
    expect(aiAppOf(token({ name: 'Codex (connected app)' }))).toBe('codex');
  });

  it('is not fooled by lookalike hosts, and ignores other apps', () => {
    expect(aiAppOf(token({ name: 'x', oauthRedirectUris: ['https://notclaude.ai/cb', 'https://claude.ai.evil.com/cb'] }))).toBeNull();
    expect(aiAppOf(token({ name: 'TraceIQ CLI (connected app)', oauthRedirectUris: ['http://127.0.0.1/callback'] }))).toBeNull();
  });

  it('ignores tokens made by hand, whatever they are called', () => {
    expect(aiAppOf(token({ name: 'Claude Desktop', oauthClientId: null }))).toBeNull();
  });
});

describe('aiAppState', () => {
  it('is connected while a token is active, and says what the app may do', () => {
    expect(aiAppState('claude', [token()], now)).toMatchObject({ status: 'connected', canWrite: false });
    expect(aiAppState('claude', [token({ scopes: ['flags:read', 'flags:write'] })], now)).toMatchObject({ canWrite: true });
    expect(aiAppState('chatgpt', [token()], now)).toEqual({ status: 'none' });
  });

  it('shows the most recently used connection', () => {
    const older = token({ id: 'a', lastUsedAt: '2027-01-02T00:00:00Z' });
    const newer = token({ id: 'b', lastUsedAt: '2027-01-09T00:00:00Z' });
    expect(aiAppState('claude', [older, newer], now)).toMatchObject({ token: { id: 'b' } });
  });

  it('is expired when only expired tokens are left, and not connected once revoked', () => {
    const expired = token({ expiresAt: '2027-01-05T00:00:00Z' });
    expect(aiAppState('claude', [expired], now)).toEqual({ status: 'expired' });
    expect(aiAppState('claude', [expired, token()], now).status).toBe('connected');
    expect(aiAppState('claude', [token({ revokedAt: '2027-01-02T00:00:00Z' })], now)).toEqual({ status: 'none' });
  });
});

it('knows which servers the web apps can reach', () => {
  expect(isPublicServer(SERVER)).toBe(true);
  expect(isPublicServer('http://localhost:4000/mcp')).toBe(false);
});
