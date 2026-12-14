# Remaining Work & Continuation Handoff

**Repository:** `Sara-V4-BYOK`
**Branch:** `halfdev`
**Current HEAD:** `da28101e` (`fix(agents): scope catalog pricing by provider and enforce hard-dollar bounds`)
**Primary checklists:** [specs/multiagent-workspace/README.md](specs/multiagent-workspace/README.md) · [specs/multiagent-workspace-audit/findings.md](specs/multiagent-workspace-audit/findings.md) · [specs/multiagent-workspace-audit/README.md](specs/multiagent-workspace-audit/README.md) · [remained-work.md](remained-work.md)

---

## 1. Completed Since Baseline (`6f8261d0` → `da28101e`)

- **Milestone 1 · Trust and reliability (`9/9` complete):** `F01`, `F02`, `F03`, `F04`, `F05`, `F08`, `F09`, `F11`, `F29`
- **Milestone 2 · Durable execution and spend (`6/13` complete):**
  - `F16` (`3ba86037`): unique monotonic message IDs after timeline rollover
  - `F14` (`eda8345d`): aligned 48/96/192 capacity limits, archive validation, and paged UI history
  - `F20` (`904f543d`): sequence/timestamp snapshot reconciliation and linked follow-up transcripts
  - `F07` (`1b6e885c`): specialist output caps carried through `swarmToolSession` and wrap-up
  - `F21` (`ce697b5c`): serialized SQLite sidecar artifact store with immutable revisions
  - `F15` (`ca05b9e7`): per-agent accounting schema (`ChatSubagentAccountingSchema`), projection, normalization, and cost/unknown badges
  - `F06` (`da28101e`): provider/catalog-scoped pricing resolution, `unpricedTokens` vs `estimatedCostUsd` vs `billedCostUsd`, and hard-dollar bounds (`hardDollarMode` / `requestUnknownRateBound`)
- **Milestone 5 · Advanced orchestration (`2/6` complete):**
  - `F27` (`eccbb5b7`): selected catalog/custom model preserved in scheduled runs
  - `F28` (`f4845546`): endpoint-restricted shared OpenRouter credentials in scheduled tasks
- **BYOK Continuation (`R2`–`R6` complete):** unified OpenRouter key lookup, cloud model listing & Bedrock streaming, swarm tool catalog support, lazy browser model catalog, and repo hygiene.

---

## 2. Everything Left to Implement (Ordered Queue)

> Execute one atomic task at a time per [AGENTS.md](AGENTS.md) and [specs/multiagent-workspace/README.md](specs/multiagent-workspace/README.md): implement → focused regression tests → `npm run typecheck` + formatting/lint checks → tick off in `specs/multiagent-workspace/README.md` → local commit on `halfdev`.

### A. Multiagent Workspace — Milestone 2 Remaining (Durable execution, steering & client replay)

1. ✅ **`F10` · P1 · Uniquely identify runs and reconcile interruptions** _(done; unblocks `F12` and `F13`)_
   - **Problem:** Unified orchestration reuses `conversationId` as `swarmId` / `parentRunId`, so overlapping runs overwrite registrations, and crash recovery inspects parent checkpoint files without a reliable child-attempt join.
   - **Files:** `backend/src/domains/chat/application/subagentExecutor.ts`, `backend/src/domains/chat/application/activeSwarmRegistry.ts`, `backend/src/domains/chat/application/subagentUiProjection.ts`, `backend/src/domains/chat/application/backgroundChatRunManager.ts`, `backend/src/domains/chat/repositories/subagentRunRepository.ts`, `backend/src/domains/chat/application/chat.service.ts`
   - **Required fix:** Use the real parent `runId` (and distinct child attempt ID), record worker heartbeat and expiring worker lease, and reconcile stale active child rows on interruption recovery without modifying already-settled children.
   - **Regression test:** One crashed attempt and one healthy attempt in the same conversation; verify stale active children reconcile while settled rows and healthy attempts stay intact.

2. ✅ **`F12` · P1 · Route steering to the correct live worker** _(done)_
   - **Problem:** `handleMessageSubagentRun` looks up `conversationId` in `activeSwarmRegistry` while `dynamicLeadOrchestrator` registers a generated `swarmId`, fixed mode registers cancellation only, and a live steer can fall through to a separate model reply that overwrites status as `completed`.
   - **Files:** `backend/src/domains/chat/http/chat.controller.ts`, `backend/src/domains/chat/application/activeSwarmRegistry.ts`, `backend/src/domains/chat/application/agentSwarmOrchestrator.ts`, `backend/src/domains/chat/application/dynamicLeadOrchestrator.ts`
   - **Required fix:** Route steering by authenticated parent run ID and child ID; explicitly report when a live worker cannot accept messages instead of falling through to a fresh model generation; require explicit continuation for historical work.
   - **Regression test:** Differing `conversationId` vs `runId`/`swarmId`, fixed mode non-steerable worker error/status, and zero extra provider generations during a live steer.

