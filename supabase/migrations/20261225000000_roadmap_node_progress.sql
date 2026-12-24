-- Owner-scoped roadmap node progress, one row per node (specs/roadmaps-fsrs-sync, T3 / C2).
-- status is learner-declared; diagnosis_* is a provisional /diagnose record written only by the
-- server. updated_at is the server clock in epoch ms and guards against stale writes.
CREATE TABLE IF NOT EXISTS public.roadmap_node_progress (
  user_id TEXT NOT NULL,
  roadmap_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('todo', 'in_progress', 'completed', 'skipped')),
  updated_at BIGINT NOT NULL,
  client_updated_at BIGINT NULL,
  diagnosed_at BIGINT NULL,
  diagnosis_gap TEXT NULL,
  diagnosis_next_step TEXT NULL,
  PRIMARY KEY (user_id, roadmap_id, node_id)
);

ALTER TABLE public.roadmap_node_progress ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.roadmap_node_progress FROM anon, authenticated;
GRANT ALL ON TABLE public.roadmap_node_progress TO service_role;

DROP POLICY IF EXISTS roadmap_node_progress_isolation_policy ON public.roadmap_node_progress;
CREATE POLICY roadmap_node_progress_isolation_policy ON public.roadmap_node_progress
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));
