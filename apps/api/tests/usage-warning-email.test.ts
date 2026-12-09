import { describe, expect, it, vi } from 'vitest';
import { UsageService, usageWarningThreshold } from '../src/modules/billing/usage.service';
import {
  UsageWarningEmailService,
  buildUsageWarningEmail,
  usageWarningSubject
} from '../src/modules/billing/usage-warning-email.service';

function result(rows: Record<string, unknown>[] = [], rowCount = rows.length) {
  return { rowCount, rows, command: '', oid: 0, fields: [] };
}

function usageWith(eventsUsed: number) {
  const snapshot = {
    deploymentMode: 'cloud', plan: 'free', subscriptionStatus: null,
    limits: { events: 50_000, projects: 1, members: 1, retentionDays: 30, aiInsights: 3 },
    features: { publicDashboards: true },
    usage: { events: eventsUsed, projects: 1, members: 1, aiInsights: 0 },
    overLimit: { projects: false, members: false }
  };
  const entitlements = {
    getSnapshot: vi.fn().mockResolvedValue(snapshot),
    assertAvailable: vi.fn().mockResolvedValue(snapshot)
  };
  const executor = { query: vi.fn().mockResolvedValue(result()) };
  return { service: new UsageService(entitlements as never), executor };
}

const queuedWarnings = (executor: { query: ReturnType<typeof vi.fn> }) =>
  executor.query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO usage_warning_emails'));

describe('usage warning thresholds', () => {
  it('maps usage to the highest reached threshold', () => {
    expect(usageWarningThreshold(34_999, 50_000)).toBeNull();
    expect(usageWarningThreshold(35_000, 50_000)).toBe(70);
    expect(usageWarningThreshold(45_000, 50_000)).toBe(90);
    expect(usageWarningThreshold(47_500, 50_000)).toBe(95);
    expect(usageWarningThreshold(950_000, 1_000_000)).toBe(95);
    expect(usageWarningThreshold(50_000, 50_000)).toBe(100);
    expect(usageWarningThreshold(10, null)).toBeNull();
  });

  it('queues one email when a batch crosses into a new threshold', async () => {
    const { service, executor } = usageWith(44_990);
    const consumption = await service.consume(executor as never, 'org_1', 'events', 20);

    expect(consumption.warningThreshold).toBe(90);
    const inserts = queuedWarnings(executor);
    expect(inserts).toHaveLength(1);
    expect(inserts[0][0]).toContain('ON CONFLICT (organization_id, metric, period_start, threshold) DO NOTHING');
    expect(inserts[0][1]).toEqual([expect.stringMatching(/^uwe_/), 'org_1', 90, 45_010, 50_000, 'free']);
  });

  it('does not queue again while usage stays inside the same threshold', async () => {
    const { service, executor } = usageWith(45_100);
    await service.consume(executor as never, 'org_1', 'events', 50);
    expect(queuedWarnings(executor)).toHaveLength(0);
  });

  it('queues only the highest threshold when one batch jumps several', async () => {
    const { service, executor } = usageWith(30_000);
    await service.consume(executor as never, 'org_1', 'events', 21_000);
    expect(queuedWarnings(executor)[0][1][2]).toBe(100);
  });

  it('never queues for AI insight usage', async () => {
    const { service, executor } = usageWith(0);
    await service.consume(executor as never, 'org_1', 'aiInsights', 3);
    expect(queuedWarnings(executor)).toHaveLength(0);
  });
});

