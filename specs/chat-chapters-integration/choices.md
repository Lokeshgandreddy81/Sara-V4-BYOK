# Chat ↔ Chapters Integration — Architectural Triage (Option B)

**Audit Reference:** `docs/audits/2026-12-21-chapters-cloud-hybrid-rag.md`  
**Date:** 2026-12-21  
**Status:** Active Execution (`Option B`)

## ACT NOW (P0 / P1 — Shipped in This Iteration)

1. **Extract `frontend/src/features/marketing/` (Pure Move):**
   - Move `LandingPage/`, `FeaturesPage.tsx`, `PricingPage.tsx`, `InsightsPage.tsx`, `DocsPage.tsx`, their marketing-only components (`LandingView.tsx`, `components/landing/`, `components/features/`, `components/insights/`, `components/docs/`), and marketing data (`docsContent.ts`, `featuresContent.ts`, `insightsContent.ts`) out of `frontend/src/features/chapters/` into `frontend/src/features/marketing/`.
   - Expose cleanly via `frontend/src/features/marketing/publicApi.ts` and update `frontend/src/App.tsx` while preserving all lazy routes and skeletons.
2. **Thread ↔ Document Binding (`conversationId → documentStorageId`):**
   - Persist per-user, per-thread document links (`{ documentId, documentTitle, pageCount, chapterCount, updatedAt }`) via a minimal single-owner client store (`frontend/src/features/chapters/services/threadDocumentLinks.ts`, exported via `publicApi.ts`).
   - Reuse the existing `document_chunks` cloud index (`normalizeChapterDocumentId(...)`) — zero new backend tables or migrations.
   - Ensure switching Chat threads resolves only that thread's linked document and never leaks another thread's active PDF pile.
3. **Conditional `Chat | Chapters` Toggle + Inline `"Open in Chapters →"` Card:**
   - Render a compact borderless monochrome segmented pill (`Chat | Chapters`) in the active thread header **only** when the active thread has a linked document (`Boolean(linkedDocument)`). Plain chats retain the exact existing calm header.
   - Render a clean borderless monochrome inline card (`border-0`, `max-w-[560px]`) with `"Open in Chapters →"` CTA on the latest PDF message matching the linked document (preventing wrong metadata on multi-PDF threads), sharing the exact same toggle handler.
   - Verify `Hybrid RAG` status truthfully against `GET /api/documents/:documentId/index-status` before rendering any badge (never hardcode `hybridRagIndexed: true`; overwrite stale cached `true` values when the backend reports `indexed: false`).
   - Scope `photos`, `rows`, `merchantTiles`, and `reconciliation` strictly by `documentId` / `documentHash` inside `ChatChaptersScreen` (no filename collisions) and re-link the thread automatically on Re-attach PDF (upgrading to canonical SHA-256 `documentHash` once parsed).
   - Keep `ChatChaptersScreen` lazy-loaded via `features/chapters/index.ts` (avoiding the `[INEFFECTIVE_DYNAMIC_IMPORT]` warning on `chapters/publicApi.ts`).
   - Keep the existing 3-pane `ResultsView` 100% visually unchanged (passing `onBack={undefined}` only when the linked-thread header already provides the `Chat | Chapters` toggle).

## DEFER (Scale-Gated — Not Built Now)

1. **Full `AppContext` Refactor:** Keep `AppContext` / legacy `ReceiptRow` / `UploadedPhoto` API intact during this pass to avoid unnecessary state blast radius.
2. **Breaking the Existing `chat ↔ chapters` Cycle:** Defer decoupling `ChapterChatPanel` / `ResultsView` / `chapterChatThreads` from `features/chat` until after thread-linked Chapters proves usage.
3. **Merging `features/chapters/` into `features/chat/`:** Re-evaluate only after `features/chat` (371+ files) is decomposed and `AppContext` is no longer a global singleton pile.

## REJECT / KILL

1. **Permanent `Chat | Chapters` Header Toggle on Plain Chats:** Rejected — regresses the calm header cleanup (`[◫ N] [Share] [⋯]`) on non-document threads.
2. **Option A (84-File Folder Merge into `features/chat/`):** Rejected — creates a 455-file monolith without fixing the `chat ↔ chapters` cycle or thread state isolation.
