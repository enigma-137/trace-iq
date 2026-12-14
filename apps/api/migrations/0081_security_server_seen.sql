-- When a project's newest server-recorded request was last seen by security detection.
-- Most checks need requests recorded by a server SDK; NULL means none has been seen, so
-- the dashboard can say those checks are not running.
ALTER TABLE security_detection_state ADD COLUMN IF NOT EXISTS server_seen_at TIMESTAMPTZ;
