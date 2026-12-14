'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react';
import ArrowDown01Icon from '@hugeicons/core-free-icons/ArrowDown01Icon';
import CheckmarkCircle02Icon from '@hugeicons/core-free-icons/CheckmarkCircle02Icon';
import Shield01Icon from '@hugeicons/core-free-icons/Shield01Icon';
import { LocalTime } from '@/components/LocalTime';
import { cardShell, inputSm, secondaryButtonSm } from '@/components/dashboard/DashCard';
import { Pager } from '@/components/dashboard/Pager';
import { clientFetch } from '@/lib/analytics-api';
import { toast } from '@/lib/toast';
import {
  DEFAULT_FINDING_FILTERS,
  PAGE_SIZE,
  SEVERITIES,
  STATUS_TABS,
  describeEvidence,
  findingsApiQuery,
  isSeenInBrowser,
  sampleRequestHref,
  type FindingFilters,
  type FindingSeverity,
  type FindingsResponse,
  type SecurityCheck,
  type SecurityFinding
} from '@/lib/security';
import { withProjectId } from '../nav';
import { MethodBadge } from '../requests/RequestBadges';

const SEVERITY_STYLES: Record<FindingSeverity, { label: string; hint: string; dot: string; badge: string }> = {
  critical: {
    label: 'Critical',
    hint: 'Check these first',
    dot: 'bg-red-600',
    badge: 'bg-red-600 text-white'
  },
  high: {
    label: 'High',
    hint: 'Check soon',
    dot: 'bg-orange-500',
    badge: 'bg-orange-100 text-orange-900 dark:bg-orange-500/20 dark:text-orange-200'
  },
  medium: {
    label: 'Medium',
    hint: 'Worth a look',
    dot: 'bg-amber-400',
    badge: 'bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200'
  },
  low: {
    label: 'Low',
    hint: 'Good to know',
    dot: 'bg-neutral-400 dark:bg-slate-500',
    badge: 'bg-neutral-100 text-neutral-700 dark:bg-slate-800 dark:text-slate-300'
  }
};

const linkClass = 'font-medium text-neutral-900 underline underline-offset-4 dark:text-slate-100';
const timeOptions: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };
/** Shared by the column headings and the rows, so they line up. */
const columns = 'md:grid md:grid-cols-[76px_minmax(0,1fr)_90px_168px_16px] md:items-center md:gap-4';

const DONE_MESSAGES = {
  resolved: 'Finding resolved. It will come back if it is seen again.',
  ignored: 'Finding ignored.',
  open: 'Finding reopened.'
};
type NextStatus = keyof typeof DONE_MESSAGES;

