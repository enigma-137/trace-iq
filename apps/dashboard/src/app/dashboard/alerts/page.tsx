import { DashboardShell } from '../DashboardShell';
import { dashboardGet, requireDashboardSession } from '@/lib/dashboard';
import { AlertManager } from './AlertManager';
import { AlertsTabs, type AlertsTab } from './AlertsTabs';
import type { ChatChannelOption } from './CreateAlertModal';
import { DailyBriefPanel } from './DailyBriefPanel';
import type { FilterCondition } from '@/components/SegmentFilters';
import type { AlertKind } from '@/lib/alert-helpers';

export const dynamic = 'force-dynamic';

interface AlertsResponse {
  project: { id: string } | null;
  alerts: Array<{
    id: string;
    kind?: AlertKind;
    minSeverity?: string | null;
    name: string;
    eventName: string;
    measure: string;
    property: string | null;
    filters: FilterCondition[];
    windowHours: number;
    condition: string;
    threshold: number;
    webhookUrl: string | null;
    emailRecipients: string[];
    notificationGroupIds: string[];
    chatChannelIds: string[];
    enabled: boolean;
    lastStatus: string;
    lastValue: number | null;
    lastEvaluatedAt: string | null;
    deliveries: Array<{
      channel: string;
      recipient: string | null;
      status: string;
      error: string | null;
      sentAt: string;
    }>;
  }>;
  notificationGroups: Array<{ id: string; name: string; memberEmails: string[] }>;
  /** Telegram and WhatsApp chats, and Slack and Discord channels, connected under Daily brief. Absent from an older API. */
  chatChannels?: ChatChannelOption[];
  recentEvents: Array<{ id: string; alertName: string; value: number | null; message: string; triggeredAt: string }>;
  entitlement: { available: boolean; plan: string } | null;
}

interface EventNamesResponse {
  eventNames: Array<{ eventName: string; total: number }>;
}

export default async function AlertsPage({ searchParams }: { searchParams: { tab?: string; projectId?: string; new?: string } }) {
  const tab: AlertsTab = searchParams.tab === 'brief' ? 'brief' : 'alerts';

  if (tab === 'brief') {
    const { user } = await requireDashboardSession('/dashboard/alerts?tab=brief');
    return (
      <DashboardShell active="alerts" title="Alerts" userEmail={user.email} projectId={searchParams.projectId}>
        <AlertsTabs active="brief" />
        <DailyBriefPanel projectId={searchParams.projectId} />
      </DashboardShell>
    );
  }

  const { user, token } = await requireDashboardSession('/dashboard/alerts');
  const [{ data, error }, { data: eventNamesData }] = await Promise.all([
    dashboardGet<AlertsResponse>('/v1/dashboard/alerts', token),
    dashboardGet<EventNamesResponse>('/v1/dashboard/insights/event-names', token)
  ]);

  const eventNames = eventNamesData?.eventNames.map((item) => item.eventName) ?? [];

  return (
    <DashboardShell active="alerts" title="Alerts" userEmail={user.email}>
      <AlertsTabs active="alerts" />
      {error ? (
        <section className="mb-6 rounded-lg border border-red-200 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </section>
      ) : null}

      <AlertManager
        alerts={data?.alerts ?? []}
        recentEvents={data?.recentEvents ?? []}
        eventNames={eventNames}
        notificationGroups={data?.notificationGroups ?? []}
        chatChannels={data?.chatChannels ?? []}
        alertsAvailable={data?.entitlement?.available !== false}
        startWithSecurity={searchParams.new === 'security'}
      />
    </DashboardShell>
  );
}
