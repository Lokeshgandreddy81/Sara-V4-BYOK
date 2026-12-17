-- Per-conversation /coding state (challenges with hidden tests and referenceSolution, attempts, reveal state).
-- Server-only; client receives sanitized projections without referenceSolution or hidden test details until reveal.
CREATE TABLE IF NOT EXISTS coding_challenge_sessions (
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  state_json TEXT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, conversation_id)
);

ALTER TABLE coding_challenge_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE coding_challenge_sessions FROM anon, authenticated;
GRANT ALL ON TABLE coding_challenge_sessions TO service_role;
