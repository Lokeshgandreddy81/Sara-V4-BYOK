# Choices — Main Chat Hybrid RAG & Chapter Chat Sync

Linked Audit: [2026-12-21-main-chat-hybrid-rag-and-chapter-sync.md](../../docs/audits/2026-12-21-main-chat-hybrid-rag-and-chapter-sync.md)

| ID | Finding | Verdict | Rationale |
|----|---------|---------|-----------|
| F1 | Main Chat sends full 59K-token PDF text per turn even when indexed in `document_chunks` | **ACT NOW (P0)** | When authenticated and a PDF document is indexed in `document_chunks`, retrieve top-8 hybrid RRF chunks (~3K tokens) and inject with explicit `[p. N]` markers, falling back cleanly to raw `projectFiles` only if unindexed or empty. |
| F2 | OpenRouter BYOK users silently degrade to lexical-only search | **ACT NOW (P1)** | Reuse `embeddingClient.ts` with `openrouter` (`openai/text-embedding-3-small`, `dimensions: 1536`) after `openai` and `google`. |
| F3 | Main Chat lacks clickable page citations jumping into Chapters | **ACT NOW (P1)** | Render inline page references (`p. N` / `page N`) from grounded RAG context as a clean `sources` list or subtle clickable chips that open Chapters at that exact page when a linked PDF is active. |
| F4 | Chapter Chat history is trapped in `localStorage` | **ACT NOW (P1)** | Add a minimal owner-isolated `chapter_chat_threads` table (SQLite + Postgres migration/schema) with `GET`/`PUT` API endpoints and non-blocking client sync backed by existing `localStorage` fallback so zero existing chats are lost. |
| F5 | Separate vector database / microservice (Qdrant, Pinecone, Milvus) | **REJECT / KILL** | `pgvector` HNSW + Postgres FTS GIN RRF is already deployed live in `OpenedUP`; another database adds ops burden with zero user gain at current scale. |
| F6 | Mandatory cross-browser WebSocket real-time CRDT for Chapter Chat | **SCALE-GATED (DEFER)** | Defer until `>2,000` active multi-device study users; REST `GET`/`PUT` sync on mount + debounced save covers single-user cross-device continuity cleanly. |
