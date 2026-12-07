'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AskAction, useAskTraceIQ } from './AskTraceIQContext';

const STATUS_LABEL: Record<AskAction['status'], string> = {
  pending: 'Needs your confirmation',
  running: 'Working…',
  executed: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled'
};

const STATUS_STYLE: Record<AskAction['status'], string> = {
  pending: 'text-amber-700 dark:text-amber-300',
  running: 'text-blue-700 dark:text-blue-300',
  executed: 'text-emerald-700 dark:text-emerald-300',
  failed: 'text-red-700 dark:text-red-300',
  cancelled: 'text-neutral-500 dark:text-neutral-400'
};

/**
 * A change Ask TraceIQ made or proposed. Pending ones wait for the user: nothing changes
 * until they click Confirm, and only they can confirm it.
 */
export function AskActionCard({ action }: { action: AskAction }) {
  const { decideAction } = useAskTraceIQ();
  const router = useRouter();
  const [busy, setBusy] = useState<'confirm' | 'cancel' | null>(null);

  const expired = action.status === 'pending' && new Date(action.expiresAt).getTime() <= Date.now();
  const status = expired ? 'Expired: ask again for a fresh proposal' : STATUS_LABEL[action.status];

  async function decide(decision: 'confirm' | 'cancel') {
    setBusy(decision);
    const updated = await decideAction(action.id, decision);
    setBusy(null);
    // Pages behind the drawer (e.g. the flags list) show the change without a reload.
    if (updated?.status === 'executed') router.refresh();
  }

  return (
    <div
      className={`rounded-lg border bg-white p-3 text-xs dark:bg-neutral-950/80 ${
        action.status === 'pending' && !expired
          ? 'border-amber-300 dark:border-amber-700/60'
          : 'border-neutral-200 dark:border-neutral-800'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="font-semibold text-neutral-900 dark:text-neutral-100">{action.title}</p>
        <span className={`shrink-0 text-[11px] font-medium ${expired ? STATUS_STYLE.cancelled : STATUS_STYLE[action.status]}`}>{status}</span>
      </div>

      {action.details.length > 0 ? (
        <ul className="mt-1.5 space-y-0.5 text-neutral-600 dark:text-neutral-400">
          {action.details.map((line, i) => (
            <li key={i}>• {line}</li>
          ))}
        </ul>
      ) : null}

      {action.status === 'executed' && action.resultSummary ? (
        <p className="mt-2 text-neutral-700 dark:text-neutral-300">{action.resultSummary}</p>
      ) : null}
      {action.status === 'failed' && action.error ? (
        <p className="mt-2 text-red-700 dark:text-red-300" role="alert">
          {action.error}
        </p>
      ) : null}

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {action.status === 'pending' && !expired ? (
          <>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void decide('confirm')}
              className="inline-flex h-7 items-center rounded-md bg-neutral-900 px-3 text-[11px] font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-neutral-200"
            >
              {busy === 'confirm' ? 'Applying…' : 'Confirm'}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void decide('cancel')}
              className="inline-flex h-7 items-center rounded-md border border-neutral-300 px-3 text-[11px] font-semibold text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-900"
            >
              Cancel
            </button>
          </>
        ) : null}
        {action.status === 'executed' && action.resultUrl ? (
          <Link href={action.resultUrl} className="text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400">
            Open →
          </Link>
        ) : null}
      </div>
    </div>
  );
}
