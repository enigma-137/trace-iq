import { DashboardShell } from '../../DashboardShell';
import { requireDashboardSession } from '@/lib/dashboard';
import { SettingsTabs } from '../SettingsTabs';
import { AiAccess } from './AiAccess';

export const dynamic = 'force-dynamic';

export default async function AiAccessSettingsPage({
  searchParams
}: {
  searchParams: { projectId?: string; organizationId?: string };
}) {
  const { user } = await requireDashboardSession('/dashboard/settings/ai-access');
  return (
    <DashboardShell
      active="settings"
      title="AI access"
      userEmail={user.email}
      projectId={searchParams.projectId}
      organizationId={searchParams.organizationId}
    >
      <SettingsTabs />
      <AiAccess />
    </DashboardShell>
  );
}
