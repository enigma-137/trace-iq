import { alertDestinations, alertProblem, isSecurityAlert, minSeverity } from './alert-destinations.js';
import { request } from './client.js';
import { compactTimeline, shapeResponse } from './shape.js';
import { Tool, JsonObject, JsonValue } from './types.js';
import { incidentTools } from './incident-tools.js';
import { productTools } from './product-tools.js';
import { accountTools } from './account-tools.js';
import { dataTools } from './data-tools.js';
import { securityTools } from './security-tools.js';
import { chatTools, pausedChannelNames } from './chat-tools.js';

const FLAG_OPERATORS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains', 'not_contains', 'exists', 'not_exists', 'in'];

/** Funnel steps as the API takes them: event names, or { eventName, label } for a readable step name. */
function funnelSteps(value: JsonValue | undefined): JsonValue[] {
  if (!Array.isArray(value)) throw new Error('"steps" must be an array.');
  return value.map((step, index) => {
    if (typeof step === 'string' && step.trim()) return step.trim();
    if (step && typeof step === 'object' && !Array.isArray(step) && typeof step.eventName === 'string' && step.eventName.trim()) {
      const label = typeof step.label === 'string' && step.label.trim() ? step.label.trim() : undefined;
      return label ? { eventName: step.eventName.trim(), label } : step.eventName.trim();
    }
    throw new Error(`Step ${index + 1} must be an event name or { "eventName": "...", "label": "..." }.`);
  });
}

const ALLOW_UNTRACKED = {
  type: 'boolean' as const,
  description: 'Allow steps for events the project has not tracked yet (e.g. a feature that has not shipped). Default false.',
  default: false
};

/**
 * Event names among the steps that the project has never tracked, so a typo doesn't save a funnel
 * that always shows zero. Returns [] when the list can't be read (e.g. a token without insights:read).
 */
async function untrackedEvents(steps: JsonValue[], projectId?: string): Promise<string[]> {
  let known: Set<string>;
  try {
    const result = (await request('GET', '/v1/dashboard/insights/event-names', { query: withProject(projectId) })) as JsonObject;
    if (!Array.isArray(result?.eventNames)) return [];
    known = new Set((result.eventNames as JsonObject[]).map((e) => String(e.eventName)));
  } catch {
    return [];
  }
  const names = steps.map((step) => (typeof step === 'string' ? step : String((step as JsonObject).eventName)));
  return [...new Set(names.filter((n) => !known.has(n)))];
}

async function checkTracked(steps: JsonValue[], args: JsonObject) {
  if (args.allowUntrackedEvents === true) return;
  const missing = await untrackedEvents(steps, args.projectId as string | undefined);
  if (missing.length) {
    throw new Error(
      `These events have never been tracked in this project: ${missing.join(', ')}. ` +
        'Check list_event_names for the right names. If they belong to something not shipped yet, ask the user and pass allowUntrackedEvents: true.'
    );
  }
}

/** Checks targeting groups up front so the assistant gets a precise error instead of a generic 400. */
function targetingGroups(value: JsonValue | undefined): JsonValue[] {
  if (!Array.isArray(value)) throw new Error('"targetingGroups" must be an array of rule groups.');
  value.forEach((group, groupIndex) => {
    const where = `targetingGroups[${groupIndex}]`;
    if (!group || typeof group !== 'object' || Array.isArray(group)) throw new Error(`${where} must be an object with "rules".`);
    if (!Array.isArray(group.rules)) throw new Error(`${where}.rules must be an array.`);
    if (group.rolloutPercentage !== undefined && (typeof group.rolloutPercentage !== 'number' || group.rolloutPercentage < 0 || group.rolloutPercentage > 100)) {
      throw new Error(`${where}.rolloutPercentage must be a number from 0 to 100.`);
    }
    group.rules.forEach((rule, ruleIndex) => {
      const at = `${where}.rules[${ruleIndex}]`;
      if (!rule || typeof rule !== 'object' || Array.isArray(rule)) throw new Error(`${at} must be { property, operator, value }.`);
      if (typeof rule.property !== 'string' || !rule.property.trim()) throw new Error(`${at}.property is required.`);
      if (typeof rule.operator !== 'string' || !FLAG_OPERATORS.includes(rule.operator)) {
        throw new Error(`${at}.operator must be one of: ${FLAG_OPERATORS.join(', ')}.`);
      }
    });
  });
  return value;
}

function percent(key: string, value: JsonValue | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || value < 0 || value > 100) throw new Error(`"${key}" must be a number from 0 to 100.`);
  return Math.round(value);
}

const STEPS_SCHEMA = {
  type: 'array' as const,
  description:
    'Ordered steps, 2 to 12. Each is an event name ("signup_started") or { "eventName": "signup_started", "label": "Started signup" }.',
  items: {}
};

const TARGETING_SCHEMA = {
  type: 'array' as const,
  description:
    'Who the flag targets. A user matches when every rule in any one group passes. Each group: ' +
    '{ "name"?: string, "rolloutPercentage"?: 0-100, "rules": [{ "property": "plan", "operator": "eq", "value": "pro" }] }. ' +
    `Operators: ${FLAG_OPERATORS.join(', ')}. "in" takes an array value; "exists"/"not_exists" ignore value.`,
  items: {}
};

