import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BriefsService } from '../src/modules/briefs/briefs.service';
import { DISCORD_MAX_LENGTH, buildDiscordAlertMessage, buildDiscordBriefMessage, escapeDiscord } from '../src/modules/briefs/briefs.util';
import { DiscordClient, isDiscordWebhookUrl } from '../src/modules/briefs/discord.client';
import { mockDatabase } from './helpers/mock-db';

const user = { id: 'usr_1', email: 'a@b.co', authMethod: 'session' };
const webhookUrl = 'https://discord.com/api/webhooks/111222333/secret_token-abc';
const install = { webhookUrl, channelId: '99887766554321', webhookName: 'TraceIQ' };
const discordChannel = {
  id: 'brc_d1',
  projectId: 'proj_1',
  kind: 'discord',
  chatId: install.channelId,
  chatName: 'TraceIQ (channel …4321)',
  enabled: true,
  sendHour: 8,
  timezone: 'UTC',
  lastSentOn: null,
  lastError: null
};
const facts = {
  eventsToday: 120,
  eventsYesterday: 100,
  deltaPct: 20,
  uniquesToday: 40,
  topEvent: null,
  topCountry: null,
  topDevice: null,
  activeNow: 0,
  lastEventAt: null
};
const alertUrl = 'https://traceiq.run/dashboard/alerts';

describe('Discord messages', () => {
  it('writes the brief in Discord markdown and escapes the project name', () => {
    const message = buildDiscordBriefMessage({
      projectName: 'my_app *beta*',
      narrative: 'Up 20% today.',
      facts,
      revenue: { total: 7000, transactions: 2, failed: 1, currency: 'NGN' },
      dashboardUrl: 'https://traceiq.run/dashboard'
    });
    expect(message).toContain('**my\\_app \\*beta\\*** · your daily brief');
    expect(message).toContain('Revenue: ₦7,000 · 2 paid · 1 failed');
    expect(message).toContain('[Open TraceIQ](https://traceiq.run/dashboard)');
  });

  it('shows event names, links, mentions and headings as plain text', () => {
    expect(escapeDiscord('payment_failed')).toBe('payment\\_failed');
    expect(escapeDiscord('[click](https://evil.test)')).toBe('\\[click\\](https://evil.test)');
    expect(escapeDiscord('<@123>')).toBe('\\<@123\\>');
    expect(escapeDiscord('# big\n-# small')).toBe('\\# big\n\\-# small');
  });

  it('shortens a long message to fit Discord but keeps the link', () => {
    for (const text of ['a'.repeat(5000), '_'.repeat(5000), '😀'.repeat(2500)]) {
      const alert = buildDiscordAlertMessage({ name: 'n_'.repeat(400), message: text, alertUrl });
      const brief = buildDiscordBriefMessage({ projectName: 'Nuwell', narrative: text, facts, revenue: null, dashboardUrl: alertUrl });
      expect(alert.length).toBeLessThanOrEqual(DISCORD_MAX_LENGTH);
      expect(brief.length).toBeLessThanOrEqual(DISCORD_MAX_LENGTH);
      expect(alert.endsWith(`[Open in TraceIQ](${alertUrl})`)).toBe(true);
      expect(brief.endsWith(`[Open TraceIQ](${alertUrl})`)).toBe(true);
      expect(alert).toContain('…');
      expect(alert.isWellFormed()).toBe(true);
    }
  });
});

