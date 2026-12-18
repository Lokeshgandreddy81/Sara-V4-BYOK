# Connectors, Plugins, and Providers Audit

## Goal

Establish whether the shipped connector, plugin, and model-provider paths work end to end; identify and fix confirmed defects; record limits and verification evidence. “Perfectly working” is evaluated against repository behavior and testable contracts, not a claim that every third-party service is currently reachable.

## Tasks

### T1 — Connector paths

- **Owner:** connector audit worker
- **Branch / Worktree:** `codex/audit-connectors` / `/tmp/sara-connectivity-audit-connectors` (base: `codex/connectivity-audit`)
- **Status:** `done`
- **Objective:** Audit connector catalog, setup/authentication, persistence, API routes, and chat use for correctness and security.
- **Allowed write scope:** `packages/contracts/src/types/connectorCatalog.ts`, `packages/contracts/src/types/connectors.ts`, `backend/src/domains/credentials/application/mcpOAuth.ts`, `backend/src/domains/credentials/application/oauthState.ts`, `backend/src/domains/credentials/http/connector.controller.ts`, `backend/src/domains/credentials/http/connector.routes.ts`, connector-specific files in `backend/src/domains/chat/application/`, `frontend/src/features/customize/services/connectorStore.ts`, connector-specific components in `frontend/src/features/customize/components/`, and their owning tests. `connectorVault.ts` and plugin behavior in shared controllers are read-only; report cross-scope issues.
- **Dependencies:** None; read-only use of the plugin catalog is allowed.
- **Constraints:** Do not touch provider or plugin implementation; preserve auth-derived identity and credential secrecy.
- **Definition of Done:** Map the user-visible connector flow; inspect relevant implementation and tests; report exact defects or confirm no blocking defect; fix confirmed defects in scope; run owning checks and root typecheck.

### T2 — Plugin paths

- **Owner:** plugin audit worker
- **Branch / Worktree:** `codex/audit-plugins` / `/tmp/sara-connectivity-audit-plugins` (base: `codex/connectivity-audit`)
- **Status:** `done`
- **Objective:** Audit plugin catalog, install/state flow, prompt instructions, and connector dependency handling.
- **Allowed write scope:** `packages/contracts/src/types/pluginCatalog.ts`, `frontend/src/features/plugins/`, and their owning tests. Backend plugin instruction composition in `backend/src/domains/credentials/application/connectorVault.ts` and `requestCredential.ts` is read-only; report cross-scope issues.
- **Dependencies:** None; treat connector APIs as read-only contracts.
- **Constraints:** Do not touch connector or provider implementation; plugins remain curated instructions and connector references, not executable code.
- **Definition of Done:** Map plugin install/use flow; inspect relevant implementation and tests; report exact defects or confirm no blocking defect; fix confirmed defects in scope; run owning checks and root typecheck.

### T3 — Model-provider paths

- **Owner:** provider audit worker
- **Branch / Worktree:** `codex/audit-providers` / `/tmp/sara-connectivity-audit-providers` (base: `codex/connectivity-audit`)
- **Status:** `done`
- **Objective:** Audit provider catalog, credential entry/storage, OAuth sign-in, model routing, provider adapters, and failure handling.
- **Allowed write scope:** `packages/contracts/src/types/models.ts` and its owning tests; provider-related files in `backend/src/domains/chat/providers/` and `backend/src/domains/chat/application/`; `backend/src/domains/credentials/application/providerOAuth.ts`; `backend/src/domains/credentials/http/providerOAuth.controller.ts`; `backend/src/domains/credentials/http/credential.controller.ts`; provider-related files in `frontend/src/features/customize/`; `frontend/src/features/chat/components/ModelCatalogModal.tsx` and its owning tests. The coordinator expanded scope to cover retirement handling and legacy-key removal for GitHub Models.
- **Dependencies:** None.
- **Constraints:** Do not touch connector or plugin implementation; preserve authenticated identity, secret handling, and provider routing contracts.
- **Definition of Done:** Map provider key/sign-in-to-chat flow; inspect relevant implementation and tests; report exact defects or confirm no blocking defect; fix confirmed defects in scope; run owning checks and root typecheck.

### T4 — Independent verification and aggregate gates

