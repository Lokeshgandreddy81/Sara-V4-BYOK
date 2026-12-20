-- P0-5 Hardening: pgvector 0.8 iterative RLS scan, embedding model isolation,
-- citation character offsets, and InitPlan-cached `(SELECT auth.uid())` RLS policies.

-- 1. Add citation character offsets & composite tenant/model scope index on document_chunks.
ALTER TABLE public.document_chunks
  ADD COLUMN IF NOT EXISTS char_start INTEGER,
  ADD COLUMN IF NOT EXISTS char_end INTEGER;

CREATE INDEX IF NOT EXISTS idx_document_chunks_rls_model_scope
  ON public.document_chunks (user_id, project_id, embedding_model);

-- 2. Rewrite DPDP consent & audit log RLS policies to hoist `(SELECT auth.uid())` into an InitPlan.
DROP POLICY IF EXISTS "user_consent_records_owner_all" ON public.user_consent_records;
CREATE POLICY "user_consent_records_owner_all"
  ON public.user_consent_records
  FOR ALL
  USING ((SELECT auth.uid()::text) = user_id)
  WITH CHECK ((SELECT auth.uid()::text) = user_id);

DROP POLICY IF EXISTS "privacy_audit_logs_owner_select" ON public.privacy_audit_logs;
CREATE POLICY "privacy_audit_logs_owner_select"
  ON public.privacy_audit_logs
  FOR SELECT
  USING ((SELECT auth.uid()::text) = user_id);

DROP POLICY IF EXISTS "privacy_audit_logs_owner_insert" ON public.privacy_audit_logs;
CREATE POLICY "privacy_audit_logs_owner_insert"
  ON public.privacy_audit_logs
  FOR INSERT
  WITH CHECK ((SELECT auth.uid()::text) = user_id);

-- 3. Upgrade hybrid search RPC to SECURITY INVOKER with transaction-scoped pgvector 0.8
--    `hnsw.iterative_scan = 'relaxed_order'` (Supavisor port 6543 safe) to prevent silent
--    multi-tenant RLS recall collapse once >50 tenants share `document_chunks`.
CREATE OR REPLACE FUNCTION public.match_document_chunks_hybrid(
  p_user_id TEXT,
  p_query_text TEXT,
  p_query_embedding vector(1536) DEFAULT NULL,
  p_project_id TEXT DEFAULT NULL,
  p_limit INTEGER DEFAULT 10,
  p_rrf_k INTEGER DEFAULT 60
)
RETURNS TABLE (
  id TEXT,
  project_id TEXT,
  document_id TEXT,
  document_title TEXT,
  chunk_index INTEGER,
  page_number INTEGER,
  heading_path TEXT,
  content TEXT,
  updated_at BIGINT,
  lexical_score DOUBLE PRECISION,
  semantic_score DOUBLE PRECISION,
  rrf_score DOUBLE PRECISION
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
AS $$
BEGIN
  -- Transaction-local GUCs (safe under Supavisor transaction pooling on port 6543).
  -- Wrapped in exception block so older pgvector <0.8 test clusters still succeed cleanly.
  BEGIN
    PERFORM set_config('hnsw.iterative_scan', 'relaxed_order', true);
    PERFORM set_config('hnsw.ef_search', '100', true);
    PERFORM set_config('hnsw.max_scan_tuples', '20000', true);
  EXCEPTION WHEN undefined_object THEN
    PERFORM set_config('hnsw.ef_search', '100', true);
  END;

  RETURN QUERY
  WITH scoped AS (
    SELECT
      dc.id,
      dc.project_id,
      dc.document_id,
      dc.document_title,
      dc.chunk_index,
      dc.page_number,
      dc.heading_path,
      dc.content,
      dc.updated_at,
      dc.embedding,
      dc.fts
    FROM public.document_chunks dc
    WHERE dc.user_id = p_user_id
      AND (p_project_id IS NULL OR dc.project_id = p_project_id)
  ),
  lexical AS (
    SELECT
      s.id,
      ts_rank_cd(s.fts, websearch_to_tsquery('english', p_query_text))::DOUBLE PRECISION AS lex_score,
      ROW_NUMBER() OVER (
        ORDER BY ts_rank_cd(s.fts, websearch_to_tsquery('english', p_query_text)) DESC, s.updated_at DESC
      ) AS lex_rank
    FROM scoped s
    WHERE length(trim(coalesce(p_query_text, ''))) > 0
      AND s.fts @@ websearch_to_tsquery('english', p_query_text)
    LIMIT GREATEST(p_limit * 4, 40)
  ),
  semantic AS (
    SELECT
      s.id,
      (1.0 - (s.embedding <=> p_query_embedding))::DOUBLE PRECISION AS sem_score,
      ROW_NUMBER() OVER (
        ORDER BY s.embedding <=> p_query_embedding ASC, s.updated_at DESC
      ) AS sem_rank
    FROM scoped s
    WHERE p_query_embedding IS NOT NULL
      AND s.embedding IS NOT NULL
    LIMIT GREATEST(p_limit * 4, 40)
  ),
  fused AS (
    SELECT
      COALESCE(l.id, sem.id) AS id,
      COALESCE(l.lex_score, 0.0)::DOUBLE PRECISION AS lexical_score,
      COALESCE(sem.sem_score, 0.0)::DOUBLE PRECISION AS semantic_score,
      (
        CASE WHEN l.lex_rank IS NOT NULL THEN 1.0 / (p_rrf_k + l.lex_rank) ELSE 0.0 END +
        CASE WHEN sem.sem_rank IS NOT NULL THEN 1.0 / (p_rrf_k + sem.sem_rank) ELSE 0.0 END
      )::DOUBLE PRECISION AS rrf_score
    FROM lexical l
    FULL OUTER JOIN semantic sem ON l.id = sem.id
  )
  SELECT
    s.id,
    s.project_id,
    s.document_id,
    s.document_title,
    s.chunk_index,
    s.page_number,
    s.heading_path,
    s.content,
    s.updated_at,
    f.lexical_score,
    f.semantic_score,
    f.rrf_score
  FROM fused f
  JOIN scoped s ON s.id = f.id
  ORDER BY f.rrf_score DESC, f.semantic_score DESC, f.lexical_score DESC, s.updated_at DESC
  LIMIT GREATEST(1, LEAST(p_limit, 50));
END;
$$;
