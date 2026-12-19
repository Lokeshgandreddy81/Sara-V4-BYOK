-- Persistent user memories (with settings and soft-delete trash),
-- BYOK usage ledger & spend budgets, custom workflows, workflow runs,
-- and scheduled custom workflow bindings.

CREATE TABLE IF NOT EXISTS user_memories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general' CHECK(category IN ('preference', 'fact', 'project', 'workflow', 'general')),
  content TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  source_conversation_id TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_memories_user_updated
  ON user_memories (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS user_memory_settings (
  user_id TEXT PRIMARY KEY,
  auto_capture_enabled INTEGER NOT NULL DEFAULT 1,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_memory_trash (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  category TEXT NOT NULL,
  content TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  source_conversation_id TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  deleted_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_memory_trash_user_deleted
  ON user_memory_trash (user_id, deleted_at DESC);

CREATE TABLE IF NOT EXISTS usage_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'chat' CHECK(source IN ('chat', 'scheduled', 'plugin')),
  model_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  conversation_id TEXT,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_usage_events_user_created
  ON usage_events (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_spend_budgets (
  user_id TEXT PRIMARY KEY,
  monthly_budget_usd DOUBLE PRECISION NOT NULL DEFAULT 25.0,
  alert_threshold_pct INTEGER NOT NULL DEFAULT 80,
  hard_cap_enabled INTEGER NOT NULL DEFAULT 0,
  auto_downgrade_enabled INTEGER NOT NULL DEFAULT 0,
  fallback_model_id TEXT,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_custom_workflows (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  steps_json TEXT NOT NULL,
  read_only INTEGER NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_custom_workflows_user_updated
  ON user_custom_workflows (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS workflow_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('plugin', 'custom')),
  plugin_id TEXT,
  workflow_id TEXT NOT NULL,
  workflow_name TEXT NOT NULL,
  trigger TEXT NOT NULL DEFAULT 'manual' CHECK(trigger IN ('manual', 'chat', 'scheduled')),
  target TEXT NOT NULL,
  focus TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN ('completed', 'partial', 'error')),
  steps_completed INTEGER NOT NULL DEFAULT 0,
  steps_total INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  steps_json TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workflow_runs_user_created
  ON workflow_runs (user_id, created_at DESC);

ALTER TABLE scheduled_tasks ADD COLUMN IF NOT EXISTS custom_workflow_id TEXT;
ALTER TABLE scheduled_tasks ADD COLUMN IF NOT EXISTS custom_workflow_target TEXT;

-- Owner-scoped Row Level Security matching backend server-only service_role architecture.
ALTER TABLE user_memories ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE user_memories FROM anon, authenticated;
GRANT ALL ON TABLE user_memories TO service_role;
DROP POLICY IF EXISTS user_memories_isolation_policy ON user_memories;
CREATE POLICY user_memories_isolation_policy ON user_memories
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));

ALTER TABLE user_memory_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE user_memory_settings FROM anon, authenticated;
GRANT ALL ON TABLE user_memory_settings TO service_role;
DROP POLICY IF EXISTS user_memory_settings_isolation_policy ON user_memory_settings;
CREATE POLICY user_memory_settings_isolation_policy ON user_memory_settings
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));

ALTER TABLE user_memory_trash ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE user_memory_trash FROM anon, authenticated;
GRANT ALL ON TABLE user_memory_trash TO service_role;
DROP POLICY IF EXISTS user_memory_trash_isolation_policy ON user_memory_trash;
CREATE POLICY user_memory_trash_isolation_policy ON user_memory_trash
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));

ALTER TABLE usage_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE usage_events FROM anon, authenticated;
GRANT ALL ON TABLE usage_events TO service_role;
DROP POLICY IF EXISTS usage_events_isolation_policy ON usage_events;
CREATE POLICY usage_events_isolation_policy ON usage_events
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));

ALTER TABLE user_spend_budgets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE user_spend_budgets FROM anon, authenticated;
GRANT ALL ON TABLE user_spend_budgets TO service_role;
DROP POLICY IF EXISTS user_spend_budgets_isolation_policy ON user_spend_budgets;
CREATE POLICY user_spend_budgets_isolation_policy ON user_spend_budgets
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));

ALTER TABLE user_custom_workflows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE user_custom_workflows FROM anon, authenticated;
GRANT ALL ON TABLE user_custom_workflows TO service_role;
DROP POLICY IF EXISTS user_custom_workflows_isolation_policy ON user_custom_workflows;
CREATE POLICY user_custom_workflows_isolation_policy ON user_custom_workflows
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));

ALTER TABLE workflow_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE workflow_runs FROM anon, authenticated;
GRANT ALL ON TABLE workflow_runs TO service_role;
DROP POLICY IF EXISTS workflow_runs_isolation_policy ON workflow_runs;
CREATE POLICY workflow_runs_isolation_policy ON workflow_runs
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));
