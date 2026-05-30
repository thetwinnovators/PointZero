-- FlowAgent Shared KB — presence / heartbeat table
-- Each FlowAgent instance upserts a row here every sync tick so peers
-- can see when someone was last active.

CREATE TABLE IF NOT EXISTS presence (
  instance   TEXT    PRIMARY KEY,
  last_seen  INTEGER NOT NULL,   -- Unix ms from Date.now()
  label      TEXT                -- friendly display name (optional)
);
