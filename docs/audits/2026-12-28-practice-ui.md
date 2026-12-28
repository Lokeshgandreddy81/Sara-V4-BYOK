# Brutal Audit: `/practice` UI Upgrade (2026-12-28)

## Scope

Bring `/practice` (active-learning core wedge: standalone attempt card + post-conclude committed solution card + inline composer) to the same open-canvas, dark/light-safe editorial quality as `/grill-me`, `/learn`, and `/teachback`, preserving all solution-isolation and grading invariants.

## Codebase Evidence

| ID | Gap / Failure Mode | Severity | Evidence |
|---|---|---|---|
| **P1** | **Hardcoded dark-button bug in dark mode:** `ConcludeSolutionCard` renders `bg-neutral-900 text-white` for `Next Problem`, which loses contrast on dark `#1f1f1f` surfaces. | **P0** | `ConcludeSolutionCard.tsx:96` |
| **P2** | **Pill soup & nested boxes:** Up to 4 bordered badges on conclusion header, boxed target chips, boxed `COMMITTED MODEL SOLUTION` slab, and cramped `p-4` spacing. | **P1** | `PracticeProblemCard.tsx`, `ConcludeSolutionCard.tsx` |
| **P3** | **No inline `practice \|` composer prefix or clean bubble/title:** Selecting `/practice` pastes raw `/practice ` text; user bubbles and auto titles keep the prefix. | **P1** | `ChatInput.tsx`, `ChatMessages.tsx`, `chatRunExecutor.ts` |
| **P4** | **Slightly verbose picker description:** Tighten to match sibling slash commands. | **P1** | `composerAutocomplete.ts:506` |
