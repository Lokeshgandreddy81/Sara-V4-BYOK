# Handoff: continue work in /Users/lokeshgandreddy/Desktop/Sara-V4-BYOK (branch `halfdev`)

Read `AGENTS.md` first and follow it. Work in small atomic passes, one local commit per pass, and run the full gates before every commit.

## 1. Rules you must not break

- **Pushing:** never push to `origin/main`. Push to `origin/halfdev` only if the user explicitly asks. Everything so far is committed locally only.
- **Commit messages:** end every one with this line:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- **Files that belong to someone else:** do not stage, edit or commit these.
  - `AGENTS.md`
  - `benchmarks.md` (if it reappears)
  - `frontend/src/features/benchmarks/*`
  - `.cache/` and `backend/.cache/`
  - `python/src/charan_interiors_tools.egg-info/`
- **Staging:** stage files by name. Never use `git add -A` or `git add .`. Never use `git stash`.
- **Secrets:** never print, log or commit secrets or API keys.
- **Test data:** tests must never write to `~/.local/share/openedup/chat.sqlite`. Use `:memory:` or a temp `CHAT_DB_PATH` plus `SANDBOX_BASE_DIR`, and clean up afterwards.
- **Network safety:** keep the SSRF and HTTPS rules strict (`isPrivateAddress`, `validateBrowserUrl`). Provider calls go through `fetchProvider`.
- **Data scoping and leaks:**
  - Filter every `subagent_runs` and `conversations` query by `user_id`.
  - Never return `worker_id`, `heartbeat_at`, `lease_expires_at` or server absolute paths (`basePath`) to clients or models.
- **Module boundaries:**
  - `npm run check:backend-domain-boundaries` must stay at exactly 34 edges, so don't add backend cross-domain imports. This is why chat workspace handlers live in `backend/src/domains/chat/http/chat.controller.ts`.
  - `npm run check:feature-boundaries` must pass. Frontend `app/api` must not import from `features/`.
- **T24 / R1 (live provider matrix):** stays blocked until `backend/.byok-live.env` exists. It does not exist now. Do not invent cost limits.

## 2. How each pass is done

