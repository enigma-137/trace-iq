import { request } from './client.js';
import { shapeResponse } from './shape.js';
import { JsonObject, JsonValue, Tool } from './types.js';

/** Tools for the Telegram and WhatsApp chats, and Slack and Discord channels, that alerts and the daily brief go to. */

export const CHAT_SERVICES: Record<string, string> = { telegram: 'Telegram', whatsapp: 'WhatsApp', slack: 'Slack', discord: 'Discord' };

const channelPath = (args: JsonObject) => `/v1/dashboard/briefs/channels/${encodeURIComponent(args.channelId as string)}`;

const NEXT_STEP: Record<string, string> = {
  telegram: 'Give the user "url" to connect a private chat, or "groupUrl" for a group, and ask them to press Start in Telegram.',
  whatsapp:
    'Give the user "url" to open. WhatsApp opens with a message already typed, and sending it connects that chat and agrees to get alerts and briefs there.',
  slack: 'Give the user "url" to open in a browser, where they pick the Slack channel and approve it.',
  discord: 'Give the user "url" to open in a browser, where they pick the Discord channel and approve it. They need the Manage Webhooks permission on that server.'
};

/** The settings update_chat_channel was given, without the ones left out. */
export function channelChanges(args: JsonObject): JsonObject {
  const changes: JsonObject = {};
  for (const key of ['enabled', 'sendHour', 'timezone']) if (args[key] !== undefined) changes[key] = args[key];
  return changes;
}

/**
 * Paused channels among the ones an alert was just pointed at: alerts skip them, so without this
 * the alert looks fine and never arrives. Empty when the list can't be read (a token without alerts:read).
 */
export async function pausedChannelNames(channelIds: string[], projectId?: JsonValue): Promise<string[]> {
  if (channelIds.length === 0) return [];
  try {
    const result = (await request('GET', '/v1/dashboard/alerts', { query: projectId ? { projectId } : {} })) as JsonObject;
    const channels = Array.isArray(result?.chatChannels) ? (result.chatChannels as JsonObject[]) : [];
    return channels
      .filter((channel) => channel.enabled === false && channelIds.includes(String(channel.id)))
      .map((channel) => String(channel.name ?? channel.id));
  } catch {
    return [];
  }
}

export const chatTools: Tool[] = [
  {
    name: 'list_chat_channels',
    title: 'List chat channels',
    description:
      'The Telegram and WhatsApp chats, and Slack and Discord channels, connected to a project: whether each is on, when its brief is sent, ' +
      'and its last error. Also says which services this TraceIQ server supports ("configured"). A paused channel ' +
      '(enabled: false) gets neither the brief nor any alert.',
    requiredScopes: ['analytics:read'],
    annotations: { readOnlyHint: true },
    schema: {
      type: 'object',
      properties: { projectId: { type: 'string', description: 'Optional project id.' } },
      additionalProperties: false
    },
    handler: async (args) =>
      shapeResponse(await request('GET', '/v1/dashboard/briefs', { query: args.projectId ? { projectId: args.projectId } : {} }), { maxItems: 100 })
  },

  {
    name: 'connect_chat_channel',
    title: 'Connect a chat channel',
    description:
      'Get a one-time link that connects a Telegram or WhatsApp chat, or a Slack or Discord channel, to a project. Nothing is connected until ' +
      'the user opens the link and approves it, so give it to them and do not open it yourself. It expires in 15 minutes. ' +
      'Once connected, the channel gets the project’s regular brief and can be used for alerts. Check with list_chat_channels.',
    requiredScopes: ['analytics:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    schema: {
      type: 'object',
      properties: {
        service: { type: 'string', enum: Object.keys(CHAT_SERVICES), description: 'Which chat service to connect.' },
        timezone: { type: 'string', description: 'IANA timezone for the brief, e.g. "Africa/Lagos". Default UTC.' },
        projectId: { type: 'string', description: 'Optional project id.' }
      },
      required: ['service'],
      additionalProperties: false
    },
    handler: async (args) => {
      const service = args.service as string;
      const body: JsonObject = {};
      if (args.timezone !== undefined) body.timezone = args.timezone;
      if (args.projectId !== undefined) body.projectId = args.projectId;
      // Not shaped: shortening a long string would break the link.
      const link = (await request('POST', `/v1/dashboard/briefs/${service}/link`, { body })) as JsonObject;
      return { ...link, nextStep: NEXT_STEP[service] };
    }
  },

  {
    name: 'update_chat_channel',
    title: 'Pause, resume or reschedule a chat channel',
    description:
      'Turn a connected chat channel on or off, or change when its brief is sent. This is one switch for both: a paused channel ' +
      'gets no brief and no alerts. Get the id from list_chat_channels.',
    requiredScopes: ['analytics:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    schema: {
      type: 'object',
      properties: {
        channelId: { type: 'string', description: 'The channel id, from list_chat_channels.' },
        enabled: { type: 'boolean', description: 'true to turn it on, false to pause it.' },
        sendHour: { type: 'integer', description: 'Hour the brief is sent, 0 to 23, in the channel’s timezone.' },
        timezone: { type: 'string', description: 'IANA timezone, e.g. "Africa/Lagos".' }
      },
      required: ['channelId'],
      additionalProperties: false
    },
    handler: async (args) => {
      const body = channelChanges(args);
      if (Object.keys(body).length === 0) throw new Error('Give at least one of "enabled", "sendHour" or "timezone".');
      return shapeResponse(await request('PUT', channelPath(args), { body }));
    }
  },

  {
    name: 'send_brief_now',
    title: 'Send a brief now',
    description:
      'Post the project’s brief to a connected chat channel right away, even if the channel is paused. Everyone in that channel ' +
      'sees it. Get the id from list_chat_channels.',
    requiredScopes: ['analytics:write'],
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    schema: {
      type: 'object',
      properties: { channelId: { type: 'string', description: 'The channel id, from list_chat_channels.' } },
      required: ['channelId'],
      additionalProperties: false
    },
    // Never retried: a slow answer may still have posted the message.
    handler: async (args) => request('POST', `${channelPath(args)}/test`, { retries: 0 })
  }
];
