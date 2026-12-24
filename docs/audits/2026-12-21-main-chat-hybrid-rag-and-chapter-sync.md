# Brutal Audit — Main Chat Hybrid RAG, OpenRouter Embeddings & Postgres Chapter Chat Sync

- **Date:** 2026-12-21
- **Status:** Approved baseline governing `specs/main-chat-hybrid-rag/` and `specs/chapter-chat-sync/`
- **Core Wedge Alignment (Rule 13):** Defends Source-Grounded Study & Hybrid RAG (`document_chunks`, `pgvector` HNSW + Postgres FTS RRF) and BYOK Multi-Provider Workspace. Zero changes to frozen surfaces.

## Benchmarks & Primary Sources

- **Google NotebookLM:** Source-grounded citation UX where every claim links directly to the source page/passage and opens the reader at that page.
- **OpenRouter Embeddings API (`POST https://openrouter.ai/api/v1/embeddings`):** Supports OpenAI-compatible `openai/text-embedding-3-small` with explicit `dimensions: 1536`, matching Sara's `document_chunks.embedding vector(1536)` schema.
- **ChatGPT / Claude PDF Context Patterns:** Sending 59K+ tokens of raw PDF text per turn triggers "lost in the middle" degradation on smaller/faster models (`Gemini 2.5 Flash-Lite`), multiplies BYOK cost across multi-turn follow-ups, and fails to anchor page citations reliably.
- **Production Evidence (Sara `tosara.in`, 2026-12-21):**
  - Turn 1 with a 304 KB PDF (`21 pages`) consumed **`59K in · 20 out`** tokens because `tools.service.ts` injected the full PDF text on every turn.
  - Turn 3 returned an empty assistant bubble when a provider stream ended without an `error` event.
  - Chapter Chat history was isolated inside `localStorage` (`sara:chapter-chat:v1:...`), causing split-brain threads across devices and between Chat ↔ Chapters.

## Failure Modes Identified

1. **Unbounded Raw PDF Context Tax (P0):** Main Chat dumps full `projectFiles` text even when the PDF is already indexed in `document_chunks` (top-8 chunks ≈ 2.5K–3.5K tokens instead of 59K tokens = **>80% cost reduction** and sharper small-model recall).
2. **Missing Main-Chat Page Citations (P1):** Unlike Chapter Chat, Main Chat returns prose without structured page references tied to the Chapters PDF reader.
3. **BYOK Embedding Provider Cliff (P1):** `embeddingProvider.ts` previously checked only `openai` and `google`, forcing OpenRouter users onto lexical-only indexing (`Indexed · Upgrade`).
4. **Split-Brain Chapter Chat Persistence (P1):** Storing Chapter Chat threads strictly in browser `localStorage` breaks cross-device sync and hides prior chapter discussions after cache clears.
5. **Silent Empty Streams (P1):** A provider finishing with zero visible text and no error event left blank assistant bubbles in Chat UI.
6. **Over-Engineering Risks to Reject:**
   - Do **not** build a separate vector DB (Qdrant/Pinecone) — Postgres `pgvector` HNSW + FTS GIN RRF in `document_chunks` is already live in production (`OpenedUP`, `dyacrtaynuucwxtzzivk`).
   - Do **not** drop raw PDF fallback when a PDF is _not_ yet indexed in `document_chunks` (e.g., first unindexed turn or guest/local mode).
   - Do **not** require a destructive migration or wipe existing `localStorage` Chapter Chat threads — sync lazily and preserve client-side fallback when offline or unauthenticated.
