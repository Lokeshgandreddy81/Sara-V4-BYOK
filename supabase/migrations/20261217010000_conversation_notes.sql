-- One editable Markdown note per conversation (Session Notes), owner-scoped.
CREATE TABLE IF NOT EXISTS conversation_notes (
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  content TEXT NOT NULL,
  revision TEXT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, conversation_id)
);

ALTER TABLE conversation_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE conversation_notes FROM anon, authenticated;
GRANT ALL ON TABLE conversation_notes TO service_role;

DROP POLICY IF EXISTS conversation_notes_isolation_policy ON conversation_notes;
CREATE POLICY conversation_notes_isolation_policy ON conversation_notes
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));
