/** The AI apps Settings → AI access can connect, and how to tell which ones are connected. */

export type AiAppId = 'claude' | 'chatgpt' | 'grok' | 'muse' | 'cursor' | 'vscode' | 'claude-code' | 'codex';

/** A personal access token as the API lists it. Tokens made by signing in from an app carry its OAuth client. */
export interface AccessToken {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  oauthClientId?: string | null;
  /** Where the app receives its sign-in. Missing from APIs older than this page. */
  oauthRedirectUris?: string[] | null;
}

export interface AiApp {
  id: AiAppId;
  name: string;
  steps: string[];
  /** Opens the app with TraceIQ already filled in. */
  directUrl?: string;
  /** The app's own connections page, for apps that can't be prefilled. */
  openUrl?: string;
  /** Text to paste into the app, instead of the server address. */
  message?: string;
  /** A terminal command that adds TraceIQ. */
  command?: string;
}

const NAME = 'TraceIQ';
const SIGN_IN = 'Sign in to TraceIQ when asked, and choose whether the app can make changes.';

// Link formats, checked January 2027:
// Claude   https://claude.com/docs/connectors/building/directory-vs-custom
// Cursor   https://cursor.com/docs/mcp/install-links
// VS Code  https://code.visualstudio.com/api/extension-guides/ai/mcp
// ChatGPT  https://developers.openai.com/plugins/deploy/connect-chatgpt (no prefill link)
export function aiApps(serverUrl: string): AiApp[] {
  const cursorConfig = encodeURIComponent(btoa(JSON.stringify({ url: serverUrl })));
  const vscodeConfig = encodeURIComponent(JSON.stringify({ name: 'traceiq', type: 'http', url: serverUrl }));
  return [
    {
      id: 'claude',
      name: 'Claude',
      directUrl: `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${NAME}&connectorUrl=${encodeURIComponent(serverUrl)}`,
      steps: ['Click Open Claude. The connector form opens with TraceIQ filled in.', 'Add the connector, then click Connect.', SIGN_IN]
    },
    {
      id: 'chatgpt',
      name: 'ChatGPT',
      openUrl: 'https://chatgpt.com/plugins',
      steps: [
        'Copy the server address below.',
        'Open ChatGPT Plugins, click the plus button and choose Add custom MCP server. If you don’t see it, turn on developer mode in ChatGPT’s settings.',
        'Name it TraceIQ, paste the address and choose OAuth.',
        SIGN_IN
      ]
    },
    {
      id: 'grok',
      name: 'Grok',
      openUrl: 'https://grok.com/connectors',
      steps: ['Copy the server address below.', 'Open Grok’s connectors, click New Connector and choose Custom.', 'Paste the address.', SIGN_IN]
    },
    {
      id: 'muse',
      name: 'Muse',
      message: `Create a custom connector for a remote MCP server. Name: ${NAME}. Transport: remote streamable HTTP. URL: ${serverUrl} Sign-in: OAuth with dynamic client registration. There is no API key.`,
      steps: ['Copy the message below.', 'Open Muse and send it in a chat.', SIGN_IN]
    },
    {
      id: 'cursor',
      name: 'Cursor',
      directUrl: `cursor://anysphere.cursor-deeplink/mcp/install?name=traceiq&config=${cursorConfig}`,
      steps: ['Click Open Cursor and allow your browser to open it. Cursor must be installed.', 'Click Install in Cursor.', SIGN_IN]
    },
    {
      id: 'vscode',
      name: 'VS Code',
      directUrl: `vscode:mcp/install?${vscodeConfig}`,
      steps: ['Click Open VS Code and allow your browser to open it. VS Code must be installed.', 'Install the server in VS Code, then start it.', SIGN_IN]
    },
    {
      id: 'claude-code',
      name: 'Claude Code',
      command: `claude mcp add --transport http traceiq ${serverUrl}`,
      steps: ['Run this in your terminal.', 'In Claude Code, run /mcp and pick traceiq to sign in.']
    },
    {
      id: 'codex',
      name: 'Codex',
      command: `codex mcp add traceiq --url ${serverUrl}`,
      steps: ['Run this in your terminal.', 'Approve the sign-in link it shows, then start a new chat.']
    }
  ];
}

const HOSTS: Array<[AiAppId, string[]]> = [
  ['claude', ['claude.ai', 'claude.com']],
  ['chatgpt', ['chatgpt.com', 'openai.com']],
  ['grok', ['grok.com', 'x.ai']],
  ['muse', ['meta.ai', 'meta.com']],
  ['vscode', ['vscode.dev']]
];

const NAMES: Array<[AiAppId, RegExp]> = [
  ['claude-code', /^claude code\b/i],
  ['claude', /^claude\b/i],
  ['chatgpt', /^(chatgpt|openai)\b/i],
  ['codex', /^codex\b/i],
  ['grok', /^(grok|xai)\b/i],
  ['muse', /^(meta )?muse\b|^meta ai\b/i],
  ['cursor', /^cursor\b/i],
  ['vscode', /^(visual studio code|vs ?code)\b/i]
];

/**
 * Which app a token belongs to. Only tokens made by signing in from an app count: a token
 * someone typed a name for says nothing reliable about where it's used. Where the app gets
 * its sign-in back is the better evidence, so the name is only the fallback.
 */
export function aiAppOf(token: AccessToken): AiAppId | null {
  if (!token.oauthClientId) return null;
  for (const uri of token.oauthRedirectUris ?? []) {
    let url: URL;
    try {
      url = new URL(uri);
    } catch {
      continue;
    }
    if (url.protocol === 'cursor:') return 'cursor';
    if (url.protocol === 'vscode:' || url.protocol === 'vscode-insiders:') return 'vscode';
    const match = HOSTS.find(([, hosts]) => hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`)));
    if (match) return match[0];
  }
  return NAMES.find(([, pattern]) => pattern.test(token.name))?.[0] ?? null;
}

export function isExpired(expiresAt: string | null, now = Date.now()): boolean {
  return Boolean(expiresAt && new Date(expiresAt).getTime() <= now);
}

export type AiAppState = { status: 'connected'; token: AccessToken; canWrite: boolean } | { status: 'expired' } | { status: 'none' };

/** Connected while a token the app signed in for is active; the most recently used one is shown. */
export function aiAppState(id: AiAppId, tokens: AccessToken[], now = Date.now()): AiAppState {
  const own = tokens.filter((token) => !token.revokedAt && aiAppOf(token) === id);
  const active = own.filter((token) => !isExpired(token.expiresAt, now));
  if (active.length === 0) return { status: own.length > 0 ? 'expired' : 'none' };
  const lastSeen = (token: AccessToken) => new Date(token.lastUsedAt ?? token.createdAt).getTime();
  const token = active.reduce((latest, candidate) => (lastSeen(candidate) > lastSeen(latest) ? candidate : latest));
  return { status: 'connected', token, canWrite: token.scopes.some((scope) => scope.endsWith(':write')) };
}

/** Claude, ChatGPT, Grok and Muse connect from their own servers, so they can't reach a local address. */
export function isPublicServer(serverUrl: string): boolean {
  const url = new URL(serverUrl);
  return url.protocol === 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}
