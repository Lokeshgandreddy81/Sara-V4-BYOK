# P1: pgvector Hybrid RAG

## Scope

1. **Supabase Migration:** `supabase/migrations/20261220000000_pgvector_hybrid_rag.sql` — `pgvector` extension, `document_chunks` table (`vector(1536)` + generated `fts tsvector`), HNSW + GIN indexes, owner-scoped RLS, and `match_document_chunks_hybrid` RRF SQL function.
2. **BYOK Embedding Client:** `backend/src/domains/documents/application/embeddingClient.ts` — OpenAI, Gemini, and OpenAI-compatible embedding client with L2 normalization and `pgvector` literal formatting.
3. **Hybrid Chunk Repository:** `backend/src/domains/documents/repositories/documentChunkRepository.ts` — paragraph/heading-aware chunker, transactional upsert/delete, and dual-driver (Postgres `pgvector` + SQLite fallback) hybrid RRF search.
4. **Tests:** `backend/src/domains/documents/repositories/documentChunkRepository.test.ts` — tenant isolation, chunking, dense+lexical RRF fusion, project scoping, and embedding vector utilities.
