import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { FlagsService } from '../../flags/flags.service';
import type { DashboardsService } from '../../dashboards/dashboards.service';
import type { SavedInsightsService, InsightType } from '../../insights/saved-insights.service';
import type { FunnelsService } from '../../funnels/funnels.service';
import type { AnalyticsService } from '../../analytics/analytics.service';
import { ToolExecutionContext } from '../tools/tool.interface';

/**
 * Tools that let Ask TraceIQ change things in the dashboard, for the user who asked.
 *
 * Each tool first turns the model's arguments into a plan: a title and the lines the
 * user reads on the action card. Plans that change who sees a feature are held until the
 * user clicks Confirm; the rest run straight away. Either way the change goes through the
 * same service methods the dashboard and the REST API use, so the same role checks apply.
 */

export interface ActionServices {
  flags?: FlagsService;
  dashboards?: DashboardsService;
  insights?: SavedInsightsService;
  funnels?: FunnelsService;
  analytics?: AnalyticsService;
}

export interface ActionPlan {
  title: string;
  details: string[];
  needsConfirmation: boolean;
  /** Normalised input stored with the action and passed to execute. */
  input: Record<string, unknown>;
}

export interface ActionOutcome {
  summary: string;
  url?: string;
  data?: unknown;
}

export interface AskActionTool {
  name: string;
  description: string;
  parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  /** Personal access token scope the change needs, checked again at confirm time. */
  scope: string;
  /**
   * 'read' tools answer straight away and leave no action card (used for queries that need
   * services the read-only registry cannot reach). 'write' tools plan, then run or wait.
   */
  kind: 'read' | 'write';
  plan(ctx: ToolExecutionContext, args: Record<string, unknown>, services: ActionServices): Promise<ActionPlan>;
  execute(ctx: ToolExecutionContext, input: Record<string, unknown>, services: ActionServices): Promise<ActionOutcome>;
}

const ENVIRONMENTS = ['production', 'staging', 'development'] as const;
const FLAG_OPERATORS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains', 'not_contains', 'exists', 'not_exists', 'in'];
const INSIGHT_TYPES = ['trend', 'kpi', 'top_events', 'event_breakdown', 'retention', 'funnel', 'web_analytics', 'api_performance', 'errors'] as const;
const CHARTS = ['line', 'bar', 'area', 'number', 'table', 'pie'] as const;
const MAX_WIDGETS = 8;

const TARGETING_PARAM = {
  type: 'array',
  description:
    'Who the flag targets. A user matches when every rule in any one group passes. Each group: ' +
    '{ "rolloutPercentage"?: 0-100, "rules": [{ "property": "plan", "operator": "eq", "value": "pro" }] }. ' +
    `Operators: ${FLAG_OPERATORS.join(', ')}. "in" takes an array value. Pass [] to remove targeting.`,
  items: { type: 'object' }
};

const INSIGHT_PROPERTIES = {
  type: { type: 'string', enum: INSIGHT_TYPES, description: 'What to compute. "trend" is an event over time; "kpi" a single number.' },
  event: { type: 'string', description: 'Event name for trend or kpi, e.g. "signup_completed". Omit for all events.' },
  measure: { type: 'string', enum: ['count', 'unique', 'sum', 'avg'], description: 'count (default), unique users, or sum/avg of a numeric property.' },
  property: { type: 'string', description: 'Numeric property for sum/avg, e.g. "amount".' },
  breakdown: { type: 'string', description: 'Split by this property, e.g. "country" or "plan".' },
  interval: { type: 'string', enum: ['hour', 'day', 'week'], description: 'Bucket size for trends.' },
  days: { type: 'integer', description: 'Look-back window in days (default 30).' },
  funnelId: { type: 'string', description: 'Saved funnel id for type "funnel" (from list_funnels).' },
  chart: { type: 'string', enum: CHARTS, description: 'Chart style. Default line, or number for kpi.' }
};

// ---------------------------------------------------------------------------
// Helpers

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function percent(name: string, value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new BadRequestException(`${name} must be a number from 0 to 100.`);
  return Math.round(n);
}

function environment(value: unknown): string | undefined {
  const env = str(value)?.toLowerCase();
  if (env === undefined) return undefined;
  if (!(ENVIRONMENTS as readonly string[]).includes(env)) {
    throw new BadRequestException(`environment must be one of ${ENVIRONMENTS.join(', ')}.`);
  }
  return env;
}