export function SecurityFindings({
  projectId,
  initial,
  linked
}: {
  projectId: string | null;
  initial: FindingsResponse;
  /** A finding opened from a link. It may be closed, or not on the first page. */
  linked: SecurityFinding | null;
}) {
  const router = useRouter();
  const [filters, setFilters] = useState<FindingFilters>(DEFAULT_FINDING_FILTERS);
  const [data, setData] = useState(initial);
  const [pinned, setPinned] = useState(linked);
  const [expanded, setExpanded] = useState<string | null>(linked?.id ?? null);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const latest = useRef(0);

  const { counts, checks, detectionEnabled, severityCounts, total } = data;
  const findings =
    pinned && !data.findings.some((finding) => finding.id === pinned.id) ? [pinned, ...data.findings] : data.findings;

  const load = async (next: FindingFilters): Promise<void> => {
    // Only the newest request may update the list.
    const request = ++latest.current;
    setLoading(true);
    const result = await clientFetch<FindingsResponse>(`/v1/dashboard/security/findings?${findingsApiQuery(next, projectId)}`);
    if (request !== latest.current) return;
    // Closing the last finding on the last page leaves that page empty: step back to one that isn't.
    if (result.data && result.data.findings.length === 0 && result.data.total > 0) {
      return load({ ...next, page: Math.ceil(result.data.total / PAGE_SIZE) });
    }
    setLoading(false);
    if (!result.data) {
      toast.error(result.error ?? 'Could not load security findings.');
      return;
    }
    setFilters(next);
    setData(result.data);
    setPinned(null);
    setExpanded(null);
  };
  // Any filter change starts again from the first page.
  const filter = (patch: Partial<FindingFilters>) => void load({ ...filters, page: 1, ...patch });

  const setStatus = async (finding: SecurityFinding, status: NextStatus) => {
    setSavingId(finding.id);
    const { error } = await clientFetch(`/v1/dashboard/security/findings/${encodeURIComponent(finding.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, ...(projectId ? { projectId } : {}) })
    });
    setSavingId(null);
    if (error) {
      toast.error(error);
      return;
    }
    toast.success(DONE_MESSAGES[status]);
    await load(filters);
    // Updates the open count at the top of the page.
    router.refresh();
  };

  return (
    <div className="grid gap-5">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-neutral-900 text-white dark:bg-white dark:text-slate-950">
            <Icon icon={Shield01Icon} size={20} />
          </span>
          <div className="min-w-0">
            <h2 id="security-heading" className="text-xl font-semibold tracking-tight text-neutral-900 dark:text-white">
              Security
            </h2>
            <p className="mt-0.5 max-w-2xl text-sm text-neutral-500 dark:text-slate-400">
              Possible problems seen in your recorded requests. Confirm each one before acting on it.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <CheckStatus checks={checks} enabled={detectionEnabled} />
          {detectionEnabled ? (
            <Link
              href={`/dashboard/alerts?new=security${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ''}`}
              className="inline-flex h-8 items-center rounded-lg border border-neutral-200 bg-white px-3 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Get alerts
            </Link>
          ) : null}
        </div>
      </header>

      {detectionEnabled || counts.all === 0 ? null : (
        <div className="rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          <DetectionOffText />
        </div>
      )}

      <div role="group" aria-label="Severity" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {SEVERITIES.map((severity) => (
          <SeverityTile
            key={severity}
            severity={severity}
            count={detectionEnabled || counts.all > 0 ? severityCounts[severity] : null}
            selected={filters.severity === severity}
            onSelect={() => filter({ severity: filters.severity === severity ? '' : severity })}
          />
        ))}
      </div>

      <section aria-label="Findings" aria-busy={loading} className={cardShell}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3 dark:border-slate-800">
          <div
            role="group"
            aria-label="Status"
            className="inline-flex items-center rounded-lg border border-neutral-200 bg-white p-0.5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
          >
            {STATUS_TABS.map((tab) => {
              const current = filters.status === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={current}
                  onClick={() => filter({ status: tab.value })}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    current
                      ? 'bg-neutral-900 text-white dark:bg-white dark:text-slate-950'
                      : 'text-neutral-500 hover:text-neutral-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {tab.label} <span className="tabular-nums opacity-70">{counts[tab.value].toLocaleString('en')}</span>
                </button>
              );
            })}
          </div>
          <select
            className={`${inputSm} max-w-full`}
            value={filters.rule}
            onChange={(event) => filter({ rule: event.target.value })}
            aria-label="Check"
          >
            <option value="">All checks</option>
            {checks.map((check) => (
              <option key={check.id} value={check.id}>
                {check.title}
              </option>
            ))}
          </select>
        </div>

        <div
          aria-hidden
          className={`hidden border-b border-neutral-100 bg-neutral-50/70 px-4 py-2 text-xs font-medium text-neutral-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400 ${columns}`}
        >
          <span>Severity</span>
          <span>Finding</span>
          <span className="text-right">Seen</span>
          <span>Last seen</span>
        </div>
        {findings.length === 0 ? (
          counts.all === 0 ? (
            <NoFindingsYet enabled={detectionEnabled} />
          ) : (
            <NoMatches filters={filters} onClear={() => void load(DEFAULT_FINDING_FILTERS)} />
          )
        ) : (
          <div className={loading ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
            <ul className="divide-y divide-neutral-100 dark:divide-slate-800">
              {findings.map((finding) => (
                <FindingRow
                  key={finding.id}
                  finding={finding}
                  projectId={projectId}
                  expanded={expanded === finding.id}
                  saving={savingId === finding.id}
                  onToggle={() => setExpanded(expanded === finding.id ? null : finding.id)}
                  onStatus={(status) => void setStatus(finding, status)}
                />
              ))}
            </ul>
          </div>
        )}
        <Pager
          label="Findings"
          page={filters.page}
          pageSize={PAGE_SIZE}
          total={total}
          disabled={loading}
          onPage={(page) => void load({ ...filters, page })}
        />
      </section>

      {checks.length > 0 ? (
        <details className="group text-sm text-neutral-600 dark:text-slate-300" open={counts.all === 0}>
          <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium hover:text-neutral-900 dark:hover:text-white [&::-webkit-details-marker]:hidden">
            <Icon icon={ArrowDown01Icon} size={14} className="transition group-open:rotate-180" />
            What gets checked
          </summary>
          <div className={`mt-3 ${cardShell} p-5`}>
            <CheckList checks={checks} enabled={detectionEnabled} />
            <ChecksHelp checks={checks} projectId={projectId} />
          </div>
        </details>
      ) : null}
    </div>
  );
}

function Icon({ icon, size, className }: { icon: unknown; size: number; className?: string }) {
  return <HugeiconsIcon icon={icon as IconSvgElement} size={size} strokeWidth={1.8} className={className} aria-hidden />;
}

function CheckStatus({ checks, enabled }: { checks: SecurityCheck[]; enabled: boolean }) {
  const active = checks.filter((check) => check.active).length;
  return (
    <p className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
      <span aria-hidden className={`h-2 w-2 rounded-full ${enabled ? 'bg-emerald-500' : 'bg-neutral-400 dark:bg-slate-600'}`} />
      {enabled ? `${active} of ${checks.length} checks running` : 'Checks are off'}
    </p>
  );
}

function SeverityTile({
  severity,
  count,
  selected,
  onSelect
}: {
  severity: FindingSeverity;
  /** Null while nothing has been checked: a zero would read as "safe". */
  count: number | null;
  selected: boolean;
  onSelect: () => void;
}) {
  const style = SEVERITY_STYLES[severity];
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`${cardShell} px-4 py-3.5 text-left transition hover:border-neutral-300 dark:hover:border-slate-700 ${
        selected ? 'ring-2 ring-neutral-900 dark:ring-white' : ''
      }`}
    >
      <span className="flex items-center gap-2 text-xs font-medium text-neutral-600 dark:text-slate-300">
        <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${style.dot}`} />
        {style.label}
      </span>
      <span
        className={`mt-1.5 block text-2xl font-semibold tabular-nums tracking-tight ${
          count ? 'text-neutral-900 dark:text-white' : 'text-neutral-400 dark:text-slate-600'
        }`}
      >
        {count === null ? '–' : count.toLocaleString('en')}
      </span>
      <span className="mt-0.5 block text-xs text-neutral-500 dark:text-slate-400">{selected ? 'Showing only these' : style.hint}</span>
    </button>
  );
}

