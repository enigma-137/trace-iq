'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatEntryDate, type ChangelogEntry } from '@/lib/changelog';
import { markChangelogSeen, readChangelogSeen } from '@/lib/changelog-seen';
import { leadHtml, whatsNewEntries, whatsNewPeriod } from '@/lib/whats-new';
import { DashboardDialog } from './DashboardDialog';
import { primaryButton, secondaryButton } from './settings/SettingsUI';

type Entry = ChangelogEntry & { html: string };

/** The last month (YYYY-MM) whose popup this browser closed. */
const CLOSED_KEY = 'traceiq-whats-new-closed';

/**
 * "What's new" on the Overview, in the first week of each month. Shows recent changelog
 * entries this browser hasn't seen, once: closing it hides it until next month and clears
 * the sidebar dot. Stays out of the way when another dialog is open or anything fails.
 */
export function WhatsNewPopup() {
  const [content, setContent] = useState<{ period: string; latest: string; shown: Entry[]; more: number } | null>(null);

  useEffect(() => {
    const now = new Date();
    const period = whatsNewPeriod(now);
    if (!period) return;
    try {
      if (localStorage.getItem(CLOSED_KEY) === period) return;
    } catch {
      // Storage blocked: closing it could not be remembered, so it would come back on every visit.
      return;
    }

    let cancelled = false;
    fetch('/changelog/entries.json')
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { entries?: Entry[] } | null) => {
        const entries = data?.entries ?? [];
        const { shown, more } = whatsNewEntries(entries, readChangelogSeen(), now);
        if (cancelled || shown.length === 0 || document.querySelector('[role="dialog"]')) return;
        setContent({ period, latest: entries[0].slug, shown, more });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const close = useCallback(() => {
    if (!content) return;
    try {
      localStorage.setItem(CLOSED_KEY, content.period);
    } catch {
      // Closed for this visit only.
    }
    markChangelogSeen(content.latest);
    setContent(null);
  }, [content]);

  if (!content) return null;
  return (
    <DashboardDialog
      open
      title="What's new"
      description="Recent changes in TraceIQ."
      maxWidthClass="max-w-xl"
      onClose={close}
      footer={
        <>
          <a className={secondaryButton} href="/changelog" target="_blank" rel="noreferrer" onClick={close}>
            {content.more > 0 ? `See all entries (${content.more} more)` : 'See all entries'}
          </a>
          <button type="button" className={primaryButton} onClick={close}>
            Got it
          </button>
        </>
      }
    >
      <ul className="divide-y divide-neutral-200 border-y border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
        {content.shown.map((entry) => (
          <li key={entry.slug} className="py-4">
            <time dateTime={entry.date} className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              {formatEntryDate(entry.date)}
            </time>
            <h3 className="mt-1 text-sm font-semibold text-neutral-950 dark:text-white">
              <a href={`/changelog#${entry.slug}`} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
                {entry.title}
              </a>
            </h3>
            {/* Built from this repo's own changelog files, never from user input. */}
            <div
              className="mt-1 text-sm leading-6 text-neutral-600 dark:text-neutral-300 [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-2"
              dangerouslySetInnerHTML={{ __html: leadHtml(entry.html) }}
            />
          </li>
        ))}
      </ul>
    </DashboardDialog>
  );
}
