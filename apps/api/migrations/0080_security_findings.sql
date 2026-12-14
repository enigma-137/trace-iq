-- 0080_security_findings.sql
-- API security findings, and how far passive detection has read each project's traffic.
--
-- A finding is one problem in one place (rule + service + method + route), not one
-- row per request: repeats add to `occurrences` and move `last_seen_at`. `source`
-- separates findings inferred from recorded traffic (`passive`) from those a scan
-- confirmed (`active`, not produced yet).
--
-- `evidence` holds counts, header names and paths only. Header values, query values
-- and response bodies are never copied here.

CREATE TABLE IF NOT EXISTS security_findings (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'passive' CHECK (source IN ('passive', 'active')),
  rule_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),

  -- Where it is. method/route are NULL when the problem belongs to a whole service.
  service TEXT,
  method TEXT,
  route TEXT,

  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Not a foreign key: request records expire before findings do.
  sample_request_id TEXT,
  occurrences BIGINT NOT NULL DEFAULT 1 CHECK (occurrences > 0),
  first_seen_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL,

  -- A resolved finding seen again after `resolved_at` is reported as regressed.
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'ignored')),
  resolved_at TIMESTAMPTZ,
  updated_by_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (project_id, fingerprint)
);

CREATE INDEX IF NOT EXISTS security_findings_project_last_seen_idx
  ON security_findings (project_id, last_seen_at DESC);

-- Requests received before `processed_until` have been checked. Advanced in the same
-- transaction that writes the findings, so a request is never counted twice.
CREATE TABLE IF NOT EXISTS security_detection_state (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  processed_until TIMESTAMPTZ NOT NULL
);