describe('DiscordClient', () => {
  const client = new DiscordClient();
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    process.env.DISCORD_CLIENT_ID = 'client-id';
    process.env.DISCORD_CLIENT_SECRET = 'client-secret';
    delete process.env.DISCORD_REDIRECT_URL;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.DISCORD_CLIENT_ID;
    delete process.env.DISCORD_CLIENT_SECRET;
  });

  it('only accepts real Discord webhook URLs', () => {
    expect(isDiscordWebhookUrl(webhookUrl)).toBe(true);
    expect(isDiscordWebhookUrl('https://discord.com/api/v10/webhooks/1/x')).toBe(true);
    expect(isDiscordWebhookUrl('http://discord.com/api/webhooks/1/x')).toBe(false);
    expect(isDiscordWebhookUrl('https://discord.com.evil.test/api/webhooks/1/x')).toBe(false);
    expect(isDiscordWebhookUrl('https://discord.com:8443/api/webhooks/1/x')).toBe(false);
    expect(isDiscordWebhookUrl('https://discord.com/api/users/@me')).toBe(false);
    expect(isDiscordWebhookUrl(undefined)).toBe(false);
  });

  it('builds the Add to Discord URL with the webhook scope, redirect and our state', () => {
    const url = new URL(client.authorizeUrl('state-123'));
    expect(url.origin + url.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'client-id',
      response_type: 'code',
      scope: 'webhook.incoming',
      redirect_uri: 'https://api.traceiq.run/v1/integrations/discord/callback',
      state: 'state-123'
    });
    expect(client.isConfigured).toBe(true);
    delete process.env.DISCORD_CLIENT_SECRET;
    expect(client.isConfigured).toBe(false);
  });

  it('exchanges the code for the channel webhook', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ access_token: 't', webhook: { url: webhookUrl, channel_id: install.channelId, name: 'TraceIQ' } })
    });
    expect(await client.exchangeCode('abc')).toEqual({ install });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://discord.com/api/oauth2/token');
    expect(init.body.get('grant_type')).toBe('authorization_code');
    expect(init.body.get('code')).toBe('abc');
  });

  it('rejects an exchange that returns an error or a webhook on another host', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'invalid_grant' }) });
    expect(await client.exchangeCode('abc')).toEqual({ error: 'invalid_grant' });

    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ webhook: { url: 'https://evil.test/hook', channel_id: '1' } }) });
    expect(await client.exchangeCode('abc')).toEqual({ error: 'invalid_response' });

    fetchMock.mockRejectedValueOnce(new Error('boom'));
    expect(await client.exchangeCode('abc')).toEqual({ error: 'network_error' });
  });

  it('never lets a message ping anyone, whatever the text says', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 204 });
    expect(await client.sendMessage(webhookUrl, '@everyone hi')).toEqual({ ok: true, status: 204, permanent: false });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      content: '@everyone hi',
      avatar_url: 'https://traceiq.run/brand/logo-white.png',
      allowed_mentions: { parse: [] },
      flags: 4
    });
  });

  it('uses a logo that the dashboard really serves', () => {
    expect(existsSync(join(__dirname, '../../dashboard/public/brand/logo-white.png'))).toBe(true);
  });

  it('treats a deleted webhook as permanent and rate limits as temporary', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({ message: 'Unknown Webhook', code: 10015 }) });
    expect(await client.sendMessage(webhookUrl, 'hi')).toMatchObject({ ok: false, permanent: true, description: 'Unknown Webhook' });

    fetchMock.mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({ message: 'You are being rate limited.' }) });
    expect(await client.sendMessage(webhookUrl, 'hi')).toMatchObject({ ok: false, permanent: false });

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await client.sendMessage(webhookUrl, 'hi')).toMatchObject({ ok: false, permanent: false });
  });

  it('never posts to a URL that is not a Discord webhook', async () => {
    expect(await client.sendMessage('https://evil.test/steal', 'hi')).toMatchObject({ ok: false, permanent: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('BriefsService with Discord', () => {
  const telegram = { isConfigured: false, sendMessage: vi.fn() };
  const slack = { isConfigured: false, sendMessage: vi.fn() };
  const discord = {
    isConfigured: true,
    authorizeUrl: vi.fn((state: string) => `https://discord.com/oauth2/authorize?state=${state}`),
    exchangeCode: vi.fn(),
    sendMessage: vi.fn()
  };
  const insights = { getProjectStory: vi.fn() };
  const projects = { requireWritableProject: vi.fn(), requireActiveProject: vi.fn() };
  const entitlements = { getSnapshot: vi.fn().mockResolvedValue({ plan: 'pro' }) };
  const unused = { rows: [], rowCount: 0 };

  beforeEach(() => {
    slack.sendMessage.mockReset();
    discord.isConfigured = true;
    discord.exchangeCode.mockReset().mockResolvedValue({ install });
    discord.sendMessage.mockReset().mockResolvedValue({ ok: true, status: 204, permanent: false });
    insights.getProjectStory.mockReset().mockResolvedValue({ facts, narrative: 'All good.' });
    projects.requireWritableProject.mockReset().mockResolvedValue({ id: 'proj_1', name: 'Nuwell' });
    projects.requireActiveProject.mockReset().mockResolvedValue({ id: 'proj_1', name: 'Nuwell' });
  });
  afterEach(() => vi.useRealTimers());

  function service(onQuery: Parameters<typeof mockDatabase>[0]) {
    const db = mockDatabase(onQuery);
    return {
      db,
      service: new BriefsService(
        db as never,
        projects as never,
        insights as never,
        telegram as never,
        slack as never,
        discord as never,
        { isConfigured: false } as never,
        {} as never,
        entitlements as never
      )
    };
  }

  const connected = (text: string) => {
    if (/DELETE FROM brief_link_codes/.test(text)) {
      return {
        rows: [{ projectId: 'proj_1', userId: 'usr_1', timezone: 'Africa/Lagos', expiresAt: new Date(Date.now() + 60_000).toISOString() }],
        rowCount: 1
      };
    }
    if (/INSERT INTO brief_channels/.test(text)) return { rows: [discordChannel], rowCount: 1 };
    if (/SELECT webhook_url/.test(text)) return { rows: [{ webhookUrl }], rowCount: 1 };
    if (/FROM projects WHERE id/.test(text)) return { rows: [{ id: 'proj_1', name: 'Nuwell', organizationId: 'org_1' }], rowCount: 1 };
    return unused;
  };

  it('makes a link whose code is stored only as a hash, and refuses when Discord is off', async () => {
    const { db, service: s } = service(() => unused);
    const link = await s.createDiscordLink(user as never, 'proj_1', 'Africa/Lagos', 'integrations');
    const state = new URL(link.url).searchParams.get('state') as string;
    expect(state).toMatch(/\.integrations$/);
    const insert = db.queryCalls(/INSERT INTO brief_link_codes/)[0];
    expect(insert.values[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(insert.values[3]).toBe('discord');

    discord.isConfigured = false;
    await expect(s.createDiscordLink(user as never, 'proj_1')).rejects.toThrow('Discord is not set up');
  });

  it('connects a channel when Discord redirects back, then sends a first brief to it', async () => {
    const { db, service: s } = service(connected);
    expect(await s.finishDiscordInstall({ code: 'c', state: 'abc.integrations' })).toMatch(/\/dashboard\/settings\/integrations\?discord=connected$/);

    // A Slack or Telegram code can never complete a Discord install.
    expect(db.queryCalls(/DELETE FROM brief_link_codes/)[0].values[1]).toBe('discord');
    const { values } = db.queryCalls(/INSERT INTO brief_channels/)[0];
    expect(values.slice(1, 6)).toEqual(['proj_1', 'discord', install.channelId, 'TraceIQ (channel …4321)', webhookUrl]);
    expect(discord.sendMessage).toHaveBeenCalledWith(webhookUrl, expect.stringContaining('**Nuwell** · your daily brief'));
    expect(slack.sendMessage).not.toHaveBeenCalled();
  });

  it('sends the person back with a reason when the link expired, was cancelled, or Discord refuses', async () => {
    const { service: s } = service(() => unused);
    expect(await s.finishDiscordInstall({ code: 'c', state: 'old' })).toMatch(/alerts\?tab=brief&discord=expired$/);
    expect(discord.exchangeCode).not.toHaveBeenCalled();
    expect(await s.finishDiscordInstall({ error: 'access_denied' })).toMatch(/discord=cancelled$/);

    discord.exchangeCode.mockResolvedValue({ error: 'invalid_grant' });
    const refused = service(connected);
    expect(await refused.service.finishDiscordInstall({ code: 'c', state: 's' })).toMatch(/discord=error$/);
    expect(refused.db.queryCalls(/INSERT INTO brief_channels/)).toHaveLength(0);
  });

  it('includes Discord channels in the scheduled run', async () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-31T09:00:00Z'));
    const { db, service: s } = service((text) => {
      if (/FROM brief_channels WHERE enabled/.test(text)) return { rows: [discordChannel], rowCount: 1 };
      if (/UPDATE brief_channels SET last_sent_on/.test(text)) return { rows: [], rowCount: 1 };
      return connected(text);
    });
    expect(await s.sendDueBriefs()).toBe(1);
    expect(db.queryCalls(/FROM brief_channels WHERE enabled/)[0].text).toContain("'discord'");
    expect(discord.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('says in the overview whether Discord is set up, without returning a webhook URL', async () => {
    const { db, service: s } = service(() => ({ rows: [discordChannel], rowCount: 1 }));
    expect((await s.getOverview(user as never, 'proj_1')).discord).toEqual({ configured: true });
    expect(db.calls[0].text).not.toContain('webhook_url');
  });
});
