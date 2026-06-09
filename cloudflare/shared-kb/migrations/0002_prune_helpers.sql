-- FlowAgent Shared KB — ops helpers
-- Adds a summary view for monitoring what's stored.

CREATE VIEW IF NOT EXISTS v_share_summary AS
SELECT
  table_name,
  instance,
  COUNT(*)        AS total_rows,
  SUM(deleted)    AS deleted_rows,
  COUNT(*) - SUM(deleted) AS live_rows,
  MAX(updated_at) AS last_synced_at
FROM shared_records
GROUP BY table_name, instance;
