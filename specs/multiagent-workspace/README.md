# Multiagent workspace implementation

Branch `halfdev`, baseline `6f8261d0`. The [audit](../multiagent-workspace-audit/findings.md) records the original behavior, paths and acceptance tests for each ID. This checklist tracks implementation. Each change requires a focused regression check, independent review and a local commit before the next integration. Final gates run from the root.

## Milestone 1 · Trust and reliability

- [x] F01 Preserve completed and failed outcomes during cleanup
- [x] F02 Require explicit permission modes
- [x] F03 Gate Python workflows on isolated execution
- [x] F04 Require per-request provider and endpoint consent
- [x] F05 Enforce budget admission across delegation paths
- [x] F08 Delete child records and reject late persistence
- [x] F09 Make conversation ownership immutable
- [x] F11 Distinguish cancellation requests from worker acknowledgment
- [x] F29 Prevent failed schedule edits from mutating credentials

## Milestone 2 · Durable execution and spend

- [x] F06 Account for unpriced and ambiguous models
- [x] F07 Respect specialist output caps
- [x] F10 Uniquely identify runs and reconcile interruptions
- [x] F12 Route steering to the correct live worker
- [x] F13 Deliver steering notes during execution
- [x] F14 Align multi-wave capacity and archive validation
- [x] F15 Preserve per-agent usage and model metadata
- [x] F16 Generate distinct message IDs after rollover
- [x] F17 Restore progress on replay
- [x] F18 Persist resumed results and sources
- [x] F19 Drain queued follow-ups on resume
- [x] F20 Compare snapshot and durable timestamps correctly
- [x] F21 Prevent artifact conflicts between writers

## Milestone 3 · Specialist and workspace controls

- [x] F22 Make workspace mode semantics explicit
- [x] F23 Enforce Direct mode across delegation mechanisms
- [x] F24 Validate role selection and expose actual specialist capabilities
- [x] Scoped repository, document, browser and implementation specialists
  - [x] S1 Repository reader: bounded reads and revision-pinned file/line evidence
  - [x] S2 Document analyst: read-only access to conversation attachments with page citations
  - [x] S3 Gated browser specialist: per-origin user approval before navigation
  - [x] S4 Preview-gated implementation specialist: writes only in an isolated workspace, applied after review (feeds the patch-review item)
- [x] Isolated edits, independent verification and patch review

## Milestone 4 · Workspace

- [ ] Dedicated workspace navigation, child sessions and activity history
  - [x] Item 15 (P1): Contracts, schema & repositories for project-linked conversations and rich child session metadata (`contextManifest`, `effectiveAccess`, `steeringReceipts`, `attempts`)
  - [x] Item 15 (P2): Executor capture plus workspace activity index, child session detail and branch endpoints
  - [ ] Item 15 (P3): Project/workspace sidebar filters, deep-linking and default compact task list canvas
  - [ ] Item 15 (P4): Full child session detail pane (`context manifest`, `model/provider`, `effective access`, `attempt history`, `steering receipts`, `retry`/`stop`/`branch`) and E2E closeout
- [ ] Interactive dependency graph and versioned artifact center
- [ ] Approval inbox, live budget dashboard and responsive controls

## Milestone 5 · Advanced orchestration

- [x] F25 Preserve exact scheduled recurrence
- [x] F26 Propagate cancellation to durable schedules
- [x] F27 Preserve the selected catalog model in scheduled runs
- [x] F28 Resolve eligible shared OpenRouter credentials in scheduled tasks
- [x] F30 Require a usable unattended credential before activation
- [ ] Reusable teams, mixed-model routing and selective re-execution

## Milestone 6 · Competitive validation

- [ ] Direct, Auto and Swarm workload benchmarks and authorized live provider evaluation
- [ ] Failure, recovery, concurrency, spending and browser acceptance matrix

## Assignments