describe('usage warning email', () => {
  it('shows usage, percentage and billing links, and escapes the organization name', () => {
    const html = buildUsageWarningEmail({
      organizationName: '<Gamm & Co>', threshold: 90, quantity: 48_000, limit: 50_000, plan: 'free',
      billingUrl: 'https://traceiq.run/dashboard/settings/billing', pricingUrl: 'https://traceiq.run/pricing',
      supportEmail: 'support@example.com'
    });
    expect(html).toContain('96%');
    expect(html).toContain('48,000 of 50,000');
    expect(html).toContain('52,500');
    expect(html).toContain('https://traceiq.run/dashboard/settings/billing');
    expect(html).toContain('https://traceiq.run/pricing');
    expect(html).toContain('Upgrade to Pro');
    expect(html).toContain('&lt;Gamm &amp; Co&gt;');
    expect(html).not.toContain('<Gamm & Co>');
    expect(usageWarningSubject(90)).toBe('You have used 90% of your TraceIQ events this month');
    expect(usageWarningSubject(100)).toBe('You have reached your TraceIQ monthly event limit');
  });

  it('offers Pro accounts a way to get more volume instead of an upgrade', () => {
    const html = buildUsageWarningEmail({
      organizationName: 'Acme', threshold: 95, quantity: 950_000, limit: 1_000_000, plan: 'pro',
      billingUrl: 'https://traceiq.run/dashboard/settings/billing', pricingUrl: 'https://traceiq.run/pricing',
      supportEmail: 'support@example.com'
    });
    expect(html).toContain('950,000 of 1,000,000');
    expect(html).toContain('Reply to this email or contact us');
    expect(html).toContain('Contact us for more volume');
    expect(html).toContain('mailto:support@example.com?subject=More%20event%20volume%20for%20Acme');
    expect(html).not.toContain('Upgrade to Pro');
  });

  it('claims a queued warning, emails owners and admins, and marks it sent', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('UPDATE usage_warning_emails w')) return result([{
        id: 'uwe_1', organization_id: 'org_1', organization_name: 'Gamm', period_start: '2026-12-01',
        threshold: 90, quantity: '45010', usage_limit: '50000', plan: 'free'
      }]);
      if (sql.includes('FROM organization_members')) return result([{ email: 'owner@example.com' }, { email: 'admin@example.com' }]);
      return result([], 1);
    });
    const email = { send: vi.fn().mockResolvedValue({ ok: true }) };
    const service = new UsageWarningEmailService({ query } as never, email as never, { deploymentMode: 'cloud' });

    await service.deliver('uwe_1');

    expect(email.send).toHaveBeenCalledWith(expect.objectContaining({
      to: ['owner@example.com', 'admin@example.com'],
      replyTo: 'traceiq.run@gmail.com',
      subject: 'You have used 90% of your TraceIQ events this month',
      idempotencyKey: 'traceiq-usage-warning-org_1-2026-12-01-90'
    }));
    expect(query.mock.calls.some(([sql]) => String(sql).includes("status = 'sent'"))).toBe(true);
  });

  it('schedules a retry when the provider rejects the email', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('UPDATE usage_warning_emails w')) return result([{
        id: 'uwe_1', organization_id: 'org_1', organization_name: 'Gamm', period_start: '2026-12-01',
        threshold: 100, quantity: '50000', usage_limit: '50000', plan: 'free'
      }]);
      if (sql.includes('FROM organization_members')) return result([{ email: 'owner@example.com' }]);
      return result([], 1);
    });
    const email = { send: vi.fn().mockResolvedValue({ ok: false, failure: 'rate limited' }) };
    const service = new UsageWarningEmailService({ query } as never, email as never, { deploymentMode: 'cloud' });

    await service.deliver('uwe_1');

    const failed = query.mock.calls.find(([sql]) => String(sql).includes("status = 'failed'"));
    expect(failed?.[1]).toEqual(['uwe_1', 'rate limited']);
  });

  it('queues the highest reached threshold for organizations already past it', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM organization_usage_monthly')) return result([
        { organization_id: 'org_gamm', highest_sent: null },
        { organization_id: 'org_done', highest_sent: 90 },
        { organization_id: 'org_pro', highest_sent: null }
      ]);
      return result([], 1);
    });
    const usage: Record<string, [number, number]> = {
      org_gamm: [46_200, 50_000], org_done: [47_000, 50_000], org_pro: [40_000, 1_000_000]
    };
    const entitlements = {
      getSnapshot: vi.fn(async (id: string) => ({
        plan: id === 'org_pro' ? 'pro' : 'free',
        usage: { events: usage[id][0] }, limits: { events: usage[id][1] }
      }))
    };
    const service = new UsageWarningEmailService(
      { query } as never, { send: vi.fn() } as never, { deploymentMode: 'cloud' }, entitlements as never
    );

    expect(await service.queueMissedWarnings()).toBe(1);
    expect(query.mock.calls[0][1]).toEqual([35_000]);
    const inserts = query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO usage_warning_emails'));
    expect(inserts).toHaveLength(1);
    expect(inserts[0][1]).toEqual([expect.stringMatching(/^uwe_/), 'org_gamm', 90, 46_200, 50_000, 'free']);
  });

  it('does nothing when another replica already claimed the warning', async () => {
    const query = vi.fn().mockResolvedValue(result());
    const email = { send: vi.fn() };
    const service = new UsageWarningEmailService({ query } as never, email as never, { deploymentMode: 'cloud' });

    await service.deliver('uwe_1');

    expect(email.send).not.toHaveBeenCalled();
  });
});
