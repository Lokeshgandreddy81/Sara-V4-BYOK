# Antigravity Slash Commands — Task Decomposition (`decompe.md`)

> Goal: Bring all **10 Antigravity slash commands** (`/btw`, `/goal`, `/compact`, `/schedule`, `/browser`, `/plan`, `/grill-me`, `/teamwork`, `/learn`, `/boost`) into Sara's composer (`/` menu + execution handlers) and theme-tokenize `ComposerAutocompleteMenu.tsx` so the popup matches Antigravity's clean dark/light UI across all 12 themes.

---

## Audit: Antigravity vs. Sara Current State

| #   | Command     | Antigravity Description                                                         | Sara Current State               | Target Behavior in Sara                                                                                                                            |
| --- | ----------- | ------------------------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `/btw`      | Ask a quick question without interrupting the main conversation.                | Missing                          | Ephemeral/side-pane quick question (opens temporary/side question flow or submits an isolated quick-ask without derailing main thread).            |
| 2   | `/goal`     | Run until the specified goal is completely finished.                            | Missing                          | Engages autonomous goal-execution directive (continues multi-step execution & verification until goal completion).                                 |
| 3   | `/compact`  | Compact the conversation now (summarize history to free up the context window). | Exists (`/compact`)              | Refine label/description & keep wired to `onCompactContext?.()`.                                                                                   |
| 4   | `/schedule` | Run an instruction on a recurring schedule or as a one-time timer.              | Exists (`/schedule`)             | Refine label/description to cover recurring schedules & one-time timers; keep wired to `onOpenSchedulePrompt?.()`.                                 |
| 5   | `/browser`  | Invoke a browser agent for web tasks.                                           | Missing                          | Primes/invokes web/browser-task directive (or opens web-browsing agent workflow in composer).                                                      |
| 6   | `/plan`     | Plan carefully before executing a task.                                         | Exists (`/plan`)                 | Refine description; keep switching to `plan` mode + inserting structured planning prompt when empty.                                               |
| 7   | `/grill-me` | Interview me to align on a plan.                                                | Missing                          | Primes Sara to interview the user with focused clarification questions (via clarification UI / structured Q&A) before writing or executing a plan. |
| 8   | `/teamwork` | Invoke a team of agents to autonomously tackle large projects.                  | Partial (`/swarm` exists)        | Switches to `swarm` mode and primes multi-agent team orchestration for large projects.                                                             |
| 9   | `/learn`    | Persist a correction or reusable setup for future tasks.                        | Partial (`/instructions` exists) | Opens Custom Instructions or primes Sara to capture a reusable rule/learning into persistent preferences.                                          |
| 10  | `/boost`    | Engage deep thinking, strategic planning, and rigorous verification.            | Missing                          | Boosts reasoning effort (high/max) + primes deep strategic planning and verification.                                                              |

> **UI Gap Found**: `frontend/src/features/chat/components/ComposerAutocompleteMenu.tsx` currently uses hardcoded `bg-white`, `text-neutral-900`, `text-neutral-500`, and `bg-neutral-100`, which breaks contrast in dark themes. It must be tokenized with `--surface-raised`, `--surface-inset`, `--text-strong`, `--text-weak`, `--text-muted`, and `--border-weak`.

---

## Atomic Subtasks (1 Subtask = 1 Focused Owner)

### T0 — Theme-Tokenize `ComposerAutocompleteMenu.tsx` & Extend `ComposerSlashCommandId` Foundation

