import type { AgentExample } from '../AskYourAgentCard';

export const FUNNEL_AGENT_DESCRIPTION =
  "Not sure which events to pick? Ask TraceIQ here, or Claude Code, Cursor or Codex with the TraceIQ MCP connected, to build a " +
  "funnel from the events your app already tracks, or to find where users drop off. Your coding agent can also add tracking for " +
  'steps you don\'t record yet. Replacing an existing funnel\'s steps asks you to confirm first.';

export const FUNNEL_AGENT_EXAMPLES: AgentExample[] = [
  {
    label: 'Signup funnel',
    prompt:
      'Use the TraceIQ MCP to list my event names, then create a funnel called "Signup to first action" from the start of signup ' +
      'to the first key action after it. Ask me if a step is unclear.',
    chatPrompt:
      'Create a funnel called "Signup to first action" from the start of signup to the first key action after it, using my real ' +
      'event names. Ask me if a step is unclear.'
  },
  {
    label: 'Checkout funnel',
    prompt:
      'Use the TraceIQ MCP to list my event names, then create a "Checkout" funnel: product or cart viewed, checkout started, ' +
      'payment completed. Ask me if a step is unclear.',
    chatPrompt:
      'Create a "Checkout" funnel: product or cart viewed, checkout started, payment completed, using my real event names. ' +
      'Ask me if a step is unclear.'
  },
  {
    label: 'Find the drop-off',
    prompt:
      'Use the TraceIQ MCP to look at my funnels for the last 30 days: which step loses the most users, and what could explain it?',
    chatPrompt: 'Which step in my funnels loses the most users in the last 30 days, and what could explain it?'
  },
  {
    label: 'Track + funnel',
    prompt:
      'Use the TraceIQ MCP to list my event names. For each checkout step this repository doesn\'t track yet, add a TraceIQ track ' +
      'call using the SDK already installed, then create a "Checkout" funnel from those steps (pass allowUntrackedEvents for the new ' +
      'events, since they have not been sent yet).'
  }
];
