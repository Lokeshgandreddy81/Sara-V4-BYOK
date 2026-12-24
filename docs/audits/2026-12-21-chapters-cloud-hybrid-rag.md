# Brutal Audit: Chapters Cloud Hybrid RAG (2026-12-21)

## Context & Problem Statement

Sara's **Source-Grounded Study & Hybrid RAG** surface is a Core Wedge per `AGENTS.md` Rule 13, yet **Chapters** currently operates as a **single-browser, 8-page-capped local PDF viewer**:

- **Local-only persistence:** Uploaded PDFs and chapter splits live exclusively in IndexedDB (`sara-chapters-session-db`), and chapter chats live exclusively in `localStorage` (`ChapterChatPanel.tsx`). Clearing storage or switching devices loses everything.
- **Shallow single-chapter retrieval:** `frontend/src/features/chapters/services/chapterRetrieval.ts` sends at most `maxPages = 8` (8,000 chars/page) from the _currently open_ chapter only. Cross-chapter questions (_"How does Chapter 8 build on Chapter 2?"_) are structurally blind, and 40+ page chapters silently truncate context.
- **Duplicate / unused platform investment:** `backend/src/platform/rag/` already ships `DocumentChunkRepository` (Postgres `pgvector` HNSW + FTS RRF with SQLite BM25 fallback, `pageNumber`, `headingPath`), `embeddingClient.ts`, and `hybridReranker.ts` (two-stage cross-encoder reranking with lexical fallback + contextual prefixing + `ChunkCitation` builder). Both `userMemoryRepository.ts` and `projectRepository.ts` already reuse it — **Chapters does not.**
- **Legacy sediment:** Chapters still shares data types (`ReceiptRow`, `UploadedPhoto`) and files with the frozen Receipts scanner (`backend/src/domains/receipts/application/chapterRepair.ts`).

## SOTA Comparison (NotebookLM & Production `pgvector` RAG)

| Capability            | SOTA (NotebookLM / Production `pgvector` + FTS RRF)                                                         | Sara Chapters Today                                                      | Gap ID   |
| :-------------------- | :---------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------- | :------- |
| Persistence           | Cloud object storage + relational document/chunk rows per user                                              | Local IndexedDB + `localStorage` only                                    | **CR-1** |
| Retrieval Scope       | Whole-book + multi-document filtering (`document_id`, `chapter_id`, `page_number`)                          | Active chapter only, capped at 8 pages × 8K chars                        | **CR-2** |
| Ranking               | Hybrid dense (`pgvector` HNSW cosine) + lexical (Postgres FTS GIN) fused via RRF ($k=60$) + optional rerank | Client-side token scoring over current chapter                           | **CR-3** |
| Contextual Chunking   | `<50` token chapter/section prefix per chunk bound to exact `page_number` & `heading_path`                  | No persisted chunks; raw page slices                                     | **CR-4** |
| Grounded Citations    | Strict host-verified source aliases mapped back to exact `pageNumber` + excerpt + abstention                | Already strong in `chapterChat.service.ts` (`P1`/`A1`/`I1`/`V1`) — keep! | —        |
| Scanned PDFs          | Server OCR fallback when text extraction yields empty pages                                                 | Explicitly skipped (`chapterSource.ts`)                                  | **CR-5** |
| Study Loop            | 1-click source-grounded flashcards/quiz tied to exact page citations                                        | Prompt-only starter added; no persisted FSRS deck link                   | **CR-6** |
| Clean Domain Boundary | Dedicated `DocumentChapter` / `DocumentChunk` domain separate from Receipts                                 | Coupled to `ReceiptRow`, `UploadedPhoto`, and marketing pages            | **CR-7** |

## Concrete Failure Modes to Prevent

1. **Tenant / cross-user data leakage:** Every chunk query **must** scope by authenticated `userId` and `documentId` (RLS + parameterized SQL `WHERE user_id = $1 AND document_id = $2`).
2. **Stale citations / hallucinated pages:** Never trust model-invented page numbers; reuse `chapterChat.service.ts`'s host-verified alias resolver (`P1`, `P2`, ...).
3. **Silent embedding outage:** BYOK users may lack an embedding key. Retrieval **must** degrade gracefully to Postgres FTS / BM25 lexical search (already supported by `DocumentChunkRepository`) instead of failing chat.
4. **Migration / backend boundary drift:** Do not add new cross-domain edges beyond the 37 tracked edges in `scripts/check-backend-domain-boundaries.mjs`; keep RAG infrastructure in `platform/rag/` and document orchestration in `domains/documents/`.
5. **Giant upfront rewrite:** Do not decouple marketing pages or rename `ReceiptRow` inside the same PR as Cloud Hybrid RAG.

## References

- Internal: `backend/src/platform/rag/documentChunkRepository.ts`, `backend/src/platform/rag/hybridReranker.ts`, `backend/src/domains/chat/application/chapterChat.service.ts`, `frontend/src/features/chapters/services/chapterRetrieval.ts`, `frontend/src/features/chapters/services/chapterSessionStorage.ts`.
- External: PostgreSQL `pgvector` HNSW cosine indexing + native `tsvector` GIN FTS + Reciprocal Rank Fusion (RRF, $k=60$) citation-grounded PDF RAG architecture.
