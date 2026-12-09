import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, Optional } from '@nestjs/common';
import { QueryResultRow } from 'pg';
import { appConfig } from '../../config/app.config';
import { DatabaseService } from '../../database/database.service';
import { EmailService, isValidEmail } from '../emails/email.service';
import { randomUUID } from 'node:crypto';
import { CLOUD_BILLING_POLICY, CLOUD_PLAN_CATALOG } from './plan-catalog';
import { EntitlementService } from './entitlement.service';
import { usageWarningThreshold } from './usage.service';

interface ClaimedWarningRow extends QueryResultRow {
  id: string;
  organization_id: string;
  organization_name: string;
  period_start: string;
  threshold: number;
  quantity: string;
  usage_limit: string;
  plan: string;
}

/**
 * Sends the "approaching your monthly event limit" emails that event
 * ingestion queues in `usage_warning_emails`. Ingestion never waits on email:
 * it only inserts the row, and this job delivers it shortly afterwards.
 */
@Injectable()
export class UsageWarningEmailService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(UsageWarningEmailService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly database: DatabaseService,
    @Optional() private readonly email?: EmailService,
    @Optional() private readonly config: Pick<typeof appConfig, 'deploymentMode'> = appConfig,
    @Optional() private readonly entitlements?: EntitlementService
  ) {}

  onApplicationBootstrap() {
    if (this.config.deploymentMode !== 'cloud' || !this.email) return;
    const configured = Number(process.env.USAGE_WARNING_EMAIL_INTERVAL_MS ?? 60_000);
    const interval = Number.isFinite(configured) ? Math.max(configured, 10_000) : 60_000;
    const tick = () => void this.database.runExclusive('billing.usage_warning_emails', () => this.sendPending())
      .catch((error) => this.logger.error('Usage warning email run failed.', error instanceof Error ? error.stack : error));
    // Organizations already past a threshold when this starts (e.g. right after
    // the first deploy) never "cross" it during ingestion, so queue them once.
    void this.database.runExclusive('billing.usage_warning_catch_up', () => this.queueMissedWarnings())
      .then(tick)
      .catch((error) => this.logger.error('Usage warning catch-up failed.', error instanceof Error ? error.stack : error));
    this.timer = setInterval(tick, interval);
    this.timer.unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Queues this month's highest reached threshold for every organization that
   * has no warning at or above it yet. Lower thresholds are not back-filled, so
   * an organization at 92% gets one 90% email, not a 70% one as well.
   */
  async queueMissedWarnings() {
    if (!this.entitlements) return 0;
    const smallestLimit = Math.min(...Object.values(CLOUD_PLAN_CATALOG).map((plan) => plan.limits.eventsPerMonth));
    const minimumPercent = Math.min(...CLOUD_BILLING_POLICY.eventUsageWarningPercentages);
    const candidates = await this.database.query<{ organization_id: string; highest_sent: number | null }>(`
      SELECT u.organization_id, max(w.threshold) AS highest_sent
      FROM organization_usage_monthly u
      LEFT JOIN usage_warning_emails w
        ON w.organization_id = u.organization_id AND w.metric = 'events' AND w.period_start = u.period_start
      WHERE u.metric = 'events' AND u.period_start = date_trunc('month', now())::date AND u.quantity >= $1
      GROUP BY u.organization_id
    `, [Math.floor(smallestLimit * minimumPercent / 100)]);
    let queued = 0;
    for (const candidate of candidates.rows) {
      const snapshot = await this.entitlements.getSnapshot(candidate.organization_id);
      const limit = snapshot.limits.events;
      const threshold = usageWarningThreshold(snapshot.usage.events, limit);
      if (!limit || !threshold || (candidate.highest_sent ?? 0) >= threshold) continue;
      const inserted = await this.database.query(`
        INSERT INTO usage_warning_emails (
          id, organization_id, metric, period_start, threshold, quantity, usage_limit, plan
        ) VALUES ($1, $2, 'events', date_trunc('month', now())::date, $3, $4, $5, $6)
        ON CONFLICT (organization_id, metric, period_start, threshold) DO NOTHING
      `, [`uwe_${randomUUID()}`, candidate.organization_id, threshold, snapshot.usage.events, limit, snapshot.plan]);
      queued += inserted.rowCount ?? 0;
    }
    return queued;
  }

  async sendPending(limit = 25) {
    if (!this.email) return;
    const pending = await this.database.query<{ id: string }>(`
      SELECT id FROM usage_warning_emails
      WHERE (status IN ('pending', 'failed') AND next_attempt_at <= now() AND attempt_count < 10)
        OR (status = 'sending' AND attempted_at < now() - interval '15 minutes')
      ORDER BY created_at ASC LIMIT $1
    `, [limit]);
    for (const row of pending.rows) {
      await this.deliver(row.id).catch((error) => {
        this.logger.error(`Usage warning email ${row.id} failed.`, error instanceof Error ? error.stack : error);
      });
    }
  }

  async deliver(id: string) {
    if (!this.email) return;
    const claimed = await this.database.query<ClaimedWarningRow>(`
      UPDATE usage_warning_emails w SET
        status = 'sending', attempt_count = attempt_count + 1,
        attempted_at = now(), updated_at = now(), error = NULL
      FROM organizations o
      WHERE w.id = $1 AND w.organization_id = o.id
        AND ((w.status IN ('pending', 'failed') AND w.next_attempt_at <= now())
          OR (w.status = 'sending' AND w.attempted_at < now() - interval '15 minutes'))
      RETURNING w.id, w.organization_id, o.name AS organization_name,
        to_char(w.period_start, 'YYYY-MM-DD') AS period_start,
        w.threshold, w.quantity, w.usage_limit, w.plan
    `, [id]);
    const warning = claimed.rows[0];
    if (!warning) return;

    const recipients = await this.database.query<{ email: string | null }>(`
      SELECT DISTINCT lower(trim(email)) AS email FROM organization_members
      WHERE organization_id = $1 AND role IN ('owner', 'admin') AND email IS NOT NULL
    `, [warning.organization_id]);
    const to = recipients.rows.map((row) => row.email ?? '').filter(isValidEmail);
    if (to.length === 0) {
      await this.database.query(`
        UPDATE usage_warning_emails SET status = 'skipped', error = 'No owner or admin email', updated_at = now()
        WHERE id = $1
      `, [id]);
      return;
    }

    const quantity = Number(warning.quantity);
    const usageLimit = Number(warning.usage_limit);
    const result = await this.email.send({
      to,
      subject: usageWarningSubject(warning.threshold),
      html: buildUsageWarningEmail({
        organizationName: warning.organization_name,
        threshold: warning.threshold,
        quantity,
        limit: usageLimit,
        plan: warning.plan,
        billingUrl: `${dashboardBaseUrl()}/dashboard/settings/billing`,
        pricingUrl: `${dashboardBaseUrl()}/pricing`,
        supportEmail: supportEmail()
      }),
      replyTo: supportEmail(),
      idempotencyKey: `traceiq-usage-warning-${warning.organization_id}-${warning.period_start}-${warning.threshold}`
    });
    if (result.ok) {
      await this.database.query(`
        UPDATE usage_warning_emails SET status = 'sent', sent_at = now(), updated_at = now(), error = NULL
        WHERE id = $1
      `, [id]);
      return;
    }
    await this.database.query(`
      UPDATE usage_warning_emails SET status = 'failed', error = $2,
        next_attempt_at = now() + interval '15 minutes', updated_at = now()
      WHERE id = $1
    `, [id, (result.failure ?? 'Unknown email delivery failure').slice(0, 500)]);
  }
}

