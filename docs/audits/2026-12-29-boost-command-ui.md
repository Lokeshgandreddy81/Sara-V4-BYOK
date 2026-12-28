# Brutal Audit: `/boost` Deep Reasoning & Verification UI (2026-12-29)

## Scope

Upgrade Sara V4’s `/boost` slash command across inline composer prefix, user bubble, thread title, explicit `boostMode` contract, and a structured open-canvas verification brief (`sara-boost-brief`) — using Sara’s calm OKLCH editorial language (matching `/grill-me`, `/learn`, `/teachback`, `/practice`, `/debug`, and `/review`) with zero new DB tables or dependencies.

---

## External SOTA Benchmark

| Product | Shipped Pattern | Key UX Lesson |
|---|---|---|
| **OpenAI o3 / o3-pro** | Explicit `reasoning_effort` (`high`) with concise summarized trace rather than raw token walls (`openai.com`). | Keep `/boost` transparent about elevated effort while summarizing key conclusions cleanly. |
| **Claude Extended Thinking** | Collapsible reasoning inspection separated cleanly from the final answer (`futureagi.com`). | Separate the final verdict, assumptions, and verification checks from raw reasoning prose. |
| **Gemini Deep Think** | Structured verification loops checking intermediate conclusions against constraints before finalizing (`google.com`). | Surface explicit pass/caution/unknown verification checks + confidence level so users trust *why* an answer holds. |

---

## Sara V4 Current-State Audit (Codebase Evidence)

| ID | Gap / Failure Mode | Severity | Evidence |
|---|---|---|---|
| **B1** | **Raw system-prompt boilerplate leaks into composer & user bubble:** Selecting `/boost` dumps `"Think deeply, plan strategically, and rigorously verify every step before concluding:\n"` into the textarea and transcript. | **P0** | `slashCommandDirectives.ts:39`, `ChatInput.tsx` |
| **B2** | **No inline mode prefix or `/boost ` lift:** Missing `[Zap] boost \|` inline framing, `Backspace` exit, and clean `Boost` user badge. | **P0** | `ChatInput.tsx`, `ChatMessages.tsx` |
| **B3** | **Implicit string-only backend flag:** `ChatRequestSchema` has no `boostMode?: boolean`, relying only on regex matching. | **P1** | `packages/contracts/src/schemas/index.ts`, `chat.service.ts:674` |
| **B4** | **No structured verification/confidence summary card:** Deep-thinking answers arrive as flat prose walls without scannable checks, key assumptions, or confidence signaling. | **P1** | `chat.service.ts:648` |
| **B5** | **Auto thread title retains `/boost ` prefix:** Sidebar/header titles should display clean user intent. | **P1** | `chatRunExecutor.ts` |
| **B6** | **Always-on hidden multi-sample consensus (3x–5x token cost):** Auto-voting across models on every `/boost` turn. | **Reject** | Multiplies BYOK API spend unpredictably without user opt-in; explicit single-run verification brief delivers high signal at 1x cost. |

---

## Security & Resilience Notes

1. **Zero new DB tables or endpoints:** Uses an optional fenced ```` ```sara-boost-brief ```` block with graceful markdown fallback.
2. **Backward compatibility:** Legacy `/boost` prompts and boilerplate prefix stay recognized server-side.
3. **Core Wedge aligned:** Strengthens BYOK multi-provider reasoning ergonomics (`AGENTS.md` Rule 13).