3. ✅ **`F13` · P1 · Deliver steering notes during execution** _(done)_
   - **Problem:** `dynamicLeadOrchestrator` appends steering text to `thread.messages` after a worker has already copied inputs, and `wrapSession` in `chat.service.ts` omits live-note consumption in `swarmToolSession`.
   - **Files:** `backend/src/domains/chat/application/dynamicLeadOrchestrator.ts`, `backend/src/domains/chat/application/chat.service.ts`, `backend/src/domains/chat/application/swarmToolSession.ts`
   - **Required fix:** Queue steering messages with unique IDs; wire `consumeSteeringNotes` through `wrapSession` / `swarmToolSession` so notes are consumed once before the next model call, or launch an authorized bounded follow-up when a note arrives immediately before finalization; distinguish `accepted`, `delivered`, and `applied`.
   - **Regression test:** Mid-tool steering note applied before the next tool/model turn, and a note arriving immediately before finalization.

4. ✅ **`F17` · P1 · Restore progress on replay** _(done)_
   - **Problem:** Resuming an active run requests events only after the saved SSE cursor and starts with empty `thinkingProgress`, so `swarm_agent_update` events arriving without `swarm_started` are dropped and controls can disappear until `done`.
   - **Files:** `frontend/src/features/chat/state/chatRunExecutor.ts`, `frontend/src/features/chat/components/thinkingProgress.ts`, `backend/src/domains/chat/application/chatStreamReplay.ts` (if snapshot/replay metadata is needed)
   - **Required fix:** Rehydrate the cursor's progress snapshot or replay from start so live swarm progress and controls remain visible across reconnects.
   - **Regression test:** Disconnect immediately after `swarm_started`, reconnect, and verify subsequent `swarm_agent_update` and `swarm_tool_update` events render before `done`.

5. ✅ **`F18` · P1 · Persist resumed results and sources** _(done)_
   - **Problem:** The resumed `done` branch omits `sources` and clears recovery state after updating memory without running the normal assistant-message persistence path.
   - **Files:** `frontend/src/features/chat/state/chatRunExecutor.ts`, `backend/src/domains/chat/http/chat.controller.ts`
   - **Required fix:** Share one idempotent completion persistence routine keyed by `runId`; save answer, sources, usage, `executionTrace`, `swarmState`/`taskPlan`, and child references before clearing recovery pointers.
   - **Regression test:** Verify a second reload retains answer + sources + swarmState, and test failed-save retention/warning behavior.

6. ✅ **`F19` · P1 · Drain queued follow-ups on resume** _(done)_
   - **Problem:** Follow-ups queued while resuming a run can stay stuck in the queue because `resumeActiveChatRun` skips the normal settlement queue drain.
   - **Files:** `frontend/src/features/chat/state/chatRunExecutor.ts`, `frontend/src/features/chat/state/chatRunStore.ts`, `frontend/src/features/chat/components/ChatWindow.tsx`
   - **Required fix:** Unify settlement and queue dispatch across live completion and resume.
   - **Regression test:** Ordinary queued follow-up and "Send now" across resume, stop, and retry; assert exactly one dispatch or an explicit retained draft.

---

### B. Multiagent Workspace — Milestone 5 Scheduled & Credential Hardening (Can run independently)

7. ✅ **`F25` · P1 · Preserve exact scheduled recurrence** _(done)_
   - **Problem:** `cronScheduleToTaskInput` can silently alter recurrence (e.g., converting `*/15 * * * *` to daily at `09:00 UTC`).
   - **Files:** `backend/src/composition/daemonSchedulePersister.ts`, `backend/src/domains/chat/application/subagentScheduleTools.ts`, `backend/src/domains/scheduled/...`
   - **Required fix:** Persist exact validated cron expression and IANA timezone, or reject unrepresentable expressions rather than silently rewriting cadence.
   - **Regression test:** Compare the next 10 occurrences before and after persistence, including month and daylight-saving boundaries.

