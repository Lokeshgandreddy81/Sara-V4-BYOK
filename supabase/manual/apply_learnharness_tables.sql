-- Creates the tables Sara's /teaching, /practice, /notes, /flashcards and /coding need.
-- Safe to run more than once. Paste into Supabase → SQL Editor → Run.

-- 20261217000000_teaching_practice_sessions.sql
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

-- 20261217010000_conversation_notes.sql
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

-- 20261217020000_flashcards_sessions.sql
-- Per-conversation /flashcards state (decks, cards with backs, FSRS schedules, review logs).
-- Server-only; client receives learner-safe projections without card backs until reveal.
CREATE TABLE IF NOT EXISTS flashcards_sessions (
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  state_json TEXT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, conversation_id)
);

ALTER TABLE flashcards_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE flashcards_sessions FROM anon, authenticated;
GRANT ALL ON TABLE flashcards_sessions TO service_role;

-- 20261217030000_coding_challenge_sessions.sql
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

-- Check: should list all four tables.
SELECT table_name FROM information_schema.tables WHERE table_name IN ('teaching_practice_sessions','conversation_notes','flashcards_sessions','coding_challenge_sessions');
