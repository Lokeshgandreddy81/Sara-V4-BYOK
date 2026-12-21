# Chapters Cloud Hybrid RAG — Triage & Architectural Choices

Audit reference: [2026-12-21-chapters-cloud-hybrid-rag.md](../../docs/audits/2026-12-21-chapters-cloud-hybrid-rag.md)

| Finding ID | Decision | Verdict | Rationale (Internal Proof + External SOTA) |
| :--- | :--- | :--- | :--- |
| **CR-2, CR-3, CR-4** | Reuse `backend/src/platform/rag/` (`DocumentChunkRepository` + `rerankHybridHits` + contextual `<50`-token heading prefix) for whole-book + chapter-scoped retrieval | **`ACT NOW (P0)`** | Already implemented and tested in-repo for Memory and Projects; zero new vector DB dependency; fixes the 8-page truncation & cross-chapter blindness immediately. |
| **CR-1** | Persist document chunk index + chapter metadata in Postgres (Supabase) scoped by `user_id` & `document_id`, while keeping browser IndexedDB as fast local cache for PDF rendering | **`ACT NOW (P1)`** | Stops total data loss across browsers/devices without pushing multi-MB binary PDF blobs through every API request. |
| **CR-1 (fallback)** | Graceful FTS/BM25 lexical-only mode when user has no BYOK embedding key configured | **`ACT NOW (P0)`** | BYOK users often connect only one chat provider; failing chapter search without embeddings breaks core reliability. |
| **CR-6** | Wire persisted chapter flashcards (`POST /api/chat/flashcards`) with `documentId` + `pageNumber` citation links into FSRS-6 | **`SCALE-GATED (DEFER)`** | Phase 2 after cloud document/chunk IDs are stable; starter prompt already delivers immediate study value today. |
| **CR-5** | Automatic server-side OCR pipeline for scanned image-only PDFs | **`SCALE-GATED (DEFER)`** | Trigger: `>5%` of uploaded chapter PDFs report `no_searchable_text` in prod logs. Adds latency, cost, and worker complexity today. |
| **CR-7** | Split marketing pages (`LandingPage`, `DocsPage`, etc.) and rename `ReceiptRow` / `UploadedPhoto` out of `features/chapters/` | **`SCALE-GATED (DEFER)`** | Worth doing as a pure refactor pass, kept strictly out of the RAG epic to prevent regression blast radius. |
| — | Separate external vector database (Pinecone / Qdrant / Weaviate) | **`REJECT / KILL`** | Unnecessary infra cost, sync drift, and latency at Sara's stage; Postgres `pgvector` HNSW + FTS GIN + RRF already lives in-repo. |
| — | Replace host-verified citation aliases (`P1`, `A1`, `I1`, `V1`) with raw LLM-generated page quotes | **`REJECT / KILL`** | Regresses hallucination safety; `chapterChat.service.ts` already enforces strict alias resolution and abstention. |
