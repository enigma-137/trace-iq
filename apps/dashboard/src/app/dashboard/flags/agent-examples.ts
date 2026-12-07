import type { AgentExample } from '../AskYourAgentCard';

export const FLAG_AGENT_DESCRIPTION =
  'Ask TraceIQ here, or Claude Code, Cursor or Codex with the TraceIQ MCP connected, to create flags and change rollouts and ' +
  'targeting. Your coding agent can also add the flag check to your code. Changes to who sees a flag ask you to confirm first.';

export const FLAG_AGENT_EXAMPLES: AgentExample[] = [
  {
    label: 'Create a flag',
    prompt: 'Use the TraceIQ MCP to create a feature flag called "new-checkout" in production. Leave it off for now.',
    chatPrompt: 'Create a feature flag called "new-checkout" in production. Leave it off for now.'
  },
  {
    label: 'Gradual rollout',
    prompt: 'Use the TraceIQ MCP to roll out the "new-checkout" feature flag to 10% of users and turn it on.',
    chatPrompt: 'Roll out the "new-checkout" feature flag to 10% of users and turn it on.'
  },
  {
    label: 'Target a segment',
    prompt: 'Use the TraceIQ MCP to turn on the "beta-dashboard" feature flag only for users whose plan is "pro".',
    chatPrompt: 'Turn on the "beta-dashboard" feature flag only for users whose plan is "pro".'
  },
  {
    label: 'Flag + code',
    prompt:
      'Use the TraceIQ MCP to create a feature flag called "new-checkout", then wrap the new checkout flow in this repository ' +
      'with a check for that flag using the TraceIQ SDK, keeping the old flow as the fallback.'
  }
];
