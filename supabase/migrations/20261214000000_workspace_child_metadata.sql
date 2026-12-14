-- Project association on conversations and sanitized child session metadata on subagent_runs.
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS project_id TEXT;

CREATE INDEX IF NOT EXISTS conversations_user_project_updated
  ON conversations (user_id, project_id, updated_at DESC)
  WHERE project_id IS NOT NULL;

ALTER TABLE subagent_runs ADD COLUMN IF NOT EXISTS metadata_json TEXT NOT NULL DEFAULT '{}';