/** Where customers reach a person; replies to usage emails go here. */
function supportEmail() {
  const configured = process.env.SUPPORT_EMAIL?.trim();
  return configured && isValidEmail(configured) ? configured : 'traceiq.run@gmail.com';
}

function dashboardBaseUrl() {
  const raw = process.env.BILLING_DASHBOARD_RETURN_URL?.trim() || process.env.DASHBOARD_URL?.trim() || 'https://traceiq.run';
  return raw.replace(/\/+$/, '');
}

export function usageWarningSubject(threshold: number) {
  return threshold >= 100
    ? 'You have reached your TraceIQ monthly event limit'
    : `You have used ${threshold}% of your TraceIQ events this month`;
}

export function buildUsageWarningEmail(input: {
  organizationName: string;
  threshold: number;
  quantity: number;
  limit: number;
  plan: string;
  billingUrl: string;
  pricingUrl: string;
  supportEmail: string;
}) {
  const organization = escapeHtml(input.organizationName || 'Your organization');
  const percent = Math.floor(input.quantity / input.limit * 100);
  const used = input.quantity.toLocaleString('en-US');
  const limit = input.limit.toLocaleString('en-US');
  const stopAt = Math.floor(input.limit * CLOUD_BILLING_POLICY.eventIngestionStopPercentage / 100).toLocaleString('en-US');
  const free = input.plan === 'free';
  const proEvents = CLOUD_PLAN_CATALOG.pro.limits.eventsPerMonth;
  const reached = input.threshold >= 100;
  const barWidth = Math.min(percent, 100);
  const barColor = reached ? '#dc2626' : input.threshold >= 90 ? '#d97706' : '#2563eb';
  const headline = reached ? 'You have reached your monthly event limit.' : 'You are approaching your monthly event limit.';
  const detail = reached
    ? `TraceIQ keeps a 5% grace buffer, so events are still being recorded. Ingestion stops at ${stopAt} events, and anything sent after that is dropped until your allowance resets next month.`
    : `Once you pass ${limit} events, TraceIQ keeps a 5% grace buffer and then stops recording new events at ${stopAt} until your allowance resets next month.`;
  const upgrade = free
    ? `Upgrade to Pro for ${proEvents.toLocaleString('en-US')} events a month from $${CLOUD_PLAN_CATALOG.pro.price.monthlyUsd}/month, so ingestion is not interrupted.`
    : 'Need more volume? Reply to this email or contact us and we will raise your limit, so ingestion is not interrupted.';
  const billingUrl = escapeHtml(input.billingUrl);
  const pricingUrl = escapeHtml(input.pricingUrl);
  const contactUrl = escapeHtml(`mailto:${input.supportEmail}?subject=${encodeURIComponent(`More event volume for ${input.organizationName || 'my organization'}`)}`);
  const primary = free
    ? { href: billingUrl, label: 'Upgrade to Pro' }
    : { href: contactUrl, label: 'Contact us for more volume' };
  const secondary = free
    ? { href: pricingUrl, label: 'See pricing' }
    : { href: billingUrl, label: 'Open billing' };
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f5f7fb;color:#111827;font-family:Arial,sans-serif">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;background:#f5f7fb">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden">
          <tr><td style="padding:32px">
            <p style="margin:0 0 10px;color:${barColor};font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase">Usage ${reached ? 'limit reached' : 'warning'}</p>
            <h1 style="margin:0 0 16px;font-size:26px;line-height:1.25">${headline}</h1>
            <p style="margin:0 0 20px;color:#4b5563;font-size:16px;line-height:1.65"><strong>${organization}</strong> has used <strong>${percent}%</strong> of this month's events: <strong>${used} of ${limit}</strong>.</p>
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px;background:#e5e7eb;border-radius:999px">
              <tr><td style="width:${barWidth}%;height:10px;background:${barColor};border-radius:999px;font-size:0;line-height:0">&nbsp;</td>${barWidth < 100 ? '<td style="font-size:0;line-height:0">&nbsp;</td>' : ''}</tr>
            </table>
            <p style="margin:0 0 16px;color:#4b5563;font-size:15px;line-height:1.65">${detail}</p>
            <p style="margin:0 0 24px;color:#4b5563;font-size:15px;line-height:1.65">${upgrade}</p>
            <a href="${primary.href}" style="display:inline-block;border-radius:8px;background:#2563eb;color:#ffffff;padding:12px 18px;text-decoration:none;font-size:14px;font-weight:700">${primary.label}</a>
            <a href="${secondary.href}" style="display:inline-block;margin-left:12px;color:#2563eb;padding:12px 4px;text-decoration:none;font-size:14px;font-weight:700">${secondary.label}</a>
            <p style="margin:28px 0 0;color:#6b7280;font-size:13px;line-height:1.6">You are receiving this because you are an owner or admin of ${organization} on TraceIQ.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  })[character] ?? character);
}
