'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CircleAlert, TriangleAlert } from 'lucide-react';
import { eventUsageNotice, paymentNotice, type BillingNotice } from '@/lib/billing-notices';
import { useDashboardPlan } from './DashboardPlan';

const BILLING_PATH = '/dashboard/settings/billing';

const TONE = {
  critical: {
    box: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200',
    link: 'hover:text-red-900 dark:hover:text-white'
  },
  warning: {
    box: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200',
    link: 'hover:text-amber-950 dark:hover:text-white'
  }
} as const;

/** Overdue payment and event allowance notices, shown at the top of every dashboard page. */
export function BillingNotices({ projectId }: { projectId?: string | null }) {
  const { plan, eventUsage, overduePayment } = useDashboardPlan();
  const onBillingPage = usePathname() === BILLING_PATH;
  const notices = [
    paymentNotice(overduePayment),
    // The billing page has its own usage notice next to the upgrade options.
    onBillingPage ? null : eventUsageNotice(eventUsage, plan)
  ].filter((notice): notice is BillingNotice => notice !== null);
  if (notices.length === 0) return null;

  const href = projectId ? `${BILLING_PATH}?projectId=${encodeURIComponent(projectId)}` : BILLING_PATH;

  return (
    <div className="mb-6 grid gap-3">
      {notices.map((notice) => {
        const critical = notice.tone === 'critical';
        const Icon = critical ? CircleAlert : TriangleAlert;
        return (
          <section
            key={notice.id}
            role={critical ? 'alert' : 'status'}
            className={`flex flex-col gap-2 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-6 ${TONE[notice.tone].box}`}
          >
            <div className="flex min-w-0 gap-2.5">
              <Icon aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={2} />
              <div className="min-w-0">
                <p className="font-semibold">{notice.title}</p>
                <p className="mt-0.5">{notice.message}</p>
              </div>
            </div>
            {onBillingPage ? null : (
              <Link href={href} className={`ml-[26px] shrink-0 font-semibold underline-offset-4 hover:underline sm:ml-0 ${TONE[notice.tone].link}`}>
                Go to billing
              </Link>
            )}
          </section>
        );
      })}
    </div>
  );
}
