import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BriefsController } from '../src/modules/briefs/briefs.controller';
import { BriefsService } from '../src/modules/briefs/briefs.service';
import { whatsAppAlertValues, whatsAppBriefValues } from '../src/modules/briefs/briefs.util';
import { readWhatsAppWebhook, whatsAppChatName } from '../src/modules/briefs/whatsapp-webhook.util';
import { WhatsAppClient, verifyWhatsAppSignature } from '../src/modules/briefs/whatsapp.client';
import { WHATSAPP_ALERT_TEMPLATE, WHATSAPP_BRIEF_TEMPLATE, WhatsAppSender } from '../src/modules/briefs/whatsapp.sender';
import { affected, mockDatabase, rows } from './helpers/mock-db';

const ENV = {
  WHATSAPP_ACCESS_TOKEN: 'token-1',
  WHATSAPP_PHONE_NUMBER_ID: '1065',
  WHATSAPP_NUMBER: '+234 800 000 0000',
  WHATSAPP_APP_SECRET: 'app-secret',
  WHATSAPP_VERIFY_TOKEN: 'verify-me'
};
const PHONE = '2348012345678';
const USER_ID = 'NG.13491208655302741918';
const code = 'abcdefghijklmnopqrstuvwx';
const user = { id: 'usr_1', email: 'a@b.co', authMethod: 'session' };
const facts = { eventsToday: 120, eventsYesterday: 100, deltaPct: 20, uniquesToday: 40, topEvent: null, topCountry: null, topDevice: null, activeNow: 0, lastEventAt: null };
const ok = { ok: true, status: 200, permanent: false };
const fetchMock = vi.fn();

beforeEach(() => {
  Object.assign(process.env, ENV);
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  for (const key of Object.keys(ENV)) delete process.env[key];
  delete process.env.WHATSAPP_TEMPLATE_LANGUAGE;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

let nextId = 0;
function inbound(text: string, extra: Record<string, unknown> = {}, phoneNumberId = '1065') {
  nextId += 1;
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: phoneNumberId },
              contacts: [{ profile: { name: 'Emmanuel' }, wa_id: PHONE, user_id: USER_ID }],
              messages: [{ id: `wamid.${nextId}`, from: PHONE, from_user_id: USER_ID, type: 'text', text: { body: text }, ...extra }]
            }
          }
        ]
      }
    ]
  };
}

describe('WhatsApp template values', () => {
  const alertUrl = 'https://traceiq.run/dashboard/alerts';

  it('puts an alert on one line, because WhatsApp refuses line breaks and empty values', () => {
    expect(whatsAppAlertValues({ name: ' Checkout\nfailures ', message: 'a\t\tb      c', alertUrl })).toEqual(['Checkout failures', 'a b c']);
    expect(whatsAppAlertValues({ name: '', message: '\n', alertUrl })).toEqual(['-', '-']);
  });

  it('says what the brief covers, with revenue', () => {
    const revenue = { total: 7000, transactions: 2, failed: 1, currency: 'NGN' };
    expect(whatsAppBriefValues({ projectName: 'Nuwell', narrative: 'Up 20% today.', facts, revenue, dashboardUrl: '' })).toEqual([
      'daily',
      'Nuwell',
      'Up 20% today. 120 events · 40 visitors. Revenue: ₦7,000 · 2 paid · 1 failed.'
    ]);
  });

  it('the longest messages still fit the documented templates in WhatsApp’s 1,024 characters', () => {
    const doc = readFileSync(join(__dirname, '../../../docs/integrations-whatsapp.md'), 'utf8').replace(/\r\n/g, '\n');
    const long = '😀word '.repeat(600);
    const cases: Array<[string, string[]]> = [
      [WHATSAPP_ALERT_TEMPLATE, whatsAppAlertValues({ name: long, message: long, alertUrl })],
      [WHATSAPP_BRIEF_TEMPLATE, whatsAppBriefValues({ projectName: long, narrative: long, facts, revenue: null, dashboardUrl: '', cadence: 'weekly' })]
    ];
    for (const [name, values] of cases) {
      const body = new RegExp(`### \`${name}\`\\n\\n\`\`\`text\\n([\\s\\S]*?)\\n\`\`\``).exec(doc)![1];
      expect(new Set(body.match(/\{\{\d\}\}/g))).toEqual(new Set(values.map((_, index) => `{{${index + 1}}}`)));
      expect(body).not.toMatch(/^\{\{|\}\}$/); // Meta refuses a variable at either end.
      const filled = values.reduce((text, value, index) => text.replace(`{{${index + 1}}}`, value), body);
      expect(filled.length).toBeLessThanOrEqual(1024);
      expect(filled.isWellFormed()).toBe(true);
    }
  });
});