- **Owner:** Coordinator; independent verifier assigned after T1–T3
- **Status:** `done` — final independent result `PASS_WITH_KNOWN_ISSUES` after Round 2.
- **Objective:** Review worker handoffs, inspect integrated diffs, run repository gates, and record blocking/non-blocking findings.
- **Allowed write scope:** This audit record only, except coordinator integration fixes explicitly recorded in the relevant task scope.
- **Dependencies:** T1, T2, T3.
- **Definition of Done:** Verify each handoff against its task definition; run required root gates; record results and known issues.

### T5 — Connector OAuth replacement regression

- **Owner:** Coordinator
- **Status:** `done`
- **Objective:** Restore the connected own-OAuth-app replacement flow exposed by the connector browser suite and align directory assertions with the current UI.
- **Allowed write scope:** `frontend/src/features/customize/components/ConnectorsPanel.tsx`, `frontend/e2e/connectors-panel.spec.ts`, and this audit record.
- **Dependencies:** T1.
- **Constraints:** Keep the existing OAuth server and credentials usable until replacement sign-in succeeds; send replacement credentials only through the existing OAuth start flow.
- **Definition of Done:** Connected own-app connectors expose an explicit replacement action; the form submits the replacement client; current directory/filter behavior is covered; focused Chromium and WebKit connector tests pass.

### T6a — Clear existing formatting gate failures

- **Owner:** Formatting gate worker
- **Branch / Worktree:** `codex/connectivity-format-gate` / `/tmp/sara-connectivity-format-gate` (base: `codex/connectivity-audit`)
- **Status:** `done` (integrated as `bcf5ed06`; worker commit `7318310c`)
- **Objective:** Apply repository Prettier formatting to the 11 existing files that fail `npm run format:check`, excluding the roadmap component assigned to T6b.
- **Allowed write scope:** `backend/src/domains/chat/application/knowledgeBlockTools.ts`, `backend/src/domains/chat/application/knowledgeGroundingTools.ts`, `backend/src/domains/chat/application/subagentExecutor.ts`, `frontend/src/app/theme/ColorThemePicker.tsx`, `frontend/src/features/benchmarks/components/comparator/WorkloadCostEstimator.tsx`, `frontend/src/features/benchmarks/components/EmbeddableBenchmarkBoard.tsx`, `frontend/src/features/chapters/components/ChapterChatPanel.tsx`, `frontend/src/features/chat/components/ChatWindow.tsx`, `frontend/src/features/chat/components/RightWorkspacePanel.tsx`, `frontend/src/features/roadmaps/components/WorkspaceRoadmapPanel.tsx`, `specs/chapter-separation-quality/README.md`.
- **Dependencies:** None; T6b owns the excluded roadmap component.
- **Constraints:** Formatting only; preserve runtime behavior and do not touch other files.
- **Definition of Done:** All 11 files pass Prettier and no other file changes are included.

### T6b — Fix the remaining global lint gate errors

- **Owner:** Coordinator
- **Status:** `done`
- **Objective:** Move the two conditional `useMemo` calls in the roadmap block above its early returns so React hook order is stable on every render.
- **Allowed write scope:** `frontend/src/features/roadmaps/components/EmbeddableRoadmapBlock.tsx`.
- **Dependencies:** Independent of T6a; the two tasks have disjoint write scope.
- **Constraints:** Preserve rendering and memo dependencies; do not change unrelated roadmap behavior.
- **Definition of Done:** The file passes Prettier and targeted lint with zero errors; root lint reports no errors.

### T7 — Exclude retired providers from team-preset routing

- **Owner:** Provider audit worker
- **Branch / Worktree:** `codex/audit-team-preset-retirement` / `/tmp/sara-team-preset-retirement` (base: `codex/connectivity-audit`)
- **Status:** `done` (integrated as `ab2beb1a`; worker commit `b2b25202`)
- **Objective:** Close the GitHub Models retirement bypass in new and edited team-preset routes while keeping saved legacy preset data readable.
- **Allowed write scope:** `frontend/src/features/chat/state/teamPresets.ts`, `frontend/src/features/chat/state/teamPresets.test.ts`, `frontend/src/features/chat/components/TeamPresetPanel.tsx`, `frontend/src/features/chat/components/TeamPresetPanel.test.ts`.
- **Dependencies:** T3 provider retirement handling (integrated at `5c3a5f8a`).
- **Constraints:** Use the existing retired-provider policy; do not change provider retirement behavior or introduce new chat routes. Preserve legacy preset values for display, but prevent new saves from using a retired provider.
- **Definition of Done:** New provider choices omit retired providers; building a request with a retained legacy retired route returns a clear error; legacy routes are visibly marked; focused team-preset tests and root typecheck pass.