function targetingGroups(value: unknown): Array<Record<string, unknown>> | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new BadRequestException('targetingGroups must be an array of groups.');
  return value.map((group, index) => {
    if (!group || typeof group !== 'object') throw new BadRequestException(`Targeting group ${index + 1} must be an object.`);
    const g = group as Record<string, unknown>;
    if (!Array.isArray(g.rules) || g.rules.length === 0) throw new BadRequestException(`Targeting group ${index + 1} needs at least one rule.`);
    const rules = g.rules.map((rule) => {
      const r = (rule ?? {}) as Record<string, unknown>;
      const property = str(r.property);
      const operator = str(r.operator) ?? 'eq';
      if (!property) throw new BadRequestException('Every targeting rule needs a property.');
      if (!FLAG_OPERATORS.includes(operator)) throw new BadRequestException(`Unknown targeting operator "${operator}".`);
      return { property, operator, value: r.value ?? null };
    });
    const rollout = percent('Group rolloutPercentage', g.rolloutPercentage);
    return rollout === undefined ? { rules } : { rules, rolloutPercentage: rollout };
  });
}

function describeTargeting(groups: Array<Record<string, unknown>>): string {
  if (groups.length === 0) return 'Targeting: everyone (no rules)';
  const parts = groups.map((g) => {
    const rules = (g.rules as Array<{ property: string; operator: string; value: unknown }>)
      .map((r) => `${r.property} ${r.operator}${r.operator.endsWith('exists') ? '' : ` ${JSON.stringify(r.value)}`}`)
      .join(' and ');
    return g.rolloutPercentage === undefined ? rules : `${rules} (${g.rolloutPercentage}%)`;
  });
  return `Targeting: ${parts.join(' or ')}`;
}

function need<T>(service: T | undefined, label: string): T {
  if (!service) throw new Error(`${label} are not available on this server.`);
  return service;
}

interface FlagSummary {
  id: string;
  key: string;
  name?: string;
  environment?: string;
  enabled?: boolean;
  rolloutPercentage?: number;
}

/** Finds a flag by id, or by key (and environment when the key exists in several). */
async function resolveFlag(ctx: ToolExecutionContext, flags: FlagsService, ref: string, env?: string): Promise<FlagSummary> {
  const result = await flags.list(ctx.user, ctx.projectId);
  const all = (result.flags as unknown as FlagSummary[]) ?? [];
  const byId = all.find((f) => f.id === ref);
  if (byId) return byId;
  const matches = all.filter((f) => f.key?.toLowerCase() === ref.toLowerCase() && (!env || f.environment === env));
  if (matches.length === 0) throw new NotFoundException(`No feature flag "${ref}"${env ? ` in ${env}` : ''}. Check list_feature_flags.`);
  if (matches.length > 1) {
    throw new BadRequestException(
      `Flag "${ref}" exists in ${matches.map((f) => f.environment).join(' and ')}. Ask the user which environment, then pass environment.`
    );
  }
  return matches[0];
}

async function resolveDashboard(ctx: ToolExecutionContext, dashboards: DashboardsService, ref: string) {
  const { dashboards: list } = await dashboards.list(ctx.user, { projectId: ctx.projectId });
  const byId = list.find((d) => d.id === ref);
  if (byId) return byId;
  const matches = list.filter((d) => d.name.toLowerCase() === ref.toLowerCase());
  if (matches.length === 0) throw new NotFoundException(`No dashboard "${ref}". Ask the user which dashboard, or create one.`);
  if (matches.length > 1) throw new BadRequestException(`Several dashboards are called "${ref}". Ask the user which one.`);
  return matches[0];
}

interface InsightSpec {
  title: string;
  type: InsightType;
  query: Record<string, string>;
  visualization: { chartType: string };
}

