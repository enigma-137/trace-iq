import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ModuleRef } from '@nestjs/core';
import { AskActionsService } from '../src/modules/ai/ask/ask-actions.service';
import { AskOrchestratorService, ACTIONS_DISABLED_NOTE } from '../src/modules/ai/ask/ask-orchestrator.service';
import { ToolRegistryService } from '../src/modules/ai/tools/tool-registry.service';
import { AiSanitizerService } from '../src/modules/ai/context/ai-sanitizer.service';
import { AiModelPolicyService } from '../src/modules/ai/models/ai-model-policy.service';
import { AiRunsService } from '../src/modules/ai/usage/ai-runs.service';
import { CencoriProvider } from '../src/modules/ai/providers/cencori.provider';
import { AuthService, DashboardUser } from '../src/modules/auth/auth.service';
import { FlagsService } from '../src/modules/flags/flags.service';
import { DashboardsService } from '../src/modules/dashboards/dashboards.service';
import { SavedInsightsService } from '../src/modules/insights/saved-insights.service';
import { FunnelsService } from '../src/modules/funnels/funnels.service';
import { AnalyticsService } from '../src/modules/analytics/analytics.service';
import { DatabaseService } from '../src/database/database.service';
import { empty, mockDatabase, rows } from './helpers/mock-db';

interface StoredAction {
  id: string;
  organization_id: string;
  project_id: string;
  user_id: string;
  conversation_id: string | null;
  investigation_id: string | null;
  tool: string;
  title: string;
  details: string[];
  input: Record<string, unknown>;
  status: string;
  result_summary: string | null;
  result_url: string | null;
  error: string | null;
  created_at: Date;
  expires_at: Date;
}

/** Just enough of ai_actions to follow the service's queries. */
function actionsTable() {
  const table: StoredAction[] = [];
  const view = (r: StoredAction) => ({
    id: r.id,
    tool: r.tool,
    title: r.title,
    details: r.details,
    status: r.status,
    resultSummary: r.result_summary,
    resultUrl: r.result_url,
    error: r.error,
    investigationId: r.investigation_id,
    createdAt: r.created_at,
    expiresAt: r.expires_at
  });
  const owned = (r: StoredAction, v: unknown[]) => r.id === v[0] && r.project_id === v[1] && r.organization_id === v[2] && r.user_id === v[3];

  const db = mockDatabase((text, v) => {
    if (text.includes('INSERT INTO ai_actions')) {
      table.push({
        id: v[0] as string,
        organization_id: v[1] as string,
        project_id: v[2] as string,
        user_id: v[3] as string,
        conversation_id: v[4] as string | null,
        investigation_id: v[5] as string | null,
        tool: v[6] as string,
        title: v[7] as string,
        details: JSON.parse(v[8] as string),
        input: JSON.parse(v[9] as string),
        status: v[10] as string,
        result_summary: null,
        result_url: null,
        error: null,
        created_at: new Date(),
        expires_at: v[11] as Date
      });
      return empty();
    }
    if (text.includes("SET status = 'running'")) {
      const row = table.find((r) => owned(r, v) && r.status === 'pending' && r.expires_at > new Date());
      if (!row) return empty();
      row.status = 'running';
      return rows([{ tool: row.tool, input: row.input }]);
    }
    if (text.includes("SET status = 'cancelled'")) {
      const row = table.find((r) => owned(r, v) && r.status === 'pending');
      if (!row) return empty();
      row.status = 'cancelled';
      return { rows: [], rowCount: 1 };
    }
    if (text.includes('SET status = $2')) {
      const row = table.find((r) => r.id === v[0])!;
      row.status = v[1] as string;
      row.result_summary = v[2] as string | null;
      row.result_url = v[3] as string | null;
      row.error = v[4] as string | null;
      return { rows: [], rowCount: 1 };
    }
    if (text.includes('expires_at <= now() AS expired')) {
      const row = table.find((r) => owned(r, v));
      return row ? rows([{ status: row.status, expired: row.expires_at <= new Date() }]) : empty();
    }
    if (text.includes('WHERE conversation_id = $1')) {
      return rows(table.filter((r) => r.conversation_id === v[0] && r.user_id === v[3]).map(view));
    }
    if (text.includes('FROM ai_actions WHERE id = $1')) {
      const row = table.find((r) => r.id === v[0]);
      return row ? rows([view(row)]) : empty();
    }
    return empty();
  });
  return { table, db };
}