Owners work on independent scopes. Shared-file work waits for handoff. Each owner may edit their named modules and matching tests. Refer to the linked audit for detailed triggers and expected outcomes. Escalate conflicts to the coordinator.

- listing owns F01 in subagentExecutor and subagentUiProjection, followed by runtime budget work.
- stream owns F02 then F03 in chat.service, toolPermissionGate and subagentWorkflowTool.
- catalog owns F08 then F09 in conversation and subagent repositories, persistence schemas, migrations and child history handlers.
- Coordinator owns the shared contracts, provider boundary, integration checks, documentation and commits.

## Verification log

- F01 30 executor and projection tests passed. Original success and failure probes now end with their true terminal statuses.
- F02 21 permission and integration tests passed. Unattended requests deny actions requiring approval.
- F03 29 workflow and coordinator tests passed. Host Python is disabled outside explicitly opted-in local development and tests. No hosted runner is provisioned.
- F04 32 BYOK, routing and chaos tests passed. Secondary destinations require a matching per-request provider and endpoint. Browser defaults to no secondary destinations.
- F08 37 focused tests passed. SQLite triggers and a PostgreSQL parent constraint reject late writes. Existing orphan rows stay hidden pending retention review.
- F09 20 repository, route and integration tests passed. Mismatched conversations fail before model calls. Historical turns use fresh linked IDs.
- F16 5 backend and 19 client tests passed. All 100 generated IDs are distinct and the latest 96 remain accessible.
- F29 24 scheduled tests passed, including the 11 independently rerun service and API tests. Failed edits leave the encrypted vault unchanged. Scheduling only accepts matching saved settings.
- F05 96 focused tests passed. One-slot probe launches A only and stops at 10 tokens. Output reservations cover attempts and reconcile reported usage. Unreported input and provider charges cannot be bounded exactly.
- F27 45 focused tests passed across scheduling, executor and composition. Daemons retain exact catalog or custom provider selection.
- F14 135 contracts, 38 frontend and 6 projection tests passed. Live and archived views retain 48 agents, 96 messages and 192 events. Pagination covers retained history.
- F11 35 backend and 23 client tests passed. Two independent SQLite connections verified pending, worker abort, and terminal acknowledgment. Cross-host deployment remains untested.
- F20 8 mapping and reconciliation tests passed. Inspector uses message sequence, mapped server timestamp and linked historical transcripts.
- F28 46 credential, daemon and scheduled tests passed. Verified endpoint matching, revocation and no credential copying in both directions.
- F07 65 session, lead and budget tests passed. Captured 400-token limits through wrap-up and a 175-token remaining allocation.
- F21 19 artifact and chaos tests passed, including competing processes. Durable revisions use a SQLite sidecar on the same filesystem. Legacy JSON is imported once.
- F15 13 contracts, 7 projection and 31 frontend tests passed (plus 193 backend and 83 frontend focused tests). Live, done and archive schemas preserve model, provider, usage and pricing status while distinguishing unknown cost from zero.
- F06 129 pricing, budget, routing and orchestration tests passed. Provider and catalog IDs stay bound per call; unpriced custom/ambiguous models separate unpriced tokens from estimated and billed dollars and stop unless bounded in hard-dollar mode.
- F10 209 focused backend tests passed, including a crashed and a healthy attempt in one conversation. Children carry the real parent run ID; active rows hold a 30 s worker lease renewed every 10 s; recovery aborts only expired or interrupted-parent active rows and never edits settled ones. Message steering still resolves by conversation until F12.
- F12 Message route addresses a live child by run ID (or any run in the conversation) and never crosses conversations. Fixed-mode workers answer not_steerable; active rows with no reachable worker answer worker_unavailable; settled work needs an explicit continue. Tests assert zero provider calls for live steers and refusals.
- F13 Dynamic-lead steering is queued per specialist with unique IDs and drained once before each model call through the session wrapper. Notes that miss the final call run one chained follow-up (max 2 per specialist, 15 s budget floor) or fail visibly. Notes move accepted → delivered → applied/failed, with telemetry counts and a sent → completed/failed board message.
- F17 A reload resume asks the replay for retained progress events at or before its cursor (never earlier tokens), rebuilds progress from them without re-showing old permission or clarification prompts, and never moves the saved cursor back. Test disconnects after swarm_started and sees later agent and tool updates before done; it fails without the fix.
- F18 Normal and resumed completions share one save routine keyed by run ID (`assistant-<runId>`, deduplicated by the existing message-ID idempotency). It stores answer, sources, usage, trace, task plan and swarm state; sources are now allowed in message metadata. A resumed reply clears its recovery pointer only after the save succeeds; on failure it warns and rewinds the pointer to just before done so the next reload retries the same ID.
- F19 Live and resumed runs settle through one routine that dispatches at most one queued follow-up (Send now first, otherwise the next queued message after completion). ChatWindow passes its current page context to resume; without one the message is restored to the composer. Failed runs keep queued messages for an explicit retry. Three of the four new tests fail without the fix.
- F25 Daemon cron persistence maps a cron expression to a recurring task only when every occurrence is preserved (one time of day: daily, weekdays, one weekday, or day 1-28 of the month) and stores the in-chat cron's IANA zone; anything else is rejected with a persist warning and no task. 18 cadence/boundary cases compare the next ten in-chat and persisted occurrences across month end and both DST transitions.
- F26 Daemon persistence records a durable link (`daemon_schedule_links`, per user and conversation, RLS in Supabase) from the in-chat schedule to its saved task, and deletes the task if the link cannot be written. `manage_schedules` lists saved tasks and propagates `cancel`, `pause` (task kept, deactivated) and `cancel_all` to them, across turns and restarts, returning a `savedTask` acknowledgment (`deleted`/`paused`/`failed`; failures set `isError`). The saved task ID is now set on the live schedule entry instead of a copy. Restart regression: cancel after reopening the database leaves no next execution; pause keeps the task inactive; another user's or conversation's tasks are untouched.
- F30 Creating or updating a scheduled task as active now requires a usable provider key saved in the vault (409 `MISSING_API_KEY` otherwise); inactive tasks can still be saved. Header keys are never stored, and the frontend no longer sends the session `x-provider-key` when saving a task. Quick Schedule offers "Save paused" when no saved key exists. Regression: a signed-in, header-only session gets 409 and no vault row on create and on resume, can save the task explicitly inactive, and can activate it once a key is saved; daemon schedules without a saved key return a persist warning and no task.
- F22 Workspace modes are now `inherit` (the parent directory itself), `snapshot` (a copy including uncommitted and untracked files; `.git`, `node_modules`, `.next`, `dist`, `.env*` and symlinks excluded, files past the copy limits counted) and `worktree` (a detached Git worktree at the parent's HEAD; uncommitted files excluded). Legacy `branch`/`share` map to `snapshot`/`worktree`. Each workspace records requested and effective mode, base path and revision, the uncommitted-file policy, parent modified/untracked counts and any fallback (`not_a_git_repository`, `no_commits`, `worktree_failed`); invoke and swarm add results return it without server paths. Before an isolated workspace is removed, its added, changed and deleted files are exported to `subagent-exports/<id>`; if export fails the workspace is kept. Regression: dirty repo, untracked files, repo with no commits, non-Git directory, inherit, and blocked export.
- F23 Direct (`off`) mode now passes `delegationDisabled` to the tool coordinator: `Subagent`, `define_subagent`, `invoke_subagent`, `send_message`, `manage_subagents`, `swarm` and the swarm board tools are neither declared nor executed (refused with a Direct-mode error), and workflow `agent()` tasks are refused through the same dispatch check. A `/swarm` message cannot override it. Regression matrix: Gemini, OpenAI-compatible and Anthropic × Direct/Auto/Plan × with/without skills, asserting declared tools and refusal of attempted delegation calls; plus coordinator-level checks for every delegation tool and a workflow `agent()` task. Swarm mode keeps delegation (checked at the coordinator; the full swarm route is not re-run).
- F24 `invoke_subagent` rejects an unknown TypeName (no silent `self` fallback) with a closest-match suggestion and the valid types; an omitted TypeName still means `self`, and aliases still resolve. An unsupported `Model` tier is rejected. `manage_subagents` `types` lists every type with the tools it would actually receive (built through the same policy as a launch), and each launch returns those `capabilities`. New opt-in `repo-reader` type gets only `list_files`/`read_file`/`search_files` (granted read-only workspace tools; writes, commands, web and delegation stay denied at dispatch), refuses an empty workspace, and every finding gets a citation check that verifies each `path:line` against the workspace (with the base revision). Regression: unknown/typo/blocked roles, aliases, unsupported models, denied tools, empty workspace, citation check.
- S1 `repo-reader` is bounded to 40 workspace reads or 300,000 characters per specialist (later reads are refused with a note to answer from what was read). Its findings carry structured `evidence` (path, start/end line, verified) listed by `manage_subagents`; a verified citation is pinned to the base commit only when the files read match it (worktree, or a clean checkout), never for uncommitted edits. Regression: clean, dirty and worktree workspaces; read budget.
- S2 New opt-in `doc-analyst` type gets only `list_documents`/`read_document_pages` over the text of documents attached to the turn (`context.projectFiles`; PDF pages come from the browser's `--- Page N ---` markers, other text is page 1). Reads share the 40-call/300,000-character budget, at most 10 pages per call. It refuses to start with no attached documents, cannot read the workspace, write, browse or delegate, and each `name#page=N` citation (names with spaces supported) is checked against the attached pages into `documentEvidence` plus a summary note. Regression: page splitting, citation checks, tool denial, no-document refusal, and chat-to-specialist wiring through `processChat`. Limitation: documents are available only in the turn they are attached to.
- S3 New opt-in `browser` type gets only `browser_navigate`/`browser_snapshot`/`browser_click`/`browser_type` (no upload, screenshot, workspace, writes or delegation). Before the tab opens a new origin, or returns content from one reached by a redirect or a click, the user is asked once per origin through the run's permission coordinator with `alwaysAsk` (allow rules and Auto mode do not count as approval; deny rules still win; "remember for session" skips the question). Each decision is kept for the run, so a refused site is never re-asked or opened; click and type work only on an approved page. The type refuses to start without an interactive approval channel (Ask mode) or a browser runtime, and the generic per-call permission prompt is skipped for these tools in favour of the per-origin one. `manage_subagents` reports `browsing: approval-per-origin`; host facts list `approvedOrigins`. Navigation no longer creates `browser_sandbox/` in the workspace unless uploads are granted. Regression: per-origin asking, refused and private sites never opened, redirect and click-away to unapproved origins withheld, Auto-mode refusal, `alwaysAsk` deny and session-memory rules, missing runtime; the main test fails when approval is bypassed.
- S4 New opt-in `implementer` type gets `list_files`/`read_file`/`search_files` plus `Write`/`Edit`/`Bash` (never `SendUserFile`), and `manage_subagents` `types` reports `workspace: isolated-preview`, `canWriteFiles: true`, `canRunCommands: true`, `changesApplied: after-review`. `invoke_subagent` refuses `Workspace: "inherit"` (omitted `Workspace` defaults to `snapshot`), `send_message` refuses switching an `inherit` subagent to `implementer`, and dispatch refuses writes/commands outside an isolated workspace. Runs export changed/deleted files, base snapshots, unified diffs, provenance (without server `basePath`), and `Bash` command exit statuses into `subagent-exports/<id>/preview.json` (while preserving them across `kill` and `dispose`) without touching the parent workspace. Applying changes to the parent workspace requires either an explicit `apply_subagent_patch` approval (`alwaysAsk` bound to `<subagentId>:<digest>`, so Auto mode and unattended runs refuse) or explicit `approvedByUser: true` host review, and fails closed on pre-apply parent SHA-256 conflicts. Regression: isolated snapshot/worktree edits and command exit codes, declined/Auto-mode/unapproved apply refusals, worktree conflict abort, empty workspace, and end-to-end `processChat` wiring; negative checks fail when `inherit` or `alwaysAsk` gating is removed.

- S3/S4 review (Rule 11, round 1). Two BLOCKING defects fixed. (1) An apply could write a patch other than the one approved: the approval wait is up to five minutes, and a resumed implementer re-exports meanwhile. Apply now requires the approved digest, checks each exported file against its previewed SHA-256 and writes those verified bytes; a deletion without a recorded base is a conflict while the parent still has the file. (2) On Vercel (production) the implementer's Write/Edit/Bash run in a remote sandbox, so its changes never reached the isolated workspace; the implementer is now refused there (invoke and type switch). Regression tests: approval race via send_message, stale-digest host apply, tampered export, base-less deletion, Vercel refusal; the first two fail without the fix. Full gates green: backend 921 passed, 1 skipped.

- Item 14 (P1) Adds authenticated, per-user patch review endpoints (`GET /api/chat/conversations/:conversationId/patches`, `GET .../patches/:subagentId`, `POST .../patches/:subagentId/apply`, `POST .../patches/:subagentId/reject`) with contract digest validation (`ApplySubagentPatchRequestSchema`, `RejectSubagentPatchRequestSchema`), per-patch serialized locking across export/apply/reject, and path redaction through `conversationSandboxDirs`. Selective apply (`files`) now updates `appliedFiles` and keeps unapplied files open for subsequent HTTP or Ask-mode `manage_subagents` apply, while `reject` persists across re-exports and blocks unapplied files; `files: []`, unsafe IDs (`.` / `..`), non-owners, stale digests, and external parent conflicts fail closed. Regression: `chat.controller.patches.test.ts` and `implementerSpecialist.test.ts` pass, and breaking the empty `files` guard fails the new regression test.

- Item 14 (P2) Adds model-free independent verification (`verifySubagentPatchExport`, `verifyConversationSubagentPatch`, coordinator `verifySubagentPatch`, and `POST /api/chat/conversations/:conversationId/patches/:subagentId/verify` with `VerifySubagentPatchRequestSchema`). Verification stages a fresh `.env*`/symlink-free copy of the parent workspace, validates unapplied parent files for conflicts and SHA-256-checked exported bytes, applies the patch into the scratch directory without mutating the parent, executes the selected verification/test command (or explicit override) via the sandbox executor, cleans up the temporary `.verify` directory, redacts server absolute paths from `outputSnippet`, and persists `verification` (`command`, `exitCode`, `passed`, `patchDigest`, `basis`) under per-patch locking only when the digest is unchanged; implementer completion auto-verifies when a command ran and the digest is unverified, and `apply_subagent_patch` surfaces verification status alongside the last command. Regression: `implementerSpecialist.test.ts` and `chat.controller.patches.test.ts` cover post-test edit regressions, resume re-verification, `.env` exclusion, path redaction, tampered/Vercel/mid-run digest guards, and `POST .../verify` `400`/`401`/`404`/`409`/`200`; omitting patch staging fails the regression checks.

- Item 14 (P3) Adds the patch review UI (`PatchReviewCard`, `SessionReviewDrawer` proposals section, `AgentInspectorDrawer` patch card, and `ChatWindow` pending-patch banner & live refresh) backed by shared `@charan-interiors/contracts` patch schemas (`SubagentPatchPreviewSchema`, `CommentSubagentPatchRequestSchema`), typed `chatApi` clients (`fetchConversationPatches`, `fetchConversationPatchDetail`, `applyConversationPatch`, `rejectConversationPatch`, `verifyConversationPatch`, `commentConversationPatch` with `mergePatchPreviewPreservingDiffs`), and persistent per-file/patch comments (`POST /api/chat/conversations/:conversationId/patches/:subagentId/comments` persisted in `preview.json` across re-exports). Cards display editorial serif headings, `rounded-full` status/revision/verification pills, `tabular-nums`, clean borders, base revision, per-file diffs, command runs, verification output, per-file accept, reject, custom verify, and persistent notes. Regression: `chat.controller.patches.test.ts`, `chatApi.test.ts`, `PatchReviewCard.test.ts`, and `AgentInspectorDrawer.test.ts` pass; disabling per-file Accept fails `PatchReviewCard.test.ts`.

- Item 14 (P4) Adds conflict-checked patch rollback (`RollbackSubagentPatchRequestSchema`, `rollbackSubagentWorkspaceExport`, coordinator `rollbackSubagentPatch`, `POST /api/chat/conversations/:conversationId/patches/:subagentId/rollback`, `rollbackConversationPatch`, and per-file/batch `Rollback` controls + `Rolled back` pill badge in `PatchReviewCard`). Before mutating parent files during apply, `applyUnlocked` saves parent pre-apply state (`manifest.json` + regular file bytes) to `subagent-exports/<id>/rollback/` and accumulates backups across multiple partial applies without clobbering earlier ones. Rollback checks digest binding, path containment, SHA-256 backup integrity, and post-apply parent modifications (`appliedSha256` match or absence for deleted files) before restoring or deleting files, supports selective or full restore (even after rejecting remaining files), cleans empty `rollback/` folders, and updates `appliedFiles`, `rollbackFiles`, and `rolledBack`. Regression: `implementerSpecialist.test.ts`, `chat.controller.patches.test.ts`, `chatApi.test.ts`, and `PatchReviewCard.test.ts` pass; bypassing the conflict check fails the rollback regression tests.
- Item 14 (P5) Adds end-to-end verification across both the HTTP chat-to-rollback runtime (`backend/src/domains/chat/http/chat.e2e.patchReview.test.ts`) and the browser review drawer (`frontend/e2e/patch-review.spec.ts` wired into `frontend/playwright.config.ts`). The backend HTTP E2E runs real `createApp()` routes against an isolated Git-backed workspace containing `.env`, verifying parent isolation, independent verification catching a breaking edit made after a passing test run, reject enforcement, secret redaction and `.verify` cleanup, owner/digest checks, comments, partial/remaining apply, and `409` conflict-checked partial/full rollback; the Playwright Chromium spec drives chat completion through the pending banner, diffs, base revision, `Re-verify`, per-file and patch comments, selective/remaining accept, and rollback in `PatchReviewCard`. Breaking `rollbackSubagentWorkspaceExport`'s conflict guard fails `chat.e2e.patchReview.test.ts` (`200 !== 409`). Full root gates and Chromium `patch-review.spec.ts` pass.
- Item 15 (P1) Adds shared schemas (`SubagentContextManifestSchema`, `SubagentEffectiveAccessSchema`, `SubagentSteeringReceiptSchema`, `SubagentAttemptRecordSchema`, `SubagentRunMetadataSchema`, `WorkspaceSessionFilterSchema`, `WorkspaceChildSessionSchema`, `BranchSubagentRequestSchema`, and `projectId` on `UpdateConversationRequestSchema` + `ChatSubagentNode`), SQLite and Supabase migrations adding `conversations.project_id` and `subagent_runs.metadata_json` (`20261214000000_workspace_child_metadata.sql`), and repository support (`ConversationRepository` persisting `projectId` across `create`/`update`/`list`/`get`/`fork`, `SubagentRunRepository` merging `metadata` across status updates without overwriting omitted fields, deduplicating `appendSteeringReceipt`, querying chronological `listAttempts`, and running owner-scoped `listWorkspaceRuns` filtered by `projectId` or escaped search text). Regression: `contracts.test.ts` (strip of unknown server `basePath`, schema bounds), `conversationRoutes.test.ts` (`projectId` create/patch/fork/list), and `subagentRunRepository.test.ts` (metadata merge, receipt updates, attempts chain, project/wildcard filters, schema upgrade) pass; omitting `escapeLikePattern` fails the workspace query test.

- Item 15 (P2) The executor records each launched child's context manifest (effective workspace mode, base revision, uncommitted-file policy, handoff sources, readable document names, delegated instruction; no server paths) and effective access (the same capability report as `manage_subagents types`) on the projected node and in `subagent_runs.metadata_json` alongside model and provider. Messages to a child get a steering receipt: `accepted` while waiting for the running turn, `delivered` when drained before a model call or when they start a new turn, `applied` on completion, `failed` on failure or stop; this covers `send_message` and live HTTP steers through the registry. Continuation rows (`followup-*`) carry the reply's model and provider, the child's manifest and access, and an `applied` receipt. New authenticated routes: `GET /api/chat/workspace/sessions` (status bucket, project, owner, escaped search, limit 1–200; follow-ups folded into `attemptCount`; pending permission prompts and unreviewed patch files raise `awaiting_approval`), `GET /api/chat/conversations/:conversationId/subagents/:subagentId` (run, attempt history, status bucket, patch summary, deep link) and `POST .../branch` (new conversation in the same project with the source's skills, seeded with the child's objective, result and recent transcript; source unchanged). Regression: `chat.controller.workspace.test.ts` (6), `subagentSessionMetadata.test.ts` (3) and a continuation test in `chat.controller.message.test.ts`; removing the run-to-conversation check fails the detail test and removing the delivered transition fails the receipt test. Root gates green: contracts 137/137, backend 946 passed / 1 skipped, frontend 566/566, autonomous-sync 14/14, lint 0 errors (180 warnings), 34 domain edges.

## Known issues

Unchecked items remain open. No live provider credentials are assumed.

Non-blocking findings from the S3/S4 review (follow-ups, not fixed):

- ~~Selective apply (`files`) marks the whole preview applied, so the remaining files can never be applied later.~~ Resolved in Item 14 (P1): `appliedFiles` tracks applied paths so unapplied files remain applyable or rejectable.
- In Ask mode every isolated implementer Write/Edit/Bash still triggers the generic per-call prompt, even though nothing reaches the parent until apply.
- Unified diffs normalise CRLF and drop the trailing newline, so a line-ending-only change is listed as modified with an empty diff. An edit to an empty base file gets an `-1,0` hunk header instead of `-0,0`. There is no `\ No newline at end of file` marker.
- With `SANDBOX_MODE=unsafe-local` (dev/test only), Bash in a worktree workspace can run Git commands against the parent repository's shared `.git`, for example moving a branch ref. The Docker executor mounts only the isolated workspace.
- On worktree cleanup, `cleanupSubagentWorkspace` copies changed paths with `copyFile`, which follows a symlink the implementer created, into the server-side export (from F22). Preview and apply reject symlinks, so these bytes are never applied.
- Without sandbox paths (no sandbox tools configured), implementer tool calls fall back to a sandbox keyed by the subagent ID, and the preview shows no changes.
- `manage_subagents` `types` still lists the implementer on Vercel, although it is refused when launched.
- Command `outputSnippet`s can contain absolute paths that the command printed. Bash output already reaches the model.

Non-blocking findings from the Item 15 (P2) review (follow-ups, not fixed):

- `GET /api/chat/workspace/sessions` reads the newest 200 owned runs before applying the bucket filter, so an older child awaiting approval can be missed by a user with more than 200 newer runs.
- A pending permission prompt is tracked per parent run, so every active sibling under that run is shown as awaiting approval.
- When a turn fails, only `delivered` receipts become `failed`; a steer accepted just before the failure stays `accepted` until the next turn or a stop.
- A fully rolled-back patch with no applied files is shown as awaiting review again.