- **Owner**: Composer UI Core
- **Dependencies**: None (run first so T1–T10 have clean types & themed popup)
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/ComposerAutocompleteMenu.tsx`
  - `frontend/src/features/chat/components/composerAutocomplete.ts` (type union & options interface)
- **Work**:
  1. Replace hardcoded light-only classes (`bg-white`, `text-neutral-900`, `text-neutral-500`, `bg-neutral-100`, `border-black/[0.06]`) in `ComposerAutocompleteMenu.tsx` with theme tokens (`--surface-raised`, `--surface-inset`, `--text-strong`, `--text-weak`, `--text-muted`, `--border-weak`, `--theme-focus-ring`).
  2. Extend `ComposerSlashCommandId` with `"btw" | "goal" | "browser" | "grill-me" | "teamwork" | "learn" | "boost"` and add icons in `renderSlashIcon`.
- **Definition of Done**: Slash popover renders cleanly in both light and dark themes with zero contrast defects.

---

### Parallel Track A — Existing Command Refinements (Can run in parallel after T0)

#### T1 — `/compact` Alignment

- **Owner**: Compact Command
- **Dependencies**: T0
- **Allowed Write Scope**: `frontend/src/features/chat/components/composerAutocomplete.ts`
- **Work**: Update `/compact` description to match Antigravity (`"Compact the conversation now (summarize history to free up the context window)."`), keeping `onCompactContext` wiring and disabled-state guard intact.
- **Definition of Done**: `/compact` matches Antigravity copy and triggers context compaction.

#### T2 — `/schedule` Alignment

- **Owner**: Schedule Command
- **Dependencies**: T0
- **Allowed Write Scope**: `frontend/src/features/chat/components/composerAutocomplete.ts`
- **Work**: Update `/schedule` label/description to `"Run an instruction on a recurring schedule or as a one-time timer."` with keywords `["cron", "automation", "timer", "recurring", "one-time"]`, keeping `QuickScheduleModal` wiring intact.
- **Definition of Done**: `/schedule` matches Antigravity copy and opens `QuickScheduleModal` with draft text.

#### T3 — `/plan` Alignment

- **Owner**: Plan Command
- **Dependencies**: T0
- **Allowed Write Scope**: `frontend/src/features/chat/components/composerAutocomplete.ts`, `frontend/src/features/chat/components/ChatInput.tsx`
- **Work**: Update `/plan` description to `"Plan carefully before executing a task."` while preserving `onChangeSwarmMode?.("plan")` and step-by-step plan template insertion.
- **Definition of Done**: `/plan` matches Antigravity copy and switches Sara into Plan mode cleanly.

---

### Parallel Track B — New Antigravity Slash Commands (Can run in parallel after T0; coordinate `ChatInput.tsx` edits sequentially or via isolated handlers)

#### T4 — `/btw` ("Ask a quick question without interrupting the main conversation")

- **Owner**: Side-Question Command
- **Dependencies**: T0
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/composerAutocomplete.ts`
  - `frontend/src/features/chat/components/ChatInput.tsx`
  - `frontend/src/features/chat/components/ChatWindow.tsx` (if side-pane/ephemeral quick-ask modal or inline side-question handler is wired)
- **Work**: Register `/btw` in `buildSlashCommands` and wire execution so asking `/btw <question>` either opens a lightweight ephemeral/side-pane question without altering the main thread context, or switches/opens a temporary quick-ask without interrupting the active conversation.
- **Definition of Done**: `/btw` appears at the top of `/` suggestions and lets the user ask a quick side question without derailing the main conversation.

#### T5 — `/goal` ("Run until the specified goal is completely finished")

- **Owner**: Goal Command
- **Dependencies**: T0
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/composerAutocomplete.ts`
  - `frontend/src/features/chat/components/ChatInput.tsx`
- **Work**: Register `/goal` in `buildSlashCommands` and wire execution to insert/wrap a persistent autonomous goal directive (`"Goal mode — continue working autonomously and verify each step until this goal is completely finished:\n"`) and keep focus in the composer (or preserve existing draft text).
- **Definition of Done**: Selecting `/goal` primes autonomous goal-completion mode cleanly.

#### T6 — `/browser` ("Invoke a browser agent for web tasks")

- **Owner**: Browser Command
- **Dependencies**: T0
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/composerAutocomplete.ts`
  - `frontend/src/features/chat/components/ChatInput.tsx`
- **Work**: Register `/browser` in `buildSlashCommands` and wire execution to prime a web/browser-task directive (or enable web search/browser tools if toggled in composer) with a clear prompt prefix when empty.
- **Definition of Done**: Selecting `/browser` primes Sara for web/browser tasks and preserves any typed prompt.

#### T7 — `/grill-me` ("Interview me to align on a plan")

- **Owner**: Clarification Interview Command
- **Dependencies**: T0
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/composerAutocomplete.ts`
  - `frontend/src/features/chat/components/ChatInput.tsx`
- **Work**: Register `/grill-me` in `buildSlashCommands` and wire execution to switch to `plan` mode (if available) and prime Sara to interview the user relentlessly with clarifying questions before acting (`"Interview me with focused questions to align on all requirements and edge cases before creating a plan:\n"`).
- **Definition of Done**: Selecting `/grill-me` sets up the interactive alignment interview flow cleanly.

#### T8 — `/teamwork` ("Invoke a team of agents to autonomously tackle large projects")

- **Owner**: Teamwork / Swarm Command
- **Dependencies**: T0
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/composerAutocomplete.ts`
  - `frontend/src/features/chat/components/ChatInput.tsx`
