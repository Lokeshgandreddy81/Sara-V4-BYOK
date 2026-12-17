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
