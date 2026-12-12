'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Crown } from 'lucide-react';
import { createSupabaseBrowserClient } from '@/lib/supabase/browser';
import type { OverduePayment } from '@/lib/billing-notices';

const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

type DashboardPlan = 'free' | 'pro' | 'self_hosted' | null;

interface PlanContextValue {
  plan: DashboardPlan;
  billingPeriod: 'monthly' | 'yearly' | null;
  /** This month's event usage for the organization; null when unlimited or not loaded. */
  eventUsage: { used: number; limit: number } | null;
  /** Set while the latest subscription payment is past due. */
  overduePayment: OverduePayment | null;
}

const EMPTY_PLAN: PlanContextValue = { plan: null, billingPeriod: null, eventUsage: null, overduePayment: null };

// Every page mounts its own shell, so keep the last result to avoid billing
// notices disappearing and shifting the page on each navigation.
let lastLoaded: { projectId: string | null; value: PlanContextValue } | null = null;

export const PlanContext = createContext<PlanContextValue>(EMPTY_PLAN);

export function useDashboardPlan() {
  return useContext(PlanContext);
}


export function DashboardPlanProvider({ projectId, children }: { projectId?: string | null; children: ReactNode }) {
  const supabase = useMemo(() => createSupabaseBrowserClient(), []);
  const [value, setValue] = useState<PlanContextValue>(() =>
    lastLoaded && lastLoaded.projectId === (projectId ?? null) ? lastLoaded.value : EMPTY_PLAN);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return;
      const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
      const response = await fetch(`${apiBaseUrl}/v1/dashboard/billing/entitlements${query}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: 'no-store'
      });
      if (!response.ok || cancelled) return;
      const result = await response.json() as {
        plan?: DashboardPlan;
        subscription?: {
          status?: string;
          billingPeriod?: 'monthly' | 'yearly' | null;
          amount?: string | null;
          currency?: string | null;
          gracePeriodEndsAt?: string | null;
        } | null;
        usage?: { events?: number | null } | null;
        limits?: { events?: number | null } | null;
      };
      if (!cancelled) {
        const used = result.usage?.events;
        const limit = result.limits?.events;
        const subscription = result.subscription;
        const next: PlanContextValue = {
          plan: result.plan ?? null,
          billingPeriod: result.subscription?.billingPeriod ?? null,
          eventUsage: typeof used === 'number' && typeof limit === 'number' && limit > 0 ? { used, limit } : null,
          overduePayment: subscription?.status === 'past_due' ? {
            amount: subscription.amount ?? null,
            currency: subscription.currency ?? null,
            gracePeriodEndsAt: subscription.gracePeriodEndsAt ?? null
          } : null
        };
        lastLoaded = { projectId: projectId ?? null, value: next };
        setValue(next);
      }
    };
    void load().catch(() => {
      // Plan decoration is non-blocking; billing actions still surface their own errors.
    });
    return () => { cancelled = true; };
  }, [projectId, supabase]);

  return <PlanContext.Provider value={value}>{children}</PlanContext.Provider>;
}

export function DashboardPlanBadge({ className = '' }: { className?: string }) {
  const { plan, billingPeriod } = useContext(PlanContext);
  if (!plan) return null;

  const label = plan === 'pro' ? 'Pro' : plan === 'self_hosted' ? 'Self-hosted' : 'Free';
  const title = plan === 'pro' && billingPeriod
    ? `TraceIQ Pro · ${billingPeriod} billing`
    : `TraceIQ ${label}`;
  if (plan === 'pro') {
    return (
      <span className={`inline-flex shrink-0 items-center ${className}`} title={title} aria-label={title} role="img">
        <Crown
          aria-hidden
          className="size-[18px] rotate-[18deg] fill-amber-400 text-amber-500 drop-shadow-[0_1px_0_rgba(180,83,9,0.25)] dark:fill-amber-300 dark:text-amber-400"
          strokeWidth={1.75}
        />
      </span>
    );
  }

  const tone =
    'border-neutral-300 bg-neutral-100 text-neutral-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400';

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] ${tone} ${className}`}
      title={title}
      aria-label={title}
    >
      {label}
    </span>
  );
}
