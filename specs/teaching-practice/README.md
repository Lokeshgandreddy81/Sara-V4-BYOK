# Teaching & Practice Slash Commands (`/teaching` & `/practice`)

**Status:** Ready for Execution  
**Inspiration / Reference:** [`learnharness`](../../../learnharness) (`src/core/prompt-segments.ts`, `src/core/question-core.ts`, `src/core/side-chat.ts`, `src/agent/teacher-agent.ts`, `src/agent/prompts/`)  
**Target:** `Sara-V4-BYOK`

---

## 1. Architecture Overview

When a user invokes `/teaching [topic]` or `/practice [topic]` in Sara's chat composer:
1. **Slash Command Parser & Mode State** detects `/teaching` or `/practice`, strips/parses optional arguments, and sets the session/turn mode (`"teaching" | "practice" | "default"`).
2. **Teaching Pipeline (`/teaching`)** — two-phase state machine:
   - **Phase 1: Prober** — diagnoses the learner's current mental model (`probe` / `recall` tools). Transitions to **Teacher** only on a successful `probe_done` tool call + matching result.
   - **Phase 2: Teacher** — plans (`plan_init`) and teaches using the **predict → teach → check** cycle (`quiz` / `explain` tools with `role: "predict" | "check"`).
3. **Practice Pipeline (`/practice`)** — single-phase conversational practice from turn 1:
   - Uses dedicated practice doctrine (no teaching base).
   - `problem` tool commits a solution before posing; `conclude` tool reveals it and enforces a pause until the learner explicitly moves on.

---

## 2. Parallel Task Decomposition (Atomic, Disjoint Scopes)

### Wave 1 — Contracts & Core Schemas (Run in Parallel)
- **`T1` — Contracts & Slash Command Types**
  - **Scope:** `packages/contracts/src/types/`, `packages/contracts/src/schemas/`
  - **Work:** Define `ChatMode = "default" | "teaching" | "practice"`, `TeachingPhase = "prober" | "teacher"`, `QuestionRole = "predict" | "check"`, slash command payload schemas, and tool input/output schemas (`probe`, `probe_done`, `plan_init`, `quiz`, `explain`, `problem`, `conclude`).
  - **DoD:** Types & Zod schemas exported from `@charan-interiors/contracts`; `npm run typecheck` passes.

- **`T2` — Teaching & Practice Prompt Segments**
  - **Scope:** `backend/src/domains/chat/prompts/teaching-practice/` (new directory)
  - **Work:** Port and adapt `learnharness/src/agent/prompts/` (`prober/`, `teacher/`, `practice/`, and allowlisted `shared/` fragments) into Sara's prompt loader with `composeTeachingPracticePrompt(agent, options)`.
  - **DoD:** Unit tests verify deterministic segment ordering, trimming, and separation of `practice` from `teaching` base.

### Wave 2 — Backend Tools, State Machine & Slash Router (Run in Parallel after `T1`)
- **`T3` — Teaching & Practice Tool Registry**
  - **Scope:** `backend/src/domains/chat/application/teachingPracticeTools.ts` (+ unit tests)
  - **Work:** Implement `probe`, `probe_done`, `plan_init`, `quiz`, `explain`, `problem`, and `conclude` tool handlers with structural validation (e.g., `role` required on `quiz`/`explain`, `problem` commits solution before posing).
  - **DoD:** 100% unit test coverage on tool schemas and state transitions.

- **`T4` — Session Mode & Phase State Machine**
  - **Scope:** `backend/src/domains/chat/application/teachingPracticeState.ts` (+ unit tests)
  - **Work:** Track active mode (`teaching` / `practice`), current teaching phase (`prober` → `teacher` gated on `probe_done` result), and practice conclude pause state per conversation.
  - **DoD:** Unit tests verify `probe_done` gating, phase persistence, and `/teaching` ↔ `/practice` switching.

