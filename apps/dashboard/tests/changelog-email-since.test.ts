import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { unsentEntries } from '../src/app/admin/AdminChangelogEmail';

const entry = (slug: string) => ({ slug, date: slug.slice(0, 10) });
const send = (period: string, startedAt: string, entrySlugs: string[]) => ({
  period,
  status: 'sent' as const,
  recipientCount: 5,
  sentCount: 5,
  failedCount: 0,
  lastError: null,
  sentBy: 'admin',
  startedAt,
  finishedAt: startedAt,
  entrySlugs
});

// November 2026: the email went out on the 19th, and the 22nd entry was published later with an earlier date.
const emailed = [
  '2026-11-01-alerts-in-slack-and-telegram',
  '2026-11-04-logs-and-dashboards',
  '2026-11-15-linear-and-github',
  '2026-11-19-feature-flags-from-mcp'
];
const later = ['2026-11-22-accurate-activity', '2026-11-28-posthog-import', '2026-11-30-go-sdk'];
const entries = [...later, ...emailed].reverse().map(entry).reverse();

describe('changelog email: since the last email', () => {
  it('picks up every entry the last email left out, including back-dated ones', () => {
    const sends = [send('2026-11', '2026-11-19T08:28:48Z', emailed)];
    expect(unsentEntries(entries, sends).map((item) => item.slug)).toEqual(later);
  });

  it('ignores older months that were never emailed', () => {
    const withOctober = [...entries, entry('2026-10-30-old-news')];
    const sends = [send('2026-11', '2026-11-19T08:28:48Z', emailed)];
    expect(unsentEntries(withOctober, sends).map((item) => item.slug)).not.toContain('2026-10-30-old-news');
  });

  it('offers nothing once the follow-up is sent, or before any email has gone out', () => {
    const sends = [send('since-2026-11-19', '2026-12-01T09:00:00Z', later), send('2026-11', '2026-11-19T08:28:48Z', emailed)];
    expect(unsentEntries(entries, sends)).toEqual([]);
    expect(unsentEntries(entries, [])).toEqual([]);
  });

  it('defaults the console to the follow-up and labels it', () => {
    const source = readFileSync(new URL('../src/app/admin/AdminChangelogEmail.tsx', import.meta.url), 'utf8');
    expect(source).toContain("'/v1/admin/changelog-digest/history'");
    expect(source).toContain('Since the last email (');
    expect(source).toContain("unsent.length > 0 ? `since-${list[0].startedAt.slice(0, 10)}`");
  });
});
