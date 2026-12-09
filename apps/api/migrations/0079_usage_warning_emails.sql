SET lock_timeout = '5s';
SET statement_timeout = '5min';

-- Outbox for "you are approaching your monthly event limit" emails.
-- Event ingestion inserts a row in the same transaction that crosses a
-- warning threshold (70/90/95/100%); a background job sends it. The unique key
-- means each organization gets each threshold at most once per month, even
-- across API replicas and retried batches.
CREATE TABLE IF NOT EXISTS usage_warning_emails (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  metric TEXT NOT NULL,
  period_start DATE NOT NULL,
  threshold INTEGER NOT NULL,
  quantity BIGINT NOT NULL CHECK (quantity >= 0),
  usage_limit BIGINT NOT NULL CHECK (usage_limit > 0),
  plan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  attempted_at TIMESTAMPTZ,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT usage_warning_emails_metric_check CHECK (metric IN ('events')),
  CONSTRAINT usage_warning_emails_threshold_check CHECK (threshold IN (70, 90, 95, 100)),
  CONSTRAINT usage_warning_emails_status_check
    CHECK (status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  UNIQUE (organization_id, metric, period_start, threshold)
);

CREATE INDEX IF NOT EXISTS usage_warning_emails_retry_idx
  ON usage_warning_emails(next_attempt_at, created_at)
  WHERE status IN ('pending', 'failed', 'sending');

-- Data-preserving rollback: deploy code that no longer writes this outbox and
-- leave the table in place. Destructive cleanup, if separately approved:
--   DROP TABLE usage_warning_emails;
