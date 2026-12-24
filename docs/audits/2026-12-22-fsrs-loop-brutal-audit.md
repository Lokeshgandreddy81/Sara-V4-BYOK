# Brutal Audit — Sara V4 FSRS-6 Study Loop (2026-12-22)

**Rule 12 Gate:** Pre-implementation adversarial audit for upgrading Sara's Chapters → FSRS-6 active recall loop.  
**Core Wedge Alignment (Rule 13):** Inside **Active Learning Engine (LearnHarness + FSRS-6)** and **Source-Grounded Study (`chapter_engine` + Hybrid RAG)**.

---

## 1. Executive Verdict

Sara already owns a mathematically solid **FSRS-6** scheduler (`flashcardsScheduler.ts`, bit-for-bit `ts-fsrs 5.2.3` parity, `FSRS_DECAY = -0.1542`), solid prompt pedagogy (`FLASHCARD_CARD_WRITING` in `flashcardsTools.ts`), and keyboard-first review (`Space` / `1–4` in `FlashcardReviewCard.tsx`).

**Yet the actual study loop is effectively dead in production.** Live query on `OpenedUP` (`dyacrtaynuucwxtzzivk`, 2026-12-22):

- `public.flashcards_sessions`: **`1` session, `1` user**, last updated `2026-12-20 19:02:10+00`.

Why? Because decks are **trapped inside individual chat threads**, cards have **no PDF page provenance**, users have **no Edit / Archive controls** for bad AI-generated prompts, and `Practice in FSRS →` forces **4 manual cross-screen steps**. At the same time, external research warns against "blind 1-click auto-save" — indiscriminate AI card dumps destroy retention via the Illusion of Competence, non-atomic cards, and queue overload.

---

## 2. Internal Codebase Evidence (What Actually Exists Today)

| Area                     | File & Lines                                                                                                                 | Confirmed Reality / Defect                                                                                                                                                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Persistence table        | `supabase/migrations/20261217020000_flashcards_sessions.sql:3-9`                                                             | Keyed by `(user_id, conversation_id)` storing one opaque `state_json TEXT` blob.                                                                                                                                                         |
| Repository API           | `backend/src/domains/chat/repositories/flashcardsStateRepository.ts:50-82`                                                   | Only `get(userId, conversationId)` and `save(userId, snapshot)`. **Zero `listByUser(userId)`** — cross-thread due counts are impossible from DB.                                                                                         |
| Process singleton bug    | `backend/src/domains/chat/application/flashcardsStore.ts:613` + `backend/src/domains/chat/http/chat.controller.ts:3712-3720` | `handleGetFlashcardsMastery` skips DB load when `conversationId` is omitted and reads only the in-memory `flashcardsStore` singleton (stale/empty after restart or across replicas).                                                     |
| Missing card provenance  | `packages/contracts/src/schemas/flashcards.ts:33-46`                                                                         | `FlashcardSchema` has `front`, `back`, `hint`, `tags`, `propositionName`, `schedule`, `archived` — **no `sourceDocumentHash`, `sourcePageNumber`, or `sourceExcerpt`**. Reviewing 14 days later cannot jump back to the source PDF page. |
| High-friction creation   | `frontend/src/features/chapters/components/ChapterChatPanel.tsx:1356-1370`                                                   | `Practice in FSRS →` only prefills `/flashcards Create 5 active-recall flashcards...` into Main Chat composer (user must switch view, hit Send, wait for a full chat turn, and scroll back to a thread card).                            |
| Missing curation UI      | `frontend/src/features/chat/components/flashcards/FlashcardReviewCard.tsx:140-260`                                           | Great keyboard shortcuts (`Space` reveal, `1–4` rate), **zero Edit / Delete / Archive controls** to fix or drop vague/compound AI cards during review.                                                                                   |
| Missing global due queue | `frontend/src/features/chat/http/chat.routes.ts:340-355`                                                                     | Only `/mastery`, `/:cardId/reveal`, `/:cardId/rate`. **No `GET /api/chat/flashcards/due`**, **no `PATCH /api/chat/flashcards/:cardId`**, **no `POST /api/chat/flashcards/draft` or batch save**.                                         |

