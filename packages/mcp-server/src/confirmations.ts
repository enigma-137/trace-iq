import { alertDestinations, alertProblem, isSecurityAlert, minSeverity } from './alert-destinations.js';
import { CHAT_SERVICES, channelChanges } from './chat-tools.js';
import { JsonObject } from './types.js';

/**
 * Tools that change something people notice (deletes, flags that change what users see,
 * experiments and surveys starting or stopping) or send data out of TraceIQ. Before running one, the server asks the
 * user to confirm through MCP elicitation, when the client supports it. Clients without
 * elicitation still get the tool's destructiveHint and their own approval prompt.
 */

const name = (args: JsonObject, key: string) => (typeof args[key] === 'string' ? `"${args[key]}"` : 'this item');

const rollout = (args: JsonObject) => (typeof args.rolloutPercentage === 'number' ? Math.round(args.rolloutPercentage) : null);

const CONFIRMATIONS: Record<string, (args: JsonObject) => string | null> = {
  update_funnel: (args) => {
    if (!Array.isArray(args.steps)) return null;
    const steps = args.steps.map((step) => (typeof step === 'string' ? step : String((step as JsonObject)?.label ?? (step as JsonObject)?.eventName ?? '?')));
    return `Replace the steps of funnel ${name(args, 'funnelId')} with ${steps.join(' → ')}? Everyone on the project sees the new steps.`;
  },
  delete_funnel: (args) => `Delete funnel ${name(args, 'funnelId')}? Its saved definition is removed for everyone on the project.`,
  create_alert: (args) => {
    if (alertProblem(args)) return null; // the tool refuses it, so there is nothing to confirm
    const { emailRecipients, webhookUrl, notificationGroupIds, chatChannelIds } = alertDestinations(args);
    const list = (label: string, ids?: string[]) => (ids ? `${label} ${ids.map((id) => `"${id}"`).join(', ')}` : null);
    const destinations = [
      emailRecipients ? `email ${emailRecipients.join(', ')}` : null,
      webhookUrl ? `webhook ${webhookUrl}` : null,
      list('notification group', notificationGroupIds),
      list('chat channel', chatChannelIds)
    ].filter(Boolean);
    const to = `send it to ${destinations.join('; ')}?`;
    return isSecurityAlert(args)
      ? `Create security alert ${name(args, 'name')} for findings of ${minSeverity(args)} severity or higher and ${to} Each time it fires, the new security findings and their endpoints go there.`
      : `Create alert ${name(args, 'name')} on event ${name(args, 'eventName')} and ${to} Each time it fires, the event name and its current value go there.`;
  },
  delete_alert: (args) => `Delete alert ${name(args, 'alertId')}? It stops notifying anyone.`,
  connect_chat_channel: (args) =>
    `Create a link to connect ${CHAT_SERVICES[String(args.service)] ?? 'a chat'} to ${
      typeof args.projectId === 'string' ? `project "${args.projectId}"` : 'your default project'
    }? Once someone approves it, that chat gets the project's regular brief, with its traffic and any revenue you track.`,
  update_chat_channel: (args) => {
    const { enabled } = channelChanges(args);
    if (enabled === true) return `Turn on chat channel ${name(args, 'channelId')}? It starts getting the project's brief and any alerts sent to it.`;
    if (enabled === false) return `Pause chat channel ${name(args, 'channelId')}? It stops getting the brief and every alert sent to it.`;
    return null;
  },
  send_brief_now: (args) => `Post the project's brief to chat channel ${name(args, 'channelId')} now? Everyone in that chat sees it.`,
  delete_cohort: (args) => `Delete cohort ${name(args, 'cohortId')}? Insights and flags that use it lose it.`,
  toggle_feature_flag: (args) =>
    `${args.enabled ? 'Turn on' : 'Turn off'} feature flag ${name(args, 'flagId')}? This changes what users see right away.`,
  set_experiment_status: (args) =>
    `Set experiment ${name(args, 'experimentId')} to "${String(args.status ?? '')}"${
      args.winnerVariantKey ? ` with winner "${String(args.winnerVariantKey)}"` : ''
    }? This changes which variant users get.`,
  create_feature_flag: (args) =>
    args.enabled === true
      ? `Create feature flag "${String(args.key ?? '')}" and turn it on for ${rollout(args) ?? 100}% of matching users? This changes what users see right away.`
      : null,
  update_feature_flag: (args) => {
    const changes = [
      typeof args.enabled === 'boolean' ? (args.enabled ? 'turn it on' : 'turn it off') : null,
      rollout(args) !== null ? `set rollout to ${rollout(args)}%` : null,
      Array.isArray(args.targetingGroups) ? (args.targetingGroups.length ? 'replace its targeting' : 'remove its targeting') : null
    ].filter(Boolean);
    return changes.length ? `Update feature flag ${name(args, 'flagId')}: ${changes.join(', ')}? This changes what users see right away.` : null;
  },
  setup_project: (args) =>
    `Add a write key to ${typeof args.projectId === 'string' ? `TraceIQ project "${args.projectId}"` : 'your TraceIQ project'} so your assistant can install TraceIQ in this repo? Existing keys keep working.`,
  email_export: (args) =>
    typeof args.recipientEmail === 'string' && args.recipientEmail.trim()
      ? `Email an export of raw event data (users, properties) to ${args.recipientEmail.trim()}?`
      : null,
  import_events: (args) =>
    `Import ${Array.isArray(args.events) ? args.events.length : 'these'} ${String(args.format ?? '')} events into ${
      typeof args.projectId === 'string' ? `project "${args.projectId}"` : 'your default project'
    }? They become part of the project's history for everyone.`,
  cancel_import_job: (args) => `Stop import job ${name(args, 'jobId')}? Events it already imported stay.`,
  set_survey_status: (args) => `Set survey ${name(args, 'surveyId')} to "${String(args.status ?? '')}"? This changes whether users see it.`
};

export const confirmedTools = Object.keys(CONFIRMATIONS);

export function confirmationMessage(toolName: string, args: JsonObject): string | null {
  return CONFIRMATIONS[toolName]?.(args) ?? null;
}

export const confirmationSchema = {
  type: 'object' as const,
  properties: {
    confirm: { type: 'boolean' as const, title: 'Go ahead', description: 'Tick to run the change.', default: false }
  },
  required: ['confirm']
};

/** True only when the user accepted the form and ticked the box. */
export function isConfirmed(result: { action: string; content?: Record<string, unknown> }): boolean {
  return result.action === 'accept' && result.content?.confirm === true;
}
