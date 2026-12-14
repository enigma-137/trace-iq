import { JsonObject, JsonValue } from './types.js';

// A type, not an interface, so it can be spread into a JsonObject request body.
export type AlertDestinations = {
  emailRecipients?: string[];
  webhookUrl?: string;
  notificationGroupIds?: string[];
  chatChannelIds?: string[];
};

const cleanList = (value: JsonValue | undefined) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean) : [];

/**
 * Where create_alert sends, without blanks. The confirmation and the request both read this,
 * so what the user confirms is what is sent. Empty when no usable destination was given.
 */
export function alertDestinations(args: JsonObject): AlertDestinations {
  const out: AlertDestinations = {};
  const emailRecipients = cleanList(args.emailRecipients);
  const notificationGroupIds = cleanList(args.notificationGroupIds);
  const chatChannelIds = cleanList(args.chatChannelIds);
  const webhookUrl = typeof args.webhookUrl === 'string' ? args.webhookUrl.trim() : '';
  if (emailRecipients.length) out.emailRecipients = emailRecipients;
  if (webhookUrl) out.webhookUrl = webhookUrl;
  if (notificationGroupIds.length) out.notificationGroupIds = notificationGroupIds;
  if (chatChannelIds.length) out.chatChannelIds = chatChannelIds;
  return out;
}
