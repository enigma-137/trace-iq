-- The changelog email can now cover "everything since the last email", not only a calendar
-- month, so a send made mid-month no longer strands the entries published after it.
--
-- * period accepts 'since-YYYY-MM-DD' (the day of the send it follows) as well as 'YYYY-MM'.
-- * entry_slugs records which changelog entries each send included.
--
-- Safe to re-run.

ALTER TABLE changelog_digest_sends DROP CONSTRAINT IF EXISTS changelog_digest_sends_period_check;
ALTER TABLE changelog_digest_sends
  ADD CONSTRAINT changelog_digest_sends_period_check
  CHECK (period ~ '^\d{4}-\d{2}$' OR period ~ '^since-\d{4}-\d{2}-\d{2}$');

ALTER TABLE changelog_digest_sends ADD COLUMN IF NOT EXISTS entry_slugs TEXT[] NOT NULL DEFAULT '{}';

-- The November 2026 email went out on 19 November with the entries published by then.
UPDATE changelog_digest_sends
SET entry_slugs = ARRAY[
  '2026-11-01-alerts-in-slack-and-telegram',
  '2026-11-01-fix-prompts-and-install-with-ai',
  '2026-11-02-ask-in-telegram',
  '2026-11-04-logs-and-dashboards',
  '2026-11-09-sidebar-and-setup',
  '2026-11-12-remote-mcp',
  '2026-11-14-customizable-overview',
  '2026-11-15-linear-and-github',
  '2026-11-19-feature-flags-from-mcp'
]
WHERE period = '2026-11' AND entry_slugs = '{}';
