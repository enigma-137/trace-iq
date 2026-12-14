import { afterEach, describe, expect, it, vi } from 'vitest';
import { tools } from '../../../packages/mcp-server/src/tools';
import { validateArgs } from '../../../packages/mcp-server/src/validate';
import { AlertsController } from '../src/modules/alerts/alerts.controller';
import { AlertsService, CreateAlertRequest } from '../src/modules/alerts/alerts.service';
import { AuthService, DashboardUser } from '../src/modules/auth/auth.service';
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

  it('creates a security alert', async () => {
    const { db, createAlert } = setup();
    await createAlert({ kind: 'security', minSeverity: 'medium', name: 'Findings', emailRecipients: ['ops@example.com'] });
    const [insert] = db.queryCalls(/INSERT INTO alerts/);
    expect(insert.values).toEqual(expect.arrayContaining(['security', 'medium']));
  });
});

describe('who may create an alert', () => {
  function controller(user: Partial<DashboardUser>) {
    const auth = new AuthService({} as never);
    vi.spyOn(auth, 'getDashboardUser').mockResolvedValue({ id: 'usr_1', ...user } as DashboardUser);
    const create = vi.fn().mockResolvedValue({ id: 'alt_1' });
    return { create, post: (extra = {}) => new AlertsController(auth, { create } as never).create({ ...base, emailRecipients: ['ops@example.com'], ...extra }) };
  }

  it('accepts an access token with alerts:write', async () => {
    const { create, post } = controller({ authMethod: 'pat', scopes: ['alerts:write'] });
    await expect(post()).resolves.toEqual({ id: 'alt_1' });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('refuses a token that can only read alerts', async () => {
    const { create, post } = controller({ authMethod: 'pat', scopes: ['alerts:read'] });
    await expect(post()).rejects.toThrow(/alerts:write/);
    expect(create).not.toHaveBeenCalled();
  });

  it('lets a token create a security alert only if it can read findings', async () => {
    const denied = controller({ authMethod: 'pat', scopes: ['alerts:write'] });
    await expect(denied.post({ kind: 'security' })).rejects.toThrow(/security:read/);
    expect(denied.create).not.toHaveBeenCalled();
    const allowed = controller({ authMethod: 'pat', scopes: ['alerts:write', 'security:read'] });
    await expect(allowed.post({ kind: 'security' })).resolves.toEqual({ id: 'alt_1' });
  });

  it('still asks a dashboard session for its second factor when the account has one', async () => {
    const { create, post } = controller({ authMethod: 'supabase', amr: [], factors: [{ status: 'verified' }] as never });
    await expect(post()).rejects.toThrow(/Step-up authentication is required/);
    expect(create).not.toHaveBeenCalled();
  });
});