const alice = { id: 'usr_alice', email: 'alice@example.com', authMethod: 'supabase' } as unknown as DashboardUser;
const bob = { id: 'usr_bob', email: 'bob@example.com', authMethod: 'supabase' } as unknown as DashboardUser;
const ctxFor = (user: DashboardUser) => ({ user, organizationId: 'org_1', projectId: 'proj_1' });
// The real scope check: session users pass, personal access tokens need the scope.
const auth = { requireScope: AuthService.prototype.requireScope } as unknown as AuthService;

describe('Ask TraceIQ actions', () => {
  let table: StoredAction[];
  let db: ReturnType<typeof mockDatabase>;
  let flags: { list: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  let dashboards: { list: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>; addWidget: ReturnType<typeof vi.fn> };
  let insights: { create: ReturnType<typeof vi.fn>; executeQuery: ReturnType<typeof vi.fn> };
  let service: AskActionsService;

  beforeEach(() => {
    ({ table, db } = actionsTable());
    flags = {
      list: vi.fn().mockResolvedValue({
        flags: [
          { id: 'flg_1', key: 'new-checkout', name: 'New checkout', environment: 'production', enabled: false, rolloutPercentage: 100 },
          { id: 'flg_2', key: 'beta', name: 'Beta', environment: 'production', enabled: true, rolloutPercentage: 50 },
          { id: 'flg_3', key: 'beta', name: 'Beta', environment: 'staging', enabled: true, rolloutPercentage: 100 }
        ]
      }),
      create: vi.fn().mockImplementation(async (_user, body) => ({ id: 'flg_new', key: body.key, environment: body.environment })),
      update: vi.fn().mockResolvedValue({ id: 'flg_1', revision: 2 })
    };
    dashboards = {
      list: vi.fn().mockResolvedValue({ dashboards: [{ id: 'dash_1', name: 'Growth', widgetsCount: 3 }] }),
      create: vi.fn().mockResolvedValue({ id: 'dash_new', name: 'Checkout health' }),
      addWidget: vi.fn().mockResolvedValue({})
    };
    insights = {
      create: vi.fn().mockResolvedValue({ id: 'ins_1', name: 'Signups by country' }),
      executeQuery: vi.fn().mockResolvedValue({ type: 'trend', data: { series: [] } })
    };
    const registry = new Map<unknown, unknown>([
      [FlagsService, flags],
      [DashboardsService, dashboards],
      [SavedInsightsService, insights]
    ]);
    const moduleRef = { get: (token: unknown) => registry.get(token) } as unknown as ModuleRef;
    service = new AskActionsService(db as unknown as DatabaseService, auth, moduleRef);
  });

  it('creates a flag that starts off straight away, in the project of the chat', async () => {
    const result = await service.handleToolCall(
      'create_feature_flag',
      ctxFor(alice),
      JSON.stringify({ key: 'New Checkout', projectId: 'proj_someone_else' }),
      { conversationId: 'conv_1', investigationId: 'inv_1' }
    );
    expect(result.action?.status).toBe('executed');
    expect(result.action?.resultUrl).toBe('/dashboard/flags/flg_new');
    expect(flags.create).toHaveBeenCalledWith(alice, expect.objectContaining({ key: 'new-checkout', enabled: false, projectId: 'proj_1' }));
    expect(table[0]).toMatchObject({ user_id: 'usr_alice', conversation_id: 'conv_1', investigation_id: 'inv_1', status: 'executed' });
  });

  it('holds a flag that would turn on until the same user confirms, once', async () => {
    const result = await service.handleToolCall('create_feature_flag', ctxFor(alice), { key: 'new-checkout', enabled: true, rolloutPercentage: 10 }, {});
    expect(result.action?.status).toBe('pending');
    expect(result.action?.details).toContain('Turns ON for 10% of matching users');
    expect(result.modelContent).toMatchObject({ status: 'awaiting_confirmation' });
    expect(flags.create).not.toHaveBeenCalled();

    const id = result.action!.id;
    await expect(service.confirm(ctxFor(bob), id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.confirm({ ...ctxFor(alice), projectId: 'proj_2' }, id)).rejects.toBeInstanceOf(NotFoundException);
    expect(flags.create).not.toHaveBeenCalled();

    const confirmed = await service.confirm(ctxFor(alice), id);
    expect(confirmed.status).toBe('executed');
    expect(flags.create).toHaveBeenCalledTimes(1);
    expect(flags.create).toHaveBeenCalledWith(alice, expect.objectContaining({ enabled: true, rolloutPercentage: 10, projectId: 'proj_1' }));

    await expect(service.confirm(ctxFor(alice), id)).rejects.toThrow('already executed');
    expect(flags.create).toHaveBeenCalledTimes(1);
  });

  it('asks to confirm rollout changes but renames straight away, finding the flag by key', async () => {
    const rollout = await service.handleToolCall('update_feature_flag', ctxFor(alice), { flag: 'new-checkout', rolloutPercentage: 25 }, {});
    expect(rollout.action?.status).toBe('pending');
    expect(rollout.action?.details).toContain('Rollout: 100% → 25%');
    expect(flags.update).not.toHaveBeenCalled();

    const rename = await service.handleToolCall('update_feature_flag', ctxFor(alice), { flag: 'new-checkout', name: 'Checkout v2' }, {});
    expect(rename.action?.status).toBe('executed');
    expect(flags.update).toHaveBeenCalledWith(alice, 'flg_1', { name: 'Checkout v2', projectId: 'proj_1' });
  });

  it('asks which environment when a key exists in several, and stores nothing', async () => {
    const result = await service.handleToolCall('update_feature_flag', ctxFor(alice), { flag: 'beta', enabled: false }, {});
    expect(result.success).toBe(false);
    expect(result.summary).toContain('production and staging');
    expect(table).toHaveLength(0);

    const scoped = await service.handleToolCall('update_feature_flag', ctxFor(alice), { flag: 'beta', environment: 'staging', enabled: false }, {});
    expect(scoped.action?.status).toBe('pending');
    expect(table[0].input).toMatchObject({ flagId: 'flg_3', changes: { enabled: false } });
  });

  it('rejects bad targeting before proposing anything', async () => {
    const result = await service.handleToolCall(
      'update_feature_flag',
      ctxFor(alice),
      { flag: 'new-checkout', targetingGroups: [{ rules: [{ property: 'plan', operator: 'drop table', value: 'pro' }] }] },
      {}
    );
    expect(result.success).toBe(false);
    expect(table).toHaveLength(0);
  });

  it('cannot confirm a cancelled or expired proposal', async () => {
    const first = await service.handleToolCall('update_feature_flag', ctxFor(alice), { flag: 'new-checkout', enabled: true }, {});
    const cancelled = await service.cancel(ctxFor(alice), first.action!.id);
    expect(cancelled.status).toBe('cancelled');
    await expect(service.confirm(ctxFor(alice), first.action!.id)).rejects.toThrow('already cancelled');

    const second = await service.handleToolCall('update_feature_flag', ctxFor(alice), { flag: 'new-checkout', enabled: true }, {});
    table.find((r) => r.id === second.action!.id)!.expires_at = new Date(Date.now() - 1000);
    await expect(service.confirm(ctxFor(alice), second.action!.id)).rejects.toThrow('expired');
    expect(flags.update).not.toHaveBeenCalled();
  });

  it('records a failed change with the reason', async () => {
    flags.create.mockRejectedValueOnce(new ForbiddenException('Viewers cannot change this project.'));
    const result = await service.handleToolCall('create_feature_flag', ctxFor(alice), { key: 'x' }, {});
    expect(result.success).toBe(false);
    expect(result.action?.status).toBe('failed');
    expect(result.action?.error).toBe('Viewers cannot change this project.');
  });

  it('refuses a personal access token without the write scope', async () => {
    const pat = { id: 'usr_alice', authMethod: 'pat', scopes: ['analytics:read', 'flags:read'] } as unknown as DashboardUser;
    const result = await service.handleToolCall('create_feature_flag', ctxFor(pat), { key: 'x' }, {});
    expect(result.success).toBe(false);
    expect(result.summary).toContain('flags:write');
    expect(table).toHaveLength(0);
    expect(flags.create).not.toHaveBeenCalled();
  });

  it('builds a dashboard with its charts laid out two per row', async () => {
    const result = await service.handleToolCall(
      'create_dashboard',
      ctxFor(alice),
      {
        name: 'Checkout health',
        widgets: [
          { title: 'Signups per day', type: 'trend', event: 'signup_completed', interval: 'day' },
          { title: 'API errors', type: 'errors' },
          { title: 'Revenue', type: 'kpi', event: 'purchase', measure: 'sum', property: 'amount' }
        ]
      },
      {}
    );
    expect(result.action?.status).toBe('executed');
    expect(result.action?.resultUrl).toBe('/dashboard/dashboards/dash_new');
    expect(dashboards.create).toHaveBeenCalledWith(alice, expect.objectContaining({ name: 'Checkout health', projectId: 'proj_1' }));
    expect(dashboards.addWidget).toHaveBeenCalledTimes(3);
    expect(dashboards.addWidget.mock.calls.map((c) => c[2].layout)).toEqual([
      { w: 6, h: 4, x: 0, y: 0 },
      { w: 6, h: 4, x: 6, y: 0 },
      { w: 6, h: 4, x: 0, y: 4 }
    ]);
    expect(dashboards.addWidget.mock.calls[2][2].newInsight).toMatchObject({
      type: 'kpi',
      query: { event: 'purchase', measure: 'sum', property: 'amount' },
      visualization: { chartType: 'number' }
    });
  });

  it('rejects a sum without a property instead of saving a broken chart', async () => {
    const result = await service.handleToolCall('save_insight', ctxFor(alice), { name: 'Revenue', type: 'kpi', measure: 'sum' }, {});
    expect(result.success).toBe(false);
    expect(insights.create).not.toHaveBeenCalled();
  });

  it('adds a chart to a dashboard found by name, after the existing ones', async () => {
    const result = await service.handleToolCall('add_dashboard_widget', ctxFor(alice), { dashboard: 'growth', title: 'Signups', event: 'signup' }, {});
    expect(result.action?.status).toBe('executed');
    expect(dashboards.addWidget).toHaveBeenCalledWith(alice, 'dash_1', expect.objectContaining({ layout: { w: 6, h: 4, x: 6, y: 4 } }));
  });

  it('runs insight queries without leaving an action card', async () => {
    const result = await service.handleToolCall('run_insight_query', ctxFor(alice), { type: 'trend', event: 'signup', breakdown: 'country' }, {});
    expect(result.success).toBe(true);
    expect(result.action).toBeUndefined();
    expect(table).toHaveLength(0);
    expect(insights.executeQuery).toHaveBeenCalledWith(alice, { projectId: 'proj_1', type: 'trend', query: { event: 'signup', breakdown: 'country' } });
  });
});

describe('Ask TraceIQ orchestrator with actions', () => {
  const context = ctxFor(alice);

  function setup() {
    const { db, table } = actionsTable();
    const flags = {
      list: vi.fn().mockResolvedValue({ flags: [] }),
      create: vi.fn(),
      update: vi.fn()
    };
    const moduleRef = { get: (token: unknown) => (token === FlagsService ? flags : undefined) } as unknown as ModuleRef;
    const actions = new AskActionsService(db as unknown as DatabaseService, auth, moduleRef);
    const chat = vi
      .fn()
      .mockResolvedValueOnce({
        content: '',
        toolCalls: [{ id: 'c1', type: 'function', function: { name: 'create_feature_flag', arguments: '{"key":"new-checkout","enabled":true}' } }],
        requestedModel: 'm',
        routedModel: 'm',
        latencyMs: 1
      })
      .mockResolvedValueOnce({ content: 'Click Confirm to create and turn on new-checkout.', requestedModel: 'm', routedModel: 'm', latencyMs: 1 });
    const orchestrator = new AskOrchestratorService(
      { isConfigured: () => true, chat } as unknown as CencoriProvider,
      new AiModelPolicyService(),
      { recordRun: vi.fn() } as unknown as AiRunsService,
      new ToolRegistryService(new AiSanitizerService()),
      actions
    );
    return { orchestrator, chat, flags, table };
  }

  it('offers action tools in the dashboard chat and returns the pending card', async () => {
    const { orchestrator, chat, flags, table } = setup();
    const result = await orchestrator.runInvestigation({
      investigationId: 'inv_1',
      conversationId: 'conv_1',
      context,
      question: 'Create a flag new-checkout and turn it on',
      allowActions: true
    });
    const offered = (chat.mock.calls[0][0].tools as Array<{ function: { name: string } }>).map((t) => t.function.name);
    expect(offered).toEqual(expect.arrayContaining(['create_feature_flag', 'create_dashboard', 'save_insight', 'get_overview']));
    expect(result.actions).toHaveLength(1);
    expect(result.actions[0]).toMatchObject({ status: 'pending', title: 'Create flag "new-checkout"' });
    expect(table[0]).toMatchObject({ conversation_id: 'conv_1', investigation_id: 'inv_1' });
    expect(flags.create).not.toHaveBeenCalled();
  });

  it('keeps other chats read-only: no action tools, and a tool call for one does nothing', async () => {
    const { orchestrator, chat, flags, table } = setup();
    const result = await orchestrator.runInvestigation({ investigationId: 'inv_2', context, question: 'Turn on new-checkout', style: 'chat' });
    const first = chat.mock.calls[0][0];
    const offered = (first.tools as Array<{ function: { name: string } }>).map((t) => t.function.name);
    expect(offered).not.toContain('create_feature_flag');
    expect((first.messages as Array<{ content: string }>).some((m) => m.content === ACTIONS_DISABLED_NOTE)).toBe(true);
    expect(result.actions).toEqual([]);
    expect(table).toHaveLength(0);
    expect(flags.create).not.toHaveBeenCalled();
  });
});

describe('Ask TraceIQ funnel actions', () => {
  let table: StoredAction[];
  let funnels: { list: ReturnType<typeof vi.fn>; getFunnel: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  let service: AskActionsService;

  beforeEach(() => {
    const store = actionsTable();
    table = store.table;
    funnels = {
      list: vi.fn().mockResolvedValue({ funnels: [{ id: 'fnl_1', name: 'Signup', stepCount: 2 }] }),
      getFunnel: vi.fn().mockResolvedValue({
        id: 'fnl_1',
        name: 'Signup',
        stepCount: 2,
        steps: [
          { order: 0, eventName: 'signup_started', label: null },
          { order: 1, eventName: 'signup_completed', label: 'Done' }
        ]
      }),
      create: vi.fn().mockResolvedValue({ id: 'fnl_new', name: 'Checkout', stepCount: 3 }),
      update: vi.fn().mockResolvedValue({ id: 'fnl_1', name: 'Signup v2', stepCount: 2 })
    };
    const analytics = {
      listEventNames: vi.fn().mockResolvedValue({
        eventNames: ['cart_viewed', 'checkout_started', 'purchase', 'signup_started', 'signup_completed'].map((eventName) => ({ eventName, total: 10, actors: 5 }))
      })
    };
    const registry = new Map<unknown, unknown>([
      [FunnelsService, funnels],
      [AnalyticsService, analytics]
    ]);
    service = new AskActionsService(store.db as unknown as DatabaseService, auth, { get: (t: unknown) => registry.get(t) } as unknown as ModuleRef);
  });

  it('creates a funnel straight away from real events, with labels kept', async () => {
    const result = await service.handleToolCall(
      'create_funnel',
      ctxFor(alice),
      { name: 'Checkout', steps: ['cart_viewed', { eventName: 'checkout_started', label: 'Started checkout' }, 'purchase'] },
      {}
    );
    expect(result.action?.status).toBe('executed');
    expect(result.action?.details).toEqual(['Steps: cart_viewed → Started checkout → purchase']);
    expect(result.action?.resultUrl).toBe('/dashboard/funnels/fnl_new');
    expect(funnels.create).toHaveBeenCalledWith(alice, {
      name: 'Checkout',
      steps: [{ eventName: 'cart_viewed' }, { eventName: 'checkout_started', label: 'Started checkout' }, { eventName: 'purchase' }],
      projectId: 'proj_1'
    });
  });

  it('refuses steps for events that were never tracked, and too few steps', async () => {
    const typo = await service.handleToolCall('create_funnel', ctxFor(alice), { name: 'Checkout', steps: ['cart_viewed', 'purchse'] }, {});
    expect(typo.success).toBe(false);
    expect(typo.summary).toContain('purchse');
    const short = await service.handleToolCall('create_funnel', ctxFor(alice), { name: 'One', steps: ['purchase'] }, {});
    expect(short.success).toBe(false);
    expect(funnels.create).not.toHaveBeenCalled();
    expect(table).toHaveLength(0);
  });

  it('renames straight away, keeping the steps', async () => {
    const result = await service.handleToolCall('update_funnel', ctxFor(alice), { funnel: 'signup', name: 'Signup v2' }, {});
    expect(result.action?.status).toBe('executed');
    expect(funnels.update).toHaveBeenCalledWith(alice, 'fnl_1', {
      name: 'Signup v2',
      steps: [{ eventName: 'signup_started' }, { eventName: 'signup_completed', label: 'Done' }],
      projectId: 'proj_1'
    });
  });

  it('waits for Confirm before replacing steps, and shows before and after', async () => {
    const result = await service.handleToolCall(
      'update_funnel',
      ctxFor(alice),
      { funnel: 'fnl_1', steps: ['signup_started', 'signup_completed', 'purchase'] },
      {}
    );
    expect(result.action?.status).toBe('pending');
    expect(result.action?.details).toEqual(['Before: signup_started → Done', 'After: signup_started → signup_completed → purchase']);
    expect(funnels.update).not.toHaveBeenCalled();

    const confirmed = await service.confirm(ctxFor(alice), result.action!.id);
    expect(confirmed.status).toBe('executed');
    expect(funnels.update).toHaveBeenCalledWith(alice, 'fnl_1', expect.objectContaining({ name: 'Signup' }));
  });

  it('lists event names for the model without an action card', async () => {
    const result = await service.handleToolCall('list_event_names', ctxFor(alice), {}, {});
    expect(result.success).toBe(true);
    expect(result.action).toBeUndefined();
    expect((result.modelContent as { eventNames: unknown[] }).eventNames).toHaveLength(5);
  });
});
