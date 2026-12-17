# Coding Challenges Pipeline (`/coding`)

**Status:** Ready for Execution  
**Inspiration / Reference:** [`learnharness/plugins/coding-questions`](../../../learnharness/plugins/coding-questions) (`src/contract.ts`, `src/runner.ts`, `src/backend.ts`, `src/test-result.ts`, `src/diagnostics.ts`, `src/disclosure.ts`, `src/editor.ts`, `src/result-view.ts`, `src/solution-view.ts`)  
**Target:** `Sara-V4-BYOK`

---

## 1. Architecture Overview

When a user invokes `/coding [topic]` in Sara's chat composer:

1. **Challenge Contract & Problem Posing** defines a structured coding challenge (`title`, `prompt`, `language`, `starterCode`, `testCases`, `hints`, `referenceSolution`) without leaking `referenceSolution` before submission/reveal.
2. **Isolated Test Runner & Grading Engine** executes user code against public & hidden test cases with timeout/memory guards, producing structured `TestCaseResult[]` and `Diagnostic[]` (line/column/message).
3. **Slash Command & Tool Integration** wires `/coding` into `slashCommands.ts` and `chat.service.ts` with `pose_coding_challenge` and `grade_coding_submission` tools.
4. **Interactive Coding Challenge UI** renders the problem statement, progressive hint disclosure, code editor, test-case pass/fail results, and gated reference solution reveal.

---

## 2. Parallel Task Decomposition (Atomic, Disjoint Scopes)

### Wave 1 — Contracts & Safe Runner Core (Run in Parallel)

- **`T1` — Coding Challenge Contracts & Schemas**
  - **Scope:** `packages/contracts/src/types/codingChallenges.ts`, `packages/contracts/src/schemas/codingChallenges.ts`, `packages/contracts/src/schemas/codingChallenges.test.ts`, `packages/contracts/src/browser.ts`, `packages/contracts/src/schemas/index.ts`
  - **Work:** Port `CodingChallenge`, `CodingTestCase`, `CodingSubmission`, `CodingTestResult`, `CodingDiagnostic`, `CodingGradeResult`, and `/coding` slash command metadata schemas from `../learnharness/plugins/coding-questions/src/contract.ts`.
  - **DoD:** Types & Zod schemas exported; `npm run typecheck` passes.

- **`T2` — Sandboxed Code Runner & Diagnostics Engine**
  - **Scope:** `backend/src/domains/chat/application/codingRunner.ts` (+ unit tests)
  - **Work:** Port isolated JS/TS test-case execution, timeout enforcement, stdout/stderr capture, and line/column diagnostic extraction from `../learnharness/plugins/coding-questions/src/runner.ts`, `test-result.ts`, and `diagnostics.ts`.
  - **DoD:** Unit tests verify passing/failing assertions, runtime errors, and timeout handling.

### Wave 2 — Backend Tools, Slash Integration & Frontend UI (Run in Parallel after `T1`)

- **`T3` — Coding Challenge Store & Tools**
  - **Scope:** `backend/src/domains/chat/application/codingChallengesTools.ts` (+ unit tests)
  - **Work:** Implement `pose_coding_challenge` (stores `referenceSolution` server-side, returns sanitized challenge) and `grade_coding_submission` (runs `codingRunner.ts`, returns structured grade + diagnostics).
  - **DoD:** Unit tests verify `referenceSolution` is hidden until reveal/pass and grading returns exact test results.

- **`T4` — Slash Command `/coding` Integration**
  - **Scope:** `backend/src/domains/chat/application/slashCommands.ts`, `backend/src/domains/chat/application/chat.service.ts` (+ tests)
  - **Work:** Add `/coding` to `slashCommands.ts` and wire `codingMode` + `codingChallengesTools` into `chat.service.ts`.
  - **DoD:** Integration tests verify `/coding [topic]` routes to coding challenge mode without breaking `/teaching`, `/practice`, or `/flashcards`.

- **`T5` — Frontend `/coding` Autocomplete & Mode Pill**
  - **Scope:** `frontend/src/features/chat/components/composerAutocomplete.ts`, `frontend/src/features/chat/components/ComposerAutocompleteMenu.tsx`, `frontend/src/features/chat/components/TeachingPracticeModePill.tsx`, `frontend/src/features/chat/components/ChatInput.tsx` (+ tests)
  - **Work:** Expose `/coding` in slash autocomplete and render a `Coding` mode pill.
  - **DoD:** Component tests pass; adheres to Sara design system (`rounded-full` pill badges).

- **`T6` — Interactive Coding Challenge UI**
  - **Scope:** `frontend/src/features/chat/components/coding-challenges/` (new directory)
  - **Work:** Build `CodingChallengeCard.tsx` (problem view, progressive hint disclosure, code editor textarea/panel, Run/Submit button, `TestResultPanel`, and gated `SolutionRevealPanel`).
  - **DoD:** Component tests verify hint disclosure, code editing, test result rendering, and solution reveal gating.

### Wave 3 — Full-Stack Verification & Quality Gates (Sequential after Wave 2)

- **`T7` — Full-Stack Verification**
  - **Scope:** Repo-wide verification (no feature edits)
  - **Work:** Run `npm run typecheck`, `npm test`, `npm run build`, `npm run lint`, `npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`.
  - **DoD:** 0 typecheck errors, 100% tests passing, clean build.
