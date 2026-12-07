-- Ask TraceIQ actions
--
-- Changes Ask TraceIQ makes, or proposes, for the user who asked: create a flag,
-- change a rollout, build a dashboard, save an insight. Changes that affect who sees
-- a feature wait here as 'pending' until that same user clicks Confirm in the chat.
-- Every row doubles as an audit trail of what the assistant did and for whom.

CREATE TABLE IF NOT EXISTS ai_actions (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  conversation_id TEXT REFERENCES ai_conversations(id) ON DELETE SET NULL,
  investigation_id TEXT REFERENCES ai_investigations(id) ON DELETE SET NULL,
  tool TEXT NOT NULL,
  title TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '[]'::jsonb,
  input JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL,
  result_summary TEXT,
  result_url TEXT,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  decided_at TIMESTAMPTZ,
  CONSTRAINT ai_actions_status_check
    CHECK (status IN ('pending', 'running', 'executed', 'failed', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS ai_actions_conversation_idx
  ON ai_actions(conversation_id, created_at ASC);

CREATE INDEX IF NOT EXISTS ai_actions_project_user_idx
  ON ai_actions(project_id, user_id, created_at DESC);
