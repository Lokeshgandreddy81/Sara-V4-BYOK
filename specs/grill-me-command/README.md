# `/grill-me` command UI refinement

## Goal

Make the existing `/grill-me` command easier to recognize in the composer without changing its interview behavior.

## Scope and policy

- Source audit: [2026-12-20 Sara V4 brutal audit](../../docs/audits/2026-12-20-sara-v4-brutal-audit.md); this is an existing core-chat command, with no new command or capability.
- Fast path: scoped copy/UI polish inside the existing slash-command row pattern. No new dependencies, backend behavior, or command aliases.
- Preserve the `/grill-me` syntax, prompt-prefill behavior, plan-mode switch, keyboard navigation, and read-only interview prompt.

## Task Assignment: T1 — Clarify the command-picker entry

- **Owner:** `grill_me_picker_polish` (subagent)
- **Branch / Worktree:** `agent/grill-me-picker-polish` (isolated worktree, based on current `main`)
- **Status:** `done`
- **Objective:** Replace the implementation-oriented label and broad subtitle with concise user-facing copy that explains the one-question-at-a-time interview.
- **Allowed write scope:**
  - `frontend/src/features/chat/components/composerAutocomplete.ts`
  - `frontend/src/features/chat/components/composerAutocomplete.test.ts`
  - `frontend/src/features/chat/components/KeyboardShortcutsModal.tsx`
  - `frontend/e2e/slash-commands.spec.ts`
- **Definition of done:**
  - [x] The picker labels the action `Grill me` and describes the focused, sequential interview clearly.
  - [x] The shortcuts reference uses matching user-facing wording.
  - [x] Existing `/grill-me` syntax and select/send behavior remain unchanged.
  - [x] Focused unit/E2E checks, targeted Prettier, and `git diff --check` pass.
- **Escalate if:** A change to backend mode behavior or a new interview UI is required.

## Known issues

- **N1 (low):** In the 382px picker, the clearer subtitle takes more horizontal space than the previous copy. It fits on one line with no clipping; the fresh visual critique found the row a little denser.

## T1 handoff and verification

- **Branch / commit:** `codex/grill-me-command-picker-polish` @ `fad5c441`; clean worktree.
- **Files changed:** `composerAutocomplete.ts`, its unit test, `KeyboardShortcutsModal.tsx`, and `slash-commands.spec.ts`.
- **Worker checks:** Focused unit test PASS (15/15); slash-command E2E PASS (6/6 Chromium); targeted Prettier and `git diff --check` PASS.
- **Independent review:** `PASS`; no blocking or non-blocking findings. `/grill-me` syntax, keywords, directive prefill, and plan-mode behavior are unchanged.
- **Coordinator checks:** Root typecheck PASS; focused unit test PASS (15/15); full slash-command E2E PASS (12/12 across Chromium/WebKit); production build PASS; targeted ESLint PASS.
- **Fresh screenshot critique:** The updated human-facing label is easy to spot, the `/grill-me` syntax remains visible, and the row has no collision or clipping. N1 records the slightly denser subtitle.
