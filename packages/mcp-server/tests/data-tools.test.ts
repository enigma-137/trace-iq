import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmationMessage } from '../src/confirmations.js';
import { dataTools, EXPORT_TOOL_MAX_ROWS, IMPORT_TOOL_MAX_EVENTS } from '../src/data-tools.js';
import { dashboardLink } from '../src/links.js';
import { MCP_SCOPES } from '../src/scopes.js';
import { createServer } from '../src/server.js';
import { tools } from '../src/tools.js';
import { JsonObject } from '../src/types.js';
import { validateArgs } from '../src/validate.js';

const tool = (name: string) => {
  const found = tools.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`no tool ${name}`);
  return found;
};

const call = async (name: string, args: JsonObject = {}) => tool(name).handler(validateArgs(tool(name).schema, args));

interface Call {
  method: string;
  url: URL;
  body: unknown;
}

function stubApi(body: unknown = { ok: true }) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? 'GET', url: new URL(String(input)), body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(body), { status: 200 });
    })
  );
  return calls;
}

async function connect(elicit: (message: string) => { action: 'accept' | 'decline' | 'cancel'; content?: Record<string, unknown> }) {
  const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities: { elicitation: { form: {} } } });
  client.setRequestHandler(ElicitRequestSchema, async (request) => elicit(String(request.params.message)));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer().connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

const sampleEvents = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ eventName: 'signup', timestamp: '2026-12-01T00:00:00Z', userId: `u${i}` }));

afterEach(() => vi.unstubAllGlobals());

describe('export and import tools', () => {
  it('are registered with their scopes, which the remote server asks for', () => {
    const names = new Set(tools.map((candidate) => candidate.name));
    for (const data of dataTools) expect(names).toContain(data.name);
    expect(tool('export_events').requiredScopes).toEqual(['exports:read']);
    expect(tool('email_export').requiredScopes).toEqual(['exports:read']);
    for (const name of ['import_events', 'list_import_jobs', 'cancel_import_job']) expect(tool(name).requiredScopes).toEqual(['imports:write']);
    expect(MCP_SCOPES).toEqual(expect.arrayContaining(['exports:read', 'imports:write']));
  });

  it('marks reads read-only and changes not', () => {
    expect(tool('export_events').annotations.readOnlyHint).toBe(true);
    expect(tool('list_import_jobs').annotations.readOnlyHint).toBe(true);
    for (const name of ['email_export', 'import_events', 'cancel_import_job']) expect(tool(name).annotations.readOnlyHint, name).toBe(false);
  });

  it('link to the export and import pages', () => {
    expect(dashboardLink('export_events', { projectId: 'p1' }, {}, 'https://app.example')).toBe('https://app.example/dashboard/export?projectId=p1');
    expect(dashboardLink('import_events', {}, {}, 'https://app.example')).toBe('https://app.example/dashboard/import');
  });
});

describe('export_events', () => {
  it('sends the range and a default limit of 100', async () => {
    const calls = stubApi({ count: 0, events: [] });
    await call('export_events', { from: '2026-12-01', to: '2026-12-08', event: 'signup', projectId: 'p1' });
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url.pathname).toBe('/v1/dashboard/export/events');
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ projectId: 'p1', from: '2026-12-01', to: '2026-12-08', event: 'signup', limit: '100' });
  });

  it('caps the limit so an export cannot flood the context', async () => {
    const calls = stubApi({ events: [] });
    await call('export_events', { limit: 1_000_000 });
    expect(calls[0].url.searchParams.get('limit')).toBe(String(EXPORT_TOOL_MAX_ROWS));
  });

  it('keeps every row it asked for', async () => {
    const events = Array.from({ length: 600 }, (_, i) => ({ eventName: 'e', id: i }));
    stubApi({ count: 600, truncated: false, events });
    const result = (await call('export_events', { limit: 600 })) as { events: unknown[] };
    expect(result.events).toHaveLength(600);
  });

  it('rejects bad dates and limits before calling the API', async () => {
    const calls = stubApi();
    await expect(call('export_events', { from: 'last tuesday' })).rejects.toThrow('"from" must be an ISO date');
    await expect(call('export_events', { limit: 0 })).rejects.toThrow('"limit" must be a positive number');
    expect(calls).toHaveLength(0);
  });
});