interface FindingProps {
  finding: SecurityFinding;
  projectId: string | null;
  saving: boolean;
  onStatus: (status: NextStatus) => void;
}

const STATUS_NOTES = { regressed: 'Seen again after being resolved', resolved: 'Resolved', ignored: 'Ignored' };

function FindingRow({ expanded, onToggle, ...props }: FindingProps & { expanded: boolean; onToggle: () => void }) {
  const { finding } = props;
  const panelId = `finding-${finding.id}`;
  const style = SEVERITY_STYLES[finding.severity];
  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={panelId}
        className={`block w-full space-y-2 px-4 py-3.5 text-left transition hover:bg-neutral-50 dark:hover:bg-slate-800/40 md:space-y-0 ${columns} ${
          expanded ? 'bg-neutral-50 dark:bg-slate-800/40' : ''
        }`}
      >
        <span className={`inline-flex justify-center rounded-md px-2 py-0.5 text-xs font-semibold md:flex ${style.badge}`}>{style.label}</span>
        <span className="block min-w-0">
          <span className="block text-sm font-medium text-neutral-900 dark:text-slate-100">
            {finding.title}
            {finding.status !== 'open' ? (
              <span className="ml-2 text-xs font-normal text-neutral-500 dark:text-slate-400">{STATUS_NOTES[finding.status]}</span>
            ) : null}
          </span>
          <span className="mt-1 flex min-w-0 items-center gap-2 text-xs text-neutral-500 dark:text-slate-400">
            {finding.method ? <MethodBadge method={finding.method} /> : null}
            <span className={finding.route ? 'truncate font-mono' : 'truncate'}>{finding.route ?? 'Whole service'}</span>
            {finding.service ? (
              <span className="min-w-0 truncate rounded bg-neutral-100 px-1.5 py-px dark:bg-slate-800">{finding.service}</span>
            ) : null}
            {isSeenInBrowser(finding) ? <span className="shrink-0">Seen in browser</span> : null}
          </span>
        </span>
        <span className="mr-3 inline-block text-xs tabular-nums text-neutral-700 dark:text-slate-300 md:mr-0 md:block md:text-right">
          <span className="md:hidden">Seen </span>
          {finding.occurrences.toLocaleString('en')} {finding.occurrences === 1 ? 'time' : 'times'}
        </span>
        <span className="inline-block text-xs text-neutral-500 dark:text-slate-400 md:block">
          <LocalTime value={finding.lastSeenAt} options={timeOptions} />
        </span>
        <Icon
          icon={ArrowDown01Icon}
          size={16}
          className={`hidden text-neutral-400 transition dark:text-slate-500 md:block ${expanded ? 'rotate-180' : ''}`}
        />
      </button>
      {expanded ? (
        <div id={panelId} className="bg-neutral-50 px-4 pb-5 pt-1 dark:bg-slate-800/40">
          <FindingDetail {...props} />
        </div>
      ) : null}
    </li>
  );
}

