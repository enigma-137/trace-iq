-- WhatsApp as a destination for the daily brief and alerts. Like Telegram, a chat is connected by
-- sending a one-time code to one TraceIQ number, so there is no webhook URL to store.
-- chat_id is the person's WhatsApp user id, or their phone number when Meta sends no user id.

ALTER TABLE brief_channels DROP CONSTRAINT IF EXISTS brief_channels_kind_check;
ALTER TABLE brief_channels ADD CONSTRAINT brief_channels_kind_check CHECK (kind IN ('telegram', 'slack', 'discord', 'whatsapp'));

ALTER TABLE brief_link_codes DROP CONSTRAINT IF EXISTS brief_link_codes_kind_check;
ALTER TABLE brief_link_codes ADD CONSTRAINT brief_link_codes_kind_check CHECK (kind IN ('telegram', 'slack', 'discord', 'whatsapp'));

-- Set when the person replied STOP. Only they can undo it, by replying START or connecting again:
-- someone else turning the channel back on in the dashboard would message a person who opted out.
ALTER TABLE brief_channels ADD COLUMN IF NOT EXISTS opted_out_at TIMESTAMPTZ;

-- Meta charges for each WhatsApp template message, so each organization has a monthly limit.
CREATE TABLE IF NOT EXISTS whatsapp_usage_monthly (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  sent INTEGER NOT NULL DEFAULT 0 CHECK (sent >= 0),
  PRIMARY KEY (organization_id, period_start)
);
