'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from '@/lib/toast';
import { useAskTraceIQ } from '@/components/ai/AskTraceIQContext';

const DISMISS_KEY = 'traceiq_flags_agent_card_dismissed_v1';

interface ExamplePrompt {
  label: string;
  /** For Claude Code, Cursor or Codex through the MCP. */
  prompt: string;
  /** The same request for the Ask TraceIQ chat; absent when the chat can't do it (editing code). */
  chatPrompt?: string;
}

const EXAMPLES: ExamplePrompt[] = [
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

/**
 * Shows that flags can be managed from Claude Code, Cursor or Codex through the TraceIQ MCP server:
 * pick an example, copy the instruction, paste it into your agent.
 */
export function AskYourAgentCard({ projectId }: { projectId?: string }) {
  const [visible, setVisible] = useState(false);
  const [selected, setSelected] = useState(0);
  const [copied, setCopied] = useState(false);
  const { openAsk } = useAskTraceIQ();

  useEffect(() => {
    setVisible(localStorage.getItem(DISMISS_KEY) !== 'true');
  }, []);

  if (!visible) return null;

  const example = EXAMPLES[selected];
  const prompt = projectId ? `${example.prompt} Use TraceIQ project ${projectId}.` : example.prompt;

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
      toast.success('Paste it into Claude Code, Cursor or Codex with the TraceIQ MCP connected.', { title: 'Instruction copied' });
    } catch {
      toast.error('Your browser blocked copying. Allow clipboard access and try again.');
    }
  }

  function askTraceIQ() {
    if (!example.chatPrompt) return;
    openAsk({ surface: 'flags', contextTitle: 'Feature flags', initialQuestion: example.chatPrompt });
  }

  function dismiss() {
    localStorage.setItem(DISMISS_KEY, 'true');
    setVisible(false);
  }

  return (
    <section
      aria-labelledby="flags-agent-card-title"
      className="relative rounded-lg border border-neutral-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-950"
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Hide this card"
        className="absolute right-2.5 top-2.5 rounded p-1 text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-md pr-6 lg:pr-0">
          <h2 id="flags-agent-card-title" className="text-sm font-bold text-neutral-900 dark:text-white">
            Ask your agent
          </h2>
          <p className="mt-1 text-xs text-neutral-500 dark:text-slate-400">
            Ask TraceIQ here, or Claude Code, Cursor or Codex with the TraceIQ MCP connected, to create flags and change rollouts and
            targeting. Your coding agent can also add the flag check to your code. Changes to who sees a flag ask you to confirm first.
          </p>
          <Link
            href="/docs?page=mcp"
            className="mt-2 inline-block text-xs font-semibold text-neutral-700 underline underline-offset-4 hover:text-neutral-900 dark:text-slate-300 dark:hover:text-white"
          >
            Connect the MCP server
          </Link>
        </div>

        <div className="min-w-0 flex-1 lg:max-w-xl">
          <div role="radiogroup" aria-label="Example instruction" className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((item, index) => {
              const active = index === selected;
              return (
                <button
                  key={item.label}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    setSelected(index);
                    setCopied(false);
                  }}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-black'
                      : 'border-neutral-200 bg-white text-neutral-600 hover:border-neutral-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-500'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="mt-2 flex items-start gap-2 rounded-md border border-neutral-200 bg-neutral-50 p-2.5 dark:border-slate-800 dark:bg-slate-900">
            <p className="min-w-0 flex-1 font-mono text-[11px] leading-5 text-neutral-700 dark:text-slate-300">{prompt}</p>
            <button
              type="button"
              onClick={() => void copy()}
              className="inline-flex h-7 shrink-0 items-center rounded-md bg-neutral-900 px-2.5 text-[11px] font-semibold text-white transition hover:bg-neutral-800 dark:bg-white dark:text-black dark:hover:bg-slate-200"
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            {example.chatPrompt ? (
              <>
                <button
                  type="button"
                  onClick={askTraceIQ}
                  className="inline-flex h-7 items-center rounded-md border border-neutral-300 bg-white px-2.5 text-[11px] font-semibold text-neutral-800 transition hover:bg-neutral-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Ask TraceIQ
                </button>
                <span className="text-[11px] text-neutral-500 dark:text-slate-400">Opens the chat with this request, ready for you to send.</span>
              </>
            ) : (
              <span className="text-[11px] text-neutral-500 dark:text-slate-400">Editing your code needs a coding agent, so this one is copy only.</span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
