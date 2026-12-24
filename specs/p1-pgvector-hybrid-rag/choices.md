# P1: pgvector Hybrid RAG — Triage & Choices

## Rule 12 Codebase Verification (2026-12-20)

- **Audit Claim (`F-RAG-01`):** Sara lacks `pgvector`, real dense embeddings, Postgres full-text search (`tsvector` + GIN), and multi-document hybrid RAG.
- **Verified Reality:**
  - `supabase/migrations/` contained 0 `pgvector` and 0 `tsvector` references.
  - `backend/src/domains/chat/repositories/userMemoryRepository.ts` used a 128-dim FNV-1a hash-trick vector (`embedTextToVector`) with 12 hardcoded synonym clusters and scanned up to 200 memories + 50 project snapshots + 400 chat messages in Node.js memory per query.
  - No multi-document chunk store or BYOK embedding provider client existed.

## Architectural Decisions

1. **1536-dim Unified Vector Space (`vector(1536)`):** Compatible out of the box with OpenAI `text-embedding-3-small`, OpenRouter OpenAI-compatible embedding endpoints, and Google Gemini `gemini-embedding-001` (`outputDimensionality: 1536`).
2. **Server-Side Hybrid RRF in PostgreSQL:** `document_chunks` pairs an HNSW cosine index (`vector_cosine_ops`) with a generated `tsvector` GIN index (`websearch_to_tsquery('english', ...)`), fused via `match_document_chunks_hybrid` using Reciprocal Rank Fusion (`k = 60`), strictly scoped by `user_id` and protected by owner-scoped RLS.
3. **Dual-Driver Parity (Postgres + SQLite):** Local dev and unit tests run on SQLite with the exact same `DocumentChunkRepository` API (storing JSON embeddings and running exact cosine + Okapi BM25 + RRF) while production Postgres executes the native `pgvector` + GIN RPC.
4. **SSRF-Safe Zero-Dependency BYOK Embeddings:** `embeddingClient.ts` routes through Sara's existing DNS-pinned `fetchProvider` with zero new npm dependencies.