function insightSpec(args: Record<string, unknown>, titleKey: 'title' | 'name'): InsightSpec {
  const title = str(args[titleKey]);
  if (!title) throw new BadRequestException(`Every chart needs a ${titleKey}.`);
  const type = (str(args.type) ?? 'trend') as InsightType;
  if (!(INSIGHT_TYPES as readonly string[]).includes(type)) throw new BadRequestException(`Unknown insight type "${type}".`);
  const query: Record<string, string> = {};
  for (const key of ['event', 'measure', 'property', 'breakdown', 'interval', 'funnelId'] as const) {
    const value = str(args[key]);
    if (value) query[key] = value;
  }
  if (args.days !== undefined) {
    const days = Number(args.days);
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new BadRequestException('days must be a whole number from 1 to 365.');
    query.days = String(days);
  }
  if ((query.measure === 'sum' || query.measure === 'avg') && !query.property) {
    throw new BadRequestException(`measure "${query.measure}" needs a numeric property.`);
  }
  if (type === 'funnel' && !query.funnelId) throw new BadRequestException('A funnel chart needs a funnelId (see list_funnels).');
  const chart = str(args.chart);
  if (chart && !(CHARTS as readonly string[]).includes(chart)) throw new BadRequestException(`Unknown chart "${chart}".`);
  return { title, type, query, visualization: { chartType: chart ?? (type === 'kpi' ? 'number' : 'line') } };
}

function describeInsight(spec: InsightSpec): string {
  const what =
    spec.type === 'trend' || spec.type === 'kpi'
      ? `${spec.query.measure ?? 'count'} of ${spec.query.event ?? 'all events'}`
      : spec.type.replace(/_/g, ' ');
  const by = spec.query.breakdown ? ` by ${spec.query.breakdown}` : '';
  const window = spec.query.days ? `, last ${spec.query.days} days` : '';
  return `${spec.title}: ${what}${by}${window} (${spec.visualization.chartType})`;
}

/** Two widgets per row, below whatever is already on the dashboard. */
function widgetLayout(index: number) {
  return { w: 6, h: 4, x: (index % 2) * 6, y: Math.floor(index / 2) * 4 };
}

const STEPS_PARAM = {
  type: 'array',
  description:
    'Ordered steps, 2 to 12. Each is an event name ("signup_started") or { "eventName": "signup_started", "label": "Started signup" }. ' +
    'Use real event names from list_event_names.',
  items: {}
};

interface FunnelStepInput {
  eventName: string;
  label?: string;
}

function funnelSteps(value: unknown): FunnelStepInput[] {
  if (!Array.isArray(value)) throw new BadRequestException('steps must be an array of event names.');
  const steps = value.map((step, index) => {
    if (typeof step === 'string' && step.trim()) return { eventName: step.trim() };
    const s = (step ?? {}) as Record<string, unknown>;
    const eventName = str(s.eventName);
    if (!eventName) throw new BadRequestException(`Step ${index + 1} needs an event name.`);
    const label = str(s.label);
    return label ? { eventName, label } : { eventName };
  });
  if (steps.length < 2 || steps.length > 12) throw new BadRequestException('A funnel needs 2 to 12 steps.');
  return steps;
}

function describeSteps(steps: FunnelStepInput[]): string {
  return `Steps: ${steps.map((s) => s.label ?? s.eventName).join(' → ')}`;
}

/** Steps whose event was never tracked, so the user can catch a typo before it saves. */
async function unknownEvents(ctx: ToolExecutionContext, analytics: AnalyticsService | undefined, steps: FunnelStepInput[]) {
  if (!analytics) return [];
  try {
    const { eventNames } = await analytics.listEventNames(ctx.user, ctx.projectId);
    const known = new Set(eventNames.map((e) => e.eventName));
    return steps.map((s) => s.eventName).filter((name) => !known.has(name));
  } catch {
    return [];
  }
}

async function resolveFunnel(ctx: ToolExecutionContext, funnels: FunnelsService, ref: string) {
  const { funnels: list } = await funnels.list(ctx.user, ctx.projectId);
  const byId = list.find((f) => f.id === ref);
  const matches = byId ? [byId] : list.filter((f) => f.name.toLowerCase() === ref.toLowerCase());
  if (matches.length === 0) throw new NotFoundException(`No funnel "${ref}". Check list_funnels.`);
  if (matches.length > 1) throw new BadRequestException(`Several funnels are called "${ref}". Ask the user which one.`);
  return funnels.getFunnel(ctx.user, matches[0].id, ctx.projectId);
}

// ---------------------------------------------------------------------------
// Tools

