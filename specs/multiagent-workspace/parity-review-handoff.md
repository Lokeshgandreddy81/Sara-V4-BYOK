# Review handoff: multi-agent lifecycle, typed handoffs and approval-state parity

- **Branch:** `multiagent-parity-hardening` (not pushed)
- **Commit:** `57c8f180` on top of `ea497b38` (`main`)
- **Size:** 26 files, +1,428 / −102
- **Authors:** Neon implemented the feature. Claude verified it, then fixed six blocking defects and added regression tests. The fixes are in the same commit.
- **Ask:** an independent review. Flag anything below that you disagree with, and anything this document doesn't mention.

## 1. Where things stand

Every gate passed at `57c8f180`, run from the repo root:

| Gate                                                                  | Result                                                                                                                            |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`                                                   | 0 errors                                                                                                                          |
| `npm run lint`                                                        | 0 errors (198 warnings, all pre-existing)                                                                                         |
| `npm run format:check`                                                | clean                                                                                                                             |
| `npm run check:feature-boundaries`                                    | pass                                                                                                                              |
| `npm run check:backend-domain-boundaries`                             | pass, no new cross-domain edges                                                                                                   |
| `npm run audit:secrets`                                               | clean                                                                                                                             |
| `npm run build`                                                       | clean                                                                                                                             |
| `npm test`                                                            | 1,862 tests, 0 failures. 1 skip: the live Anthropic E2E test, which needs `ANTHROPIC_API_KEY` and was skipped before this change. |
| `multiAgentChaosEval.test.ts` and `subagentParityIntegration.test.ts` | 20/20                                                                                                                             |

**Not verified:**

- No browser, Playwright or screenshot check. The new UI states have not been checked by eye in light, dark or black themes, or at narrow widths.
- The Python `unittest` and `ruff` gates were not run.
- No live provider run with real approvals.

## 2. What changed, by layer

### Contracts (`packages/contracts`)

- **New status `waiting_approval`** on `ChatSubagentStatus` and on every subagent status enum in `schemas/index.ts`.
- **New `ChatSubagentNode.currentAction?: string`** for live step narration. The schema caps it at 200 characters.
- **`ChatAgentMessageKind`** adds `finding`, `blocker`, `artifact` and `question` to the existing six kinds.
- **New `TypedHandoffContract`**: `{ goal, findings, verifiedFacts, openQuestions, artifacts, citations, confidence, nextOwner }`.
  - It is carried as `ChatAgentMessage.handoffContract`.
  - It is validated by `TypedHandoffContractSchema` (`schemas/index.ts:1043`), which is also wired into the persisted swarm-message schema (`:1150`).
  - Its bounds live in `TYPED_HANDOFF_LIMITS` (`types/chatProgress.ts:39`), the single source for producers and readers.
- **`ChatPermissionRequest`** adds `subagentId` and `subagentName`.

### Backend orchestration (`backend/src/domains/chat/application`)

- **`dynamicLeadOrchestrator.ts`**
  - **Write scopes.** `spawn_agent` accepts `writeScopes`. A spawn is rejected with `write_scope_conflict` if a scope overlaps one held by a live sibling, meaning one that is `running`, `queued` or `waiting_approval` (`:1929`).
  - **Board messages.** `post_note` accepts the new typed kinds (`:1406`).
  - **Handoff context.** `handoffContext` (`:1255`) now builds a validated `TypedHandoffContract` for each upstream and changes no state. Evidence is inherited only after a spawn or follow-up is accepted, through `inheritHandoffEvidence` (`:1334`), called at `:2124`, `:2210` and `:2397`.
  - **`wait_agent` deltas.** Peer notes are delivered once each (`collectDeltaNotes`, `:2272`). Each settlement appears once in full, then as an `{ alreadyDelivered, headline }` stub (`serializeWaitResult`, `:2941`).
- **`unifiedHandoffBridge.ts`**
  - New functions: `buildTypedHandoffContract` (`:42`), `clampHandoffContract` (`:123`), `validateAndRepairHandoffContract` (`:139`) and `formatTypedHandoffContract` (`:221`).
  - `buildStructuredHandoffBlock` (`:254`) now returns `contracts` and can reject ungrounded handoffs when `strictGrounding` is set.
- **`evidenceLedger.ts`**
  - `inheritForSlot` (`:55`) and `inheritedForSlot` (`:70`). Inherited records are tracked apart from `forSlot`, which still means "observations this slot made itself".
- **`toolPermissionGate.ts`**
  - `evaluateToolCall` takes `subagentId`, `subagentName` and `onApprovalStateChange`. It fires `waiting_approval` before prompting (`:1044`) and `running` once the request settles (`:1003`), whether by approval, denial, timeout or abort.
- **`subagentExecutor.ts`**
  - Wires the approval callback for top-level children (`:2041`), so only the gated child's UI node changes status.
  - Attaches the first handoff contract to the handoff UI message.
- **`subagentUiProjection.ts`**
  - Keeps `currentAction` up to date from tool events and clears it on terminal states.
  - Treats `waiting_approval` as live when assigning leases and when finalizing.
- **`providerToolLoop.ts`**
  - Adds a per-loop semaphore, `maxConcurrentTools`, default 6 (`:231`, `:250`, `:350`). It covers both early-dispatched and batched custom tool calls.
- **`chatStreamReplay.ts`**
  - The terminal `done` and `error` events are flushed synchronously (`:381`).
- **`swarmTelemetry.ts`**
  - Declares `ttftMs`, `handoffCompleteness` and `verifierReworkRounds`. **Nothing sets them yet.**

### Persistence (`backend/src/domains/chat/repositories`)

- `subagentRunRepository.upsertRun` stores `waiting_approval` as `running` (`:415`). See decision D1.

### Frontend (`frontend/src/features/chat`)

- **`thinkingProgress.ts`** (live reducer and reload normalizer):
  - accepts `waiting_approval` (`:101`), `currentAction` (`:140`), the new kinds (`:112`) and `handoffContract` (`:134`);
  - treats an agent update without `currentAction` as "step ended" (`:701`);
  - drops a malformed contract without dropping the message it came with.
- **`SubagentLifecycleDock.tsx`**
  - Includes queued and approval-waiting agents, with an amber pulsing dot for approval and the step text next to each name.
- **`AgentInspectorDrawer.tsx` and `AgentSwarmPanel.tsx`**
  - Add the "Awaiting approval" label, `currentAction` subtitles, the new kind labels and a typed handoff card in coordination notes.
- **`WorkspaceActivitySection.tsx`**
  - Starts collapsed when nothing is live. It expands when work is active, awaiting approval or filtered.
  - Uses 6px status dots instead of pastel pills, and shows the parent conversation title.
- **`workspaceNavigation.ts`**
  - Maps `waiting_approval` to the `awaiting_approval` bucket.

## 3. Defects found in verification and fixed (B1–B6)

Neon's first version passed typecheck and the two named suites but had these defects. Each now has a regression test. The B2 and B4 tests were confirmed to fail when the defect is put back.

| #   | Defect                                                                                                                                                                                                                                                                                                                                                   | Fix                                                                                               | Test                                                                                  |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| B1  | The frontend reducer and normalizer discarded `waiting_approval`, `currentAction`, the new kinds and `handoffContract`, so none of the new UI could ever render. The persisted Zod schema also stripped `handoffContract`, so it was lost on reload.                                                                                                     | Normalizer, reducer and schema updated; stale `currentAction` cleared.                            | `thinkingProgress.test.ts`, last test                                                 |
| B2  | The `subagent_runs` CHECK constraint rejects `waiting_approval`. The write failed, and `.catch(() => undefined)` swallowed the error. Lease and recovery queries only match `queued` and `running`.                                                                                                                                                      | Stored as `running` (D1).                                                                         | `subagentRunRepository.test.ts`, last test                                            |
| B3  | Every `send_input` was labelled `handoff` and got an empty `[Handoff Context]` block, because the new return object is always truthy. This broke an existing test.                                                                                                                                                                                       | Check `handoff?.context`.                                                                         | existing `dynamicLeadOrchestrator.test.ts:1273`                                       |
| B4  | Evidence was inherited into slot `spawnCount` before the spawn checks (duplicate, budget, concurrency, spawn cap). After a rejected spawn, the next unrelated specialist inherited the evidence. Inherited records also counted as its own, which skewed `evidenceIds` and the `slotEvidence.length === 0` grounding check in `swarmToolSession.ts:647`. | Inheritance happens only after acceptance and is stored separately.                               | `dynamicLeadOrchestrator.test.ts` "rejected handoff spawn…"; `evidenceLedger.test.ts` |
| B5  | `wait_agent` put every new settlement in both `newlySettled` and `completed`. That doubled the payload, so `boundedJson` (4,000 characters, raw slice) cut off `stillRunning`, `coordinationHints` and `convergenceSummary`, and returned invalid JSON.                                                                                                  | One list.                                                                                         | `dynamicLeadOrchestrator.test.ts` "each settlement once…"                             |
| B6  | No tests for the new behaviour.                                                                                                                                                                                                                                                                                                                          | Added the tests above, plus handoff validation and clamp tests in `unifiedHandoffBridge.test.ts`. | —                                                                                     |

Also fixed: every contract is clamped to `TYPED_HANDOFF_LIMITS`, so an oversized handoff can't make the archived chat message fail validation. The "ungrounded" warning is prepended so the clamp can't drop it.

## 4. Decisions to challenge

- **D1 – `waiting_approval` is live-only; the database stores `running`.**
  - _Why:_ changing a SQLite CHECK means rebuilding the table on existing databases, and the run is still running: same worker, held lease. The "awaiting approval" sidebar bucket already comes from the pending permission (`hasPendingPermission`).
  - _Cost:_ after a reload, the persisted node shows `running`, not `waiting_approval`, until the next live event.
  - _Alternative:_ a table-rebuild migration, plus `waiting_approval` added to the three status queries in the repository.
- **D2 – Inherited evidence is tracked separately and is not citable as the downstream slot's own.**
  - `specialistEnvelope.ts` already validates `evidenceRefs` against `record.slotIndex === slotIndex`, so nothing changes there. Downstream specialists see upstream evidence through the handoff context text.
  - `inheritedForSlot` currently has no production reader.
- **D3 – A `wait_agent` settlement is delivered in full once.**
  - This relies on the lead's message history keeping earlier tool results. The dynamic lead does not prune its own history; `applyHistoryToolPruning` runs in `swarmToolSession`, the specialist loop. Final synthesis reads `swarmState.agents` directly.

## 5. Places to look hardest

1. **Only the first handoff contract reaches the UI.** `Object.values(contracts)[0]` is attached to the coordination message in both `dynamicLeadOrchestrator.ts` and `subagentExecutor.ts`. A handoff from several upstreams shows only one contract in the UI. The model still gets all of them in the prompt text.
2. **Rejecting ungrounded handoffs is off in production.** `strictGrounding` defaults to `false`, and neither caller sets it. `subagentExecutor.ts:2903` also passes no `evidenceLedger`. In practice handoffs are only repaired or downgraded, never rejected.
3. **The handoff prompt changed.** In the `buildStructuredHandoffBlock` path, the raw summary excerpt went from 1,400 to 900 characters and now follows the formatted contract. Worth checking against prompt-quality expectations.
4. **The approval callback can briefly report `running` on Stop.** `stopInstance` aborts the controller before setting `killed`. The terminal update follows, so the final state is correct.
5. **Tool slots and approvals.** The semaphore is acquired after the "Executing …" activity is emitted, so a queued tool looks like it is running. A gated tool holds its slot for the whole approval wait, up to 5 minutes.
6. **Sync write in `chatStreamReplay.ts`.** The flush for `done`/`error` uses `appendFileSync` outside `entry.writeChain`. It can land on disk before earlier async lines that are still queued. `finish()` already behaved this way.
7. **Theme and layout (not checked visually):**
   - the handoff card's `bg-white/80` is remapped for dark mode only inside `data-chat-surface="opencode"`;
   - amber, sky and rose dots in dark and black themes;
   - truncation of the dock's "name · action" line at narrow widths.
8. **Places that only check for `running`.** About 27 frontend checks still look only for `"running"`. `pinnedPlanBanner.ts` and `AgentWorkspaceLayoutMenu.tsx` render `waiting_approval` as pending.

## 6. Scope not delivered from the original brief

These items from the brief are not in this diff:

- `activeRunSteering.ts` mid-flight steering changes
- `priorSwarmDigest.ts` deltas
- `subagentToolPolicy.ts` least-privilege tool sets
- `toolOutputSpill.ts` enforcement in the tool loop
- `specialistBudget.ts` and `swarmBudgetClock.ts` changes
- Verifier rework wiring
- Telemetry values for the three new fields
- New chaos-eval cases

The frontend does not read `subagentId` on permission requests yet, so there is no per-agent inline approval card. Some of these may already exist in another form; this diff does not touch them.

## 7. How to reproduce

```sh
git checkout multiagent-parity-hardening
npm run typecheck && npm run lint && npm run format:check \
  && npm run check:feature-boundaries && npm run check:backend-domain-boundaries \
  && npm run audit:secrets && npm run build
NODE_ENV=test NODE_OPTIONS='--max-old-space-size=4096' SANDBOX_MODE=unsafe-local npm test

# Targeted
cd backend && NODE_ENV=test SANDBOX_MODE=unsafe-local node --import tsx --test \
  src/domains/chat/application/dynamicLeadOrchestrator.test.ts \
  src/domains/chat/application/evidenceLedger.test.ts \
  src/domains/chat/application/unifiedHandoffBridge.test.ts \
  src/domains/chat/application/multiAgentChaosEval.test.ts \
  src/domains/chat/application/subagentParityIntegration.test.ts \
  src/domains/chat/repositories/subagentRunRepository.test.ts
cd ../frontend && npx tsx --test src/features/chat/components/thinkingProgress.test.ts
```

## 8. Known issues

The non-blocking findings are listed under "Known issues" in [README.md](README.md), in the "multi-agent parity review (2026-12-16)" block. Items 4–8 in section 5 overlap with that list.