const panelClass = 'rounded-lg border border-neutral-200 bg-white p-4 dark:border-slate-700/70 dark:bg-slate-900';

function FindingDetail({ finding, projectId, saving, onStatus }: FindingProps) {
  const evidence = describeEvidence(finding);
  const needsAttention = finding.status === 'open' || finding.status === 'regressed';
  return (
    <div className="grid gap-4 text-sm text-neutral-700 dark:text-slate-300">
      <p className="max-w-3xl">{finding.description}</p>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className={panelClass}>
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">What was seen</h3>
          <p className="mt-1.5">{evidence.text}</p>
          {evidence.items.length > 0 ? (
            <ul className="mt-2.5 flex flex-wrap gap-1.5 font-mono text-xs">
              {evidence.items.map((item) => (
                <li key={item} className="break-all rounded bg-neutral-100 px-1.5 py-0.5 text-neutral-800 dark:bg-slate-800 dark:text-slate-200">
                  {item}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-2.5 text-xs text-neutral-500 dark:text-slate-400">
            First seen <LocalTime value={finding.firstSeenAt} options={timeOptions} />
          </p>
        </div>
        <div className={panelClass}>
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">How to fix it</h3>
          <p className="mt-1.5">{finding.fix}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {needsAttention ? (
          <>
            <button type="button" className={secondaryButtonSm} disabled={saving} onClick={() => onStatus('resolved')}>
              Resolve
            </button>
            <button type="button" className={secondaryButtonSm} disabled={saving} onClick={() => onStatus('ignored')}>
              Ignore
            </button>
          </>
        ) : (
          <button type="button" className={secondaryButtonSm} disabled={saving} onClick={() => onStatus('open')}>
            Reopen
          </button>
        )}
        {finding.sampleRequestId ? (
          <Link href={sampleRequestHref(finding.sampleRequestId, projectId)} className={`ml-1 text-xs ${linkClass}`}>
            View sample request
          </Link>
        ) : null}
      </div>
    </div>
  );
}

const REQUIREMENTS = {
  metadata: '',
  server: 'Needs a server SDK',
  headers: 'Needs header capture',
  bodies: 'Needs body capture'
};

/** Every check, so the section says what it covers even with nothing to report. */
function CheckList({ checks, enabled }: { checks: SecurityCheck[]; enabled: boolean }) {
  return (
    <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {checks.map((check) => {
        const running = enabled && check.active;
        return (
          <li key={check.id} className="flex items-start gap-2 text-sm">
            <Icon
              icon={CheckmarkCircle02Icon}
              size={16}
              className={`mt-0.5 shrink-0 ${running ? 'text-emerald-600 dark:text-emerald-400' : 'text-neutral-300 dark:text-slate-600'}`}
            />
            <span className={running ? 'text-neutral-800 dark:text-slate-200' : 'text-neutral-600 dark:text-slate-400'}>
              {check.title}
              {check.active ? null : <span className="block text-xs text-neutral-500 dark:text-slate-400">{REQUIREMENTS[check.requires]}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** How to get the remaining checks running: the server SDK first, since capture depends on it. */
function ChecksHelp({ checks, projectId }: { checks: SecurityCheck[]; projectId: string | null }) {
  if (checks.every((check) => check.active)) return null;
  if (checks.some((check) => check.requires === 'server')) {
    return (
      <p className="mt-4 text-xs text-neutral-500 dark:text-slate-400">
        This project only sends browser requests. Add a{' '}
        <Link href="/docs?page=api-performance" className={linkClass}>
          server SDK
        </Link>{' '}
        to your backend to run the other checks.
      </p>
    );
  }
  return (
    <p className="mt-4 text-xs text-neutral-500 dark:text-slate-400">
      Turn capture on under Capture settings on the{' '}
      <Link href={withProjectId('/dashboard/requests', projectId)} className={linkClass}>
        Requests page
      </Link>
      , and in your SDK with <code className="font-mono">capturePayloads</code>.
    </p>
  );
}

function DetectionOffText() {
  return (
    <>
      New requests are not being checked. If you run TraceIQ yourself, add this project to{' '}
      <code className="font-mono text-xs">SECURITY_DETECTION_PROJECTS</code> on the API server and restart it.
    </>
  );
}

function NoFindingsYet({ enabled }: { enabled: boolean }) {
  return (
    <div className="px-4 py-12 text-center">
      <p className="text-sm font-medium text-neutral-800 dark:text-slate-200">
        {enabled ? 'No findings yet' : 'Security checks are off for this project'}
      </p>
      <p className="mx-auto mt-1.5 max-w-lg text-sm text-neutral-500 dark:text-slate-400">
        {enabled ? (
          'Recorded requests are checked every 5 minutes, except those from development and test environments.'
        ) : (
          <DetectionOffText />
        )}
      </p>
    </div>
  );
}

function NoMatches({ filters, onClear }: { filters: FindingFilters; onClear: () => void }) {
  const narrowed = Boolean(filters.severity || filters.rule);
  return (
    <div className="px-4 py-12 text-center">
      <p className="text-sm font-medium text-neutral-800 dark:text-slate-200">
        {narrowed ? 'No findings match these filters' : `No ${filters.status} findings`}
      </p>
      {narrowed ? (
        <button type="button" className={`${secondaryButtonSm} mt-3`} onClick={onClear}>
          Clear filters
        </button>
      ) : null}
    </div>
  );
}