const createFeatureFlag: AskActionTool = {
  name: 'create_feature_flag',
  kind: 'write',
  scope: 'flags:write',
  description:
    'Create a feature flag. It starts off unless the user asked for it on; turning it on, or a rollout to real users, waits for the user to click Confirm. ' +
    'Use when the user asks to create, add or set up a flag.',
  parameters: {
    type: 'object',
    properties: {
      key: { type: 'string', description: 'The key the code checks, e.g. "new-checkout". Lowercase letters, numbers, dashes, underscores.' },
      name: { type: 'string', description: 'Readable name. Defaults to the key.' },
      description: { type: 'string', description: 'What the flag controls.' },
      environment: { type: 'string', enum: ENVIRONMENTS, description: 'Default production.' },
      enabled: { type: 'boolean', description: 'Turn it on straight away. Only when the user asked. Default false.' },
      rolloutPercentage: { type: 'number', description: 'Share of matching users who get it when on, 0 to 100. Default 100.' },
      targetingGroups: TARGETING_PARAM
    },
    required: ['key']
  },
  async plan(_ctx, args, services) {
    need(services.flags, 'Feature flags');
    const key = str(args.key)?.toLowerCase().replace(/\s+/g, '-');
    if (!key || !/^[a-z0-9][a-z0-9_-]*$/.test(key)) {
      throw new BadRequestException('key must start with a letter or number and use only lowercase letters, numbers, dashes or underscores.');
    }
    const env = environment(args.environment) ?? 'production';
    const enabled = args.enabled === true;
    const rollout = percent('rolloutPercentage', args.rolloutPercentage) ?? 100;
    const groups = targetingGroups(args.targetingGroups) ?? [];
    const input = {
      key,
      name: str(args.name),
      description: str(args.description),
      environment: env,
      enabled,
      rolloutPercentage: rollout,
      targetingGroups: groups
    };
    const details = [
      `Key: ${key}`,
      `Environment: ${env}`,
      enabled ? `Turns ON for ${rollout}% of matching users` : 'Starts OFF',
      ...(groups.length ? [describeTargeting(groups)] : [])
    ];
    if (input.description) details.push(`Description: ${input.description}`);
    return { title: `Create flag "${key}"`, details, needsConfirmation: enabled, input };
  },
  async execute(ctx, input, services) {
    const flags = need(services.flags, 'Feature flags');
    const created = await flags.create(ctx.user, { ...input, projectId: ctx.projectId });
    return {
      summary: `Created flag "${created.key}" in ${created.environment}${input.enabled ? ', turned on' : ', off'}.`,
      url: `/dashboard/flags/${encodeURIComponent(created.id)}`,
      data: created
    };
  }
};

const updateFeatureFlag: AskActionTool = {
  name: 'update_feature_flag',
  kind: 'write',
  scope: 'flags:write',
  description:
    'Change a feature flag: turn it on or off, change the rollout percentage or targeting, rename it. Anything left out is kept. ' +
    'Changes to who sees the flag wait for the user to click Confirm.',
  parameters: {
    type: 'object',
    properties: {
      flag: { type: 'string', description: 'The flag id or key, e.g. "new-checkout".' },
      environment: { type: 'string', enum: ENVIRONMENTS, description: 'Only needed when the key exists in several environments.' },
      enabled: { type: 'boolean', description: 'Turn the flag on or off.' },
      rolloutPercentage: { type: 'number', description: 'New rollout, 0 to 100.' },
      targetingGroups: { ...TARGETING_PARAM, description: `Replaces the current targeting. ${TARGETING_PARAM.description}` },
      name: { type: 'string', description: 'New readable name.' },
      description: { type: 'string', description: 'New description.' }
    },
    required: ['flag']
  },
  async plan(ctx, args, services) {
    const flags = need(services.flags, 'Feature flags');
    const ref = str(args.flag);
    if (!ref) throw new BadRequestException('Pass the flag id or key.');
    const flag = await resolveFlag(ctx, flags, ref, environment(args.environment));

    const changes: Record<string, unknown> = {};
    const details: string[] = [];
    let affectsUsers = false;
    if (typeof args.enabled === 'boolean' && args.enabled !== flag.enabled) {
      changes.enabled = args.enabled;
      details.push(args.enabled ? 'Turn ON' : 'Turn OFF');
      affectsUsers = true;
    }
    const rollout = percent('rolloutPercentage', args.rolloutPercentage);
    if (rollout !== undefined && rollout !== flag.rolloutPercentage) {
      changes.rolloutPercentage = rollout;
      details.push(`Rollout: ${flag.rolloutPercentage ?? 0}% → ${rollout}%`);
      affectsUsers = true;
    }
    const groups = targetingGroups(args.targetingGroups);
    if (groups !== undefined) {
      changes.targetingGroups = groups;
      details.push(describeTargeting(groups));
      affectsUsers = true;
    }
    const name = str(args.name);
    if (name && name !== flag.name) {
      changes.name = name;
      details.push(`Rename to "${name}"`);
    }
    if (typeof args.description === 'string') {
      changes.description = args.description.trim();
      details.push('Update description');
    }
    if (Object.keys(changes).length === 0) {
      throw new BadRequestException(`Flag "${flag.key}" already has those settings; nothing to change.`);
    }
    if (flag.environment) details.push(`Environment: ${flag.environment}`);
    return {
      title: `Update flag "${flag.key}"`,
      details,
      needsConfirmation: affectsUsers,
      input: { flagId: flag.id, key: flag.key, changes }
    };
  },
  async execute(ctx, input, services) {
    const flags = need(services.flags, 'Feature flags');
    const flagId = String(input.flagId);
    await flags.update(ctx.user, flagId, { ...(input.changes as Record<string, unknown>), projectId: ctx.projectId });
    return { summary: `Updated flag "${input.key}".`, url: `/dashboard/flags/${encodeURIComponent(flagId)}` };
  }
};