- **Work**: Register `/teamwork` in `buildSlashCommands` and wire execution to engage `onChangeSwarmMode?.("swarm")` and prime multi-agent team coordination (preserving existing draft text if already typed).
- **Definition of Done**: Selecting `/teamwork` activates Swarm mode and primes multi-agent teamwork.

#### T9 — `/learn` ("Persist a correction or reusable setup for future tasks")

- **Owner**: Learn Command
- **Dependencies**: T0
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/composerAutocomplete.ts`
  - `frontend/src/features/chat/components/ChatInput.tsx`
- **Work**: Register `/learn` in `buildSlashCommands` and wire execution to prime a reusable rule/preference capture (or open Custom Instructions when draft is empty / invoked standalone).
- **Definition of Done**: `/learn` lets the user persist corrections/preferences cleanly.

#### T10 — `/boost` ("Engage deep thinking, strategic planning, and rigorous verification")

- **Owner**: Boost Command
- **Dependencies**: T0
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/composerAutocomplete.ts`
  - `frontend/src/features/chat/components/ChatInput.tsx`
- **Work**: Register `/boost` in `buildSlashCommands` and wire execution to raise reasoning effort (if supported by the active model/composer prop) and prime deep strategic planning + rigorous verification.
- **Definition of Done**: Selecting `/boost` elevates reasoning/planning depth cleanly.

---

### T11 — Unit Tests, E2E Verification & Visual Audit

- **Owner**: QA & Visual Verifier
- **Dependencies**: T1–T10
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/composerAutocomplete.test.ts`
  - `frontend/e2e/` (slash command popover E2E spec if needed)
- **Work**:
  1. Update `composerAutocomplete.test.ts` to cover all 10 Antigravity slash commands, filtering, and disabled/capability states.
  2. Run `npm run format:check`, `npm run typecheck`, `npm run check:feature-boundaries`, `npm run build`, and chat unit tests.
  3. Capture screenshots of the `/` slash command popover in both light and dark themes (e.g., Dark Modern & Total Default) for user review before committing.
- **Definition of Done**: 0 errors across all gates, 100% unit tests passing, and screenshots ready for approval.

---

## Codex CLI Parity Extension (Added after Web & Codex Audit)

### T12 — `/model` ("Switch the active AI model or reasoning effort mid-session")

- **Owner**: Model Selector Command
- **Dependencies**: T0
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/composerAutocomplete.ts`
  - `frontend/src/features/chat/components/ComposerAutocompleteMenu.tsx`
  - `frontend/src/features/chat/components/ChatInput.tsx`
- **Work**: Register `/model` in `buildSlashCommands`, add `Cpu` icon, and open `ModelCatalogModal` (`setIsModelCatalogOpen(true)`) on selection.
- **Definition of Done**: Typing `/model` and selecting it opens Sara's Model Catalog modal cleanly.

### T13 — `/review` ("Review recent changes for bugs, edge cases, and code quality")

- **Owner**: Review Command
- **Dependencies**: T0
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/composerAutocomplete.ts`
  - `frontend/src/features/chat/components/ComposerAutocompleteMenu.tsx`
  - `frontend/src/features/chat/components/slashCommandDirectives.ts`
- **Work**: Register `/review`, add `FileCheck2` icon, and wire `review` directive in `buildSlashDirectivePrompt`.
- **Definition of Done**: `/review` primes structured bug/edge-case/code-quality review while preserving draft text.

### T14 — `/diff` ("Inspect recent file changes and patches")

- **Owner**: Diff Command
- **Dependencies**: T0
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/composerAutocomplete.ts`
  - `frontend/src/features/chat/components/ComposerAutocompleteMenu.tsx`
  - `frontend/src/features/chat/components/slashCommandDirectives.ts`
- **Work**: Register `/diff`, add `FileDiff` icon, and wire `diff` directive in `buildSlashDirectivePrompt`.
- **Definition of Done**: `/diff` primes diff/patch inspection while preserving draft text.
