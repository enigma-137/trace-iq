import { afterEach, describe, expect, it, vi } from 'vitest';
import { tools } from '../../../packages/mcp-server/src/tools';
import { validateArgs } from '../../../packages/mcp-server/src/validate';
import { AlertsService, CreateAlertRequest } from '../src/modules/alerts/alerts.service';
import { affected, mockDatabase } from './helpers/mock-db';

/**
 * The MCP create_alert tool against the real AlertsService: what the tool posts must be something
 * AlertsService.create accepts. Only the HTTP hop and the service's dependencies are stubbed.
 */
function setup() {
  const db = mockDatabase(() => affected(1));
  const alerts = new AlertsService(
    db as never,
    { requireWritableProject: vi.fn().mockResolvedValue({ id: 'proj_1', organizationId: 'org_1' }) } as never,
    { resolveMembers: vi.fn(async (ids: string[]) => (ids.length ? ['oncall@example.com'] : [])) } as never,
    {} as never,
    { assertAlertsAvailable: vi.fn().mockResolvedValue(undefined) } as never,
    { idsInProject: vi.fn(async (_project: string, ids: string[]) => ids) } as never
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: URL | string, init?: RequestInit) => {
      const created = await alerts.create({ id: 'usr_1' } as never, JSON.parse(String(init?.body)) as CreateAlertRequest);
      return new Response(JSON.stringify(created), { status: 201 });
    })
  );
  const tool = tools.find((candidate) => candidate.name === 'create_alert')!;
  return { db, createAlert: async (args: Record<string, unknown>) => tool.handler(validateArgs(tool.schema, args)) };
}

const base = { name: 'Checkout failures', eventName: 'payment_failed', threshold: 30, projectId: 'proj_1' };

afterEach(() => vi.unstubAllGlobals());

describe('MCP create_alert against AlertsService', () => {
  it.each([
    ['email', { emailRecipients: ['ops@example.com'] }],
    ['a webhook', { webhookUrl: 'https://hooks.example.com/traceiq' }],
    ['a notification group', { notificationGroupIds: ['grp_1'] }],
    ['a chat channel', { chatChannelIds: ['brc_1'] }]
  ])('creates an alert sent to %s', async (_label, destination) => {
    const { db, createAlert } = setup();
    await expect(createAlert({ ...base, ...destination })).resolves.toMatchObject({ name: 'Checkout failures' });
    expect(db.queryCalls(/INSERT INTO alerts/)).toHaveLength(1);
  });
});