const createDashboard: AskActionTool = {
  name: 'create_dashboard',
  kind: 'write',
  scope: 'dashboards:write',
  description:
    `Create a dashboard, optionally with up to ${MAX_WIDGETS} charts in the same call. Each chart uses the same fields as run_insight_query. ` +
    'Use real event names from list_event_names; do not guess. Runs straight away and the dashboard starts private.',
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Dashboard name, e.g. "Checkout health".' },
      description: { type: 'string', description: 'Optional description.' },
      widgets: {
        type: 'array',
        description: 'Charts to add, in order.',
        items: {
          type: 'object',
          properties: { title: { type: 'string', description: 'Chart title, e.g. "Signups per day".' }, ...INSIGHT_PROPERTIES },
          required: ['title']
        }
      }
    },
    required: ['name']
  },
  async plan(_ctx, args, services) {
    need(services.dashboards, 'Dashboards');
    const name = str(args.name);
    if (!name) throw new BadRequestException('A dashboard needs a name.');
    const raw = Array.isArray(args.widgets) ? args.widgets : [];
    if (raw.length > MAX_WIDGETS) throw new BadRequestException(`Add at most ${MAX_WIDGETS} charts at once.`);
    const widgets = raw.map((w) => insightSpec((w ?? {}) as Record<string, unknown>, 'title'));
    return {
      title: `Create dashboard "${name}"`,
      details: widgets.length ? widgets.map(describeInsight) : ['Empty dashboard'],
      needsConfirmation: false,
      input: { name, description: str(args.description), widgets }
    };
  },
  async execute(ctx, input, services) {
    const dashboards = need(services.dashboards, 'Dashboards');
    const created = await dashboards.create(ctx.user, {
      name: String(input.name),
      description: input.description as string | undefined,
      projectId: ctx.projectId
    });
    const widgets = (input.widgets as InsightSpec[]) ?? [];
    for (const [index, spec] of widgets.entries()) {
      await dashboards.addWidget(ctx.user, created.id, {
        projectId: ctx.projectId,
        title: spec.title,
        layout: widgetLayout(index),
        newInsight: { name: spec.title, type: spec.type, query: spec.query, visualization: spec.visualization }
      });
    }
    return {
      summary: `Created dashboard "${created.name}" with ${widgets.length} chart${widgets.length === 1 ? '' : 's'}.`,
      url: `/dashboard/dashboards/${encodeURIComponent(created.id)}`,
      data: { id: created.id, name: created.name }
    };
  }
};

