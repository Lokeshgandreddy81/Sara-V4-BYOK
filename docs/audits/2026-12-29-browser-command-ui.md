# Brutal Audit: `/browser` Agent Run & Research UI (2026-12-29)

## Scope

Upgrade Sara V4’s `/browser` slash command (plus `/browse` typed alias) across inline composer prefix, user bubble, thread title, explicit `browserMode` contract, and a structured open-canvas browser run summary card (`sara-browser-brief`) — using Sara’s calm OKLCH editorial language with zero new DB tables or dependencies.

---

## External SOTA Benchmark

| Product | Shipped Pattern | Key UX Lesson |
|---|---|---|
| **Perplexity Comet** | Grounded source citations with clean clickable URLs alongside synthesized multi-tab findings (`perplexity.ai`). | Surface safe, clickable visited sources separately from prose with clear hostname cues. |
| **OpenAI Operator / CUA** | Scannable action trace + explicit completion/blocked status (`openai.com`). | Show a crisp status (`Completed` / `Partial` / `Blocked`) and concise list of actions taken. |
| **Claude Computer Use** | Clear separation of UI actions from user-facing conclusions, surfacing login/CAPTCHA blocks cleanly (`ayautomate.com`). | Report blocks transparently without silent retries or noisy raw logs. |

---

## Sara V4 Current-State Audit (Codebase Evidence)

| ID | Gap / Failure Mode | Severity | Evidence |
|---|---|---|---|
| **W1** | **Raw system-prompt boilerplate leaks into composer & user bubble:** Selecting `/browser` dumps `"Use web/browser tools to complete this task:\n"` into the textarea and transcript. | **P0** | `slashCommandDirectives.ts:34`, `ChatInput.tsx` |
| **W2** | **No inline mode prefix or `/browse` alias:** Missing `[Globe] browser \|` inline framing, `Backspace` exit, clean `Browser` user badge, and `/browse ` alias support. | **P0** | `ChatInput.tsx`, `ChatMessages.tsx` |
| **W3** | **Implicit string-only backend flag:** `ChatRequestSchema` lacks `browserMode?: boolean`, relying only on regex matching. | **P1** | `packages/contracts/src/schemas/index.ts`, `chat.service.ts:751` |
| **W4** | **No structured run/source card:** Web task replies return plain text without grouped visited sources, action steps, or blocked/completed state. | **P1** | `chat.service.ts:614` |
| **W5** | **Auto thread title retains `/browser ` or `/browse ` prefix:** Sidebar/header titles should show clean task intent. | **P1** | `chatRunExecutor.ts` |
| **W6** | **Embedded live remote cloud browser stream:** Provisioning per-user remote browser VMs inside chat. | **Scale-Gated** | Heavy infra/security cost outside Sara’s current ~400-user stage; defer behind retention triggers. |

---

## Security & Resilience Notes

1. **Strict URL scheme allowlist:** `browserParser.ts` only permits `https:` and `http:` links (stripping `javascript:`, `data:`, etc.) and renders anchors with `target="_blank" rel="noopener noreferrer"`.
2. **Zero new DB tables or endpoints:** Uses an optional fenced ```` ```sara-browser-brief ```` block with graceful markdown fallback.
3. **Backward compatibility:** Legacy `/browser` prompts and boilerplate prefix stay recognized server-side.
