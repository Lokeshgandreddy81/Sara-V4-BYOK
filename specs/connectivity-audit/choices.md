# Audit Decisions

## 2026-12-18 — Scope and definition of “working”

- **Decision:** Audit repository-owned paths from catalog and user setup through persisted credentials/state and execution/use, with unit/integration checks and live provider availability treated separately.
- **Rationale:** External services, tenant approvals, and user credentials cannot be guaranteed from a source audit. The repository can still be checked for valid flows, secure handling, consistent contracts, and deterministic failure behavior.
- **Owner:** Coordinator

## 2026-12-18 — Work isolation

- **Decision:** Run connector, plugin, and provider audits in separate worktrees with disjoint implementation scopes; integrate after handoffs.
- **Rationale:** The repository requires isolated worktrees for concurrent work and disjoint ownership.
- **Owner:** Coordinator
