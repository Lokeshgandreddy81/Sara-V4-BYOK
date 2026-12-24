# Spec — FSRS-6 Study Loop (Chapters → Draft Curation → Cross-Book Due Queue)

- **Linked Brutal Audit:** [2026-12-22-fsrs-loop-brutal-audit.md](../../docs/audits/2026-12-22-fsrs-loop-brutal-audit.md)
- **Triage Decisions:** [choices.md](choices.md) (`ACT NOW`: `F1–F5`)
- **Status:** Complete (Verified; uncommitted)

## Atomic Tasks

| ID  | Scope                                                                                                                                                                                                | Finding IDs | Status | Definition of Done                                                                                                                        |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | Shared contracts, `FlashcardsStateRepository.listByUser`, provenance fields, `GET /api/chat/flashcards/due`, `PATCH /api/chat/flashcards/:cardId`, singleton bug fix in `handleGetFlashcardsMastery` | F1, F2, F4  | done   | Contracts build, repo/store/route unit tests pass, zero `back` leakage in due queue                                                       |
| T2  | Backend `POST /api/chat/flashcards/draft` (BYOK LLM grounded in cited chapter text, max 5 atomic cards) + `POST /api/chat/flashcards/save` (persist curated cards to `doc:<documentHash>`)           | F2, F3      | done   | Draft endpoint enforces schema + caps (1–5 cards) without DB writes; batch save persists to `doc:<documentHash>` with provenance          |
| T3  | In-Chapters **Draft → Keep / Edit / Drop → Save** curation sheet replacing composer-only prefill                                                                                                     | F3          | done   | Clicking `Practice in FSRS` opens inline sheet with editable drafts, keep/drop toggles, and saves directly into `doc:<documentHash>` deck |
| T4  | `FlashcardReviewCard` provenance jump pill (`p. N →`) + inline Edit / Archive controls                                                                                                               | F2, F4      | done   | Learners can edit front/back/hint, archive bad cards, and jump to cited PDF pages during review                                           |
| T5  | Quiet cross-book `Due (N)` pill (hidden when `0`) + cross-thread review drawer/modal + end-to-end verification                                                                                       | F5          | done   | Full `typecheck`, `build`, targeted tests, boundaries, secrets, and Playwright check pass                                                 |

## Invariants

- Never send flashcard `back` in pre-reveal projections (`LearnerFlashcardSchema` stays `.strict()`).
- Never auto-save unreviewed AI-generated cards (`F9` rejected).
- Zero database table migrations required (`flashcards_sessions` stores `doc:<documentHash>` cleanly alongside thread keys).
- Hide `Due (N)` completely when `totalDue === 0`.

## Known Issues

- Logged during verification if any non-blocking findings appear.