1. Implement the smallest clean change. Reuse existing helpers.
2. Add focused tests. Then break the fix on purpose and confirm at least one new test fails. Restore it (copy the file to a temp location first, then copy it back).
3. Run Prettier on the changed files (`npx prettier --write <files>`).
4. Run all gates from the repo root:
   - `npx prettier --check <changed files>`. Use this instead of `npm run format:check`, which can fail on files that aren't ours.
   - `npm run check:feature-boundaries`
   - `npm run check:backend-domain-boundaries` (must report 34 edges)
   - `npm run audit:secrets`
   - `npm run typecheck` (0 errors)
   - `npm run lint` (0 errors; the baseline is 180 warnings, so don't add new ones)
   - `npm run build`
   - `npm test`
   - `node --test scripts/autonomous-sync.test.mjs` (14/14)
   - For UI passes, also run Chromium Playwright:
     `npx playwright test --config=frontend/playwright.config.ts <spec> --project=chromium`
5. Update the spec files in `specs/multiagent-workspace/`:
   - `README.md`: tick the pass `[x]`, and add a short verification paragraph directly above `## Known issues`.
   - `choices.md`: add one paragraph explaining the design decision.
6. Have an independent reviewer check the work against the Definition of Done (AGENTS.md Rule 11). Fix only BLOCKING findings, in at most 2 rounds. Log NON-BLOCKING findings under `Known issues` in `specs/multiagent-workspace/README.md`.
7. Commit locally.

**Latest gate baseline** (Item 16 P3 working tree), all green:

| Suite           | Result                 |
| --------------- | ---------------------- |
| contracts       | 137/137                |
| backend         | 947 passed, 1 skipped  |
| frontend        | 588/588                |
| autonomous-sync | 14/14                  |
| lint            | 0 errors, 180 warnings |

**Running focused tests:**

- Frontend: `cd frontend && node --import tsx --test <file>`
- Backend: `cd backend && NODE_ENV=test SANDBOX_MODE=unsafe-local node --import tsx --test --test-concurrency=1 <file>`

## 3. What is done (committed locally on `halfdev`, not pushed)

| Commit     | Item  | Summary                                                                                                                                                                                                                               |
| ---------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `c15ac20b` | 15 P1 | Contracts, DB migrations and repositories for project-linked conversations and child-session metadata                                                                                                                                 |
| `4998b400` | 15 P2 | Executor records each child's context manifest, effective access and steering receipts. Workspace sessions, child detail and branch endpoints                                                                                         |
| `84d8682e` | 15 P3 | Sidebar "Child sessions" filters, deep links (`/chat?conversation=…&run=…&child=…`), compact task list                                                                                                                                |
| `fb9168d3` | 15 P4 | Full child detail pane in `AgentInspectorDrawer`, Branch/Retry/Stop, Playwright `frontend/e2e/workspace-navigation.spec.ts`. **Item 15 is closed** in `remained.md`                                                                   |
| `c341ea44` | 16 P1 | Patch exports carry `version` plus `history` (summaries of earlier versions). New `POST /api/chat/conversations/:conversationId/patches/:subagentId/request-revision`                                                                 |
| `5ca6e9db` | 16 P2 | `PatchReviewCard` shows a `vN` pill, a version timeline (`PatchVersionHistory.tsx`) and a "Request revision" form. The note is sent to the child via `buildPatchRevisionPrompt` (`frontend/src/features/chat/state/patchRevision.ts`) |

## 4. In progress: Item 16 P3 (written and fully verified, NOT committed)

**Dependency graph view.** Uncommitted files:

- `frontend/src/features/chat/state/swarmGraph.ts` (new): pure layout. Edges come from `handoffFrom`, there is one column per handoff depth, and cycles are broken.
- `frontend/src/features/chat/state/swarmGraph.test.ts` (new, 2 tests)
- `frontend/src/features/chat/components/SwarmDependencyGraph.tsx` (new): SVG edges with button nodes. `data-testid`s: `swarm-dependency-graph`, `swarm-graph-node`, `swarm-graph-edge`.
- `frontend/src/features/chat/components/AgentSwarmPanel.tsx`: List / Graph / Split pill toggle (`data-testid="swarm-view-list|graph|split"`). List stays the default.
- `frontend/src/features/chat/components/AgentSwarmPanel.test.ts`: 2 new tests.
- `specs/multiagent-workspace/choices.md`: P3 paragraph already added.

**Already verified for P3 (no need to rerun):**

- Negative check done: forcing every layer to 0 fails `swarmGraph.test.ts`.
- Prettier on changed files, feature boundaries, 34 edges, secrets, typecheck 0, lint 0 errors / 180 warnings, and build all pass.
- Tests: contracts 137/137, backend 947 passed / 1 skipped, frontend 588/588, autonomous-sync 14/14.

**To finish P3:**

1. In `specs/multiagent-workspace/README.md`, tick `- [ ] Item 16 (P3)` and add its verification paragraph (with the numbers above) directly above `## Known issues`.
2. Commit only these files: the five frontend files above, `specs/multiagent-workspace/README.md` and `specs/multiagent-workspace/choices.md`. Do not commit this handoff file.

## 5. Next work, in order

### Item 16 P4: Chromium E2E and closeout

- Add `frontend/e2e/artifact-center.spec.ts` and register it in `testMatch` in `frontend/playwright.config.ts`.
- Mock `/api/` routes the same way as `frontend/e2e/patch-review.spec.ts` and `frontend/e2e/workspace-navigation.spec.ts`. Seed conversations with an assistant message whose `metadata.swarmState` holds the swarm. Mocked projects come from `GET /api/projects`.
- **Version timeline:** expand the patch card and check the `patch-version` pill, rows in newest-first order (`data-testid="patch-version-row"`), outcome pills and digests.
- **Request revision:** fill the "Revision note" textarea and click "Request revision". Expect a `POST .../request-revision` with `{digest, note}`, then the `patch-revision-request` notice, then a `POST .../subagents/:id/message` whose message contains the note.
- **Graph view:** click `swarm-view-graph` and check nodes and edges. Click a node and confirm the inspector drawer opens. Check that `swarm-view-split` shows both the list and the graph.
- Also rerun `patch-review.spec.ts` and `workspace-navigation.spec.ts`.
- **Closeout:**
  - Tick `[x] Interactive dependency graph and versioned artifact center` and `Item 16 (P4)` in `specs/multiagent-workspace/README.md`.
  - Mark item 16 `✅ … _(done)_` in `remained.md`, using the same style as item 15.
  - Commit.

### Items 17 to 20 (see `remained.md`)

Plan each one as P1..Pn first in `specs/multiagent-workspace/README.md`, then do one pass per commit.

- **17:** Approval inbox, live budget dashboard and responsive controls. Don't invent dollar limits; use only recorded usage and cost data.
- **18:** Reusable teams, mixed-model routing and selective re-execution.
- **19:** Direct, Auto and Swarm workload benchmarks. Use deterministic fixtures only. Live evaluation is gated on `backend/.byok-live.env`, so skip it.
- **20:** Failure, recovery, concurrency, spending and browser acceptance matrix (Playwright plus chaos tests).
- **Item 21 (R1/T24):** stays blocked.

When all executable work is done, report a verified summary with exact test counts. Ask before pushing.

## 6. Known non-blocking issues already logged (don't fix unless asked)

All are listed under `Known issues` in `specs/multiagent-workspace/README.md`. They include:

- The workspace sessions list reads 200 rows before filtering.
- A pending permission prompt marks sibling agents as awaiting approval.
- `ChatWindow` splits attempt-history keys on `:`.
- The Branch handler has no `catch`.
- The Branch button shows in draft chats.

## 7. Useful facts and gotchas

- The mock-auth E2E user ID is `e2e-sara-mobile-user`. The dev server runs on `127.0.0.1:4173` and Playwright starts it.
- In tests, the model catalog ID is `claude-sonnet-5.5`; the upstream ID is `claude-sonnet-5-5`.
- `exactOptionalPropertyTypes` is on. Don't spread `{ field: undefined }`; destructure the field out instead.
- Valid `ChatSwarmPhase` values: `planning`, `spawning`, `deliberating`, `handoffs`, `verifying`, `synthesizing`, `completed`, `failed`, `cancelled`.
- `PatchReviewCard` hides "Request revision" once any file is applied. Its test fixture `makeSamplePatch` has `appliedFiles: ["src/app.ts"]` by default, so override it with `appliedFiles: []`.
- Pure helpers live in `frontend/src/features/chat/state/` (`workspaceNavigation.ts`, `patchRevision.ts`, `swarmGraph.ts`). A `.tsx` file that exports non-components triggers a react-refresh lint warning.
- Backend patch storage is `backend/src/domains/chat/application/subagentPatchPreview.ts`, which writes `subagent-exports/<id>/preview.json` under the conversation sandbox.
