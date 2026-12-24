# Chapters Cloud Hybrid RAG — Implementation Spec

- **Audit:** [docs/audits/2026-12-21-chapters-cloud-hybrid-rag.md](../../docs/audits/2026-12-21-chapters-cloud-hybrid-rag.md)
- **Triage & Decisions:** [choices.md](choices.md)
- **Finding IDs Resolved:** `CR-1`, `CR-2`, `CR-3`, `CR-4` (with `CR-5`, `CR-6`, `CR-7` deferred)

## Invariants

1. **Zero cross-tenant leakage:** Every chunk read/write requires authenticated `userId` and `documentId`.
2. **No new vector DB / zero new backend boundary violations:** Reuse `backend/src/platform/rag/` (`DocumentChunkRepository`, `embeddingClient.ts`, `hybridReranker.ts`) only; keep tracked cross-domain edges at `37`.
3. **Graceful BYOK degradation:** Indexing and search work in lexical FTS/BM25 mode when no embedding key is configured, and upgrade seamlessly to dense + lexical RRF when embeddings are available.
4. **Strict citation grounding:** Every answer returned by `chapterChat.service.ts` maps citations strictly through host-verified aliases (`P1`..`Pn`) tied to persisted `pageNumber` and `headingPath` — never model-invented page numbers.
5. **Backward compatibility:** Client-side `chapterRetrieval.ts` remains available as fallback when offline or before a document finishes cloud indexing.

## Atomic Task Decomposition

| ID     | Task                                                                                                                                                                        | Owner Scope (Allowed Write Paths)                                                                            | Deps   | Definition of Done                                                                                                                                                                                           |
| :----- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- | :----- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T1** | Contract schemas for chapter chunk indexing & hybrid search (`IndexChapterDocumentRequestSchema`, `ChapterSearchScope: "chapter" \| "document"`)                            | `packages/contracts/src/schemas/`, `packages/contracts/src/types/`                                           | —      | **Done** — schemas added and built cleanly.                                                                                                                                                                  |
| **T2** | Document chunking & contextual prefix service (page-bound overlapping chunks + `<50` token chapter/heading prefix using `hybridReranker.ts`)                                | `backend/src/domains/documents/application/chapterIndexing.service.ts`, `*.test.ts`                          | T1     | **Done** — 6/6 tests passing, tenant-isolated, lexical fallback verified.                                                                                                                                    |
| **T3** | Authenticated HTTP endpoints (`POST /api/documents/:documentId/index-chapters`, `GET /api/documents/:documentId/index-status`, `DELETE /api/documents/:documentId/index`)   | `backend/src/domains/documents/http/`                                                                        | T2     | **Done** — fail-closed auth, strict `documentId` validation, `userId` scoping.                                                                                                                               |
| **T4** | Wire hybrid retrieval (Stage 1 RRF top-40 → Stage 2 `rerankHybridHits` top-8) into `chapterChat.service.ts` supporting both `chapter` and `document` (cross-chapter) scopes | `backend/src/domains/chat/application/chapterChat.service.ts`, `*.test.ts`                                   | T2     | **Done** — zero new boundary edges, strict abstention preserved, client fallback verified.                                                                                                                   |
| **T5** | Frontend indexing trigger & hybrid-mode status indicator in `ProofPanel.tsx` / `ChapterChatPanel.tsx` (keep local IndexedDB PDF viewer intact)                              | `frontend/src/features/chapters/services/`, `frontend/src/features/chapters/components/ChapterChatPanel.tsx` | T3, T4 | **Done** — background full-book indexing with quiet status badge, `documentId` + `searchScope` sent to chapter chat, local fallback preserved.                                                               |
| **T6** | Verification & E2E proof: cross-chapter citation query, tenant isolation test, no-embedding-key lexical fallback, and full CI gates                                         | `backend/src/domains/documents/`, `frontend/e2e/`                                                            | T5     | **Done (unit + integration + CI gates)** — 21/21 targeted tests green (incl. Postgres vector SQL shape & tenant isolation); Playwright cross-chapter E2E deferred until cloud index is live on staging/prod. |

## Verification Gates

- `npm run typecheck` (0 errors)
- `npm test` (100% pass)
- `npm run build` (clean)
- `npm run check:feature-boundaries`
- `npm run check:backend-domain-boundaries` (still 37 tracked edges, 0 new)
- `npm run audit:secrets`

## Known Issues

_(To be updated by independent Verifier during implementation.)_
