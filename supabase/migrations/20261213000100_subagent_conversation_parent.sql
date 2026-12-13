-- Keep historical orphans untouched while enforcing ownership on all new runs.
-- The composite foreign key serializes concurrent writes and parent deletion.
CREATE UNIQUE INDEX IF NOT EXISTS conversations_user_id_id_key
  ON conversations (user_id, id);

ALTER TABLE subagent_runs
  ADD CONSTRAINT subagent_runs_owned_conversation_fk
  FOREIGN KEY (user_id, conversation_id)
  REFERENCES conversations (user_id, id)
  ON DELETE CASCADE NOT VALID;
