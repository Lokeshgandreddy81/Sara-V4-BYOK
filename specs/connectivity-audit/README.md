# Connectors, Plugins, and Providers Audit

## Goal

Establish whether the shipped connector, plugin, and model-provider paths work end to end; identify and fix confirmed defects; record limits and verification evidence. “Perfectly working” is evaluated against repository behavior and testable contracts, not a claim that every third-party service is currently reachable.

## Tasks

### T1 — Connector paths

- **Owner:** connector audit worker
- **Branch / Worktree:** `codex/audit-connectors` / `/tmp/sara-connectivity-audit-connectors` (base: `codex/connectivity-audit`)
- **Status:** `in_progress`
- **Objective:** Audit connector catalog, setup/authentication, persistence, API routes, and chat use for correctness and security.
- **Allowed write scope:** `packages/contracts/src/types/connectorCatalog.ts`, `packages/contracts/src/types/connectors.ts`, `backend/src/domains/credentials/application/mcpOAuth.ts`, `backend/src/domains/credentials/application/oauthState.ts`, `backend/src/domains/credentials/http/connector.controller.ts`, `backend/src/domains/credentials/http/connector.routes.ts`, connector-specific files in `backend/src/domains/chat/application/`, `frontend/src/features/customize/services/connectorStore.ts`, connector-specific components in `frontend/src/features/customize/components/`, and their owning tests. `connectorVault.ts` and plugin behavior in shared controllers are read-only; report cross-scope issues.
- **Dependencies:** None; read-only use of the plugin catalog is allowed.
- **Constraints:** Do not touch provider or plugin implementation; preserve auth-derived identity and credential secrecy.
- **Definition of Done:** Map the user-visible connector flow; inspect relevant implementation and tests; report exact defects or confirm no blocking defect; fix confirmed defects in scope; run owning checks and root typecheck.

### T2 — Plugin paths

- **Owner:** plugin audit worker
- **Branch / Worktree:** `codex/audit-plugins` / `/tmp/sara-connectivity-audit-plugins` (base: `codex/connectivity-audit`)
- **Status:** `in_progress`
- **Objective:** Audit plugin catalog, install/state flow, prompt instructions, and connector dependency handling.
- **Allowed write scope:** `packages/contracts/src/types/pluginCatalog.ts`, `frontend/src/features/plugins/`, and their owning tests. Backend plugin instruction composition in `backend/src/domains/credentials/application/connectorVault.ts` and `requestCredential.ts` is read-only; report cross-scope issues.
- **Dependencies:** None; treat connector APIs as read-only contracts.
- **Constraints:** Do not touch connector or provider implementation; plugins remain curated instructions and connector references, not executable code.
- **Definition of Done:** Map plugin install/use flow; inspect relevant implementation and tests; report exact defects or confirm no blocking defect; fix confirmed defects in scope; run owning checks and root typecheck.

### T3 — Model-provider paths

- **Owner:** provider audit worker
- **Branch / Worktree:** `codex/audit-providers` / `/tmp/sara-connectivity-audit-providers` (base: `codex/connectivity-audit`)
- **Status:** `in_progress`
- **Objective:** Audit provider catalog, credential entry/storage, OAuth sign-in, model routing, provider adapters, and failure handling.
- **Allowed write scope:** `packages/contracts/src/types/models.ts` and its owning tests; provider-related files in `backend/src/domains/chat/providers/` and `backend/src/domains/chat/application/`; `backend/src/domains/credentials/application/providerOAuth.ts`; `backend/src/domains/credentials/http/providerOAuth.controller.ts`; `backend/src/domains/credentials/http/credential.controller.ts`; provider-related files in `frontend/src/features/customize/`; `frontend/src/features/chat/components/ModelCatalogModal.tsx` and its owning tests. The coordinator expanded scope to cover retirement handling and legacy-key removal for GitHub Models.
- **Dependencies:** None.
- **Constraints:** Do not touch connector or plugin implementation; preserve authenticated identity, secret handling, and provider routing contracts.
- **Definition of Done:** Map provider key/sign-in-to-chat flow; inspect relevant implementation and tests; report exact defects or confirm no blocking defect; fix confirmed defects in scope; run owning checks and root typecheck.

### T4 — Independent verification and aggregate gates

- **Owner:** Coordinator; independent verifier assigned after T1–T3
- **Status:** `queued`
- **Objective:** Review worker handoffs, inspect integrated diffs, run repository gates, and record blocking/non-blocking findings.
- **Allowed write scope:** This audit record only, except coordinator integration fixes explicitly recorded in the relevant task scope.
- **Dependencies:** T1, T2, T3.
- **Definition of Done:** Verify each handoff against its task definition; run required root gates; record results and known issues.

## Status

Audit tasks are underway on `codex/connectivity-audit`. Existing untracked `.cache/` and `backend/.cache/` entries were present before work and are preserved.

- **T1:** Integrated; MCP OAuth response bodies are now bounded and cancelled on overflow (`ebb9e27c`, source commit `a8c7c450`).
- **T2:** Integrated; plugin list writes refresh after failed initial load (`7e354ca2`, source commit `9b8abb03`).
- **T3:** GitHub Models is retired from active use; legacy saved keys remain visible and removable (`5c3a5f8a`, source commit `d2a1eefe`). Perplexity discovery now uses `/v1/models` and marks results as Agent API only (`3dd425cd`, pending integration); the model picker does not present those IDs as chat-compatible. Root typecheck passed after the GitHub slice; focused provider suites passed (GitHub: backend 110/110, frontend 27/27, contracts 14/14; Perplexity: controller 17/17, model modal 11/11, contracts 14/14).

## Verification

Pending.

## Known Issues

Pending audit.
