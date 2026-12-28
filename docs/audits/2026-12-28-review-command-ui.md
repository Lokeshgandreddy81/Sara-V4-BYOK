# Brutal Audit: `/review` Structured Code Review UI (2026-12-28)

## Scope

Upgrade Sara V4’s `/review` slash command across picker, inline composer prefix, user bubble, thread titles, and a structured open-canvas review card (`sara-review-report`) with severity filtering, verdict banner, dismiss/mark-fixed state, and 1-click follow-up actions — using Sara’s calm OKLCH editorial language (matching `/grill-me`, `/learn`, `/teachback`, `/practice`, and `/debug`) with zero new DB tables or dependencies.

---

## External SOTA Benchmark

| Product | Shipped Pattern | Key UX Lesson |
|---|---|---|
| **GitHub Copilot Code Review** | Repository-level severity filters (*All*, *Medium & high*, *High only*) to prevent nitpicks burying real risks (`github.com`). | Severity filter tabs directly inside the review card reduce notification fatigue immediately. |
| **Cursor Bugbot** | Low-noise focus on logic/security flaws with targeted *Autofix* handoff actions (`cursor.com`). | Surface *Blocking* / *High* findings cleanly with concrete file/line location and a 1-click *"Fix in chat"* prompt handoff. |
| **Claude Code Review** | Multi-agent verification eliminating duplicate/weak findings, grouped by severity with concise verdicts (`baz.ai`). | Pair a single editorial verdict headline (`Approve` / `Approve with notes` / `Changes requested`) with scannable, collapsible findings and dismissible triage state. |

---

## Sara V4 Current-State Audit (Codebase Evidence)

| ID | Gap / Failure Mode | Severity | Evidence |
|---|---|---|---|
| **R1** | **Raw system-prompt boilerplate leaks into composer & user bubble:** Selecting `/review` dumps `"Review the recent changes for bugs, edge cases, security issues, and code quality:\n"` directly into the textarea and sent transcript. | **P0** | `slashCommandDirectives.ts:40`, `ChatInput.tsx` |
| **R2** | **No inline mode prefix or `/review ` lift:** Unlike `/plan`, `/goal`, `/flashcards`, `/grill-me`, `/learn`, `/teachback`, `/practice`, and `/debug`, `/review` lacks `[FileCheck2] review \|` inline composer framing. | **P0** | `ChatInput.tsx` |
| **R3** | **Unstructured prose wall instead of triageable findings card:** Backend sends no structured review instruction, so findings arrive as inconsistent markdown bullets without severity filters, counts, verdict, or per-finding actions. | **P1** | `chat.service.ts` |
| **R4** | **No severity filtering or triage state:** Users cannot isolate `Blocking` / `Warning` findings or check off / dismiss addressed items inside the review report. | **P1** | `ChatMessages.tsx` |
| **R5** | **No 1-click follow-up handoff:** Fixing a surfaced issue requires manually copying the finding text and writing a follow-up prompt. | **P1** | `ChatMessages.tsx` |
| **R6** | **Auto-generated thread title retains `/review ` prefix:** Sidebar/header titles should display clean review intent. | **P1** | `chatRunExecutor.ts` |
| **R7** | **GitHub/GitLab webhook PR bot & auto-commenting:** External SCM CI integration. | **Scale-Gated** | Heavy auth/webhook surface outside single-workspace Sara V4 scope; defer until requested with repo-hosting retention metrics. |
| **R8** | **Multi-agent automated review swarm on every message:** Background review fleet multiplying token cost for BYOK users. | **Reject** | Violates BYOK cost predictability; explicit `/review` keeps token spend user-controlled. |

---

## Security & Resilience Notes

1. **Zero new DB tables or endpoints:** Uses an optional fenced ```` ```sara-review-report ```` JSON block inside normal assistant messages — zero migration risk.
2. **Graceful markdown fallback:** If a BYOK model omits or malforms the JSON fence, the response renders cleanly as ordinary markdown.
3. **Backward compatibility:** Legacy `/review` text and the old boilerplate prefix stay recognized server-side.
4. **No frozen surfaces touched:** Strictly inside core BYOK chat/review workflow (`AGENTS.md` Rule 13).
