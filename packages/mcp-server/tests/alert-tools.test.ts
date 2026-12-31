import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmationMessage } from '../src/confirmations.js';
import { createServer } from '../src/server.js';
import { tools } from '../src/tools.js';
import { JsonObject } from '../src/types.js';
import { validateArgs } from '../src/validate.js';

const createAlert = tools.find((tool) => tool.name === 'create_alert')!;
const call = async (args: JsonObject) => createAlert.handler(validateArgs(createAlert.schema, args));

function stubApi() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? 'GET', path: new URL(String(input)).pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify({ id: 'alt_1', name: 'Signups drop' }), { status: 201 });
    })
  );
  return calls;
}

async function connect(confirm: boolean) {
  const messages: string[] = [];
  const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities: { elicitation: { form: {} } } });
  client.setRequestHandler(ElicitRequestSchema, async (request) => {
    messages.push(String(request.params.message));
    return confirm ? { action: 'accept' as const, content: { confirm: true } } : { action: 'decline' as const };
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer().connect(serverTransport), client.connect(clientTransport)]);
  return { client, messages };
}

const base = { name: 'Signups drop', eventName: 'signup', threshold: 20, condition: 'drops_by', projectId: 'p1' };

afterEach(() => vi.unstubAllGlobals());

describe('create_alert', () => {
  it('posts every destination, trimmed and without blanks', async () => {
    const calls = stubApi();
    await call({
      ...base,
      emailRecipients: [' ops@example.com ', ''],
      webhookUrl: ' https://hooks.example.com/traceiq ',
      notificationGroupIds: ['grp_1'],
      chatChannelIds: ['brc_1']
    });
    // After the POST it only reads the channels, to warn about a paused one.
    expect(calls.slice(1).map((entry) => entry.method)).toEqual(['GET']);
    expect(calls.slice(0, 1)).toEqual([
      {
        method: 'POST',
        path: '/v1/dashboard/alerts',
        body: {
          ...base,
          measure: 'count',
          windowHours: 24,
          emailRecipients: ['ops@example.com'],
          webhookUrl: 'https://hooks.example.com/traceiq',
          notificationGroupIds: ['grp_1'],
          chatChannelIds: ['brc_1']
        }
      }
    ]);
  });

  it('refuses an alert with no usable destination, and says where to find one', async () => {
    const calls = stubApi();
    await expect(call(base)).rejects.toThrow(/at least one destination.*list_alerts/);
    await expect(call({ ...base, emailRecipients: [' '], webhookUrl: ' ', chatChannelIds: [] })).rejects.toThrow('at least one destination');
    expect(calls).toHaveLength(0);
  });

  it('names every destination in the confirmation', () => {
    const message = confirmationMessage('create_alert', {
      ...base,
      emailRecipients: ['ops@example.com', 'cto@example.com'],
      webhookUrl: 'https://hooks.example.com/traceiq',
      notificationGroupIds: ['grp_1'],
      chatChannelIds: ['brc_1', 'brc_2']
    });
    expect(message).toContain('Create alert "Signups drop" on event "signup"');
    expect(message).toContain(
      'email ops@example.com, cto@example.com; webhook https://hooks.example.com/traceiq; notification group "grp_1"; chat channel "brc_1", "brc_2"'
    );
    expect(confirmationMessage('create_alert', base)).toBeNull(); // the tool refuses it, so there is nothing to confirm
  });

  it('needs an event and a threshold for a metric alert', async () => {
    const calls = stubApi();
    const destination = { emailRecipients: ['ops@example.com'] };
    await expect(call({ name: 'x', threshold: 1, ...destination })).rejects.toThrow('"eventName"');
    await expect(call({ name: 'x', eventName: 'signup', ...destination })).rejects.toThrow('"threshold"');
    expect(confirmationMessage('create_alert', { name: 'x', ...destination })).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('creates a security alert without event fields, at high severity by default', async () => {
    const calls = stubApi();
    const security = { kind: 'security', name: 'Findings', emailRecipients: ['ops@example.com'] };
    await call(security);
    await call({ ...security, minSeverity: 'low' });
    expect(calls.map((entry) => entry.body)).toEqual([
      { ...security, minSeverity: 'high' },
      { ...security, minSeverity: 'low' }
    ]);
    await expect(call({ ...security, minSeverity: 'urgent' })).rejects.toThrow('"minSeverity" must be one of');
    await expect(call({ kind: 'security', name: 'Findings' })).rejects.toThrow('at least one destination');
  });

  it('says a security alert sends findings, and from which severity', () => {
    const message = confirmationMessage('create_alert', { kind: 'security', name: 'Findings', webhookUrl: 'https://hooks.example.com/x' });
    expect(message).toContain('high severity or higher');
    expect(message).toContain('https://hooks.example.com/x');
    expect(message).toContain('security findings and their endpoints go there');
  });

  it('asks over MCP and creates nothing if the user declines', async () => {
    const calls = stubApi();
    const { client, messages } = await connect(false);
    const result = await client.callTool({ name: 'create_alert', arguments: { ...base, webhookUrl: 'https://hooks.example.com/x' } });
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('https://hooks.example.com/x');
    expect(result.structuredContent).toMatchObject({ cancelled: true });
    expect(calls).toHaveLength(0);
  });

  it('creates the alert once confirmed', async () => {
    const calls = stubApi();
    const { client } = await connect(true);
    const result = await client.callTool({ name: 'create_alert', arguments: { ...base, emailRecipients: ['ops@example.com'] } });
    expect(result.isError).toBeFalsy();
    expect(calls.map((entry) => `${entry.method} ${entry.path}`)).toEqual(['POST /v1/dashboard/alerts']);
  });

  it('points to list_alerts for group and channel ids', () => {
    expect(createAlert.description).toContain('list_alerts');
    for (const key of ['notificationGroupIds', 'chatChannelIds']) expect(createAlert.schema.properties[key].description).toContain('list_alerts');
    expect(createAlert.annotations.openWorldHint).toBe(true);
  });
});
