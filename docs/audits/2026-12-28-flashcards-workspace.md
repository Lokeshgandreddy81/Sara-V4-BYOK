# Brutal Audit: Flashcards 3-Pane Workspace (2026-12-28)

## Findings vs. Shipped SOTA (Anki, Mochi, RemNote) & Sara Stack

- **P0 — Dark-mode contrast bugs:** `FlashcardReviewCard.tsx`, `FlashcardDeckSummary.tsx`, and `FsrsMasteryPanel.tsx` hardcode light-only `text-*-700` classes without `[data-color-scheme="dark"]` tokens.
- **P1 — Trapped inline in chat bubbles:** Learners must scroll chat to study cards; `/coding` and `/sql` already share a clean `DockedLabPanel` 3-pane shell.
- **P1 — Hidden Sara differentiators:** `sourcePageNumber`, `sourceExcerpt`, `propositionName`, and `FsrsMasteryPanel` (14-day forgetting curve + exam date) aren't surfaced together in a single study view.
- **P1 — Passive flip only:** Adding an optional zero-token local recall scratchpad upgrades active recall without burning tokens.
- **DEFER:** Community deck marketplace, confetti/XP gamification, custom CSS templates, offline-first sync rewrite.
