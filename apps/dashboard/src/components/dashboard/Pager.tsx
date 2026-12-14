'use client';

import { secondaryButtonSm } from './DashCard';

/** "11–20 of 37" with previous and next buttons. Renders nothing when everything fits on one page. */
export function Pager({
  page,
  pageSize,
  total,
  disabled = false,
  label,
  onPage
}: {
  page: number;
  pageSize: number;
  total: number;
  disabled?: boolean;
  /** Names the list for screen readers, e.g. "Findings". */
  label: string;
  onPage: (page: number) => void;
}) {
  if (total <= pageSize) return null;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  return (
    <nav
      aria-label={`${label} pages`}
      className="flex items-center justify-between gap-3 border-t border-neutral-100 px-4 py-2.5 dark:border-slate-800"
    >
      <p aria-live="polite" className="text-xs tabular-nums text-neutral-500 dark:text-slate-400">
        {first.toLocaleString('en')}–{last.toLocaleString('en')} of {total.toLocaleString('en')}
      </p>
      <div className="flex items-center gap-2">
        <button type="button" className={secondaryButtonSm} disabled={disabled || page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <button type="button" className={secondaryButtonSm} disabled={disabled || last >= total} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </nav>
  );
}