---

## 3. External SOTA & Cognitive Science Benchmarks

1. **Anki + FSRS-6 (open-spaced-repetition / `ts-fsrs`):**
   - DSR model (`Difficulty`, `Stability`, `Retrievability`) cuts daily review load ~20–30% vs. SM-2 by modeling forgetting directly — _provided_ cards are atomic and graded honestly.
   - FSRS-6 parameter optimization (`w[0..20]`) requires **hundreds to thousands of honest revlog rows per user** before beating default weights; premature optimizer UI is dead weight at 1 active user.
2. **Google NotebookLM Studio (Flashcards & Quizzes):**
   - Core moat is **source-grounded citations back to exact PDF passages** inside study outputs — learners distrust flashcards without clickable provenance.
   - Weakness: traditionally weak cross-source / longitudinal SRS habit loop and siloed per-notebook decks; Sara can beat NotebookLM inside a single PDF by combining exact `chapter_engine` page jumps with real FSRS-6 scheduling.
3. **RemNote & Mochi (AI generation failure modes):**
   - Indiscriminate PDF-to-flashcard dumping creates **bloated, low-yield queues** that overwhelm learners and cause abandonment ("review flaking").
   - RemNote succeeds _because_ cards stay anchored to their source outline node (context preservation) and users can edit/archive inline.
4. **Andy Matuschak (_Mnemonic Medium_ / prompt writing) & AI-Flashcard Research (_SmartFlash_, _Memdora_):**
   - **Illusion of Competence (loss of Generation Effect):** Passive acceptance of polished AI cards feels productive at reading time but yields weak encoding.
   - **Atomicity Violation:** LLMs emit compound cards ("List 3 causes and explain Y"). Failing one sub-fact forces `"Again"`, corrupting FSRS `Stability` and `Difficulty` for the whole card.
   - **Future-Self Blind Spot & Context Collapse:** Cards that look obvious next to a paragraph become ambiguous out of context months later without a concise anchor (`sourceTitle · p. N` or explicit context cue).

---

## 4. Failure Modes Sara Must Prevent

1. **Zero-friction spam / auto-save slop:** Automatically saving 5–15 unreviewed cards on click floods the queue with non-atomic trivia and kills trust. **Mitigation:** Generate _drafts_ (max 3–5 per request, anchored to cited pages), show inline **Keep / Edit / Drop** before saving.
2. **Orphaned per-thread decks:** Saving Chapters cards only inside transient chat threads guarantees users forget them on Day 2. **Mitigation:** Key PDF-originated decks to `doc:<documentHash>` inside existing `flashcards_sessions` (zero table migration!) AND add `listByUser(userId)` + `GET /api/chat/flashcards/due` for a unified cross-thread/cross-book due queue.
3. **Unrecoverable bad cards corrupting FSRS state:** Without Edit/Archive during review, users either flake `"Good"` or quit. **Mitigation:** Add `PATCH /api/chat/flashcards/:cardId` (edit `front`/`back`/`hint`, toggle `archived`) directly in `FlashcardReviewCard`.
4. **Premature schema & ML sprawl:** Normalizing into 5 Postgres tables or building an FSRS weight optimizer for 1 production user violates Rule 12 anti-bloat discipline. Keep `flashcards_sessions` until real usage crosses scale triggers.

---

## 5. Sources Cited

- `backend/src/domains/chat/application/flashcardsScheduler.ts` (`ts-fsrs` 5.2.3 FSRS-6 parity, `FSRS_DECAY = -0.1542`)
- `supabase/migrations/20261217020000_flashcards_sessions.sql` & live prod `OpenedUP` (`1` session, `1` user)
- NotebookLM Studio Flashcards & source grounding overview (Google ecosystem documentation / press coverage, 2025–2026)
- Open-spaced-repetition FSRS-6 DSR model documentation (`github.io` / `diane.app` FSRS-6 analysis)
- _SmartFlash_ / _Memdora_ cognitive analyses on AI-generated flashcard failure modes (arXiv, Generation Effect & atomicity)
- Andy Matuschak, _Mnemonic Medium_ & _How to write good prompts_ (`andymatuschak.org`)
