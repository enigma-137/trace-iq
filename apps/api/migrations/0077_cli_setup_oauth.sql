-- Browser sign-in for the CLI setup wizard (`npx traceiq-cli`).
--
-- The CLI uses the same OAuth flow as MCP clients. When it asks to set up the SDK,
-- the consent page also picks a project, and that choice is kept on the one-time code.
-- Exchanging the code then creates a new write key for that project (existing keys keep
-- working) and returns it once; only its hash is stored, as for every write key.

ALTER TABLE oauth_authorization_codes
  ADD COLUMN IF NOT EXISTS setup_project_id TEXT REFERENCES projects(id) ON DELETE CASCADE;

ALTER TABLE organization_audit_events
  DROP CONSTRAINT IF EXISTS organization_audit_actions_check;

ALTER TABLE organization_audit_events
  ADD CONSTRAINT organization_audit_actions_check
  CHECK (action IN (
    'member.added',
    'member.removed',
    'member.role_changed',
    'invite.created',
    'invite.resend',
    'invite.cancelled',
    'invite.accepted',
    'write_key.rotated',
    'write_key.created',
    'project.created',
    'project.renamed',
    'project.deleted',
    'organization.renamed'
  ));