### T8 — Integrate the verified audit into main

- **Owner:** Coordinator
- **Status:** `done` — local `main` fast-forwarded to the audit closeout tree at `c9a64a55`.
- **Objective:** Fast-forward local `main` to the independently verified audit branch after confirming the fetched main has no diverging commits.
- **Allowed write scope:** Git branch reference plus this audit record.
- **Dependencies:** T4 final verification (`PASS_WITH_KNOWN_ISSUES`).
- **Constraints:** Preserve the verified tree and existing untracked cache directories.
- **Definition of Done:** Local `main` points to the audit closeout commit; the working tree has no tracked changes; the final tree matches the verified commit.

## Status

Audit tasks are underway on `codex/connectivity-audit`. Existing untracked `.cache/` and `backend/.cache/` entries were present before work and are preserved.

- **T1:** Done; MCP OAuth response bodies are now bounded and cancelled on overflow (`ebb9e27c`, source commit `a8c7c450`).
- **T2:** Done; plugin list writes refresh after failed initial load (`7e354ca2`, source commit `9b8abb03`).
- **T3:** Done; GitHub retirement (`5c3a5f8a`) and Perplexity Agent API discovery (`6d63e931`) are integrated. Legacy GitHub keys remain visible/removable; Agent API model IDs are not presented as chat-compatible. Focused suites passed (GitHub: backend 110/110, frontend 27/27, contracts 14/14; Perplexity: controller 17/17, model modal 11/11, contracts 14/14).
- **T5:** Done; the own OAuth app replacement flow and current directory assertions pass focused Chromium/WebKit verification (12/12).
- **T6a/T6b:** Done; the 11 existing formatting failures were corrected in commit `bcf5ed06`, and the two conditional hook errors were fixed in `5311fbff`.
- **T7:** Done; new team-preset routes use active providers, and legacy retired routes are labeled and blocked from saving until reassigned (`ab2beb1a`, source commit `b2b25202`).

## Verification

- `npm run typecheck` — PASS (contracts, backend, frontend).
- `npm test` — PASS: 2,502 passed, 0 failed, 1 skipped (the skipped live-provider test requires `ANTHROPIC_API_KEY`).
- `npm run build` — PASS; existing dynamic-import and chunk-size warnings remain.
- Focused Playwright connector/composer suites — PASS, 12/12 across Chromium and WebKit.
- T7 focused team-preset suites — PASS, 11/11 (state 6/6, panel 5/5).
- `npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`, and `npm run audit:secrets` — PASS.
- `npm run format:check` — PASS.
- `npm run lint` — PASS, 0 errors and 230 warnings. The conditional-hook errors in `EmbeddableRoadmapBlock.tsx` are fixed; other warnings remain.
- Final independent verification found no blocking connector, plugin, or provider defects. The verifier confirmed T7 closes the retired-provider team-preset bypass. It also reported one non-blocking copy issue: the initial OAuth form's JavaScript string renders literal `&rsquo;`; per Rule 11 it is recorded below and was not changed during rework.

## Known Issues

- Non-blocking: `frontend/src/features/customize/components/ConnectorsPanel.tsx` renders literal `&rsquo;` in the initial OAuth setup message because the entity is inside a JavaScript string.
- Non-blocking: ESLint reports 230 warnings across the repository; no lint errors remain.
- Non-blocking: the production build reports existing dynamic-import and large-chunk warnings.
- The full 208-test Playwright matrix was not completed; the focused connector/composer suite passed 12/12 in Chromium and WebKit.
- Legacy saved team presets keep their retired GitHub Models routing visible, but users must reassign the provider to run the team again and save edits.
- Live OAuth/provider sign-in against every vendor is not verifiable without vendor accounts, user credentials, and any required app approvals; the repository-owned flows are covered by deterministic tests.
