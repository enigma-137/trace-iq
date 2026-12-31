-- Discord as a third destination for the daily brief and alerts. A channel is connected through
-- Discord's webhook.incoming scope: Discord hands back a webhook URL tied to the channel the
-- person picked, stored in brief_channels.webhook_url like Slack's, so no bot is needed.

ALTER TABLE brief_channels DROP CONSTRAINT IF EXISTS brief_channels_kind_check;
ALTER TABLE brief_channels ADD CONSTRAINT brief_channels_kind_check CHECK (kind IN ('telegram', 'slack', 'discord'));

ALTER TABLE brief_link_codes DROP CONSTRAINT IF EXISTS brief_link_codes_kind_check;
ALTER TABLE brief_link_codes ADD CONSTRAINT brief_link_codes_kind_check CHECK (kind IN ('telegram', 'slack', 'discord'));
