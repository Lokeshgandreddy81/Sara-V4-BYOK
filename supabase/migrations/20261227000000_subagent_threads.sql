-- What an agent read and wrote, so that a later answer can continue it (specs/tool-calling-parity,
-- T3 / G-01). Apart from subagent_runs, because a run is listed often and this is large. Until this
-- table exists, a continued agent opens its files and pages again.
CREATE TABLE IF NOT EXISTS public.subagent_threads (
  run_id TEXT PRIMARY KEY REFERENCES public.subagent_runs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  thread_json TEXT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_subagent_threads_user_conv_updated
  ON public.subagent_threads(user_id, conversation_id, updated_at DESC);

ALTER TABLE public.subagent_threads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subagent_threads FROM anon, authenticated;
GRANT ALL ON TABLE public.subagent_threads TO service_role;

DROP POLICY IF EXISTS subagent_threads_isolation_policy ON public.subagent_threads;
CREATE POLICY subagent_threads_isolation_policy ON public.subagent_threads
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));
