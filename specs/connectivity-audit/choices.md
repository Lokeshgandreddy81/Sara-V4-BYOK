# Audit Decisions

## 2026-12-18 — Scope and definition of “working”

- **Decision:** Audit repository-owned paths from catalog and user setup through persisted credentials/state and execution/use, with unit/integration checks and live provider availability treated separately.
- **Rationale:** External services, tenant approvals, and user credentials cannot be guaranteed from a source audit. The repository can still be checked for valid flows, secure handling, consistent contracts, and deterministic failure behavior.
- **Owner:** Coordinator

## 2026-12-18 — Work isolation

- **Decision:** Run connector, plugin, and provider audits in separate worktrees with disjoint implementation scopes; integrate after handoffs.
- **Rationale:** The repository requires isolated worktrees for concurrent work and disjoint ownership.
- **Owner:** Coordinator

## 2026-12-18 — Retired provider and Perplexity model listing

- **Decision:** Mark GitHub Models retired and remove it from active connection/model selection while retaining the legacy provider ID and a visible remove-key path for existing accounts. Reject new credentials, verification, and chat routing for that retired provider.
- **Rationale:** GitHub's current documentation says GitHub Models inference and BYOK ended July 30, 2026. Removing the ID outright would orphan existing encrypted credentials and prevent a supported deletion path.
- **Decision:** Point Perplexity's live model-list check at its documented `/v1/models` path and verify that discovered model IDs remain usable through Sara's existing provider chat path before claiming discovery works.
- **Rationale:** Current Perplexity docs document `GET https://api.perplexity.ai/v1/models`; the current code requests `/models`. This endpoint is currently described for Agent API, so compatibility with Sara's chat route must be checked and represented honestly.
- **Sources checked:** [GitHub Models retirement notice](https://docs.github.com/en/github-models), [Perplexity List Models reference](https://docs.perplexity.ai/api-reference/models-get), and [Perplexity Sonar migration guidance](https://docs.perplexity.ai/docs/agent-api/migrate-from-sonar/overview).
- **Owner:** Coordinator; implemented by T3 provider audit worker

## 2026-12-18 — Perplexity model discovery semantics

- **Decision:** Query Perplexity's documented `/v1/models` Agent API path. Treat listed IDs as Agent API discovery only; do not add them as Sara chat choices from the list alone. The existing per-model response test checks compatibility with Sara's chat-completions route.
- **Rationale:** The current Perplexity adapter uses the chat-completions route, while the model list describes the Agent API.
- **Owner:** Coordinator, implemented by T3 provider audit worker
