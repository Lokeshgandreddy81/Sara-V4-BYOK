# Brutal Audit — `/goal` Mode: OpenAI Codex Parity in Sara V4

**Date:** 2026-12-28
**Status:** Approved for P0/P1 implementation (see `specs/goal-mode-codex-parity/choices.md`)
**Trigger:** User request to make Sara's `/goal` work identically to OpenAI Codex's `/goal`.

---

## 1. External SOTA Reference (OpenAI Codex `/goal`)

Primary references reviewed:
- OpenAI Codex CLI & ChatGPT Codex `/goal` documentation (`developers.openai.com`, `openai/codex` issues/PRs):
  - **`/goal <objective>`** creates or replaces a durable, thread-scoped goal record rather than prepending English boilerplate into the user's message.
  - **Lifecycle state machine:** `active | paused | complete | blocked | budget_limited`.
  - **Lifecycle subcommands:** `/goal` (inspect status/counters), `/goal pause`, `/goal resume`, `/goal edit <text>`, `/goal clear`.
  - **Authority boundary:** User controls creation, editing, pausing, resuming, and clearing. The model may only signal status updates (`complete` / `blocked`) with verification evidence — it cannot silently clear or rewrite the user's goal.
  - **Persistence & visibility:** Goal state survives across turns and reloads, displaying objective, status, and resource counters (turns/tokens/steps) outside the chat transcript.
  - **Resource budgets:** Tracks usage across turns and transitions to `budget_limited` rather than looping indefinitely.

---

## 2. Sara V4 Current-State Audit (Evidence from Codebase)

Inspected files:
- `frontend/src/features/chat/components/slashCommandDirectives.ts`
- `frontend/src/features/chat/components/ChatInput.tsx`
- `frontend/src/features/chat/state/chatRunExecutor.ts`
- `backend/src/domains/chat/application/chat.service.ts`
- `packages/contracts/src/schemas/index.ts`

### Concrete Gaps & Failure Modes

| ID | Gap | Severity | Evidence |
|---|---|---|---|
| **G1** | **Raw boilerplate injected into user prompt:** Selecting `/goal` inserts `"Run autonomously and verify each step until this goal is completely finished:\n"` verbatim into the composer textarea and user chat bubble. | **P0** | `slashCommandDirectives.ts:34`, `ChatInput.tsx:1639` |
| **G2** | **No persistent thread goal state:** `goalMode: true` is a stateless single-turn boolean. Follow-up messages silently drop out of goal mode. | **P0** | `packages/contracts/src/schemas/index.ts:241`, `chatRunExecutor.ts:1486` |
| **G3** | **Missing lifecycle subcommands:** `/goal`, `/goal status`, `/goal pause`, `/goal resume`, `/goal edit <text>`, `/goal clear` are not supported; typing `/goal pause` sends `"Run autonomously... pause"` to the LLM and wastes tokens. | **P0** | `slashCommandDirectives.ts:165` |
| **G4** | **No persistent Goal UI above composer:** Users have zero visibility into the active objective, status, turn/token counters, or Pause/Resume/Edit/Clear actions. | **P0** | `ChatInput.tsx:2827` (only mode pills exist; no goal bar) |
| **G5** | **No cross-turn prompt continuity or budget tracking:** `GOAL_MODE_STEPS = 40` applies per request with zero turn/token accumulation or `budget_limited` stop condition. | **P1** | `chat.service.ts:1649, 2814` |
| **G6** | **No model status-report boundary:** The model has no structured way to mark a goal `complete` or `blocked` with evidence while keeping edit/clear strictly user-owned. | **P1** | `chat.service.ts:606` (prompt text only) |
| **G7** | **Unbounded autonomous background loop:** Codex CLI runs a local continuous multi-turn loop; Sara is a stateless web BYOK API with a 180s request ceiling (`CHAT_GENERATION_TIMEOUT_MS`). | **Scale-Gated** | `chat.service.ts:1648` |

---

## 3. Security & Cost Risks

1. **Prompt/state injection:** Client-supplied `goal.objective` must be Zod-validated (length-bounded, trimmed) and fenced as untrusted user data inside the system prompt.
2. **Token runaway:** A goal accumulating huge usage without a visible counter or configurable token budget risks draining a user's BYOK API key. Tracking `tokensUsed` and `turnsUsed` plus transitioning to `budget_limited` (default soft budget configurable, e.g., `250_000` tokens when set) prevents silent runaway.
3. **Subcommand token waste:** `/goal pause|resume|edit|clear|status` must execute client-side without invoking an LLM turn.
