'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { siClaude, siCursor } from 'simple-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import ArrowUpRight01Icon from '@hugeicons/core-free-icons/ArrowUpRight01Icon';
import BookOpen01Icon from '@hugeicons/core-free-icons/BookOpen01Icon';
import ChatGptIcon from '@hugeicons/core-free-icons/ChatGptIcon';
import GrokIcon from '@hugeicons/core-free-icons/GrokIcon';
import MetaIcon from '@hugeicons/core-free-icons/MetaIcon';
import VisualStudioCodeIcon from '@hugeicons/core-free-icons/VisualStudioCodeIcon';
import { Skeleton } from '@/components/Skeleton';
import { aiApps, aiAppState, isPublicServer, type AccessToken, type AiApp, type AiAppId, type AiAppState } from '@/lib/ai-apps';
import { DashboardDialog } from '../../DashboardDialog';
import { CopyButton, Notice, SettingsCard, SettingsRow, SettingsSection, StatusPill, primaryButton, secondaryButton } from '../SettingsUI';

const serverUrl = `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'}/mcp`;

const ICONS: Partial<Record<AiAppId, ReactNode>> = {
  claude: <BrandPath path={siClaude.path} className="text-[#D97757]" />,
  chatgpt: <HugeiconsIcon icon={ChatGptIcon} size={22} strokeWidth={1.6} />,
  grok: <HugeiconsIcon icon={GrokIcon} size={22} strokeWidth={1.6} />,
  muse: <HugeiconsIcon icon={MetaIcon} size={22} strokeWidth={1.6} />,
  cursor: <BrandPath path={siCursor.path} />,
  vscode: <HugeiconsIcon icon={VisualStudioCodeIcon} size={22} strokeWidth={1.6} className="text-[#0078D4]" />
};

function BrandPath({ path, className = '' }: { path: string; className?: string }) {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true" focusable="false">
      <path d={path} />
    </svg>
  );
}

