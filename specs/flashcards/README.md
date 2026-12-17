# Flashcards Pipeline (`/flashcards`)

**Status:** Ready for Execution  
**Inspiration / Reference:** [`learnharness/plugins/flashcards`](../../../learnharness/plugins/flashcards) (`src/scheduler.cjs`, `src/store.cjs`, `src/generation-prompts.cjs`, `src/review.js`, `src/practice-queue.js`, `src/statistics.cjs`)  
**Target:** `Sara-V4-BYOK`

---

## 1. Architecture Overview

When a user invokes `/flashcards [topic]` in Sara's chat composer (or opens a Flashcards review session):

1. **FSRS Spaced-Repetition Scheduler** schedules cards using FSRS state (`stability`, `difficulty`, `elapsed_days`, `scheduled_days`, `reps`, `lapses`, `state: new | learning | review | relearning`) and 4-grade ratings (`Again | Hard | Good | Easy`).
2. **Deck & Card Store** persists decks, cards, and review logs per user/conversation.
3. **AI Card Generation** generates structured front/back/hint/tags flashcards from a topic or conversation context using the `learnharness/plugins/flashcards/src/generation-prompts.cjs` doctrine.
4. **Interactive Review UI** renders flip-card review, 4-button FSRS rating bar with next-interval previews, due-queue progress, and deck statistics.

---

## 2. Parallel Task Decomposition (Atomic, Disjoint Scopes)

### Wave 1 — Contracts & FSRS Core (Run in Parallel)

- **`T1` — Flashcards Contracts & Schemas**
  - **Scope:** `packages/contracts/src/types/flashcards.ts`, `packages/contracts/src/schemas/flashcards.ts`, `packages/contracts/src/schemas/flashcards.test.ts`, `packages/contracts/src/browser.ts`, `packages/contracts/src/schemas/index.ts`
  - **Work:** Define `Flashcard`, `FlashcardDeck`, `FsrsState`, `ReviewRating` (`1 | 2 | 3 | 4` for Again/Hard/Good/Easy), `DeckStats`, and `/flashcards` slash command payload schemas.
  - **DoD:** Types & Zod schemas exported; `npm run typecheck` passes.

- **`T2` — FSRS Scheduler & Statistics Engine**
  - **Scope:** `backend/src/domains/chat/application/flashcardsScheduler.ts` (+ unit tests)
  - **Work:** Port FSRS scheduling math and interval preview calculation from `../learnharness/plugins/flashcards/src/scheduler.cjs` and `statistics.cjs`.
  - **DoD:** Unit tests verify FSRS state transitions for all 4 ratings and due/retention stats.

### Wave 2 — Backend Store, Generation, Slash Integration & Frontend UI (Run in Parallel after `T1`)

- **`T3` — Flashcard Deck & Card Store**
  - **Scope:** `backend/src/domains/chat/application/flashcardsStore.ts` (+ unit tests)
  - **Work:** Implement deck/card CRUD, due-queue selection (`practice-queue` semantics), and review log persistence.
  - **DoD:** Unit tests verify deck creation, card upsert, due filtering, and review recording.

- **`T4` — Flashcard Generation Prompts & Tool**
  - **Scope:** `backend/src/domains/chat/application/flashcardsTools.ts` (+ unit tests)
  - **Work:** Port generation prompts from `../learnharness/plugins/flashcards/src/generation-prompts.cjs` and implement `generate_flashcards` & `review_flashcard` tool handlers.
  - **DoD:** Unit tests verify card generation schema validation and review tool updates.

- **`T5` — Slash Command `/flashcards` Integration**
  - **Scope:** `backend/src/domains/chat/application/slashCommands.ts`, `backend/src/domains/chat/application/chat.service.ts` (+ tests)
  - **Work:** Add `/flashcards` to `slashCommands.ts` and wire flashcard generation/review mode into `chat.service.ts`.
  - **DoD:** Integration tests verify `/flashcards [topic]` routes to flashcard generation/review.

- **`T6` — Frontend `/flashcards` Autocomplete & Mode Pill**
  - **Scope:** `frontend/src/features/chat/components/composerAutocomplete.ts`, `frontend/src/features/chat/components/TeachingPracticeModePill.tsx` (+ tests)
  - **Work:** Expose `/flashcards` in slash autocomplete and display a `Flashcards` mode pill.
  - **DoD:** Component tests pass; adheres to Sara design system (`rounded-full` pill badges).

- **`T7` — Interactive Flashcard Review & Deck Card**
  - **Scope:** `frontend/src/features/chat/components/flashcards/` (new directory)
  - **Work:** Build `FlashcardReviewCard.tsx` (front/back flip, hint toggle, 4-button FSRS rating bar with interval previews, due counter) and `FlashcardDeckSummary.tsx`.
  - **DoD:** Component tests verify flip, rating submission, and queue progression.

### Wave 3 — Full-Stack Verification & Quality Gates (Sequential after Wave 2)

- **`T8` — Full-Stack Verification**
  - **Scope:** Repo-wide verification (no feature edits)
  - **Work:** Run `npm run typecheck`, `npm test`, `npm run build`, `npm run lint`, `npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`.
  - **DoD:** 0 typecheck errors, 100% tests passing, clean build.
