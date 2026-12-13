-- Worker heartbeat and expiring lease for active subagent runs. Recovery settles
-- queued/running rows whose lease expired; settled rows are never modified.
ALTER TABLE subagent_runs ADD COLUMN IF NOT EXISTS worker_id TEXT;
ALTER TABLE subagent_runs ADD COLUMN IF NOT EXISTS heartbeat_at BIGINT;
ALTER TABLE subagent_runs ADD COLUMN IF NOT EXISTS lease_expires_at BIGINT;

CREATE INDEX IF NOT EXISTS idx_subagent_runs_active_lease
  ON subagent_runs (status, lease_expires_at);
