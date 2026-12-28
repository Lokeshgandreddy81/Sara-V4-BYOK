# Brutal Audit: `/learn` Rule & Skill Capture UI (2026-12-28)

## Scope

Upgrade Sara V4’s `/learn` slash command across picker, inline composer prefix, user bubble, thread titles, and the distilled guidance review/save card — using Sara’s open-canvas design language (matching `/grill-me` Iteration 4) and wiring into existing Custom Instructions and personal Skill APIs with zero new DB tables or dependencies.

---

## External SOTA Benchmark

| Product | Shipped Pattern | Key UX Lesson |
|---|---|---|
| **Claude Code (`/learn` / `/memory`)** | Explicit draft review before writing to memory/rules; concise, imperative rules rather than chat dumps (`claude.com`). | Never silently mutate global instructions — stage an editable draft card first. |
| **Cursor (`/remember` & Rules)** | Atomic single-sentence directives with scope selection (global vs contextual) and visible token footprint (`daily.dev`, `localskills.sh`). | Show scope choice + subtle `~N tok` weight to prevent system-prompt bloat. |

---

## Sara V4 Current-State Audit (Codebase Evidence)

| ID | Gap / Failure Mode | Severity | Evidence |
|---|---|---|---|
| **L1** | **Raw system-prompt boilerplate leaks into composer & user bubble:** Selecting `/learn` dumps `"Save this correction or setup as reusable guidance for future tasks:\n"` directly into the textarea and sent transcript. | **P0** | `slashCommandDirectives.ts:38`, `ChatInput.tsx:1762` |
| **L2** | **No inline mode prefix or `/learn ` lift:** Unlike `/plan`, `/goal`, `/flashcards`, and `/grill-me`, `/learn` lacks `[icon] learn \|` inline mode styling. | **P0** | `ChatInput.tsx` |
| **L3** | **No interactive review/save card:** Backend outputs a plain prose wall; users have to manually copy-paste into Custom Instructions or Skills settings. | **P1** | `chat.service.ts:630-631` |
| **L4** | **No token-cost or target preview:** Users cannot see whether a draft saves to **Custom Instructions** (always-on) vs a **Skill** (on-demand), nor its approximate token cost before saving. | **P1** | `chatPreferencesApi.ts`, `skillsApi.ts` |
| **L5** | **No inline edit before save:** Users cannot trim/tweak the distilled rule wording inside the card before persisting. | **P1** | `ChatMessages.tsx` |
| **L6** | **Auto-generated thread title retains `/learn ` prefix:** Sidebar/header titles should display clean user intent. | **P1** | `chatRunExecutor.ts` |
| **L7** | **Background auto-extraction without user trigger:** Implicitly prompting to save rules mid-chat. | **Scale-Gated** | High noise risk for ~400 users; defer until explicit `/learn` retention justifies it. |
| **L8** | **Marketplace / shared team rule publishing:** Expanding catalog/community sharing. | **Reject (Rule 13)** | Skills Marketplace expansion is frozen per `AGENTS.md` Rule 13. |

---

## Security & Resilience Notes

1. **Explicit opt-in save:** `/learn` never writes to Custom Instructions or Skills automatically; the user must click Save inside the card.
2. **Existing APIs & bounds:** Reuses `fetchChatPreferences` + `saveChatPreferences` (4,000-char limit enforced server-side) and `createSkillFromJson` (owned by the signed-in user). No new DB migration or endpoint.
3. **Graceful markdown fallback:** If a BYOK model omits or malforms the ```` ```sara-learn-draft ```` block, the reply renders as ordinary markdown.
4. **Backward compatibility:** Legacy `/learn` text and the old boilerplate prefix stay recognized server-side.
