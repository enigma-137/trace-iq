-- Alerts on API security findings, next to the alerts on event metrics.
--
-- A `security` alert watches for findings at or above `min_severity`. It does not use the
-- metric columns, and its `last_evaluated_at` is how far it has read `notify_at` below.
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'metric';
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS min_severity TEXT;

-- When a finding last became worth telling someone about: first seen, seen again after it
-- was resolved, or more severe than ever before. NULL for findings from before this migration.
ALTER TABLE security_findings ADD COLUMN IF NOT EXISTS notify_at TIMESTAMPTZ;
-- The highest severity since then, so one that moves up and down is not reported each time.
ALTER TABLE security_findings ADD COLUMN IF NOT EXISTS notify_severity TEXT;

CREATE INDEX IF NOT EXISTS security_findings_project_notify_idx
  ON security_findings (project_id, notify_at) WHERE notify_at IS NOT NULL;