const addDashboardWidget: AskActionTool = {
  name: 'add_dashboard_widget',
  kind: 'write',
  scope: 'dashboards:write',
  description: 'Add one chart to an existing dashboard, found by id or exact name. Same fields as run_insight_query. Runs straight away.',
  parameters: {
    type: 'object',
    properties: {
      dashboard: { type: 'string', description: 'Dashboard id or exact name.' },
      title: { type: 'string', description: 'Chart title.' },
      ...INSIGHT_PROPERTIES
    },
    required: ['dashboard', 'title']
  },
  async plan(ctx, args, services) {
    const dashboards = need(services.dashboards, 'Dashboards');
    const ref = str(args.dashboard);
    if (!ref) throw new BadRequestException('Pass the dashboard id or name.');
    const dashboard = await resolveDashboard(ctx, dashboards, ref);
    const spec = insightSpec(args, 'title');
    return {
      title: `Add chart to "${dashboard.name}"`,
      details: [describeInsight(spec)],
      needsConfirmation: false,
      input: { dashboardId: dashboard.id, dashboardName: dashboard.name, position: dashboard.widgetsCount ?? 0, spec }
    };
  },
  async execute(ctx, input, services) {
    const dashboards = need(services.dashboards, 'Dashboards');
    const spec = input.spec as InsightSpec;
    const dashboardId = String(input.dashboardId);
    await dashboards.addWidget(ctx.user, dashboardId, {
      projectId: ctx.projectId,
      title: spec.title,
      layout: widgetLayout(Number(input.position) || 0),
      newInsight: { name: spec.title, type: spec.type, query: spec.query, visualization: spec.visualization }
    });
    return { summary: `Added "${spec.title}" to "${input.dashboardName}".`, url: `/dashboard/dashboards/${encodeURIComponent(dashboardId)}` };
  }
};

const saveInsight: AskActionTool = {
  name: 'save_insight',
  kind: 'write',
  scope: 'insights:write',
  description: 'Save a chart as an insight in the Insights library, e.g. after run_insight_query when the user says "save that". Runs straight away.',
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Insight name, e.g. "Signups by country".' },
      description: { type: 'string', description: 'Optional description.' },
      ...INSIGHT_PROPERTIES
    },
    required: ['name']
  },
  async plan(_ctx, args, services) {
    need(services.insights, 'Insights');
    const spec = insightSpec(args, 'name');
    return {
      title: `Save insight "${spec.title}"`,
      details: [describeInsight(spec)],
      needsConfirmation: false,
      input: { spec, description: str(args.description) }
    };
  },
  async execute(ctx, input, services) {
    const insights = need(services.insights, 'Insights');
    const spec = input.spec as InsightSpec;
    const saved = await insights.create(ctx.user, {
      projectId: ctx.projectId,
      name: spec.title,
      description: input.description as string | undefined,
      type: spec.type,
      query: spec.query,
      visualization: spec.visualization
    });
    return { summary: `Saved insight "${saved.name}".`, url: `/dashboard/insights/${encodeURIComponent(saved.id)}`, data: { id: saved.id } };
  }
};

const runInsightQuery: AskActionTool = {
  name: 'run_insight_query',
  kind: 'read',
  scope: 'insights:read',
  description:
    'Answer a question the other tools do not cover with the dashboard insight engine, e.g. "signups by country this month" or "average order value per week". ' +
    'Read-only. The same fields can then be saved with save_insight or added to a dashboard.',
  parameters: { type: 'object', properties: { ...INSIGHT_PROPERTIES }, required: ['type'] },
  async plan(_ctx, args, services) {
    need(services.insights, 'Insights');
    const spec = insightSpec({ ...args, title: 'query' }, 'title');
    return { title: 'Run insight query', details: [], needsConfirmation: false, input: { spec } };
  },
  async execute(ctx, input, services) {
    const insights = need(services.insights, 'Insights');
    const spec = input.spec as InsightSpec;
    const result = await insights.executeQuery(ctx.user, { projectId: ctx.projectId, type: spec.type, query: spec.query });
    return { summary: `Ran a ${spec.type} query.`, data: result };
  }
};

const createFunnel: AskActionTool = {
  name: 'create_funnel',
  kind: 'write',
  scope: 'funnels:write',
  description:
    'Create a funnel from 2 to 12 ordered steps. Call list_event_names first and use real event names; ask the user if a step is unclear. Runs straight away.',
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Funnel name, e.g. "Signup to purchase".' },
      steps: STEPS_PARAM
    },
    required: ['name', 'steps']
  },
  async plan(ctx, args, services) {
    need(services.funnels, 'Funnels');
    const name = str(args.name);
    if (!name) throw new BadRequestException('A funnel needs a name.');
    const steps = funnelSteps(args.steps);
    const unknown = await unknownEvents(ctx, services.analytics, steps);
    if (unknown.length) {
      throw new BadRequestException(
        `These events have never been tracked in this project: ${unknown.join(', ')}. Check list_event_names, or ask the user to confirm the names.`
      );
    }
    return { title: `Create funnel "${name}"`, details: [describeSteps(steps)], needsConfirmation: false, input: { name, steps } };
  },
  async execute(ctx, input, services) {
    const funnels = need(services.funnels, 'Funnels');
    const created = await funnels.create(ctx.user, {
      name: String(input.name),
      steps: input.steps as FunnelStepInput[],
      projectId: ctx.projectId
    });
    return {
      summary: `Created funnel "${created.name}" with ${created.stepCount} steps.`,
      url: `/dashboard/funnels/${encodeURIComponent(created.id)}`,
      data: { id: created.id }
    };
  }
};

