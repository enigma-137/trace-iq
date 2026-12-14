import { QueryExecutor } from '../../database/database.service';
import { FindingSeverity, RULES, RuleDefinition, RuleId, SEVERITY_RANK, severityRankSql } from '../security/detection-rules';

/** Findings named in a message; the rest are counted. */
const MAX_LISTED = 5;
/** An alert that could not run for longer than this skips what it missed, rather than sending it all at once. */
const MAX_CATCH_UP = '24 hours';

export interface NewFinding {
  [column: string]: unknown;
  id: string;
  ruleId: string;
  severity: FindingSeverity;
  service: string | null;
  method: string | null;
  route: string | null;
}

export function isFindingSeverity(value: unknown): value is FindingSeverity {
  return typeof value === 'string' && Object.hasOwn(SEVERITY_RANK, value);
}

/**
 * Findings that became worth reporting since the alert last ran, most severe first, and
 * how far it has now read. It reads up to a minute ago: detection stamps `notify_at` just
 * before it commits, so a newer row may not be visible yet and would be skipped for good.
 */
export async function newFindings(
  db: QueryExecutor,
  alert: { id: string; project_id: string },
  minSeverity: FindingSeverity
): Promise<{ until: Date; findings: NewFinding[] }> {
  const clock = await db.query<{ until: Date }>(`SELECT date_trunc('milliseconds', now() - interval '1 minute') AS until`);
  const until = clock.rows[0].until;
  const result = await db.query<NewFinding>(
    `SELECT f.id, f.rule_id AS "ruleId", f.severity, f.service, f.method, f.route
     FROM security_findings f
     JOIN alerts a ON a.id = $1 AND a.project_id = f.project_id
     WHERE f.project_id = $2
       AND f.notify_at > GREATEST(COALESCE(a.last_evaluated_at, a.created_at), $3::timestamptz - interval '${MAX_CATCH_UP}')
       AND f.notify_at <= $3::timestamptz
       AND ${severityRankSql('COALESCE(f.notify_severity, f.severity)')} >= $4
       AND (f.status = 'open' OR (f.status = 'resolved' AND f.last_seen_at > f.resolved_at))
     ORDER BY ${severityRankSql('f.severity')} DESC, f.notify_at, f.id`,
    [alert.id, alert.project_id, until, SEVERITY_RANK[minSeverity]]
  );
  return { until, findings: result.rows };
}

/** Routes come from recorded requests, so anyone calling the API can choose their text. */
function cleanPath(route: string): string {
  // eslint-disable-next-line no-control-regex
  const text = route.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '');
  return text.length > 120 ? `${text.slice(0, 119)}…` : text;
}

function describeFinding(finding: NewFinding): string {
  const title = (RULES as Partial<Record<string, RuleDefinition>>)[finding.ruleId as RuleId]?.title ?? finding.ruleId;
  const endpoint = [finding.method, finding.route ? cleanPath(finding.route) : null].filter(Boolean).join(' ');
  const place = [endpoint, finding.service ? `on ${cleanPath(finding.service)}` : null].filter(Boolean).join(' ');
  return `${title}${place ? ` (${place})` : ''}`;
}

export function securityAlertMessage(findings: NewFinding[], minSeverity: FindingSeverity): string {
  const level = minSeverity === 'low' ? '' : minSeverity === 'critical' ? ' critical' : ` ${minSeverity} or higher severity`;
  if (findings.length === 0) return `No new${level} security findings since the last check.`;
  if (findings.length === 1) return `New ${findings[0].severity} severity security finding: ${describeFinding(findings[0])}.`;
  const listed = findings.slice(0, MAX_LISTED).map((finding) => `• ${capitalize(finding.severity)}: ${describeFinding(finding)}`);
  const more = findings.length - listed.length;
  return [`${findings.length} new security findings:`, ...listed, ...(more > 0 ? [`and ${more} more.`] : [])].join('\n');
}

/**
 * For webhooks that post to Slack or Discord: stops a path such as `/@everyone` or
 * `/<!channel>` from mentioning people or forming a link.
 */
export function withoutMentions(message: string): string {
  return message.replace(/@/g, '@\u200b').replace(/</g, '‹').replace(/>/g, '›').replace(/\]\(/g, ']\u200b(');
}

/** The findings in a webhook body, for receivers that act on them. */
export function webhookFindings(findings: NewFinding[]) {
  return findings.slice(0, 50).map(({ id, ruleId, severity, service, method, route }) => ({ id, ruleId, severity, service, method, route }));
}

export function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
