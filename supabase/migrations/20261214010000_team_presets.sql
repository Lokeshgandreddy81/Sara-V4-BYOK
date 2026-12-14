-- Owner-scoped reusable swarm team presets with optional project association.
CREATE TABLE IF NOT EXISTS team_presets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  project_id TEXT,
  members_json TEXT NOT NULL DEFAULT '[]',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_team_presets_user_updated
  ON team_presets (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_team_presets_user_project_updated
  ON team_presets (user_id, project_id, updated_at DESC)
  WHERE project_id IS NOT NULL;

ALTER TABLE team_presets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE team_presets FROM anon, authenticated;
GRANT ALL ON TABLE team_presets TO service_role;

DROP POLICY IF EXISTS team_presets_isolation_policy ON team_presets;
CREATE POLICY team_presets_isolation_policy ON team_presets
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));