describe('email_export', () => {
  it('posts the range, format and recipient', async () => {
    const calls = stubApi({ success: true });
    await call('email_export', { from: '2026-12-01', format: 'json', recipientEmail: ' team@example.com ', limit: 20_000 });
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url.pathname).toBe('/v1/dashboard/export/email');
    expect(calls[0].body).toEqual({ from: '2026-12-01', format: 'json', recipientEmail: 'team@example.com', limit: 20_000 });
  });

  it('asks to confirm only when sending to someone else', () => {
    expect(confirmationMessage('email_export', {})).toBeNull();
    expect(confirmationMessage('email_export', { recipientEmail: 'someone@example.com' })).toContain('someone@example.com');
  });
});

describe('import_events', () => {
  it('posts the batch and format', async () => {
    const calls = stubApi({ read: 2, imported: 2, skipped: 0, rejected: 0 });
    await call('import_events', { format: 'traceiq', events: sampleEvents(2), projectId: 'p1' });
    expect(calls[0].method).toBe('POST');
    expect(calls[0].url.pathname).toBe('/v1/dashboard/import/events');
    expect(calls[0].body).toEqual({ format: 'traceiq', events: sampleEvents(2), projectId: 'p1' });
  });

  it('refuses empty, oversized and malformed batches', async () => {
    const calls = stubApi();
    await expect(call('import_events', { format: 'traceiq', events: [] })).rejects.toThrow('non-empty array');
    await expect(call('import_events', { format: 'traceiq', events: sampleEvents(IMPORT_TOOL_MAX_EVENTS + 1) })).rejects.toThrow(
      `at most ${IMPORT_TOOL_MAX_EVENTS} events`
    );
    await expect(call('import_events', { format: 'traceiq', events: ['signup'] })).rejects.toThrow('events[0] must be an object');
    await expect(call('import_events', { format: 'csv', events: sampleEvents(1) })).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  it('asks the user first, over MCP, and imports nothing if they decline', async () => {
    const calls = stubApi();
    const messages: string[] = [];
    const client = await connect((message) => {
      messages.push(message);
      return { action: 'decline' };
    });
    const result = await client.callTool({ name: 'import_events', arguments: { format: 'traceiq', events: sampleEvents(3), projectId: 'p1' } });
    expect(messages[0]).toContain('Import 3 traceiq events into project "p1"');
    expect(result.structuredContent).toMatchObject({ cancelled: true });
    expect(calls).toHaveLength(0);
  });
});

describe('import jobs', () => {
  it('lists jobs for the project', async () => {
    const calls = stubApi({ jobs: [] });
    await call('list_import_jobs', { projectId: 'p1' });
    expect(calls[0].method).toBe('GET');
    expect(calls[0].url.pathname).toBe('/v1/dashboard/import/jobs');
    expect(calls[0].url.searchParams.get('projectId')).toBe('p1');
  });

  it('cancels a job once confirmed', async () => {
    const calls = stubApi({ job: { id: 'job 1', status: 'cancelling' } });
    const messages: string[] = [];
    const client = await connect((message) => {
      messages.push(message);
      return { action: 'accept', content: { confirm: true } };
    });
    await client.callTool({ name: 'cancel_import_job', arguments: { jobId: 'job 1', projectId: 'p1' } });
    expect(messages[0]).toContain('Stop import job "job 1"');
    expect(calls.map((entry) => `${entry.method} ${entry.url.pathname}${entry.url.search}`)).toEqual([
      'POST /v1/dashboard/import/jobs/job%201/cancel?projectId=p1'
    ]);
  });
});
