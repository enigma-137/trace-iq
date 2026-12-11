import { request } from './client.js';
import { shapeResponse } from './shape.js';
import { JsonObject, JsonValue, Tool } from './types.js';

/**
 * Exporting and importing raw events. Wraps /v1/dashboard/export and /v1/dashboard/import.
 * File uploads and PostHog imports stay in the dashboard and CLI: a file can't travel as tool
 * arguments, and a PostHog import would pass a third-party API key through the assistant.
 */

/** Rows export_events returns at most, so an export can't flood the assistant's context. */
export const EXPORT_TOOL_MAX_ROWS = 1000;
/** Rows an emailed export holds at most (the API's own cap). */
export const EMAIL_EXPORT_MAX_ROWS = 50_000;
/** Events per import_events call (the API's batch size). */
export const IMPORT_TOOL_MAX_EVENTS = 500;

const RANGE_PROPERTIES = {
  from: { type: 'string' as const, description: 'Optional ISO start (inclusive). Default: 30 days before "to".' },
  to: { type: 'string' as const, description: 'Optional ISO end (exclusive). Default: now.' },
  event: { type: 'string' as const, description: 'Optional event name to export only that event.' },
  projectId: { type: 'string' as const, description: 'Optional project id.' }
};

function rowLimit(value: JsonValue | undefined, fallback: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) throw new Error('"limit" must be a positive number.');
  return Math.min(Math.floor(value), max);
}

function rangeQuery(args: JsonObject): Record<string, JsonValue> {
  const query: Record<string, JsonValue> = {};
  for (const key of ['projectId', 'from', 'to', 'event']) {
    if (typeof args[key] === 'string' && (args[key] as string).trim()) query[key] = (args[key] as string).trim();
  }
  for (const key of ['from', 'to']) {
    if (query[key] !== undefined && Number.isNaN(new Date(query[key] as string).getTime())) {
      throw new Error(`"${key}" must be an ISO date, e.g. 2026-12-01 or 2026-12-01T09:00:00Z.`);
    }
  }
  return query;
}

function importEvents(value: JsonValue | undefined): JsonObject[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error('"events" must be a non-empty array of event objects.');
  if (value.length > IMPORT_TOOL_MAX_EVENTS) {
    throw new Error(`Send at most ${IMPORT_TOOL_MAX_EVENTS} events per call; split larger imports into several calls.`);
  }
  value.forEach((event, index) => {
    if (!event || typeof event !== 'object' || Array.isArray(event)) throw new Error(`events[${index}] must be an object.`);
  });
  return value as JsonObject[];
}

export const dataTools: Tool[] = [
  {
    name: 'export_events',
    title: 'Export events',
    description:
      `Export raw events (newest first) with their user, session, device, country and properties, for a date range and optionally one event name. ` +
      `Returns at most ${EXPORT_TOOL_MAX_ROWS} rows (default 100); "truncated" is true when more matched, so narrow the range or use email_export for a full file.`,
    requiredScopes: ['exports:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: {
        ...RANGE_PROPERTIES,
        limit: { type: 'number', description: `Rows to return, 1-${EXPORT_TOOL_MAX_ROWS}. Default 100.` }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      const query = { ...rangeQuery(args), limit: rowLimit(args.limit, 100, EXPORT_TOOL_MAX_ROWS) };
      // Rows are kept whole (all of them, up to the limit); only long strings and deep payloads are trimmed.
      return shapeResponse((await request('GET', '/v1/dashboard/export/events', { query })) as JsonValue, {
        maxItems: EXPORT_TOOL_MAX_ROWS
      });
    }
  },

  {
    name: 'email_export',
    title: 'Email an export',
    description:
      `Email a full event export as a CSV or JSON attachment (up to ${EMAIL_EXPORT_MAX_ROWS.toLocaleString('en-US')} rows). ` +
      'It goes to the signed-in account’s email unless recipientEmail is given; sending it anywhere else asks the user to confirm.',
    requiredScopes: ['exports:read'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    schema: {
      type: 'object',
      properties: {
        ...RANGE_PROPERTIES,
        format: { type: 'string', enum: ['csv', 'json'], description: 'Attachment format. Default csv.' },
        recipientEmail: { type: 'string', description: 'Optional address to send it to. Default: the signed-in account’s email.' },
        limit: { type: 'number', description: `Rows to include, 1-${EMAIL_EXPORT_MAX_ROWS}. Default 10000.` }
      },
      additionalProperties: false
    },
    handler: async (args) => {
      const body: JsonObject = { ...rangeQuery(args), limit: rowLimit(args.limit, 10_000, EMAIL_EXPORT_MAX_ROWS) };
      if (args.format !== undefined) body.format = args.format as string;
      if (typeof args.recipientEmail === 'string' && args.recipientEmail.trim()) body.recipientEmail = args.recipientEmail.trim();
      return request('POST', '/v1/dashboard/export/email', { body });
    }
  },

  {
    name: 'import_events',
    title: 'Import events',
    description:
      `Import up to ${IMPORT_TOOL_MAX_EVENTS} historical events into a project, for example a backfill or a copy from another project. ` +
      'format "traceiq" takes TraceIQ export rows (from export_events) or SDK events: { eventName, timestamp or occurredAt, userId or anonymousId, properties, ... }. ' +
      'format "posthog" takes PostHog event objects. Returns counts of imported, skipped and rejected events with reasons. ' +
      'Imported events become part of the project’s history for everyone, so it asks the user to confirm.',
    requiredScopes: ['imports:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    schema: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['traceiq', 'posthog'], description: 'The shape of the events.' },
        events: { type: 'array', description: `1-${IMPORT_TOOL_MAX_EVENTS} event objects.`, items: {} },
        projectId: { type: 'string', description: 'Optional project id to import into.' }
      },
      required: ['format', 'events'],
      additionalProperties: false
    },
    handler: async (args) => {
      const body: JsonObject = { format: args.format as string, events: importEvents(args.events) };
      if (typeof args.projectId === 'string' && args.projectId) body.projectId = args.projectId;
      return request('POST', '/v1/dashboard/import/events', { body });
    }
  },

  {
    name: 'list_import_jobs',
    title: 'List import jobs',
    description:
      'The 20 most recent import jobs for a project (file uploads and PostHog imports started from the dashboard or CLI), with status, progress and counts of imported, skipped and rejected events.',
    requiredScopes: ['imports:write'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: { projectId: { type: 'string', description: 'Optional project id.' } },
      additionalProperties: false
    },
    handler: async (args) => {
      const query: Record<string, JsonValue> = typeof args.projectId === 'string' && args.projectId ? { projectId: args.projectId } : {};
      return shapeResponse((await request('GET', '/v1/dashboard/import/jobs', { query })) as JsonValue);
    }
  },

  {
    name: 'cancel_import_job',
    title: 'Cancel import job',
    description:
      'Stop a running PostHog import job (see list_import_jobs). Events it already imported stay in the project. Asks the user to confirm.',
    requiredScopes: ['imports:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    schema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'The import job id.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['jobId'],
      additionalProperties: false
    },
    handler: async (args) => {
      const query: Record<string, JsonValue> = typeof args.projectId === 'string' && args.projectId ? { projectId: args.projectId } : {};
      return request('POST', `/v1/dashboard/import/jobs/${encodeURIComponent(args.jobId as string)}/cancel`, { query });
    }
  }
];