- **`T5` — Slash Command Parser & Chat Service Integration**
  - **Scope:** `backend/src/domains/chat/application/slashCommands.ts`, `backend/src/domains/chat/application/chat.service.ts`
  - **Work:** Parse `/teaching` and `/practice` at turn entry, route to the active pipeline's prompt + toolset, and expose mode/phase metadata in chat stream/response.
  - **DoD:** Integration tests verify `/teaching` starts in `prober` and `/practice` starts in `practice`.

### Wave 3 — Frontend Composer & Interactive Cards (Run in Parallel after `T1`)
- **`T6` — Frontend Slash Command Autocomplete & Mode Pill**
  - **Scope:** `frontend/src/features/chat/components/` (composer input & mode badge)
  - **Work:** Add `/teaching` and `/practice` slash command autocomplete menu in the chat composer and display an active mode pill (`Teaching · Prober`, `Teaching · Teacher`, `Practice`).
  - **DoD:** Component tests pass; adheres to Sara design system (`rounded-full` pill badges, clean borders).

- **`T7` — Interactive Quiz, Predict/Check & Practice Problem Cards**
  - **Scope:** `frontend/src/features/chat/components/teaching-practice/` (new directory)
  - **Work:** Render structured UI cards for `predict` (arrives open, never collapsed), `check`, `problem`, and `conclude` (with explicit "Next Problem" / "Continue" action after conclude pause).
  - **DoD:** Component tests verify card rendering and user answer submission.

### Wave 4 — End-to-End Verification & Quality Gates (Sequential after Waves 2 & 3)
- **`T8` — Full-Stack Integration & Quality Gates**
  - **Scope:** Repo-wide verification (no feature edits)
  - **Work:** Run `npm run typecheck`, `npm test`, `npm run build`, and applicable CI gates (`npm run lint`, `npm run format:check`, `npm run check:feature-boundaries`).
  - **DoD:** 0 typecheck errors, 100% tests passing, clean build.

---

## 3. Execution Prompt for Neon

Copy and paste the prompt below directly to **Neon**:

```text
You are executing the Teaching & Practice Slash Commands feature (`/teaching` and `/practice`) for `Sara-V4-BYOK`, inspired by `../learnharness`.

Read `specs/teaching-practice/README.md` first, then execute the work using **parallel subagents** with strict, disjoint write scopes:

1. **Wave 1 (Launch T1 and T2 in parallel):**
   - Subagent A (`T1`): Implement `ChatMode`, `TeachingPhase`, `QuestionRole`, and tool schemas in `packages/contracts/src/`. Run contracts build/typecheck.
   - Subagent B (`T2`): Port & adapt `../learnharness/src/agent/prompts/` (`prober/`, `teacher/`, `practice/`, and allowlisted `shared/`) into `backend/src/domains/chat/prompts/teaching-practice/` with unit tests.

2. **Wave 2 (After T1 completes, launch T3, T4, T5, T6, T7 in parallel):**
   - Subagent C (`T3`): Implement `teachingPracticeTools.ts` + unit tests in `backend/src/domains/chat/application/`.
   - Subagent D (`T4`): Implement `teachingPracticeState.ts` (prober -> teacher gating on `probe_done`, practice conclude pause) + unit tests.
   - Subagent E (`T5`): Implement `slashCommands.ts` and wire `/teaching` and `/practice` into `chat.service.ts` + integration tests.
   - Subagent F (`T6`): Add `/teaching` and `/practice` autocomplete + active mode pill in `frontend/src/features/chat/components/`.
   - Subagent G (`T7`): Build interactive `predict`, `check`, `problem`, and `conclude` cards in `frontend/src/features/chat/components/teaching-practice/`.

3. **Wave 3 (After all subagents finish, run T8):**
   - Run `npm run typecheck`, `npm test`, `npm run build`, `npm run lint`, and `npm run check:feature-boundaries` from the repo root.
   - Fix any integration or type issues, re-run gates until 100% green, and report exact test/build results.

Rules:
- Never let two subagents edit the same file.
- Reference `../learnharness/src/core/prompt-segments.ts`, `../learnharness/src/core/question-core.ts`, and `../learnharness/src/agent/teacher-agent.ts` as the behavioral source of truth.
- Do not report done until all quality gates pass 100%.
```
