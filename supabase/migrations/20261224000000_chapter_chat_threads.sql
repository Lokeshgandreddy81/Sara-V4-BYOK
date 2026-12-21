-- Owner-scoped Chapter Chat thread history synced across devices.
CREATE TABLE IF NOT EXISTS public.chapter_chat_threads (
  user_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  threads_json TEXT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, document_id)
);

ALTER TABLE public.chapter_chat_threads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.chapter_chat_threads FROM anon, authenticated;
GRANT ALL ON TABLE public.chapter_chat_threads TO service_role;

DROP POLICY IF EXISTS chapter_chat_threads_isolation_policy ON public.chapter_chat_threads;
CREATE POLICY chapter_chat_threads_isolation_policy ON public.chapter_chat_threads
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));
