# `/grill-me` UI Upgrade

Audit: [2026-12-28-grill-me-workspace.md](../../docs/audits/2026-12-28-grill-me-workspace.md)  
Choices: [choices.md](choices.md)  
Resolves: `G1`, `G2`, `G3`, `G4`, `G5`, `G6`.

## Goal

Upgrade every `/grill-me` surface — picker, inline composer prefix, user message, active interview question card, persistent above-composer status bar, and completion `Alignment Brief` handoff into `/plan` — matching Sara V4’s shipped `/plan`, `/goal`, and `/flashcards` patterns in both light and dark themes.

## Atomic Tasks

| ID | Write Scope | Depends On | Status |
|---|---|---|---|
| **T1** (prior) | Picker copy refinement (`fad5c441`, integrated) | — | done |
| **T2** — Contracts & backend | `packages/contracts/src/schemas/index.ts`, `backend/src/domains/chat/application/chat.service.ts` (+ focused test) | — | done |
| **T3** — Composer, picker & shortcuts parity | `frontend/src/features/chat/components/composerAutocomplete.ts`, `composerAutocomplete.test.ts`, `KeyboardShortcutsModal.tsx`, `ChatInput.tsx`, `frontend/src/features/chat/state/chatRunExecutor.ts`, `frontend/src/features/chat/components/chatTypes.ts` | T2 | done |
| **T4** — Grill-me cards & status bar | `frontend/src/features/chat/components/grillMe/grillMeParser.ts`, `grillMeParser.test.ts`, `GrillMeQuestionCard.tsx`, `GrillMeBriefCard.tsx`, `GrillMeStatusBar.tsx` | T2 | done |
| **T5** — Wiring, E2E & visual verification | `frontend/src/features/chat/components/ChatMessages.tsx`, `ChatWindow.tsx`, `frontend/e2e/slash-commands.spec.ts`, `frontend/e2e/grill-me-ui.spec.ts` | T3, T4 | done |

## Verification

- `npm run typecheck` — PASS (0 errors across `contracts`, `backend`, `frontend`).
- `npm run build` — PASS (contracts, backend, frontend Vite production build in 4.05s).
- Focused unit tests (`grillMeParser.test.ts`, `composerAutocomplete.test.ts`, `slashCommandDirectives.test.ts`) — PASS (31/31).
- Playwright E2E (`slash-commands.spec.ts`, `grill-me-ui.spec.ts`, Chromium) — PASS (9/9).
- `npm run check:feature-boundaries` — PASS.
- `npm run check:backend-domain-boundaries` — PASS.
- `npm run audit:secrets` — PASS (0 leaks).
- Visual verification (`dark-modern` & `total-default`) — verified inline prefix, clean user pill, embedded `GrillMeQuestionCard`, `GrillMeBriefCard`, and persistent `GrillMeStatusBar` with zero clipping or overlap.

## Iteration 2 — Editorial monochrome UI refinement

- Flattened `GrillMeQuestionCard`, `GrillMeBriefCard`, and `GrillMeStatusBar` to eliminate nested boxes, loud green borders, and repeated `Plan` chrome.
- Option rows now use hairline dividers with a `2px` monochrome left accent bar, inverted active keycap, quiet `• Recommended` indicator, and Newsreader serif `21px` prompts.
- `GrillMeBriefCard` hides `Edit` until hover/focus and flattens `Assumptions & deferred` into a hairline-divided left-indented disclosure.
- `GrillMeStatusBar` renders as an integrated top band inside the composer shell, hides `Draft /plan` once complete (leaving `Proceed to /plan →` as the single primary CTA), and `ChatInput` suppresses the duplicate `Plan ×` chip while `activeGrillMe` is visible.
- `Grill me` user badge switched to a borderless soft tint pill.
- Re-verified: `npm run typecheck` PASS (0 errors); Playwright E2E (`grill-me-ui.spec.ts` + `slash-commands.spec.ts`, Chromium) PASS (9/9).

## Iteration 3 — Micro-craft & thread-title cleanup

- Stripped leading `/grill-me ` when deriving initial conversation titles in `chatRunExecutor.ts` (resolves `N1` across both sidebar Recents and top header).
- `GrillMeQuestionCard`: replaced full-height left border with a vertically inset `2.5px` rounded accent pill, added optical `↵` (`CornerDownLeft`) cue on the active row (`Check` only once submitted), tightened eyebrow/serif rhythm (`21.5px` Newsreader), and refined the `2.5px` rounded progress rail.
- `GrillMeBriefCard`: tightened the area column (`w-[96px]`), removed the mid-card tint on expanded `Assumptions & deferred` so the brief reads as one unified editorial sheet, bumped title to `22px` serif, and tinted `Copied` feedback softly emerald.
- `GrillMeStatusBar` & user bubble: made `Draft /plan →` a quiet ghost action and softened the `Grill me` eyebrow pill inside the user bubble.
- Verified: `npm run typecheck` PASS (0 errors); frontend Vite build PASS (`1.90s`); Playwright E2E (`grill-me-ui.spec.ts` + `slash-commands.spec.ts`, Chromium) PASS (9/9).

## Iteration 4 — Open-canvas redesign (removing grid/slab look)

- Rebuilt `GrillMeQuestionCard` and `GrillMeBriefCard` to drop full-width section dividers, table gridlines, the edge-glued white accent bar, boxed `1–4` squares, monospace key hints, and the gray footer strip.
- Replaced with generous `p-5/p-6` breathing room, tiny inline step dots (`• ━ • •`), clean radio circles with a single soft rounded active row, inline `Recommended` text, and a quiet open action row (`Write own answer · Compare · Skip` + rounded-full `Use recommended →` / `Proceed to /plan →`).
- Verified: `npm run typecheck` PASS (0 errors); frontend Vite build PASS (`1.97s`); Playwright E2E (`grill-me-ui.spec.ts` + `slash-commands.spec.ts`, Chromium) PASS (9/9).

## Known Issues (Non-Blocking)

- **N1 (resolved in Iteration 3):** Initial thread titles now strip the leading `/grill-me ` prefix.
- **N2 (low):** Deferred items `G7` (right-side live Brief dock) and `G8` (DB-persisted presets/briefs) remain parked per [choices.md](choices.md).

## Invariants

1. Selecting or typing `/grill-me ` never injects raw English system-prompt boilerplate into the textarea or user chat bubble.
2. Legacy `/grill-me` text and the old boilerplate string remain recognized server-side for backward compatibility.
3. Structured `sara-grill-question` and `sara-grill-brief` blocks validate safely with bounded text and fall back gracefully to ordinary markdown when absent or malformed.
4. Interview turns remain strictly read-only (`swarmMode: "plan"`) until the user explicitly moves to `/plan` or exits.
5. Both dark (`dark-modern`) and light (`total-default`) themes use existing Sara CSS tokens with zero new npm dependencies or DB migrations.
