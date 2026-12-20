-- Hybrid multi-document RAG store powered by pgvector (HNSW cosine) + Postgres FTS (GIN tsvector)
-- with Reciprocal Rank Fusion (RRF) and strict owner-scoped Row Level Security.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS document_chunks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  project_id TEXT,
  document_id TEXT NOT NULL,
  document_title TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  page_number INTEGER,
  heading_path TEXT,
  content TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  embedding_model TEXT,
  embedding vector(1536),
  fts tsvector GENERATED ALWAYS AS (
    to_tsvector(
      'english',
      coalesce(document_title, '') || ' ' || coalesce(heading_path, '') || ' ' || content
    )
  ) STORED,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_document_chunks_user_doc_chunk
  ON document_chunks (user_id, document_id, chunk_index);

CREATE INDEX IF NOT EXISTS idx_document_chunks_user_project_updated
  ON document_chunks (user_id, project_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_document_chunks_fts
  ON document_chunks USING GIN (fts);

CREATE INDEX IF NOT EXISTS idx_document_chunks_embedding_hnsw
  ON document_chunks USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- Server-side Hybrid Search combining Dense Cosine (pgvector) + Lexical FTS (ts_rank_cd) via RRF.
CREATE OR REPLACE FUNCTION match_document_chunks_hybrid(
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
LANGUAGE sql
STABLE
AS $$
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
    FROM document_chunks dc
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
$$;

-- Owner-scoped Row Level Security matching backend server-only service_role architecture.
ALTER TABLE document_chunks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE document_chunks FROM anon, authenticated;
GRANT ALL ON TABLE document_chunks TO service_role;
DROP POLICY IF EXISTS document_chunks_isolation_policy ON document_chunks;
CREATE POLICY document_chunks_isolation_policy ON document_chunks
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()::text))
  WITH CHECK (user_id = (SELECT auth.uid()::text));