describe('WhatsAppClient', () => {
  const client = new WhatsAppClient();

  it('sends a template to a phone number, and to a user id in its own field', async () => {
    await client.sendTemplate(PHONE, 'traceiq_alert', ['A', 'B']);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://graph.facebook.com/v27.0/1065/messages');
    expect(init.headers.authorization).toBe('Bearer token-1');
    expect(JSON.parse(init.body)).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: PHONE,
      type: 'template',
      template: {
        name: 'traceiq_alert',
        language: { code: 'en' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: 'A' }, { type: 'text', text: 'B' }] }]
      }
    });
    await client.sendText(USER_ID, 'hi');
    const second = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(second.recipient).toBe(USER_ID);
    expect(second.to).toBeUndefined();
  });

  it('gives up only on a person who can’t be reached, never because of our own token or template', async () => {
    const refuse = (status: number, errorCode: number) =>
      fetchMock.mockResolvedValueOnce({ ok: false, status, json: async () => ({ error: { code: errorCode, message: 'secret detail' } }) });
    refuse(400, 131026);
    expect(await client.sendText(PHONE, 'x')).toMatchObject({ ok: false, permanent: true });
    for (const [status, errorCode] of [[401, 190], [404, 132001], [400, 131042]]) {
      refuse(status, errorCode);
      const result = await client.sendText(PHONE, 'x');
      expect(result).toMatchObject({ ok: false, permanent: false, final: true });
      expect(result.description).not.toContain('secret detail');
    }
    for (const [status, errorCode] of [[429, 130429], [400, 131056], [500, 131000]]) {
      refuse(status, errorCode);
      const result = await client.sendText(PHONE, 'x');
      expect(result).toMatchObject({ ok: false, permanent: false });
      expect(result.final).toBeUndefined();
    }
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await client.sendText(PHONE, 'x')).toMatchObject({ ok: false, status: 0, permanent: false });
  });

  it('is off, and sends nothing, until every value is set', async () => {
    expect(client.isConfigured).toBe(true);
    delete process.env.WHATSAPP_APP_SECRET;
    expect(client.isConfigured).toBe(false);
    expect(await client.sendText(PHONE, 'x')).toMatchObject({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('WhatsAppSender', () => {
  const entitlements = { getSnapshot: vi.fn() };
  const client = { isConfigured: true, sendTemplate: vi.fn() };
  const alert = { name: 'A', message: 'B', alertUrl: '' };
  beforeEach(() => {
    entitlements.getSnapshot.mockReset().mockResolvedValue({ plan: 'pro' });
    client.sendTemplate.mockReset().mockResolvedValue(ok);
  });

  function sender(hasRoom = true) {
    const db = mockDatabase((text) => {
      if (/INSERT INTO whatsapp_usage_monthly/.test(text)) return rows(hasRoom ? [{ organizationId: 'org_1', periodStart: '2027-01-01' }] : []);
      return rows([{ organizationId: 'org_1' }]);
    });
    return { db, sender: new WhatsAppSender(db as never, entitlements as never, client as never) };
  }

  it('counts each message against the plan’s limit, with none for self-hosted', async () => {
    for (const [plan, limit] of [['free', 30], ['pro', 300], ['self_hosted', null]]) {
      entitlements.getSnapshot.mockResolvedValue({ plan });
      const { db, sender: s } = sender();
      expect(await s.sendAlert('proj_1', PHONE, alert)).toEqual(ok);
      expect(db.queryCalls(/INSERT INTO whatsapp_usage_monthly/)[0].values).toEqual(['proj_1', limit]);
    }
    expect(client.sendTemplate).toHaveBeenLastCalledWith(PHONE, WHATSAPP_ALERT_TEMPLATE, ['A', 'B']);
  });

  it('sends nothing once the limit is reached, and says so', async () => {
    const result = await sender(false).sender.sendAlert('proj_1', PHONE, alert);
    expect(result).toMatchObject({ ok: false, permanent: false, final: true });
    expect(result.description).toContain('limit of 300');
    expect(client.sendTemplate).not.toHaveBeenCalled();
  });

  it('gives back a refused message, but not one that may have been sent', async () => {
    client.sendTemplate.mockResolvedValueOnce({ ok: false, status: 400, permanent: false });
    const refused = sender();
    await refused.sender.sendAlert('proj_1', PHONE, alert);
    expect(refused.db.queryCalls(/GREATEST\(sent - 1/)).toHaveLength(1);

    client.sendTemplate.mockResolvedValueOnce({ ok: false, status: 0, permanent: false });
    const unknown = sender();
    await unknown.sender.sendAlert('proj_1', PHONE, alert);
    expect(unknown.db.queryCalls(/GREATEST\(sent - 1/)).toHaveLength(0);
  });
});

describe('WhatsApp webhook', () => {
  const sign = (body: string, secret = ENV.WHATSAPP_APP_SECRET) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  const briefs = { handleWhatsAppWebhook: vi.fn() };
  const controller = new BriefsController({} as never, briefs as never);
  beforeEach(() => void briefs.handleWhatsAppWebhook.mockReset());

  it('accepts only the exact bytes Meta signed', async () => {
    const raw = Buffer.from('{"a":1}');
    expect(verifyWhatsAppSignature('app-secret', raw, sign('{"a":1}'))).toBe(true);
    for (const bad of [undefined, '', 'sha256=', sign('{"a":2}'), sign('{"a":1}', 'other')]) {
      expect(verifyWhatsAppSignature('app-secret', raw, bad)).toBe(false);
      await expect(controller.whatsappWebhook({ rawBody: raw, body: {} } as never, bad)).rejects.toThrow();
    }
    expect(verifyWhatsAppSignature('', raw, sign('{"a":1}', ''))).toBe(false);
    expect(briefs.handleWhatsAppWebhook).not.toHaveBeenCalled();
    await controller.whatsappWebhook({ rawBody: raw, body: { a: 1 } } as never, sign('{"a":1}'));
    expect(briefs.handleWhatsAppWebhook).toHaveBeenCalledWith({ a: 1 });
  });

  it('answers Meta’s setup check only with the right token', () => {
    expect(controller.whatsappVerify('subscribe', 'verify-me', '1158201444')).toBe('1158201444');
    expect(() => controller.whatsappVerify('subscribe', 'wrong', '1')).toThrow();
    expect(() => controller.whatsappVerify('subscribe', 'verify-me', '<script>')).toThrow();
    delete process.env.WHATSAPP_VERIFY_TOKEN;
    expect(() => controller.whatsappVerify('subscribe', '', '1')).toThrow();
  });

  it('reads one-to-one text for our number only, and works without a phone number', () => {
    const [message] = readWhatsAppWebhook(inbound('hi'), '1065').messages;
    expect(message).toMatchObject({ address: USER_ID, addresses: [USER_ID, PHONE], text: 'hi' });
    expect(whatsAppChatName(message)).toBe('Emmanuel (…5678)');

    const [hidden] = readWhatsAppWebhook(inbound('hi', { from: undefined }), '1065').messages;
    expect(hidden.addresses).toEqual([USER_ID]);
    expect(whatsAppChatName(hidden)).toBe('Emmanuel');

    expect(readWhatsAppWebhook(inbound('hi', {}, 'another-number'), '1065').messages).toEqual([]);
    expect(readWhatsAppWebhook(inbound('hi', { group_id: 'g1' }), '1065').messages).toEqual([]);
    expect(readWhatsAppWebhook(inbound('hi', { type: 'image', text: undefined }), '1065').messages).toEqual([]);
    for (const junk of [null, 'x', [], { entry: 'x' }, { entry: [null, { changes: [{ field: 'messages' }] }] }]) {
      expect(readWhatsAppWebhook(junk, '1065')).toEqual({ messages: [], failures: [] });
    }
  });
});

describe('BriefsService with WhatsApp', () => {
  const whatsapp = { isConfigured: true, phoneNumberId: '1065', chatUrl: (text: string) => new WhatsAppClient().chatUrl(text), sendText: vi.fn() };
  const sender = { sendBrief: vi.fn() };
  const insights = { getProjectStory: vi.fn() };
  const projects = { requireWritableProject: vi.fn(), requireActiveProject: vi.fn() };
  const channel = { id: 'brc_w', projectId: 'proj_1', kind: 'whatsapp', chatId: USER_ID, chatName: 'Emmanuel (…5678)', enabled: true, sendHour: 8, timezone: 'UTC', lastSentOn: null, lastError: null, optedOutAt: null };
  const replies = () => whatsapp.sendText.mock.calls.map((call) => call[1] as string);

  beforeEach(() => {
    whatsapp.isConfigured = true;
    whatsapp.sendText.mockReset().mockResolvedValue(ok);
    sender.sendBrief.mockReset().mockResolvedValue(ok);
    insights.getProjectStory.mockReset().mockResolvedValue({ facts, narrative: 'All good.' });
    projects.requireWritableProject.mockReset().mockResolvedValue({ id: 'proj_1', name: 'Nuwell' });
  });

  function setup(over: Partial<typeof channel> | Record<string, unknown> = {}, options: { codeWorks?: boolean; matched?: number } = {}) {
    const db = mockDatabase((text) => {
      if (/DELETE FROM brief_link_codes WHERE code_hash/.test(text)) {
        return rows(options.codeWorks === false ? [] : [{ projectId: 'proj_1', userId: 'usr_1', timezone: 'Africa/Lagos', expiresAt: new Date(Date.now() + 60_000).toISOString() }]);
      }
      if (/INSERT INTO brief_channels|FROM brief_channels WHERE (id|enabled)/.test(text)) return rows([{ ...channel, ...over }]);
      if (/FROM projects WHERE id/.test(text)) return rows([{ id: 'proj_1', name: 'Nuwell', organizationId: 'org_1' }]);
      return affected(options.matched ?? 1);
    });
    const off = { isConfigured: false } as never;
    const service = new BriefsService(
      db as never, projects as never, insights as never, off, off, off, whatsapp as never, sender as never,
      { getSnapshot: vi.fn().mockResolvedValue({ plan: 'pro' }) } as never
    );
    const say = async (payload: unknown) => {
      await service.handleWhatsAppWebhook(payload);
      await service.waitForAsks();
    };
    return { db, service, say };
  }

  it('makes a link that opens our number with the code typed, and stores only its hash', async () => {
    const { db, service } = setup();
    const { url } = await service.createWhatsAppLink(user as never, 'proj_1', 'Africa/Lagos');
    expect(url).toMatch(/^https:\/\/wa\.me\/2348000000000\?text=connect%20[\w-]{24}$/);
    const insert = db.queryCalls(/INSERT INTO brief_link_codes/)[0];
    expect(insert.values[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(insert.values[3]).toBe('whatsapp');
    whatsapp.isConfigured = false;
    await expect(service.createWhatsAppLink(user as never, 'proj_1')).rejects.toThrow('WhatsApp is not set up');
  });

  it('connects the chat that sends the code, confirms, and sends a first brief once', async () => {
    const { db, say } = setup();
    const payload = inbound(`connect ${code}`);
    await say(payload);
    await say(payload); // Meta delivered it twice.

    expect(db.queryCalls(/DELETE FROM brief_link_codes WHERE code_hash/).map((call) => call.values[1])).toEqual(['whatsapp']);
    const { values } = db.queryCalls(/INSERT INTO brief_channels/)[0];
    expect(values.slice(1, 4)).toEqual(['proj_1', USER_ID, 'Emmanuel (…5678)']);
    expect(values[8]).toBe('whatsapp');
    expect(replies()).toEqual([expect.stringContaining('Connected to Nuwell')]);
    expect(replies()[0]).toContain('Reply STOP');
    expect(sender.sendBrief).toHaveBeenCalledTimes(1);
    expect(sender.sendBrief).toHaveBeenCalledWith('proj_1', USER_ID, expect.objectContaining({ projectName: 'Nuwell' }));
  });

  it('connects nothing with a used code', async () => {
    const { db, say } = setup({}, { codeWorks: false });
    await say(inbound(`Connect ${code}`));
    expect(db.queryCalls(/INSERT INTO brief_channels/)).toHaveLength(0);
    expect(replies()[0]).toContain('expired');
  });

  it('STOP ends messages under either of the person’s ids; START undoes only that', async () => {
    const { db, say } = setup();
    await say(inbound('Stop.'));
    const stop = db.queryCalls(/opted_out_at = now\(\)/)[0];
    expect(stop.text).toContain('enabled = false');
    expect(stop.values[0]).toEqual([USER_ID, PHONE]);
    await say(inbound('START'));
    expect(db.queryCalls(/opted_out_at = NULL/)[0].text).toContain('opted_out_at IS NOT NULL');
    expect(replies()).toEqual([expect.stringContaining('Stopped'), expect.stringContaining('back on')]);
  });

  it('the dashboard can’t message someone who replied STOP', async () => {
    const { db, service } = setup({ enabled: false, optedOutAt: '2027-01-01T00:00:00Z' });
    await expect(service.updateChannel(user as never, 'brc_w', { enabled: true })).rejects.toThrow('replied STOP');
    await expect(service.sendTest(user as never, 'brc_w')).rejects.toThrow('replied STOP');
    expect(db.queryCalls(/UPDATE brief_channels/)).toHaveLength(0);
    expect(sender.sendBrief).not.toHaveBeenCalled();
  });

  it('answers a stranger with help, but not without end', async () => {
    const { say } = setup();
    for (let index = 0; index < 15; index += 1) await say(inbound('hello'));
    expect(replies()).toHaveLength(10);
    expect(replies()[0]).toContain('Connect WhatsApp');
  });

  it('turns a chat off when a message it accepted turns out undeliverable', async () => {
    const { db, say } = setup();
    const failed = (errorCode: number) => ({
      entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '1065' }, statuses: [{ status: 'failed', recipient_id: PHONE, errors: [{ code: errorCode }] }, { status: 'delivered', recipient_id: '1' }] } }] }]
    });
    await say(failed(131049));
    expect(db.queryCalls(/UPDATE brief_channels/)).toHaveLength(0);
    await say(failed(131026));
    expect(db.queryCalls(/UPDATE brief_channels SET enabled = false/)[0].values[0]).toEqual([PHONE]);
  });

  it('sends scheduled briefs, and waits a day instead of a minute when the limit is used up', async () => {
    vi.useFakeTimers().setSystemTime(new Date('2027-01-02T09:00:00Z'));
    const { db, service } = setup();
    expect(await service.sendDueBriefs()).toBe(1);
    expect(db.queryCalls(/FROM brief_channels WHERE enabled/)[0].text).toContain("'whatsapp'");

    sender.sendBrief.mockResolvedValue({ ok: false, status: 0, description: 'limit', permanent: false, final: true });
    const over = setup();
    expect(await over.service.sendDueBriefs()).toBe(0);
    const updates = over.db.queryCalls(/UPDATE brief_channels SET/);
    expect(updates).toHaveLength(2); // today's claim, then the reason
    expect(updates[1].text).not.toContain('last_sent_on');
    expect(updates[1].values).toEqual(['brc_w', 'limit']);

    whatsapp.isConfigured = false;
    expect(await setup().service.sendDueBriefs()).toBe(0);
  });
});