export function AiAppsPanel({ tokens }: { tokens: AccessToken[] | null | 'error' }) {
  const apps = useMemo(() => aiApps(serverUrl), []);
  const [openId, setOpenId] = useState<AiAppId | null>(null);
  const open = apps.find((app) => app.id === openId) ?? null;
  const stateOf = (id: AiAppId): AiAppState | null | 'error' => (Array.isArray(tokens) ? aiAppState(id, tokens) : tokens);

  return (
    <SettingsSection
      id="ai-apps"
      title="Connect your AI app"
      description="Sign in with your TraceIQ account and ask about your data from the app you already use. Connecting needs the owner or admin role."
      actions={
        <Link className={secondaryButton} href="/docs?page=mcp">
          <HugeiconsIcon icon={BookOpen01Icon} size={15} strokeWidth={1.8} />
          MCP docs
        </Link>
      }
    >
      {isPublicServer(serverUrl) ? null : (
        <Notice tone="info">This server isn’t on a public https address, so Claude, ChatGPT, Grok and Muse can’t reach it. Apps on this computer can.</Notice>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {apps
          .filter((app) => !app.command)
          .map((app) => (
            <AiAppCard key={app.id} app={app} state={stateOf(app.id)} onSteps={() => setOpenId(app.id)} />
          ))}
      </div>

      <SettingsCard title="Another app" description="Add this address as a remote MCP server and choose OAuth.">
        <SettingsRow label="Server address" actions={<CopyButton value={serverUrl} />}>
          <code className="break-all font-mono text-xs">{serverUrl}</code>
        </SettingsRow>
        {apps
          .filter((app) => app.command)
          .map((app) => (
            <SettingsRow
              key={app.id}
              label={
                <span className="flex flex-wrap items-center gap-2">
                  {app.name}
                  <AppStatus state={stateOf(app.id)} quiet />
                </span>
              }
              hint={app.steps[1]}
              actions={<CopyButton value={app.command!} />}
            >
              <code className="break-all font-mono text-xs">{app.command}</code>
            </SettingsRow>
          ))}
      </SettingsCard>

      <DashboardDialog
        open={open !== null}
        title={open ? `Connect ${open.name}` : ''}
        onClose={() => setOpenId(null)}
        footer={open && (open.directUrl ?? open.openUrl) ? <OpenAppLink app={open} label={`Open ${open.name}`} /> : undefined}
      >
        {open ? <AppSteps app={open} /> : null}
      </DashboardDialog>
    </SettingsSection>
  );
}

function AiAppCard({ app, state, onSteps }: { app: AiApp; state: AiAppState | null | 'error'; onSteps: () => void }) {
  const connected = state !== null && state !== 'error' && state.status === 'connected' ? state : null;
  const verb = state !== null && state !== 'error' && state.status === 'expired' ? 'Reconnect' : 'Connect';
  return (
    <section
      aria-labelledby={`ai-app-${app.id}`}
      className="flex min-h-[148px] flex-col rounded-xl border border-neutral-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/40"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-neutral-200 bg-neutral-50 text-neutral-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white">
            {ICONS[app.id]}
          </span>
          <h3 id={`ai-app-${app.id}`} className="text-sm font-semibold text-neutral-950 dark:text-white">
            {app.name}
          </h3>
        </div>
        <AppStatus state={state} />
      </div>
      {connected ? (
        <p className="mt-3 text-xs leading-5 text-neutral-500 dark:text-slate-400">
          {connected.canWrite ? 'Can read and make changes' : 'Read-only'} · {lastUsed(connected.token)}
        </p>
      ) : null}
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        {connected ? null : app.directUrl ? (
          <OpenAppLink app={app} label={`${verb} ${app.name}`} />
        ) : (
          <button type="button" className={primaryButton} onClick={onSteps}>
            {verb} {app.name}
          </button>
        )}
        {connected || app.directUrl ? (
          <button type="button" className={secondaryButton} onClick={onSteps} aria-label={`See steps for ${app.name}`}>
            See steps
          </button>
        ) : null}
      </div>
    </section>
  );
}

function AppStatus({ state, quiet = false }: { state: AiAppState | null | 'error'; quiet?: boolean }) {
  if (state === null) return quiet ? null : <Skeleton className="h-5 w-20" />;
  if (state === 'error') return quiet ? null : <StatusPill tone="neutral">Unknown</StatusPill>;
  if (state.status === 'connected') return <StatusPill tone="success">Connected</StatusPill>;
  if (state.status === 'expired') return <StatusPill tone="warning">Expired</StatusPill>;
  return null;
}

/** Web apps open in a new tab. Desktop apps open through their own link, which must not leave a blank tab behind. */
function OpenAppLink({ app, label }: { app: AiApp; label: string }) {
  const href = app.directUrl ?? app.openUrl!;
  const web = href.startsWith('https:');
  return (
    <a className={primaryButton} href={href} {...(web ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {label}
      <HugeiconsIcon icon={ArrowUpRight01Icon} size={14} strokeWidth={2} />
    </a>
  );
}

function AppSteps({ app }: { app: AiApp }) {
  const copy = app.message ?? serverUrl;
  return (
    <div className="grid gap-4">
      <ol className="grid gap-2.5">
        {app.steps.map((step, index) => (
          <li key={step} className="flex gap-3 text-sm leading-6 text-neutral-700 dark:text-slate-300">
            <span
              aria-hidden="true"
              className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-neutral-900 text-xs font-semibold text-white dark:bg-white dark:text-slate-950"
            >
              {index + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-neutral-900 dark:text-white">{app.message ? `Message for ${app.name}` : 'Server address'}</p>
          <CopyButton value={copy} label={app.message ? 'Copy message' : 'Copy'} />
        </div>
        <p className="break-words rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm leading-6 text-neutral-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
          {copy}
        </p>
      </div>
    </div>
  );
}

function lastUsed(token: AccessToken): string {
  if (!token.lastUsedAt) return 'not used yet';
  return `last used ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(token.lastUsedAt))}`;
}
