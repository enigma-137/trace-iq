import { afterEach, describe, expect, it, vi } from 'vitest';
import { confirmationMessage } from '../src/confirmations.js';
import { dashboardLink } from '../src/links.js';
import { tools } from '../src/tools.js';
import { JsonObject } from '../src/types.js';
import { validateArgs } from '../src/validate.js';

const call = async (name: string, args: JsonObject = {}) => {
  const tool = tools.find((candidate) => candidate.name === name)!;
  return (await tool.handler(validateArgs(tool.schema, args))) as JsonObject;
};

function stubApi(respond: (method: string, path: string) => { status?: number; body: unknown }) {
  const calls: string[] = [];
  const bodies: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    calls.push(`${method} ${url.pathname}${url.search}`);
    bodies.push(init?.body ? JSON.parse(String(init.body)) : undefined);
    const { status = 200, body } = respond(method, url.pathname);
    return new Response(JSON.stringify(body), { status });
  }));
  return { calls, bodies };
}

afterEach(() => vi.unstubAllGlobals());

describe('chat channel tools', () => {
  it('returns the whole link and what the user does next', async () => {
    const url = `https://discord.com/oauth2/authorize?state=${'x'.repeat(600)}`;
    const { calls, bodies } = stubApi(() => ({ status: 201, body: { url, expiresAt: '2027-01-01T00:15:00Z' } }));
    const result = await call('connect_chat_channel', { service: 'discord', timezone: 'Africa/Lagos', projectId: 'p1' });
    expect(calls).toEqual(['POST /v1/dashboard/briefs/discord/link']);
    expect(bodies[0]).toEqual({ timezone: 'Africa/Lagos', projectId: 'p1' });
    expect(result.url).toBe(url);
    expect(result.nextStep).toContain('Manage Webhooks');
  });

  it('connects WhatsApp with a link the user sends a message from', async () => {
    const { calls } = stubApi(() => ({ status: 201, body: { url: 'https://wa.me/2348000000000?text=connect%20abc' } }));
    const result = await call('connect_chat_channel', { service: 'whatsapp' });
    expect(calls).toEqual(['POST /v1/dashboard/briefs/whatsapp/link']);
    expect(result.nextStep).toContain('already typed');
  });

  it('refuses a service TraceIQ does not support', async () => {
    const { calls } = stubApi(() => ({ body: {} }));
    await expect(call('connect_chat_channel', { service: 'teams' })).rejects.toThrow('"service" must be one of');
    expect(calls).toHaveLength(0);
  });

  it('sends only the settings given, and needs at least one', async () => {
    const { calls, bodies } = stubApi(() => ({ body: { id: 'brc/1', enabled: false } }));
    await call('update_chat_channel', { channelId: 'brc/1', enabled: false });
    await call('update_chat_channel', { channelId: 'brc/1', sendHour: 0 });
    expect(calls[0]).toBe('PUT /v1/dashboard/briefs/channels/brc%2F1');
    expect(bodies).toEqual([{ enabled: false }, { sendHour: 0 }]);
    await expect(call('update_chat_channel', { channelId: 'brc_1' })).rejects.toThrow('at least one');
    expect(calls).toHaveLength(2);
  });

  it('never retries sending a brief, so it cannot be posted twice', async () => {
    const { calls } = stubApi(() => ({ status: 502, body: { message: 'Bad gateway' } }));
    await expect(call('send_brief_now', { channelId: 'brc_1' })).rejects.toThrow('Bad gateway');
    expect(calls).toEqual(['POST /v1/dashboard/briefs/channels/brc_1/test']);
  });

  it('confirms what sends data out or stops it, but not a new send hour', () => {
    expect(confirmationMessage('connect_chat_channel', { service: 'slack' })).toContain('connect Slack to your default project');
    expect(confirmationMessage('update_chat_channel', { channelId: 'brc_1', enabled: true })).toContain('Turn on chat channel "brc_1"');
    expect(confirmationMessage('update_chat_channel', { channelId: 'brc_1', enabled: false })).toContain('every alert');
    expect(confirmationMessage('update_chat_channel', { channelId: 'brc_1', sendHour: 9 })).toBeNull();
    expect(confirmationMessage('send_brief_now', { channelId: 'brc_1' })).toContain('"brc_1" now');
  });

  it('links to the Daily brief tab', () => {
    expect(dashboardLink('list_chat_channels', { projectId: 'p1' }, {}, 'https://traceiq.run')).toBe(
      'https://traceiq.run/dashboard/alerts?tab=brief&projectId=p1'
    );
  });
});

describe('create_alert on a paused channel', () => {
  const alert = { name: 'Signups', eventName: 'signup', threshold: 1, chatChannelIds: ['brc_1', 'brc_2'], projectId: 'p1' };
  const chatChannels = [
    { id: 'brc_1', name: '#ops', enabled: false },
    { id: 'brc_2', name: '#dev', enabled: true },
    { id: 'brc_3', name: '#other', enabled: false }
  ];

  it('names only the chosen channels that are paused', async () => {
    const { calls } = stubApi((method) => ({ body: method === 'POST' ? { id: 'alt_1' } : { chatChannels } }));
    const result = await call('create_alert', alert);
    expect(calls).toEqual(['POST /v1/dashboard/alerts', 'GET /v1/dashboard/alerts?projectId=p1']);
    expect(result.id).toBe('alt_1');
    expect(result.warning).toContain('will not get it: #ops.');
  });

  it('says nothing when every chosen channel is on', async () => {
    stubApi((method) => ({ body: method === 'POST' ? { id: 'alt_1' } : { chatChannels } }));
    expect(await call('create_alert', { ...alert, chatChannelIds: ['brc_2'] })).toEqual({ id: 'alt_1' });
  });

  it('still reports the alert as created when the channels cannot be read', async () => {
    stubApi((method) => (method === 'POST' ? { body: { id: 'alt_1' } } : { status: 403, body: { message: 'No scope' } }));
    expect(await call('create_alert', alert)).toEqual({ id: 'alt_1' });
  });
});
