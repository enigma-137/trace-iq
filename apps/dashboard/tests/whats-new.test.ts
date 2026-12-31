import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ChangelogEntry } from '../src/lib/changelog';
import { readChangelogEntries } from '../src/lib/changelog-source';
import { leadHtml, whatsNewEntries, whatsNewPeriod } from '../src/lib/whats-new';

const entry = (slug: string): ChangelogEntry => ({ slug, date: slug.slice(0, 10), title: slug, areas: ['Dashboard'] });
const entries = ['2027-01-02-f', '2026-12-31-e', '2026-12-12-d', '2026-12-07-c', '2026-12-01-b', '2026-11-30-a'].map(entry);
const slugs = (list: ChangelogEntry[]) => list.map(({ slug }) => slug);

describe("What's new popup", () => {
  it('runs from the 1st to the end of the 7th', () => {
    expect(whatsNewPeriod(new Date(2026, 11, 31, 23, 59))).toBeNull();
    expect(whatsNewPeriod(new Date(2027, 0, 1, 0, 0))).toBe('2027-01');
    expect(whatsNewPeriod(new Date(2027, 0, 7, 23, 59))).toBe('2027-01');
    expect(whatsNewPeriod(new Date(2027, 0, 8, 0, 0))).toBeNull();
  });

  it('shows entries since the start of last month, across a new year, newest first and at most four', () => {
    expect(whatsNewEntries(entries, null, new Date(2027, 0, 3))).toEqual({ shown: entries.slice(0, 4), more: 1 });
    expect(slugs(whatsNewEntries(entries.slice(1), null, new Date(2027, 0, 1)).shown)).not.toContain('2026-11-30-a');
  });

  it('leaves out what this browser has already seen', () => {
    expect(slugs(whatsNewEntries(entries, '2026-12-12-d', new Date(2027, 0, 3)).shown)).toEqual(['2027-01-02-f', '2026-12-31-e']);
    expect(whatsNewEntries(entries, '2027-01-02-f', new Date(2027, 0, 3)).shown).toEqual([]);
  });

  it('shows only the opening paragraph, with links in a new tab', () => {
    expect(leadHtml('<p>See <a href="https://x.test">it</a>.</p>\n<ul><li>more</li></ul>')).toBe(
      '<p>See <a target="_blank" rel="noreferrer" href="https://x.test">it</a>.</p>'
    );
    expect(leadHtml('<ul>\n<li>first</li>\n<li>second</li>\n</ul>')).toBe('<p>first</p>');
  });

  it('has text to show for every published entry', () => {
    for (const item of readChangelogEntries(join(__dirname, '../src/content/changelog'))) expect(leadHtml(item.html), item.slug).not.toBe('');
  });

  it('is on the Overview only, once the project has events', () => {
    const page = readFileSync(join(__dirname, '../src/app/dashboard/page.tsx'), 'utf8');
    expect(page).toContain('?.firstEvent ? <WhatsNewPopup /> : null}');
  });
});
