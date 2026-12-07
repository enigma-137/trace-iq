import { AsyncLocalStorage } from 'node:async_hooks';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HttpMethod, JsonObject, JsonValue } from './types.js';

// `let`, so useCliLogin() can fill these in before the stdio server starts; importers see the update.
let API_KEY = process.env.TRACEIQ_API_KEY;
let API_URL = (process.env.TRACEIQ_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
/** Where "open in TraceIQ" links point. Defaults to the API host without its "api." prefix. */
let DASHBOARD_URL = (process.env.TRACEIQ_DASHBOARD_URL ?? defaultDashboardUrl(API_URL)).replace(/\/$/, '');
/** Project used when a tool call names none. Unset: the API picks the token's first project. */
let DEFAULT_PROJECT_ID = process.env.TRACEIQ_PROJECT_ID?.trim() || undefined;
const DEFAULT_TIMEOUT_MS = Number(process.env.TRACEIQ_MCP_TIMEOUT_MS ?? 30_000);
const DEFAULT_RETRIES = Number(process.env.TRACEIQ_MCP_RETRIES ?? 2);

function defaultDashboardUrl(apiUrl: string): string {
  try {
    const url = new URL(apiUrl);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return `${url.protocol}//${url.hostname}:3000`;
    url.hostname = url.hostname.replace(/^api\./, '');
    url.port = '';
    url.pathname = '';
    return url.toString();
  } catch {
    return 'https://traceiq.run';
  }
}

/**
 * The token for the current request. Over stdio there is one user and TRACEIQ_API_KEY is it;
 * the HTTP server runs each request inside withToken() with that caller's bearer token.
 */
const tokenContext = new AsyncLocalStorage<string>();

export function withToken<T>(token: string, run: () => T): T {
  return tokenContext.run(token, run);
}

export function currentToken(): string | undefined {
  return tokenContext.getStore() ?? API_KEY;
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(message: string, status = 0, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export interface RequestOptions {
  query?: Record<string, unknown>;
  body?: unknown;
  timeoutMs?: number;
  retries?: number;
}

/**
 * Centralized HTTP client for the TraceIQ dashboard API.
 *
 * One place owns authentication (Bearer PAT), JSON encoding, timeouts,
 * retries with exponential backoff, error normalization, and response
 * parsing. Every tool funnels through this so behaviours stay consistent
 * and future tools are trivial to add.
 */
export async function request<T extends JsonValue = JsonValue>(
  method: HttpMethod,
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const url = buildUrl(path, options.query);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retries = options.retries ?? DEFAULT_RETRIES;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) {
      await sleep(backoff(attempt));
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${currentToken()}`,
          ...(options.body !== undefined ? { 'content-type': 'application/json' } : {})
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal
      });

      const text = await response.text();
      const data = text ? safeJson(text) : null;

      if (!response.ok) {
        const message = extractErrorMessage(data, response.status);
        if (!isRetryable(response.status)) {
          throw new ApiError(message, response.status, data);
        }
        // Retryable server/rate-limit status — fall through to retry.
        lastError = new ApiError(message, response.status, data);
        continue;
      }

      return data as T;
    } catch (error) {
      if (error instanceof ApiError) {
        // Non-retryable 4xx surfaced by the block above.
        throw error;
      }
      const aborted = error instanceof DOMException && error.name === 'AbortError';
      if (attempt < retries) {
        lastError = new ApiError(
          aborted ? `TraceIQ request timed out after ${timeoutMs}ms.` : `TraceIQ request failed: ${messageOf(error)}`
        );
        continue;
      }
      throw lastError ?? error;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new Error('TraceIQ request failed.');
}

function isRetryable(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function backoff(attempt: number): number {
  return Math.min(250 * 2 ** (attempt - 1), 4_000);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractErrorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object' && !Array.isArray(data) && typeof (data as JsonObject).message === 'string') {
    return (data as JsonObject).message as string;
  }
  return `TraceIQ API request failed with HTTP ${status}.`;
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'unknown error';
}

function buildUrl(path: string, query?: Record<string, unknown>): URL {
  const url = new URL(`${API_URL}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null) continue;
    url.searchParams.set(key, String(value));
  }
  return url;
}

function safeJson(text: string): JsonValue {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

/** What the TraceIQ CLI saves after `npx traceiq-cli` or `traceiq login` (see traceiq-cli's config.ts). */
export interface CliLogin {
  apiUrl?: string;
  dashboardUrl?: string;
  token?: string;
  projectId?: string;
}

export function cliConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(env.TRACEIQ_CONFIG_DIR?.trim() || path.join(os.homedir(), '.traceiq'), 'config.json');
}

export function readCliLogin(env: NodeJS.ProcessEnv = process.env): CliLogin {
  try {
    const parsed = JSON.parse(readFileSync(cliConfigPath(env), 'utf8'));
    return parsed && typeof parsed === 'object' ? (parsed as CliLogin) : {};
  } catch {
    return {};
  }
}

export interface StdioCredentials {
  apiKey?: string;
  apiUrl: string;
  dashboardUrl: string;
  defaultProjectId?: string;
  source: 'env' | 'cli-login' | 'none';
}

/**
 * Credentials for the local (stdio) server. TRACEIQ_API_KEY wins; without it, the login the
 * TraceIQ CLI saved is used, with its API and project, so nobody has to copy a token.
 * Environment variables still override the API URL, dashboard and project.
 */
export function resolveStdioCredentials(env: NodeJS.ProcessEnv, login: CliLogin): StdioCredentials {
  const envKey = env.TRACEIQ_API_KEY?.trim();
  const fromLogin = !envKey && Boolean(login.token);
  const apiUrl = (env.TRACEIQ_API_URL ?? (fromLogin ? login.apiUrl ?? 'https://api.traceiq.run' : 'http://localhost:4000')).replace(/\/$/, '');
  return {
    apiKey: envKey || (fromLogin ? login.token : undefined),
    apiUrl,
    dashboardUrl: (env.TRACEIQ_DASHBOARD_URL ?? (fromLogin ? login.dashboardUrl : undefined) ?? defaultDashboardUrl(apiUrl)).replace(/\/$/, ''),
    defaultProjectId: env.TRACEIQ_PROJECT_ID?.trim() || (fromLogin ? login.projectId : undefined) || undefined,
    source: envKey ? 'env' : fromLogin ? 'cli-login' : 'none'
  };
}

/**
 * Stdio only: falls back to the TraceIQ CLI's saved login when TRACEIQ_API_KEY is unset.
 * The HTTP server never calls this; it uses each caller's own token.
 */
export function useCliLogin(env: NodeJS.ProcessEnv = process.env): StdioCredentials['source'] {
  if (env.TRACEIQ_API_KEY?.trim()) return 'env';
  const resolved = resolveStdioCredentials(env, readCliLogin(env));
  if (resolved.source !== 'cli-login') return resolved.source;
  API_KEY = resolved.apiKey;
  API_URL = resolved.apiUrl;
  DASHBOARD_URL = resolved.dashboardUrl;
  DEFAULT_PROJECT_ID = resolved.defaultProjectId;
  return resolved.source;
}

export function ensureConfigured(): void {
  if (!API_KEY) {
    throw new Error(
      'No TraceIQ token. Run `npx traceiq-cli login` (or the setup wizard, `npx traceiq-cli`) once, ' +
        'or set TRACEIQ_API_KEY to a personal access token.'
    );
  }
}

export { API_KEY, API_URL, DASHBOARD_URL, DEFAULT_PROJECT_ID };