function withProject(projectId?: string): Record<string, JsonValue> {
  return projectId ? { projectId } : {};
}

export const tools: Tool[] = [
  // ---- Projects -----------------------------------------------------------

  {
    name: 'list_projects',
    title: 'List projects',
    description:
      'List the TraceIQ projects accessible with the configured token, including the viewer role on each. Use this first to discover project ids.',
    requiredScopes: ['projects:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {},
      additionalProperties: false
    },
    handler: async () => {
      return shapeResponse(await request('GET', '/v1/dashboard/projects'), { maxItems: 100 });
    }
  },

  // ---- Analytics ----------------------------------------------------------

  {
    name: 'get_analytics_overview',
    title: 'Analytics overview',
    description: `Headline health of a project over a time range (24h, 7d or 30d; default 7d): events, identified users, sessions, revenue vs the previous period, API latency and error rate, top events/devices/countries/referrers, and an event series (hourly for 24h, daily otherwise). The response's "range" field says which window was applied. Good for a high-level "how are we doing?" answer.`,
    requiredScopes: ['analytics:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Optional project id. Defaults to the first accessible project.' },
        range: {
          type: 'string',
          enum: ['24h', '7d', '30d'],
          default: '7d',
          description: 'Time window for every number in the overview.'
        }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      return shapeResponse(
        await request('GET', '/v1/dashboard/overview', {
          query: { ...withProject(args.projectId as string), range: (args.range as string) ?? '7d' }
        }),
        { maxItems: 20 }
      );
    }
  },

  {
    name: 'get_web_analytics',
    title: 'Web analytics',
    description: `Visitors, pageviews, sessions, bounce rate, top pages/devices/countries/sources and active hours, with current vs previous period. Use this to spot traffic changes.`,
    requiredScopes: ['analytics:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        days: { type: 'integer', description: 'Look-back window in days (1-365). Default 30.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      if (args.days !== undefined) query.days = args.days;
      return shapeResponse(await request('GET', '/v1/dashboard/web', { query }));
    }
  },

  {
    name: 'get_api_performance',
    title: 'API performance',
    description: `Per-endpoint API latency (p95, avg), error rate and traffic, plus the slowest, most error-prone, busiest, and least-used routes. Answers "is the API healthy?" and "which endpoint is slow?".`,
    requiredScopes: ['analytics:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        days: { type: 'integer', description: 'Look-back window in days (1-90). Default 7.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      if (args.days !== undefined) query.days = args.days;
      return shapeResponse(await request('GET', '/v1/dashboard/api-performance', { query }), { maxItems: 50 });
    }
  },

  {
    name: 'list_event_names',
    title: 'Event names',
    description: `List the event names tracked in the project with their counts (highest first). Great for schema discovery, answering "what are my most active events?", and picking events for funnels/trends.`,
    requiredScopes: ['insights:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      return shapeResponse(
        await request('GET', '/v1/dashboard/insights/event-names', { query: withProject(args.projectId as string) }),
        { maxItems: 100 }
      );
    }
  },

  {
    name: 'get_trends',
    title: 'Event trends',
    description: `Counts / unique users for an event bucketed over time, with period-over-period change. Answers "is X trending up or down?" and "did this event drop recently?".`,
    requiredScopes: ['insights:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        event: { type: 'string', description: 'The event name to analyze.' },
        interval: { type: 'string', enum: ['hour', 'day', 'week'], default: 'day', description: 'Bucket interval.' },
        days: { type: 'integer', description: 'Look-back window (default 30).' },
        measure: { type: 'string', enum: ['count', 'unique', 'sum', 'avg'], default: 'count', description: 'Metric to chart.' },
        property: { type: 'string', description: 'Property to sum/average (only for sum/avg measure).' },
        breakdown: { type: 'string', description: 'Breakdown series by a property.' },
        filters: { type: 'string', description: 'Optional JSON-encoded filter conditions.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['event'],
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      query.event = args.event as string;
      if (args.interval !== undefined) query.interval = args.interval;
      if (args.days !== undefined) query.days = args.days;
      if (args.measure !== undefined) query.measure = args.measure;
      if (args.property !== undefined) query.property = args.property;
      if (args.breakdown !== undefined) query.breakdown = args.breakdown;
      if (args.filters !== undefined) query.filters = args.filters;
      return shapeResponse(await request('GET', '/v1/dashboard/insights/trends', { query }));
    }
  },

  {
    name: 'get_retention',
    title: 'User retention',
    description: `Cohort retention table (weekly), size-weighted averages and summarized week-1/week-4 retention. Answers "how well do new users come back?".`,
    requiredScopes: ['insights:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        weeks: { type: 'integer', description: 'Number of cohort weeks to compute (default 8).' },
        filters: { type: 'string', description: 'Optional JSON-encoded filter conditions.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      if (args.weeks !== undefined) query.weeks = args.weeks;
      if (args.filters !== undefined) query.filters = args.filters;
      return shapeResponse(await request('GET', '/v1/dashboard/retention', { query }));
    }
  },

  // ---- Funnels ------------------------------------------------------------

  {
    name: 'list_funnels',
    title: 'List funnels',
    description: 'List the project’s funnels (id, name, step count). Start here before analyzing a funnel.',
    requiredScopes: ['funnels:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      return shapeResponse(
        await request('GET', '/v1/dashboard/funnels', { query: withProject(args.projectId as string) }),
        { maxItems: 100 }
      );
    }
  },

  {
    name: 'get_funnel',
    title: 'Get funnel',
    description: 'Get a funnel’s definition: its ordered steps (event names and labels).',
    requiredScopes: ['funnels:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        funnelId: { type: 'string', description: 'The funnel id.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['funnelId'],
      additionalProperties: false
    },
    handler: async (args) => {
      return shapeResponse(
        await request('GET', `/v1/dashboard/funnels/${encodeURIComponent(args.funnelId as string)}`, {
          query: withProject(args.projectId as string)
        })
      );
    }
  },

  {
    name: 'get_funnel_results',
    title: 'Funnel results',
    description: `Conversion and drop-off for each step of a funnel over a window: count, % of start, % of previous, and people dropped from the previous step. Core data for explaining funnel behavior.`,
    requiredScopes: ['funnels:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        funnelId: { type: 'string', description: 'The funnel id.' },
        days: { type: 'integer', description: 'Look-back window in days (default 30).' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['funnelId'],
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      if (args.days !== undefined) query.days = args.days;
      return shapeResponse(
        await request('GET', `/v1/dashboard/funnels/${encodeURIComponent(args.funnelId as string)}/results`, { query })
      );
    }
  },

  {
    name: 'get_funnel_step_users',
    title: 'Funnel step users',
    description: 'Users who reached or dropped off at a given funnel step. Use this to enumerate the people behind a conversion change.',
    requiredScopes: ['funnels:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        funnelId: { type: 'string', description: 'The funnel id.' },
        step: { type: 'integer', description: 'Zero-based step index to inspect.' },
        status: { type: 'string', enum: ['reached', 'dropped'], default: 'reached', description: 'Which users to return.' },
        days: { type: 'integer', description: 'Look-back window in days.' },
        limit: { type: 'integer', description: 'Max users to return (default 50, max 200).' },
        offset: { type: 'integer', description: 'Pagination offset.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['funnelId'],
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      if (args.step !== undefined) query.step = args.step;
      if (args.status !== undefined) query.status = args.status;
      if (args.days !== undefined) query.days = args.days;
      if (args.limit !== undefined) query.limit = args.limit;
      if (args.offset !== undefined) query.offset = args.offset;
      return shapeResponse(
        await request('GET', `/v1/dashboard/funnels/${encodeURIComponent(args.funnelId as string)}/users`, { query }),
        { maxItems: 200 }
      );
    }
  },

  {
    name: 'summarize_funnel_dropoff',
    title: 'Summarize funnel dropoff',
    description: `Generate a plain-language (LLM) explanation of why drop-off happens in a funnel. Best when you want a narrative answer rather than raw numbers.`,
    requiredScopes: ['funnels:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        funnelId: { type: 'string', description: 'The funnel id.' },
        days: { type: 'integer', description: 'Look-back window in days.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['funnelId'],
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      if (args.days !== undefined) query.days = args.days;
      return shapeResponse(
        await request('POST', `/v1/dashboard/ai/funnels/${encodeURIComponent(args.funnelId as string)}/summary`, { query })
      );
    }
  },

  // ---- Errors -------------------------------------------------------------

  {
    name: 'list_error_issues',
    title: 'Error issues',
    description: `Aggregated error issues (grouped by type/message) with counts, status (open, regressed, resolved, ignored) and a daily sparkline. Each issue's "id" is what update_error_issue takes. Answers "what errors are increasing?" and "which exceptions are most common?".`,
    requiredScopes: ['errors:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        days: { type: 'integer', description: 'Look-back window in days (default 30).' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      if (args.days !== undefined) query.days = args.days;
      return shapeResponse(await request('GET', '/v1/dashboard/errors', { query }), { maxItems: 100 });
    }
  },

  {
    name: 'get_error_issue',
    title: 'Error issue detail',
    description: 'Details for one error issue (by type + message): totals, recent samples, and browser/OS breakdown. Deep dive after list_error_issues.',
    requiredScopes: ['errors:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        type: { type: 'string', description: 'The error type (from list_error_issues).' },
        message: { type: 'string', description: 'The exact error message (from list_error_issues).' },
        days: { type: 'integer', description: 'Look-back window in days.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['type', 'message'],
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      if (args.type !== undefined) query.type = args.type;
      if (args.message !== undefined) query.message = args.message;
      if (args.days !== undefined) query.days = args.days;
      return shapeResponse(await request('GET', '/v1/dashboard/errors/issue', { query }));
    }
  },

  // ---- Users --------------------------------------------------------------

  {
    name: 'list_users',
    title: 'List users',
    description: 'Paginated list of users (id, external id, traits, event count, first/last seen). Search by fragment to find a specific person.',
    requiredScopes: ['users:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Optional text to search user ids / traits.' },
        limit: { type: 'integer', description: 'Max users per page (default 50, max 100).' },
        offset: { type: 'integer', description: 'Pagination offset.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      if (args.search !== undefined) query.search = args.search;
      if (args.limit !== undefined) query.limit = args.limit;
      if (args.offset !== undefined) query.offset = args.offset;
      return shapeResponse(await request('GET', '/v1/dashboard/users', { query }), { maxItems: 100 });
    }
  },

  {
    name: 'get_user',
    title: 'Get user',
    description: 'Full profile for one user: traits, event/session counts, and last device/country.',
    requiredScopes: ['users:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        userId: { type: 'string', description: 'The user id.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['userId'],
      additionalProperties: false
    },
    handler: async (args) => {
      return shapeResponse(
        await request('GET', `/v1/dashboard/users/${encodeURIComponent(args.userId as string)}`, {
          query: withProject(args.projectId as string)
        })
      );
    }
  },

  {
    name: 'get_user_timeline',
    title: 'User timeline',
    description: `A concise, chronological activity feed for one user: recent events with timestamps and key properties. Shaped to fit in context without dumping full payloads.`,
    requiredScopes: ['users:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        userId: { type: 'string', description: 'The user id.' },
        keyProps: { type: 'string', description: 'Comma-separated property names to include (e.g. "value,plan,status").' },
        limit: { type: 'integer', description: 'Max events to return (default 50).' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['userId'],
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      if (args.limit !== undefined) query.limit = args.limit;
      const data = (await request('GET', `/v1/dashboard/users/${encodeURIComponent(args.userId as string)}/timeline`, {
        query
      })) as JsonObject;
      const items = (data.items as Array<Record<string, unknown>>) ?? [];
      const keyProps =
        typeof args.keyProps === 'string' && args.keyProps.trim()
          ? args.keyProps.split(',').map((s) => s.trim()).filter(Boolean)
          : [];
      const limit = typeof args.limit === 'number' ? args.limit : 50;
      return {
        ...data,
        items: compactTimeline(items, keyProps, limit)
      };
    }
  },

  // ---- Feature flags & alerts (read) --------------------------------------

  {
    name: 'list_feature_flags',
    title: 'List feature flags',
    description: 'List the feature flags for a project with their enabled state, rollout, and overrides.',
    requiredScopes: ['flags:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      return shapeResponse(
        await request('GET', '/v1/dashboard/flags', { query: withProject(args.projectId as string) }),
        { maxItems: 100 }
      );
    }
  },

  {
    name: 'list_alerts',
    title: 'List alerts',
    description:
      'List the configured alerts and the most recent times they fired. Also returns the project’s notificationGroups and ' +
      'chatChannels (connected Telegram and WhatsApp chats, Slack and Discord channels), whose ids create_alert takes as destinations.',
    requiredScopes: ['alerts:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      return shapeResponse(
        await request('GET', '/v1/dashboard/alerts', { query: withProject(args.projectId as string) }),
        { maxItems: 100 }
      );
    }
  },

  // ---- Composed / intent tools --------------------------------------------

  {
    name: 'explain_conversion_drop',
    title: 'Explain conversion drop',
    description: `Analyze a funnel together with site traffic and explain where conversions drop and how overall traffic moved. Returns the biggest drop-off step plus a short, data-backed interpretation. Use this to answer "why did conversions drop?" without stitching raw endpoints yourself.`,
    requiredScopes: ['funnels:read', 'analytics:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        funnelId: { type: 'string', description: 'The funnel id to analyze.' },
        days: { type: 'integer', default: 14, description: 'Look-back window in days.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['funnelId'],
      additionalProperties: false
    },
    handler: async (args) => {
      const funnelId = encodeURIComponent(args.funnelId as string);
      const projectId = args.projectId as string | undefined;
      const days = (args.days as number) ?? 14;

      const results = (await request('GET', `/v1/dashboard/funnels/${funnelId}/results`, {
        query: { ...withProject(projectId), days }
      })) as JsonObject;
      const web = (await request('GET', '/v1/dashboard/web', {
        query: { ...withProject(projectId), days }
      })) as JsonObject;

      const steps = (results.steps as Array<Record<string, unknown>> | undefined) ?? [];
      return {
        funnel: results.funnel,
        days,
        steps: shapeResponse(steps as JsonValue),
        biggestDrop: biggestDrop(steps),
        traffic: siteTrafficChange(web),
        interpretation: funnelInterpretation(steps, siteTrafficChange(web))
      };
    }
  },

  {
    name: 'summarize_api_health',
    title: 'Summarize API health',
    description: `High-level health of a project's API: overall error rate, average/p95 latency, and the slowest, most error-prone, and busiest endpoints. Answers "is the API healthy?" and "what changed?" in one call.`,
    requiredScopes: ['analytics:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        days: { type: 'integer', default: 30, description: 'Look-back window in days.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      const days = (args.days as number) ?? 30;
      query.days = days;
      const data = (await request('GET', '/v1/dashboard/api-performance', { query })) as JsonObject;
      return summarizeApiHealth(data, days);
    }
  },

  {
    name: 'show_retention_changes',
    title: 'Show retention changes',
    description: `Retention cohorts with a plain-language note on how the latest cohorts compare to the average — helps answer "is retention getting better or worse?".`,
    requiredScopes: ['insights:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        weeks: { type: 'integer', default: 8, description: 'Number of cohort weeks (default 8).' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      const query = withProject(args.projectId as string);
      const weeks = (args.weeks as number) ?? 8;
      query.weeks = weeks;
      const data = (await request('GET', '/v1/dashboard/retention', { query })) as JsonObject;
      return {
        ...(shapeResponse(data) as JsonObject),
        note: retentionNote(data)
      };
    }
  },

  {
    name: 'find_users_who_failed_checkout',
    title: 'Find users who failed checkout',
    description: `Identify users who reached a funnel but dropped at the final step — potential lost conversions. Takes a funnel and returns the drop-off point plus the users who abandoned it.`,
    requiredScopes: ['funnels:read', 'users:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        funnelId: { type: 'string', description: 'The funnel representing the checkout (last step = purchase).' },
        step: { type: 'integer', description: 'Optional step index to treat as the checkout step. Defaults to the last step.' },
        limit: { type: 'integer', default: 25, description: 'Max users to return.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['funnelId'],
      additionalProperties: false
    },
    handler: async (args) => {
      const funnelId = encodeURIComponent(args.funnelId as string);
      const base = withProject(args.projectId as string);
      const funnel = (await request('GET', `/v1/dashboard/funnels/${funnelId}`, { query: base })) as JsonObject;
      const steps = (funnel.steps as Array<Record<string, unknown>> | undefined) ?? [];
      const stepIndex = typeof args.step === 'number' ? args.step : Math.max(0, steps.length - 1);
      const limit = (args.limit as number) ?? 25;

      const users = (await request('GET', `/v1/dashboard/funnels/${funnelId}/users`, {
        query: { ...base, step: stepIndex, status: 'dropped', limit }
      })) as JsonObject;

      const stepDef = steps[stepIndex];
      return {
        funnelName: typeof funnel.name === 'string' ? funnel.name : funnel.id,
        checkoutStep: {
          index: stepIndex,
          eventName: stepDef?.eventName ?? null,
          label: stepDef?.label ?? null
        },
        dropped: shapeResponse(users as JsonValue, { maxItems: 200 }),
        note: `These users entered the funnel and dropped before completing step ${stepIndex + 1}.`
      };
    }
  },

  // ---- Guarded mutations --------------------------------------------------

  {
    name: 'toggle_feature_flag',
    title: 'Toggle feature flag',
    description: 'Enable or disable a TraceIQ feature flag. A reversible, targeted change.',
    requiredScopes: ['flags:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    schema: {
      type: 'object',
      properties: {
        flagId: { type: 'string', description: 'TraceIQ feature flag id.' },
        enabled: { type: 'boolean', description: 'Whether the flag should be enabled.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['flagId', 'enabled'],
      additionalProperties: false
    },
    handler: async (args) => {
      return request('PUT', `/v1/dashboard/flags/${encodeURIComponent(args.flagId as string)}`, {
        body: {
          enabled: args.enabled,
          ...(args.projectId !== undefined ? { projectId: args.projectId } : {})
        }
      });
    }
  },

  {
    name: 'create_feature_flag',
    title: 'Create feature flag',
    description:
      'Create a feature flag. It starts off unless enabled is true; turning it on at creation asks the user to confirm. ' +
      'Set rolloutPercentage for a gradual rollout and targetingGroups to aim it at some users.',
    requiredScopes: ['flags:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    schema: {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          description: 'The key your code checks, e.g. "new-checkout". Lowercase letters, numbers, dashes and underscores.'
        },
        name: { type: 'string', description: 'Readable name. Defaults to the key.' },
        description: { type: 'string', description: 'What the flag controls.' },
        enabled: { type: 'boolean', description: 'Turn it on straight away. Default false.', default: false },
        rolloutPercentage: {
          type: 'number',
          description: 'Share of matching users who get the flag when it is on, 0 to 100. Default 100.',
          default: 100
        },
        environment: {
          type: 'string',
          enum: ['production', 'staging', 'development'],
          description: 'Environment. Default production.'
        },
        targetingGroups: TARGETING_SCHEMA,
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['key'],
      additionalProperties: false
    },
    handler: async (args) => {
      const body: JsonObject = {
        key: args.key,
        enabled: args.enabled ?? false,
        rolloutPercentage: percent('rolloutPercentage', args.rolloutPercentage) ?? 100
      };
      for (const key of ['name', 'description', 'environment', 'projectId']) if (args[key] !== undefined) body[key] = args[key];
      if (args.targetingGroups !== undefined) body.targetingGroups = targetingGroups(args.targetingGroups);
      return request('POST', '/v1/dashboard/flags', { body });
    }
  },

  {
    name: 'update_feature_flag',
    title: 'Update feature flag',
    description:
      'Change a feature flag: rollout percentage, targeting, on/off, name or description. Anything left out is kept. ' +
      'Changes that affect who gets the flag ask the user to confirm.',
    requiredScopes: ['flags:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    schema: {
      type: 'object',
      properties: {
        flagId: { type: 'string', description: 'TraceIQ feature flag id (from list_feature_flags).' },
        name: { type: 'string', description: 'New readable name.' },
        description: { type: 'string', description: 'New description.' },
        enabled: { type: 'boolean', description: 'Turn the flag on or off.' },
        rolloutPercentage: { type: 'number', description: 'New rollout, 0 to 100.' },
        targetingGroups: { ...TARGETING_SCHEMA, description: `Replaces the current targeting; [] removes it. ${TARGETING_SCHEMA.description}` },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['flagId'],
      additionalProperties: false
    },
    handler: async (args) => {
      const body: JsonObject = {};
      for (const key of ['name', 'description', 'enabled', 'projectId']) if (args[key] !== undefined) body[key] = args[key];
      const rollout = percent('rolloutPercentage', args.rolloutPercentage);
      if (rollout !== undefined) body.rolloutPercentage = rollout;
      if (args.targetingGroups !== undefined) body.targetingGroups = targetingGroups(args.targetingGroups);
      if (Object.keys(body).every((key) => key === 'projectId')) throw new Error('Pass at least one field to change.');
      return request('PUT', `/v1/dashboard/flags/${encodeURIComponent(args.flagId as string)}`, { body });
    }
  },

  {
    name: 'create_funnel',
    title: 'Create funnel',
    description:
      'Create a funnel from 2 to 12 ordered steps. Each step is an event name, optionally with a readable label. ' +
      'Use list_event_names first to pick real events: steps for events never tracked are refused unless allowUntrackedEvents is true. Non-destructive.',
    requiredScopes: ['funnels:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Funnel name.' },
        steps: STEPS_SCHEMA,
        allowUntrackedEvents: ALLOW_UNTRACKED,
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['name', 'steps'],
      additionalProperties: false
    },
    handler: async (args) => {
      const steps = funnelSteps(args.steps);
      await checkTracked(steps, args);
      return request('POST', '/v1/dashboard/funnels', {
        body: {
          name: args.name,
          steps,
          ...(args.projectId !== undefined ? { projectId: args.projectId } : {})
        }
      });
    }
  },

  {
    name: 'update_funnel',
    title: 'Update funnel',
    description:
      'Rename a funnel, replace its steps, or both. Anything left out is kept. Replacing steps changes the funnel for everyone on the project, ' +
      'so it asks the user to confirm; steps for events never tracked are refused unless allowUntrackedEvents is true.',
    requiredScopes: ['funnels:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    schema: {
      type: 'object',
      properties: {
        funnelId: { type: 'string', description: 'The funnel id.' },
        name: { type: 'string', description: 'New funnel name.' },
        steps: { ...STEPS_SCHEMA, description: `New steps, replacing the old ones. ${STEPS_SCHEMA.description}` },
        allowUntrackedEvents: ALLOW_UNTRACKED,
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['funnelId'],
      additionalProperties: false
    },
    handler: async (args) => {
      if (args.name === undefined && args.steps === undefined) throw new Error('Pass "name", "steps" or both.');
      const path = `/v1/dashboard/funnels/${encodeURIComponent(args.funnelId as string)}`;
      const project = args.projectId !== undefined ? { projectId: args.projectId } : {};

      // The API replaces the whole funnel, so fill in whatever was left out from the saved one.
      let name = args.name;
      let steps = args.steps !== undefined ? funnelSteps(args.steps) : undefined;
      if (steps !== undefined) await checkTracked(steps, args);
      if (name === undefined || steps === undefined) {
        const current = (await request('GET', path, { query: withProject(args.projectId as string) })) as JsonObject;
        name ??= current.name;
        steps ??= Array.isArray(current.steps)
          ? (current.steps as JsonObject[])
              .slice()
              .sort((a, b) => Number(a.order) - Number(b.order))
              .map((step) => (typeof step.label === 'string' && step.label ? { eventName: step.eventName, label: step.label } : step.eventName))
          : undefined;
      }
      return request('PUT', path, { body: { name: name as JsonValue, steps: steps as JsonValue, ...project } });
    }
  },

  {
    name: 'delete_funnel',
    title: 'Delete funnel',
    description: 'Permanently delete a funnel and its steps. This cannot be undone.',
    requiredScopes: ['funnels:write'],
    annotations: { readOnlyHint: false, destructiveHint: true },
    schema: {
      type: 'object',
      properties: {
        funnelId: { type: 'string', description: 'The funnel id to delete.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['funnelId'],
      additionalProperties: false
    },
    handler: async (args) => {
      return request('DELETE', `/v1/dashboard/funnels/${encodeURIComponent(args.funnelId as string)}`, {
        query: withProject(args.projectId as string)
      });
    }
  },

  {
    name: 'create_alert',
    title: 'Create alert',
    description:
      'Create a metric alert (e.g. "notify when signups drops by 20%"), or with kind "security" an alert on new API security ' +
      'findings at minSeverity or higher (the token also needs security:read). Needs at least one destination: emailRecipients, ' +
      'webhookUrl, notificationGroupIds or chatChannelIds. list_alerts returns the project’s notificationGroups and chatChannels ' +
      'with their ids; a paused channel (enabled: false) gets no alerts. Use only destinations the user asked for; alerts send data out of TraceIQ, so the user is asked to confirm them.',
    requiredScopes: ['alerts:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Alert name.' },
        kind: {
          type: 'string',
          enum: ['metric', 'security'],
          default: 'metric',
          description: 'metric watches an event; security reports new API security findings and ignores the event fields.'
        },
        minSeverity: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'critical'],
          description: 'Security alerts only: report findings at this severity or higher. Default high.'
        },
        eventName: { type: 'string', description: 'The event to watch. Required for metric alerts.' },
        measure: { type: 'string', enum: ['count', 'unique', 'sum', 'avg'], default: 'count' },
        property: { type: 'string', description: 'Property for sum/avg measures.' },
        condition: { type: 'string', enum: ['above', 'below', 'drops_by', 'spikes_by'], default: 'above' },
        threshold: { type: 'number', description: 'Trigger threshold. Required for metric alerts.' },
        windowHours: { type: 'integer', default: 24, description: 'Evaluation window in hours.' },
        emailRecipients: { type: 'array', items: { type: 'string' }, description: 'Email addresses to notify.' },
        webhookUrl: { type: 'string', description: 'Public http(s) URL to POST to when the alert fires.' },
        notificationGroupIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Ids of notification groups to email, from notificationGroups in list_alerts.'
        },
        chatChannelIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Ids of connected Telegram or WhatsApp chats, or Slack or Discord channels, to post to, from chatChannels in list_alerts.'
        },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['name'],
      additionalProperties: false
    },
    handler: async (args) => {
      const problem = alertProblem(args);
      if (problem) throw new Error(problem);
      const body: JsonObject = { name: args.name, ...alertDestinations(args) };
      if (isSecurityAlert(args)) {
        body.kind = 'security';
        body.minSeverity = minSeverity(args);
      } else {
        body.eventName = args.eventName;
        body.threshold = args.threshold;
        if (args.measure !== undefined) body.measure = args.measure;
        if (args.property !== undefined) body.property = args.property;
        if (args.condition !== undefined) body.condition = args.condition;
        if (args.windowHours !== undefined) body.windowHours = args.windowHours;
      }
      if (args.projectId !== undefined) body.projectId = args.projectId;
      const created = (await request('POST', '/v1/dashboard/alerts', { body })) as JsonObject;
      const paused = await pausedChannelNames((body.chatChannelIds as string[] | undefined) ?? [], args.projectId);
      if (paused.length === 0) return created;
      return {
        ...created,
        warning:
          `The alert was created, but these channels are paused and will not get it: ${paused.join(', ')}. ` +
          'Tell the user. update_chat_channel turns a channel on, which also resumes its brief.'
      };
    }
  },

  {
    name: 'set_alert_enabled',
    title: 'Enable/disable alert',
    description: 'Enable or disable an existing alert. Reversible.',
    requiredScopes: ['alerts:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    schema: {
      type: 'object',
      properties: {
        alertId: { type: 'string', description: 'The alert id.' },
        enabled: { type: 'boolean', description: 'Whether the alert should be active.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['alertId', 'enabled'],
      additionalProperties: false
    },
    handler: async (args) => {
      return request('PUT', `/v1/dashboard/alerts/${encodeURIComponent(args.alertId as string)}`, {
        body: {
          enabled: args.enabled,
          ...(args.projectId !== undefined ? { projectId: args.projectId } : {})
        }
      });
    }
  },

  {
    name: 'delete_alert',
    title: 'Delete alert',
    description: 'Permanently delete an alert. This cannot be undone.',
    requiredScopes: ['alerts:write'],
    annotations: { readOnlyHint: false, destructiveHint: true },
    schema: {
      type: 'object',
      properties: {
        alertId: { type: 'string', description: 'The alert id to delete.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['alertId'],
      additionalProperties: false
    },
    handler: async (args) => {
      return request('DELETE', `/v1/dashboard/alerts/${encodeURIComponent(args.alertId as string)}`, {
        query: withProject(args.projectId as string)
      });
    }
  },

  // ---- Short links ----------------------------------------------------------

  {
    name: 'list_links',
    title: 'List short links',
    description:
      "List the project's short links with their short URL, destination, UTM tags and all-time click count. Each click is also a `$link_click` event (properties: linkId, slug, referrerHost, utm_*) usable in trends and funnels.",
    requiredScopes: ['links:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      return shapeResponse(
        await request('GET', '/v1/dashboard/links', { query: withProject(args.projectId as string) }),
        { maxItems: 100 }
      );
    }
  },

  {
    name: 'get_link_stats',
    title: 'Short link clicks',
    description: 'Daily clicks plus top referrers, countries and device types for one short link.',
    requiredScopes: ['links:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        linkId: { type: 'string', description: 'The link id (from list_links).' },
        days: { type: 'integer', default: 30, description: 'Look-back window in days (1-90).' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['linkId'],
      additionalProperties: false
    },
    handler: async (args) => {
      return request('GET', `/v1/dashboard/links/${encodeURIComponent(args.linkId as string)}`, {
        query: { ...withProject(args.projectId as string), days: (args.days as number) ?? 30 }
      });
    }
  },

  {
    name: 'create_link',
    title: 'Create short link',
    description:
      'Create a short link that redirects to a destination URL and records every click as a `$link_click` event. Leave slug empty for a random one. Non-destructive.',
    requiredScopes: ['links:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    schema: {
      type: 'object',
      properties: {
        destinationUrl: { type: 'string', description: 'Full http(s) URL people are sent to.' },
        slug: { type: 'string', description: 'Optional custom slug: 3-64 lowercase letters, numbers, dashes or underscores.' },
        title: { type: 'string', description: 'Optional label shown in the dashboard.' },
        utmSource: { type: 'string', description: 'Optional utm_source added to the destination.' },
        utmMedium: { type: 'string', description: 'Optional utm_medium.' },
        utmCampaign: { type: 'string', description: 'Optional utm_campaign.' },
        expiresAt: { type: 'string', description: 'Optional ISO date after which the link stops redirecting.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['destinationUrl'],
      additionalProperties: false
    },
    handler: async (args) => {
      const body: JsonObject = { destinationUrl: args.destinationUrl as string };
      for (const key of ['slug', 'title', 'utmSource', 'utmMedium', 'utmCampaign', 'expiresAt', 'projectId']) {
        if (args[key] !== undefined) body[key] = args[key] as JsonValue;
      }
      return request('POST', '/v1/dashboard/links', { body });
    }
  },
  ...incidentTools,
  ...securityTools,
  ...chatTools,
  ...productTools,
  ...dataTools,
  ...accountTools
];


// ---- Composed-tool helpers -------------------------------------------------

type StepRow = Record<string, unknown>;

function biggestDrop(steps: StepRow[]): unknown {
  if (steps.length < 2) return null;
  let worst: StepRow | null = null;
  let worstRate = -1;
  for (let i = 1; i < steps.length; i += 1) {
    const rate = typeof steps[i].conversionFromPrevious === 'number' ? (steps[i].conversionFromPrevious as number) : 1;
    const dropRate = (1 - rate) * 100;
    if (dropRate > worstRate) {
      worstRate = dropRate;
      worst = steps[i];
    }
  }
  if (!worst) return null;
  return {
    eventName: worst.eventName ?? null,
    label: worst.label ?? null,
    droppedFromPrevious: worst.droppedFromPrevious ?? 0,
    dropRatePct: Math.round(worstRate * 10) / 10
  };
}

function siteTrafficChange(web: JsonObject): JsonValue | null {
  const current = (web.current as Record<string, unknown> | undefined) ?? {};
  const previous = (web.previous as Record<string, unknown> | undefined) ?? {};
  const build = (key: string): JsonValue | null => {
    const now = current[key];
    const prev = previous[key];
    if (typeof now !== 'number' || typeof prev !== 'number') return null;
    const change = prev === 0 ? null : Math.round(((now - prev) / prev) * 1000) / 10;
    return { current: now, previous: prev, changePct: change };
  };
  const visitors = build('visitors');
  const pageviews = build('pageviews');
  if (!visitors && !pageviews) return null;
  return { visitors, pageviews };
}

function funnelInterpretation(steps: StepRow[], traffic: JsonValue | null): string {
  const drop = biggestDrop(steps);
  const parts: string[] = [];
  if (steps.length < 2) {
    return 'This funnel does not have enough steps to analyze a dropout.';
  }
  if (drop && typeof drop === 'object') {
    parts.push(
      `The biggest drop-off is at step "${(drop as JsonObject).label ?? (drop as JsonObject).eventName}" where ${(drop as JsonObject).dropRatePct}% of users left the previous step.`
    );
  } else {
    parts.push('Conversions hold steady across all steps.');
  }
  if (traffic && typeof traffic === 'object') {
    const visitors = (traffic as JsonObject).visitors as JsonObject | null;
    if (visitors && typeof visitors.changePct === 'number') {
      parts.push(
        visitors.changePct >= 0
          ? `Site traffic is up ${visitors.changePct}% period-over-period, so a funnel drop is not caused by declining visitors.`
          : `Site traffic is down ${Math.abs(visitors.changePct)}% period-over-period, which may partly explain lower conversion counts.`
      );
    }
  }
  return parts.join(' ');
}

function summarizeApiHealth(data: JsonObject, days: number): unknown {
  const summary = (data.summary as Record<string, unknown>) ?? {};
  const pickTop = (key: string): JsonValue => {
    const rows = data[key];
    if (!Array.isArray(rows)) return [];
    return shapeResponse(rows.slice(0, 6) as JsonValue);
  };
  const errorRate = typeof summary.errorRate === 'number' ? summary.errorRate : null;
  const verdict =
    errorRate === null
      ? 'No API traffic recorded in this window.'
      : errorRate === 0
        ? 'No errors recorded — the API looks healthy.'
        : errorRate > 5
          ? `Error rate is high (${errorRate}%) and needs attention.`
          : `Error rate is acceptable (${errorRate}%).`;
  return {
    days,
    verdict,
    summary,
    slowestEndpoints: pickTop('highestLatency'),
    mostErrorProne: pickTop('highestError'),
    busiestEndpoints: pickTop('mostRequests')
  };
}

function retentionNote(data: JsonObject): string {
  const summary = (data.summary as Record<string, unknown>) ?? {};
  const week1 = summary.week1;
  const week4 = summary.week4;
  if (typeof week1 !== 'number' && typeof week4 !== 'number') {
    return 'Not enough cohorts to compare retention yet.';
  }
  const parts: string[] = [];
  if (typeof week1 === 'number') parts.push(`Week-1 retention is ${week1}%.`);
  if (typeof week4 === 'number') parts.push(`Week-4 retention is ${week4}%.`);
  return parts.join(' ');
}