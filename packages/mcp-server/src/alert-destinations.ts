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

export const isSecurityAlert = (args: JsonObject) => args.kind === 'security';

/** Findings at this severity or higher are sent; the API's default, named so the user can confirm it. */
export const minSeverity = (args: JsonObject) => (typeof args.minSeverity === 'string' ? args.minSeverity : 'high');

/** What is missing before create_alert can run, or null. Checked before asking the user to confirm. */
export function alertProblem(args: JsonObject): string | null {
  if (!isSecurityAlert(args)) {
    if (typeof args.eventName !== 'string' || !args.eventName.trim()) return 'Missing required argument "eventName" for a metric alert.';
    if (typeof args.threshold !== 'number') return 'Missing required argument "threshold" for a metric alert.';
  }
  if (Object.keys(alertDestinations(args)).length === 0) {
    return (
      'Pick at least one destination: emailRecipients, webhookUrl, notificationGroupIds or chatChannelIds. ' +
      'list_alerts returns the project’s notificationGroups and chatChannels.'
    );
  }
  return null;
}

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
