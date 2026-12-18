-- Per-user profile captured by the new-account onboarding flow.
-- A missing row, or onboarding_completed_at IS NULL, means "needs onboarding".
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT '',
  profession TEXT NOT NULL DEFAULT '',
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  onboarding_completed_at BIGINT,
  onboarding_skipped BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at BIGINT NOT NULL
);

ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE user_profiles FROM anon, authenticated;
GRANT ALL ON TABLE user_profiles TO service_role;

DROP POLICY IF EXISTS user_profiles_isolation_policy ON user_profiles;
CREATE POLICY user_profiles_isolation_policy ON user_profiles
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));

-- Existing accounts must never see onboarding: mark them completed.
INSERT INTO user_profiles (user_id, onboarding_completed_at, onboarding_skipped, updated_at)
SELECT u.id::text,
       (EXTRACT(EPOCH FROM now()) * 1000)::bigint,
       TRUE,
       (EXTRACT(EPOCH FROM now()) * 1000)::bigint
FROM auth.users u
ON CONFLICT (user_id) DO NOTHING;
