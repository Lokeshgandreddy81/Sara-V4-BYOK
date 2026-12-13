-- Durable link from an in-chat daemon schedule to the scheduled task it
-- created, so cancellation from a later turn or after a restart reaches it.
CREATE TABLE IF NOT EXISTS daemon_schedule_links (
  user_id TEXT NOT NULL,
  schedule_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  prompt TEXT NOT NULL DEFAULT '',
  created_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, schedule_id)
);

CREATE INDEX IF NOT EXISTS daemon_schedule_links_conversation
  ON daemon_schedule_links (user_id, conversation_id, created_at);

ALTER TABLE daemon_schedule_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE daemon_schedule_links FROM anon, authenticated;
GRANT ALL ON TABLE daemon_schedule_links TO service_role;

DROP POLICY IF EXISTS daemon_schedule_links_isolation_policy ON daemon_schedule_links;
CREATE POLICY daemon_schedule_links_isolation_policy ON daemon_schedule_links
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));
