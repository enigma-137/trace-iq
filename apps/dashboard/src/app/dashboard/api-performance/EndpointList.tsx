'use client';

import Link from 'next/link';
import { useState } from 'react';
import { DashCard } from '@/components/dashboard/DashCard';
import { Pager } from '@/components/dashboard/Pager';

const PAGE_SIZE = 5;

export interface EndpointListRow {
  method: string;
  path: string;
  status: number;
  value: string;
  href: string;
}

export function EndpointList({
  title,
  valueHeader,
  rows,
  empty = 'Nothing in this period.'
}: {
  title: string;
  valueHeader: string;
  rows: EndpointListRow[];
  empty?: string;
}) {
  const [page, setPage] = useState(1);
  return (
    <DashCard
      title={title}
      actions={<span className="text-xs text-neutral-500 dark:text-slate-400">{valueHeader}</span>}
      padded={false}
      className="flex flex-col"
    >
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-neutral-500 dark:text-slate-400">{empty}</p>
      ) : (
        <>
          {/* Holds its height, so the buttons stay put on a short last page. */}
          <div className={`divide-y divide-neutral-100 dark:divide-slate-800 ${rows.length > PAGE_SIZE ? 'min-h-[189px]' : ''}`}>
            {rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((row) => (
              <Link
                key={`${row.method}\n${row.path}\n${row.status}`}
                href={row.href}
                className="grid h-[37px] grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-3 px-4 transition hover:bg-neutral-50 dark:hover:bg-slate-900/60"
                title={`Open ${row.method} ${row.path} in Requests`}
              >
                <span className="font-mono text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-slate-400">{row.method}</span>
                <span className="flex min-w-0 items-center gap-2">
                  <code className="truncate font-mono text-xs text-neutral-800 dark:text-slate-200">{row.path}</code>
                  <StatusDot status={row.status} />
                </span>
                <span className="text-right text-xs tabular-nums text-neutral-600 dark:text-slate-400">{row.value}</span>
              </Link>
            ))}
          </div>
          <Pager label={title} page={page} pageSize={PAGE_SIZE} total={rows.length} onPage={setPage} />
        </>
      )}
    </DashCard>
  );
}

function StatusDot({ status }: { status: number }) {
  // Status codes are the one place we break the monochrome palette: green = success,
  // red = failure, since that convention reads instantly.
  const color =
    status >= 400 || status === 0
      ? 'bg-red-500'
      : status >= 200
        ? 'bg-emerald-500'
        : 'bg-neutral-400 dark:bg-slate-600';
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-neutral-400 dark:text-slate-500">
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${color}`} aria-hidden />
      {status === 0 ? 'No response' : status || '—'}
    </span>
  );
}
