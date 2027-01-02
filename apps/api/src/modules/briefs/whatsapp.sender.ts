import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { EntitlementService } from '../billing/entitlement.service';
import { BriefInput, ChatAlert, whatsAppAlertValues, whatsAppBriefValues } from './briefs.util';
import { WhatsAppClient, WhatsAppSendResult } from './whatsapp.client';

/** The templates to create in WhatsApp Manager; their text is in docs/integrations-whatsapp.md. */
export const WHATSAPP_ALERT_TEMPLATE = 'traceiq_alert';
export const WHATSAPP_BRIEF_TEMPLATE = 'traceiq_brief';

/** Alerts and briefs an organization can send on WhatsApp each calendar month. Self-hosted has no limit. */
export const WHATSAPP_MONTHLY_LIMITS = { free: 30, pro: 300 } as const;

/** Sends alerts and briefs as templates, within the organization's monthly limit. */
@Injectable()
export class WhatsAppSender {
  private readonly logger = new Logger(WhatsAppSender.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly entitlements: EntitlementService,
    private readonly client: WhatsAppClient
  ) {}

  sendAlert(projectId: string, to: string, alert: ChatAlert): Promise<WhatsAppSendResult> {
    return this.sendTemplate(projectId, to, WHATSAPP_ALERT_TEMPLATE, whatsAppAlertValues(alert));
  }

  sendBrief(projectId: string, to: string, input: BriefInput): Promise<WhatsAppSendResult> {
    return this.sendTemplate(projectId, to, WHATSAPP_BRIEF_TEMPLATE, whatsAppBriefValues(input));
  }

  private async sendTemplate(projectId: string, to: string, name: string, values: string[]): Promise<WhatsAppSendResult> {
    if (!this.client.isConfigured) {
      return { ok: false, status: 0, description: 'WhatsApp is not set up on this server.', permanent: false, final: true };
    }
    const limit = await this.monthlyLimit(projectId);
    // Counted before sending, in one statement, so messages sent at the same moment can't pass the limit.
    const reserved = await this.database.query<{ organizationId: string; periodStart: string }>(
      `INSERT INTO whatsapp_usage_monthly (organization_id, period_start, sent)
       SELECT organization_id, date_trunc('month', now())::date, 1 FROM projects WHERE id = $1
       ON CONFLICT (organization_id, period_start)
       DO UPDATE SET sent = whatsapp_usage_monthly.sent + 1 WHERE $2::int IS NULL OR whatsapp_usage_monthly.sent < $2::int
       RETURNING organization_id AS "organizationId", period_start::text AS "periodStart"`,
      [projectId, limit]
    );
    const usage = reserved.rows[0];
    if (!usage) {
      return {
        ok: false,
        status: 0,
        description: `This month's limit of ${limit} WhatsApp messages is used up. It resets on the 1st.`,
        permanent: false,
        final: true
      };
    }

    const result = await this.client.sendTemplate(to, name, values);
    // Refused messages aren't charged, so give them back. With no answer (status 0) it may have been sent.
    if (!result.ok && result.status !== 0) {
      await this.database
        .query(`UPDATE whatsapp_usage_monthly SET sent = GREATEST(sent - 1, 0) WHERE organization_id = $1 AND period_start = $2::date`, [
          usage.organizationId,
          usage.periodStart
        ])
        .catch(() => undefined);
    }
    return result;
  }

  /** Null means no limit. When the plan can't be read, a paying customer should still get their alert. */
  private async monthlyLimit(projectId: string): Promise<number | null> {
    try {
      const owner = await this.database.query<{ organizationId: string }>(
        `SELECT organization_id AS "organizationId" FROM projects WHERE id = $1`,
        [projectId]
      );
      const organizationId = owner.rows[0]?.organizationId;
      if (!organizationId) return WHATSAPP_MONTHLY_LIMITS.free;
      const { plan } = await this.entitlements.getSnapshot(organizationId);
      return plan === 'self_hosted' ? null : WHATSAPP_MONTHLY_LIMITS[plan];
    } catch (error) {
      this.logger.warn(`Could not read the plan for ${projectId}: ${error instanceof Error ? error.message : 'unknown error'}`);
      return WHATSAPP_MONTHLY_LIMITS.pro;
    }
  }
}