8. ✅ **`F26` · P1 · Propagate cancellation to durable schedules** _(done)_
   - **Problem:** Daemon persistence writes a task ID to a copied record while `manage_schedules` cancels only local timers, leaving durable background jobs active.
   - **Files:** `backend/src/domains/chat/application/subagentExecutor.ts`, `backend/src/domains/chat/application/subagentScheduleTools.ts`, `backend/src/composition/daemonSchedulePersister.ts`
   - **Required fix:** Retain a durable schedule-to-task ID mapping, propagate pause, delete, and cancel-all to durable storage, and return durable acknowledgment.
   - **Regression test:** Cancel a persisted daemon schedule, simulate restart, and assert zero subsequent executions.

9. ✅ **`F30` · P1 · Require a usable unattended credential before activation** _(done)_
   - **Problem:** Quick Schedule can pass a temporary header key without ensuring a saved vault credential exists for unattended runs.
   - **Files:** `frontend/src/features/chat/components/QuickScheduleModal.tsx`, `frontend/src/features/scheduled/services/scheduledTasksApi.ts`, `backend/src/domains/scheduled/http/scheduledTask.controller.ts`
   - **Required fix:** Require a saved vault credential or explicit user-confirmed credential save before activating a scheduled task; never silently persist a temporary header key.
   - **Regression test:** Signed-in, header-only session blocked or kept explicitly inactive without silently writing to the credential vault.

---

### C. Multiagent Workspace — Milestone 3 (Specialist & Workspace Controls)

10. ✅ **`F22` · P2 · Make workspace mode semantics explicit** _(done)_
    - **Files:** `backend/src/domains/chat/application/subagentPrimitives.ts`, `subagentExecutor.ts`
    - **Required fix:** Expose explicit `inherit` (same directory), `snapshot`/`branch` (copied workspace), and `worktree` (isolated Git worktree) semantics; record base revision/path, dirty/untracked file policy, and any fallback; require review or export before deleting future writable workspaces.
    - **Regression test:** Dirty, untracked, and non-Git directory inputs.

11. ✅ **`F23` · P1 · Enforce Direct mode across delegation mechanisms** _(done)_
    - **Files:** `frontend/src/features/chat/components/ChatInput.tsx`, `backend/src/domains/chat/application/chat.service.ts`, `backend/src/domains/chat/application/subagentExecutor.test.ts`
    - **Required fix:** Enforce zero delegation in Direct (`off`) mode at both tool declaration and dispatch (covering `invoke_subagent`, legacy `Subagent`, `swarm`, `run_workflow` agent tasks, and skill-enabled turns).
    - **Regression test:** All modes (`direct`/`off`, `auto`, `swarm`, `plan`) with and without skills across Gemini and OpenAI/Anthropic endpoints.

12. ✅ **`F24` · P1 · Validate role selection and expose actual specialist capabilities** _(done)_
    - **Files:** `backend/src/domains/chat/application/subagentBuiltinTypes.ts`, `subagentToolPolicy.ts`, `subagentExecutor.ts`, `chat.service.ts`
    - **Required fix:** Reject unknown roles with valid alternatives instead of silently falling back to `self`; surface effective per-specialist tools/capabilities before launch; add an opt-in read-only repository specialist with exact citation evidence links before write-enabled roles.
    - **Regression test:** Unknown roles, denied tools, valid aliases, empty workspaces, and unsupported models.

13. ✅ **Scoped repository, document, browser and implementation specialists** _(Milestone 3 feature)_
    - Implement bounded, per-role read-only repository reader (file/line revision citations), document analyst (page citations), gated browser specialist, and preview-gated implementation specialist.
    - Split into S1–S4 in the spec. ✅ S1 repository reader, ✅ S2 document analyst, ✅ S3 gated browser, and ✅ S4 preview-gated implementer complete.

14. ✅ **Isolated edits, independent verification and patch review** _(done; Milestone 3 feature)_
    - Implement isolated patch proposals for preview-enabled implementers: show base revision, changed files/diffs, test command + exit status, independent verification, comments, selective acceptance, and rollback.
    - Complete across P1–P5 (review API & partial apply tracking, model-free independent verification, `PatchReviewCard` review UI & comments, conflict-checked rollback, and backend HTTP + Playwright E2E coverage).

---

### D. Multiagent Workspace — Milestone 4 (Workspace UI)

15. ✅ **Dedicated workspace navigation, child sessions and activity history** _(done)_
    - Project sidebar filters (active, awaiting approval, interrupted, finished; by project/owner; deep-link to run/child), default compact task list canvas, and full child session detail pane (objective, context manifest, model/provider, effective access, attempt history, visible transcript, tool results, steering receipts, retry/stop/branch).

