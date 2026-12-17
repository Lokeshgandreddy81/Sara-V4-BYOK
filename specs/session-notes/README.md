# Session Notes Pipeline (`/notes`)

**Status:** Ready for Execution  
**Inspiration / Reference:** [`learnharness/plugins/session-notes`](../../../learnharness/plugins/session-notes) (`src/documents.ts`, `src/storage.ts`, `src/markdown.ts`, `src/highlighting.ts`, `src/backend.ts`, `src/editor.ts`)  
**Target:** `Sara-V4-BYOK`

---

## 1. Architecture Overview

When a user invokes `/notes [topic]` in Sara's chat composer:

1. **Note Document Model & Storage** manages structured markdown session notes (`id`, `conversationId`, `title`, `content`, `highlights`, `updatedAt`) with atomic persistence.
2. **Markdown & Highlighting Engine** parses/formats structured note sections, key takeaways, and concept highlights from `learnharness/plugins/session-notes/src/markdown.ts` and `highlighting.ts`.
3. **Slash Command & Tool Integration** wires `/notes` into `slashCommands.ts` and `chat.service.ts` with `upsert_session_note` and `append_note_highlight` tools.
4. **Interactive Session Notes UI** renders the note card/editor with live markdown preview, highlight chips, copy/export, and mode pill.

---

## 2. Parallel Task Decomposition (Atomic, Disjoint Scopes)

### Wave 1 — Contracts & Markdown/Highlighting Core (Run in Parallel)

- **`T1` — Session Notes Contracts & Schemas**
  - **Scope:** `packages/contracts/src/types/sessionNotes.ts`, `packages/contracts/src/schemas/sessionNotes.ts`, `packages/contracts/src/schemas/sessionNotes.test.ts`, `packages/contracts/src/browser.ts`, `packages/contracts/src/schemas/index.ts`
  - **Work:** Define `SessionNote`, `NoteHighlight`, `UpsertSessionNoteInput`, `AppendNoteHighlightInput`, `SessionNotesSlashCommandPayload`, `SessionNotesMetadata`, and add `"notes"` to `chatMode` + `notes` to `ConversationMessageMetadataSchema`.
  - **DoD:** Types & Zod schemas exported; `npm run typecheck` passes.

- **`T2` — Markdown & Highlighting Engine**
  - **Scope:** `backend/src/domains/chat/application/sessionNotesMarkdown.ts` (+ unit tests)
  - **Work:** Port structured markdown parsing/serialization and highlight extraction from `../learnharness/plugins/session-notes/src/markdown.ts` and `highlighting.ts`.
  - **DoD:** Unit tests verify round-trip markdown formatting and highlight extraction.

### Wave 2 — Backend Store, Tools, Slash Integration & Frontend UI (Run in Parallel after `T1`)

- **`T3` — Session Notes Store & Tools**
  - **Scope:** `backend/src/domains/chat/application/sessionNotesStore.ts`, `backend/src/domains/chat/application/sessionNotesTools.ts` (+ unit tests)
  - **Work:** Implement atomic per-conversation note CRUD (`documents.ts`/`storage.ts` semantics) and `upsert_session_note` + `append_note_highlight` tool handlers.
  - **DoD:** Unit tests verify note creation, updates, highlight appending, and persistence.

- **`T4` — Slash Command `/notes` Integration**
  - **Scope:** `backend/src/domains/chat/application/slashCommands.ts`, `backend/src/domains/chat/application/chat.service.ts` (+ tests)
  - **Work:** Add `/notes` to `slashCommands.ts` (mutually exclusive with `/teaching`, `/practice`, `/flashcards`, `/coding`) and wire `notesMode` + `sessionNotesTools` into `chat.service.ts`.
  - **DoD:** Integration tests verify `/notes [topic]` routes cleanly to session-notes mode.

- **`T5` — Frontend `/notes` Autocomplete & Mode Pill**
  - **Scope:** `frontend/src/features/chat/components/composerAutocomplete.ts`, `frontend/src/features/chat/components/ComposerAutocompleteMenu.tsx`, `frontend/src/features/chat/components/TeachingPracticeModePill.tsx`, `frontend/src/features/chat/components/ChatInput.tsx` (+ tests)
  - **Work:** Expose `/notes` in slash autocomplete and render a `Notes` mode pill.
  - **DoD:** Component tests pass; adheres to Sara design system (`rounded-full` pill badges).

- **`T6` — Interactive Session Notes Card & Editor**
  - **Scope:** `frontend/src/features/chat/components/session-notes/` (new directory)
  - **Work:** Build `SessionNotesCard.tsx` (structured markdown view, inline edit toggle, highlight chips, copy/export markdown).
  - **DoD:** Component tests verify rendering, edit/save state, and highlight display.

### Wave 3 — Full-Stack Verification & Quality Gates (Sequential after Wave 2)

- **`T7` — Full-Stack Verification**
  - **Scope:** Repo-wide verification (no feature edits)
  - **Work:** Run `npm run typecheck`, `npm test`, `npm run build`, `npm run lint`, `npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`.
  - **DoD:** 0 typecheck errors, 100% tests passing, clean build.