const updateFunnel: AskActionTool = {
  name: 'update_funnel',
  kind: 'write',
  scope: 'funnels:write',
  description:
    'Rename a funnel, or replace its steps. Anything left out is kept. A rename runs straight away; replacing steps changes what everyone sees for this funnel, so it waits for the user to click Confirm.',
  parameters: {
    type: 'object',
    properties: {
      funnel: { type: 'string', description: 'Funnel id or exact name.' },
      name: { type: 'string', description: 'New name.' },
      steps: { ...STEPS_PARAM, description: `New steps, replacing all current ones. ${STEPS_PARAM.description}` }
    },
    required: ['funnel']
  },
  async plan(ctx, args, services) {
    const funnels = need(services.funnels, 'Funnels');
    const ref = str(args.funnel);
    if (!ref) throw new BadRequestException('Pass the funnel id or name.');
    const current = await resolveFunnel(ctx, funnels, ref);
    const currentSteps: FunnelStepInput[] = (current.steps ?? []).map((s) =>
      s.label ? { eventName: s.eventName, label: s.label } : { eventName: s.eventName }
    );

    const name = str(args.name) ?? current.name;
    const newSteps = args.steps === undefined ? undefined : funnelSteps(args.steps);
    const stepsChanged = newSteps !== undefined && JSON.stringify(newSteps) !== JSON.stringify(currentSteps);
    if (name === current.name && !stepsChanged) throw new BadRequestException(`Funnel "${current.name}" already looks like that; nothing to change.`);

    const details: string[] = [];
    if (name !== current.name) details.push(`Rename to "${name}"`);
    if (stepsChanged) {
      const unknown = await unknownEvents(ctx, services.analytics, newSteps!);
      if (unknown.length) {
        throw new BadRequestException(
          `These events have never been tracked in this project: ${unknown.join(', ')}. Check list_event_names, or ask the user to confirm the names.`
        );
      }
      details.push(`Before: ${describeSteps(currentSteps).replace('Steps: ', '')}`);
      details.push(`After: ${describeSteps(newSteps!).replace('Steps: ', '')}`);
    }
    return {
      title: `Update funnel "${current.name}"`,
      details,
      needsConfirmation: stepsChanged,
      input: { funnelId: current.id, name, steps: stepsChanged ? newSteps : currentSteps }
    };
  },
  async execute(ctx, input, services) {
    const funnels = need(services.funnels, 'Funnels');
    const funnelId = String(input.funnelId);
    const updated = await funnels.update(ctx.user, funnelId, {
      name: String(input.name),
      steps: input.steps as FunnelStepInput[],
      projectId: ctx.projectId
    });
    return { summary: `Updated funnel "${updated.name}".`, url: `/dashboard/funnels/${encodeURIComponent(funnelId)}` };
  }
};

const listEventNames: AskActionTool = {
  name: 'list_event_names',
  kind: 'read',
  scope: 'insights:read',
  description: 'The event names tracked in this project, busiest first, with counts. Use before building funnels, charts or dashboards, so steps use real events.',
  parameters: { type: 'object', properties: {} },
  async plan(_ctx, _args, services) {
    need(services.analytics, 'Event names');
    return { title: 'List event names', details: [], needsConfirmation: false, input: {} };
  },
  async execute(ctx, _input, services) {
    const analytics = need(services.analytics, 'Event names');
    const { eventNames } = await analytics.listEventNames(ctx.user, ctx.projectId);
    return { summary: `Found ${eventNames.length} event names.`, data: { eventNames: eventNames.slice(0, 200) } };
  }
};

export const ASK_ACTION_TOOLS: AskActionTool[] = [
  createFeatureFlag,
  updateFeatureFlag,
  createDashboard,
  addDashboardWidget,
  saveInsight,
  runInsightQuery,
  createFunnel,
  updateFunnel,
  listEventNames
];