16. ✅ **Interactive dependency graph and versioned artifact center** _(done)_
    - Optional graph/split views alongside a versioned artifact review pane (hashes, source revisions, test output, visual evidence, diffs; comment, request revision, accept, reject, revert).

17. ✅ **Approval inbox, live budget dashboard and responsive controls** _(done)_
    - Grouped approval inbox (requester, affected resources, provider destination, estimated spend; approve once, for run, or deny), live budget & spend dashboard (tokens, estimated, billed, unpriced, hard-dollar bounds), and mobile-responsive full-screen detail + keyboard controls.

---

### E. Multiagent Workspace — Milestone 5 Remaining Feature & Milestone 6 Validation

18. **Reusable teams, mixed-model routing and selective re-execution** _(Milestone 5)_
    - Reusable team presets, explicit mixed-model per-role routing, and retrying only stopped/disputed workers + dependent verifier conclusions without rerunning settled siblings.

19. **Direct, Auto and Swarm workload benchmarks and authorized live provider evaluation** _(Milestone 6)_
    - Deterministic fixtures first, then spend-limited authorized live provider matrix comparing Direct, Auto, and Swarm (time to first evidence, p50/p95 latency, cost per accepted outcome, unpriced rate, steering/cancel latency).

20. **Failure, recovery, concurrency, spending and browser acceptance matrix** _(Milestone 6)_
    - Full Playwright + chaos suite proving zero unintended provider transfers, unauthorized writes, false stop confirmations, duplicate final messages, or lost terminal outcomes.

---

### F. BYOK Continuation — Pending Item (`R1`)

21. **`R1` · P0 · Complete `T24` (Live Provider Matrix & Image Cost Ceiling)**
    - **Blocker:** `backend/.byok-live.env` (gitignored, `chmod 600`) with real test provider keys and `BYOK_LIVE_CONFIRM=I_UNDERSTAND_THIS_MAY_COST` is absent.
    - **Steps:**
      1. Run the 40-call live matrix (text + `BYOK_LIVE_IMAGE_SIZE=ocr-page` 1236×1600 across the 20 image-capable models) per [specs/byok-catalog-adapters/README.md](specs/byok-catalog-adapters/README.md).
      2. Run `npm run byok-live:summary -- <results-file>` for per-page and 8-page worst-case token counts.
      3. Enforce measured provider-aware image cost ceilings in `backend/src/domains/documents/application/pdf.service.ts` and `receipt.service.ts`.
      4. Mark `T24` `[x]` in `byok.md` and check off the remaining `[ ]` items in [specs/byok-catalog-adapters/README.md](specs/byok-catalog-adapters/README.md).

---

## 3. Verification Baseline & Resume Commands

On `halfdev` at `da28101e`:

- Verified during `F15` (`ca05b9e7`): contracts tests (13 passed in `contracts.test.ts`), `subagentUiProjection.test.ts` (7 passed), `thinkingProgress.test.ts` + `AgentSwarmPanel.test.ts` (31 passed), focused backend chat suite (193 passed), focused frontend chat suite (83 passed), `npm run audit:secrets`, `npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`.
- Verified during `F06` (`da28101e`): `npm run typecheck` (0 errors), `npm run lint` (0 errors), `npm run format:check` (on touched files), and 129/129 tests across `swarmModelTier`, `specialistBudget`, `subagentExecutor`, `subagentProviderRouting`, `agentSwarmOrchestrator`, `dynamicLeadOrchestrator`, and `multiAgentChaosEval`.

### Quick commands for the next session

```sh
cd Sara-V4-BYOK
git status
npm run typecheck
(cd backend && NODE_ENV=test SANDBOX_MODE=unsafe-local node --import tsx --test --test-concurrency=1 src/domains/chat/application/{subagent*,agentSwarmOrchestrator,dynamicLeadOrchestrator,activeSwarmRegistry,swarm*,toolPermissionGate,providerToolLoop,backgroundChatRunManager}.test.ts src/domains/chat/repositories/subagentRunRepository.test.ts)
(cd frontend && node --import tsx --test $(find src/features/chat -name '*.test.ts' | grep -Ei '(AgentSwarmPanel|AgentWorkspaceLayoutMenu|thinkingProgress|AgentInspectorDrawer|subagentStatusReconciliation|chatRun|conversationFork|streamReplay|permissionGate)'))
```

### Final root gates before finishing all milestones

```sh
cd Sara-V4-BYOK
npm run typecheck
npm test
npm run build
npm run format:check
npm run lint
npm run check:feature-boundaries
npm run check:backend-domain-boundaries
npm run audit:secrets
```
