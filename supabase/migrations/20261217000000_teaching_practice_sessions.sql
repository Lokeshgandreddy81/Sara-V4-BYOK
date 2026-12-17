-- Per-conversation /teaching and /practice state (phase, plan, open question with its
-- committed answer, active problem with its hidden solution). Server-only.
CREATE TABLE IF NOT EXISTS teaching_practice_sessions (
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  state_json TEXT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, conversation_id)
);

ALTER TABLE teaching_practice_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE teaching_practice_sessions FROM anon, authenticated;
GRANT ALL ON TABLE teaching_practice_sessions TO service_role;
