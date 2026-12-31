import type { ChangelogEntry } from './changelog';

/** The popup runs from the 1st to this day of each month, around when the changelog email goes out. */
export const WHATS_NEW_LAST_DAY = 7;
export const WHATS_NEW_MAX_ENTRIES = 4;

/** The month as YYYY-MM on the viewer's own calendar, `offset` months from `now`. */
function monthKey(now: Date, offset = 0): string {
  const date = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** This month's popup (YYYY-MM), or null outside the first days of the month. */
export function whatsNewPeriod(now: Date): string | null {
  return now.getDate() <= WHATS_NEW_LAST_DAY ? monthKey(now) : null;
}

/**
 * What the popup shows: entries published since the start of last month that this browser
 * hasn't seen, newest first. Slugs start with their date, so they compare in date order.
 */
export function whatsNewEntries<T extends ChangelogEntry>(entries: T[], seen: string | null, now: Date): { shown: T[]; more: number } {
  const from = `${monthKey(now, -1)}-01`;
  const fresh = entries.filter((entry) => entry.date >= from && (seen === null || entry.slug > seen));
  return { shown: fresh.slice(0, WHATS_NEW_MAX_ENTRIES), more: Math.max(0, fresh.length - WHATS_NEW_MAX_ENTRIES) };
}

/** An entry's opening paragraph (or first bullet, when it is only a list), with links that open in a new tab. The rest is on /changelog. */
export function leadHtml(html: string): string {
  const bullet = /<li>([\s\S]*?)<\/li>/.exec(html)?.[1];
  const lead = /^<p>[\s\S]*?<\/p>/.exec(html)?.[0] ?? (bullet ? `<p>${bullet}</p>` : '');
  return lead.replace(/<a /g, '<a target="_blank" rel="noreferrer" ');
}
