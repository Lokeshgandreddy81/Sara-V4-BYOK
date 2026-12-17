# Side-Chat Pipeline (`/side`)

**Status:** Ready for Execution  
**Inspiration / Reference:** [`learnharness`](../../../learnharness) (`src/core/side-chat.ts`, `src/agent/side-chat.ts`, `src/agent/prompts/side-chat/00-base.md`, `src/agent/prompts/side-chat/90-style.md`)  
**Target:** `Sara-V4-BYOK`

---

## 1. Architecture Overview

When a user invokes `/side [question]` (or asks an inline side question) while in `/teaching`, `/practice`, `/coding`, `/flashcards`, `/notes`, or `/draw`:

1. **Context Isolation** — Side-chat answers the clarifying question using a lightweight prompt (`side-chat/00-base.md` + `10-voice.md`, `15-accuracy.md`, `40-formatting.md` + `side-chat/90-style.md`) **without mutating** the active pipeline's state (`TeachingPracticeSessionStore`, `FlashcardsStore`, `CodingChallengeStore`, etc.).
2. **Scoped Context Projection** — Projects recent main-thread context (excluding active practice/coding hidden solutions!) so the side-chat never leaks `modelSolution` or `referenceSolution`.
3. **Interactive Side-Chat Card** — Renders the side question & answer in a compact, collapsible side-thread card in the chat UI.

---

## 2. Parallel Task Decomposition (Atomic, Disjoint Scopes)

### Wave 1 — Contracts & Prompt Composition (Run in Parallel)

- **`T1` — Side-Chat Contracts & Schemas**
  - **Scope:** `packages/contracts/src/types/sideChat.ts`, `packages/contracts/src/schemas/sideChat.ts`, `packages/contracts/src/schemas/sideChat.test.ts`, `packages/contracts/src/browser.ts`, `packages/contracts/src/schemas/index.ts`
  - **Work:** Define `SideChatTurn`, `SideChatSlashCommandPayload`, `SideChatMetadata`, and add `"side"` to `chatMode` + `side` to `ConversationMessageMetadataSchema`.
  - **DoD:** Types & Zod schemas pass unit tests; `npm run typecheck` passes.

- **`T2` — Side-Chat Prompt & Context Projection**
  - **Scope:** `backend/src/domains/chat/application/sideChat.ts` (+ unit tests)
  - **Work:** Port `learnharness/src/core/side-chat.ts` & `src/agent/side-chat.ts` (compose `side-chat/00-base.md` + `10-voice.md`, `15-accuracy.md`, `40-formatting.md` + `90-style.md`, and redact hidden `modelSolution` / `referenceSolution` from projected context).
  - **DoD:** Unit tests verify prompt composition and solution redaction.

### Wave 2 — Slash Command Wiring & Frontend UI (Run in Parallel after `T1`)

- **`T3` — Slash Command `/side` Integration**
  - **Scope:** `backend/src/domains/chat/application/slashCommands.ts`, `backend/src/domains/chat/application/chat.service.ts` (+ tests)
  - **Work:** Add `/side` to `slashCommands.ts` and wire `resolveSideChatTurn` into `chat.service.ts` so `/side` runs without mutating active pipeline state.
  - **DoD:** Integration tests verify `/side` preserves active `/teaching` or `/practice` state.

- **`T4` — Frontend `/side` Autocomplete & SideChatCard**
  - **Scope:** `frontend/src/features/chat/components/composerAutocomplete.ts`, `frontend/src/features/chat/components/ComposerAutocompleteMenu.tsx`, `frontend/src/features/chat/components/side-chat/SideChatCard.tsx`, `frontend/src/features/chat/components/side-chat/index.ts`, `frontend/src/features/chat/components/side-chat/sideChatCard.test.ts`
  - **Work:** Add `/side` to slash autocomplete and build `SideChatCard.tsx` (compact collapsible side-question card).
  - **DoD:** Component tests pass.

### Wave 3 — Full-Stack Verification & Quality Gates (Sequential)

- **`T5` — Full-Stack Verification**
  - **Scope:** Repo-wide verification (`npm run typecheck`, `npm test`, `npm run build`, `npm run lint`, `npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`).
  - **DoD:** 0 typecheck errors, 100% tests passing, clean build.
