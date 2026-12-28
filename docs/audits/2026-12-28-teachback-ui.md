# Brutal Audit: `/teachback` UI Upgrade (2026-12-28)

## Scope

Bring `/teachback` (Sara V4’s core-wedge Feynman active-recall loop) to the same open-canvas, dark/light-safe editorial quality as `/grill-me` (Iteration 4) and `/learn` (Iteration 2), while keeping all backend rubric isolation, server grading, and contracts intact.

## External SOTA & Cognitive-UX Benchmark

- **Feynman / Active Recall Tutors (`learningharness.org`, `studentai.app`):** Avoid flat percentage grades alone — surface component-level rubric invariants, explicitly flag the planted misconception, and keep the active turn distraction-free without leaking rubric hints.
- **Dark-Mode Accessibility (WCAG AA):** Hardcoded light Tailwind classes (`bg-emerald-100`, `bg-indigo-100`, `text-emerald-950`, `bg-amber-50/60`) fail contrast in dark mode and violate Sara’s 22-theme OKLCH token system.

## Sara V4 Current-State Audit (Codebase Evidence)

| ID | Gap / Failure Mode | Severity | Evidence |
|---|---|---|---|
| **TB1** | **Hardcoded light-only colors break dark mode:** `TeachbackScorecard.tsx` uses `bg-indigo-100`, `bg-emerald-50/60 text-emerald-950`, `bg-amber-50/60 text-amber-950`, `bg-rose-100`, `text-emerald-700`, etc. | **P0** | `TeachbackScorecard.tsx:97-249` |
| **TB2** | **Heavy nested box-inside-box clutter:** Outer shadow card + boxed misconception banner + boxed invariant `<li>`s + boxed Strengths/Gaps + boxed Next Step (8+ stacked containers). | **P1** | `TeachbackScorecard.tsx:93-279` |
| **TB3** | **No inline `teachback \|` composer prefix or clean user bubble:** Selecting `/teachback` pastes raw `/teachback ` text into the textarea; user bubbles and auto thread titles retain the raw slash prefix. | **P1** | `ChatInput.tsx`, `ChatMessages.tsx`, `chatRunExecutor.ts` |
| **TB4** | **Missing slash-menu icon & dense picker description:** `ComposerAutocompleteMenu.tsx` has no `teachback` icon case; subtitle is slightly long at 382px. | **P1** | `ComposerAutocompleteMenu.tsx`, `composerAutocomplete.ts:539` |
| **TB5** | **FSRS scheduling inside verdict card:** Linking verdict directly to flashcard deck scheduling. | **Scale-Gated** | Keep existing backend intact; park new scheduling wiring outside this UI pass. |
| **TB6** | **Separate fullscreen "blurting canvas":** Pulls learner out of the thread. | **Reject** | Breaks inline conversational flow with the junior engineer persona. |
