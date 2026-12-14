import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AlertsController } from '../src/modules/alerts/alerts.controller';
import { AlertsService } from '../src/modules/alerts/alerts.service';
import { SEVERITY_RANK } from '../src/modules/security/detection-rules';
import { NewFinding, securityAlertMessage, withoutMentions } from '../src/modules/alerts/security-alerts';
import { affected, mockDatabase, rows } from './helpers/mock-db';

vi.mock('node:dns/promises', () => ({ lookup: vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]) }));

const until = new Date('2026-12-14T11:00:00.000Z');
const finding = (overrides: Partial<NewFinding> = {}): NewFinding => ({
  id: 'sf_1', ruleId: 'open_admin_route', severity: 'high', service: 'api', method: 'GET', route: '/admin/users', ...overrides
});

const alert = (overrides = {}) => ({
  id: 'alt_1', project_id: 'proj_1', organization_id: 'org_1', kind: 'security', min_severity: 'high', name: 'Security',
  event_name: 'API security findings', measure: 'count', property: null, filters: [], window_hours: 24, condition: 'new_finding',
  threshold: 0, webhook_url: null, email_recipients: ['ops@b.co'], notification_group_ids: [], chat_channel_ids: ['c1'],
  enabled: true, last_status: 'ok', last_value: null, last_evaluated_at: null, ...overrides
});

function make(found: NewFinding[] = []) {
  const db = mockDatabase((text) => {
    if (/AS until/.test(text)) return rows([{ until }]);
    if (/FROM security_findings/.test(text)) return rows(found);
    return affected(1);
  });
  const email = { send: vi.fn().mockResolvedValue({ ok: true }) };
  const chat = { listForProject: vi.fn(async () => []), idsInProject: vi.fn(async () => []), send: vi.fn(async () => []) };
  const service = new AlertsService(
    db as never,
    { requireWritableProject: vi.fn().mockResolvedValue({ id: 'proj_1', organizationId: 'org_1' }) } as never,
    { resolveMembers: vi.fn().mockResolvedValue([]) } as never,
    email as never,
    { assertAlertsAvailable: vi.fn().mockResolvedValue(undefined) } as never,
    chat as never
  );
  return { db, email, chat, service };
}

describe('security alert messages', () => {
  it('names one finding, and lists several up to five', () => {
    expect(securityAlertMessage([finding()], 'high')).toMatch(/^New high severity security finding: .+ \(GET \/admin\/users on api\)\.$/);
    const many = securityAlertMessage(Array.from({ length: 7 }, (_, i) => finding({ id: `sf_${i}` })), 'high');
    expect(many.match(/•/g)).toHaveLength(5);
    expect(many).toContain('7 new security findings');
    expect(many).toContain('and 2 more.');
    expect(securityAlertMessage([], 'high')).toContain('No new high or higher severity');
  });

  it('cleans paths, which callers of the API choose', () => {
    expect(securityAlertMessage([finding({ route: '/a\nb\u202e' })], 'high')).toContain('GET /ab on');
    expect(securityAlertMessage([finding({ route: `/${'x'.repeat(500)}` })], 'high').length).toBeLessThan(300);
    const safe = withoutMentions('/@everyone /<!channel> [x](http://evil.example)');
    expect(safe).not.toMatch(/@everyone|<!channel>|\]\(/);
  });
});

describe('AlertsService with security alerts', () => {
  it('sends new findings once, links to them, and is not left firing', async () => {
    const { db, email, chat, service } = make([finding()]);
    const result = await service.evaluateAlert(alert() as never, { persist: true, notify: true });
    expect(result).toMatchObject({ triggered: true, value: 1 });
    const [read] = db.queryCalls('FROM security_findings');
    expect(read.values).toEqual(['alt_1', 'proj_1', until, SEVERITY_RANK.high]);
    const [update] = db.queryCalls('UPDATE alerts');
    expect(update.values).toEqual(['alt_1', 1, until]);
    expect(update.text).toContain(`last_status = 'ok'`);
    expect(db.queryCalls('INSERT INTO alert_events')).toHaveLength(1);
    expect(email.send.mock.calls[0][0].html).toContain('/dashboard/api-performance?projectId=proj_1#security');
    expect(chat.send).toHaveBeenCalledWith('proj_1', ['c1'], expect.objectContaining({ alertUrl: expect.stringContaining('#security') }));
    expect(db.queryCalls('FROM events')).toHaveLength(0);
  });

  it('moves on without notifying when there is nothing new, and changes nothing on a test', async () => {
    const quiet = make();
    await quiet.service.evaluateAlert(alert() as never, { persist: true, notify: true });
    expect(quiet.db.queryCalls('UPDATE alerts')).toHaveLength(1);
    expect(quiet.db.queryCalls('INSERT')).toHaveLength(0);
    expect(quiet.email.send).not.toHaveBeenCalled();

    const test = make([finding()]);
    expect(await test.service.evaluateAlert(alert() as never, { persist: false, notify: false })).toMatchObject({ triggered: true });
    expect(test.db.queryCalls(/UPDATE|INSERT/)).toHaveLength(0);
  });

  it('gives webhooks the findings, with text that cannot mention anyone', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok'));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { service } = make([finding({ route: '/@everyone' })]);
      await service.evaluateAlert(alert({ webhook_url: 'https://hooks.example.com/x', email_recipients: [], chat_channel_ids: [] }) as never, { persist: true, notify: true });
      const body = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(body.content).not.toContain('@everyone');
      expect(body).toMatchObject({ kind: 'security', minSeverity: 'high', findings: [{ id: 'sf_1', route: '/@everyone' }] });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('creates one without an event, defaulting to high, and checks its input', async () => {
    const { db, service } = make();
    const create = (body: object) => service.create({ id: 'u' } as never, { name: 'Security', emailRecipients: ['ops@b.co'], ...body });
    await create({ kind: 'security' });
    expect(db.queryCalls('INSERT INTO alerts')[0].values.slice(-2)).toEqual(['security', 'high']);
    await expect(create({ kind: 'security', minSeverity: 'toString' })).rejects.toThrow(BadRequestException);
    await expect(create({ kind: 'other' })).rejects.toThrow(BadRequestException);
    await expect(create({})).rejects.toThrow('Pick an event');
  });

  it('needs security:read as well as alerts:write to create one', async () => {
    const auth = { getDashboardUser: vi.fn(async () => ({ id: 'u' })), requireScope: vi.fn(), requireStepUpIfEnrolled: vi.fn() };
    const controller = new AlertsController(auth as never, { create: vi.fn() } as never);
    await controller.create({ kind: 'security' });
    expect(auth.requireScope.mock.calls.map((call) => call[1])).toEqual(['alerts:write', 'security:read']);
    auth.requireScope.mockClear();
    await controller.create({ name: 'x' });
    expect(auth.requireScope.mock.calls.map((call) => call[1])).toEqual(['alerts:write']);
  });
});
