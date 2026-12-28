# Brutal Audit: `/grill-me` Interactive Alignment UI (2026-12-28)

## Scope

Upgrade Sara V4’s `/grill-me` flow across composer entry, user transcript, active interview turns, session status bar, and completion handoff to match Sara’s shipped `/plan`, `/goal`, and `/flashcards` patterns and current SOTA agentic interview UX.

---

## External SOTA Benchmark (Primary Patterns)

| Product | Shipped Pattern | Key UX Lesson |
|---|---|---|
| **Claude Code (`AskUserQuestion`)** | Structured multiple-choice prompts with opinionated options, an `"Other / Custom"` escape hatch, and spec compilation before execution (`claude.com`, `atcyrus.com`). | Avoid open-ended prose interrogation; concrete choices + escape hatch dramatically cut cognitive load. |
| **OpenAI Codex CLI (`/plan` + `ask_user_question`)** | Read-only planning lock (`Shift+Tab` / `/plan`), structured step-by-step question cards with inline trade-offs and keyboard selection (`github.com/openai/codex`, `openai.com`). | Keep interviews keyboard-first, sequential, and strictly read-only until sign-off. |
| **Cursor Plan Mode** | Clear mode prefix, targeted clarifying questions before drafting a reviewable plan artifact, explicit `"Build"` handoff (`cursor.com`). | Close discovery with a structured, editable artifact and a one-click transition into planning/execution. |

---

## Sara V4 Current-State Audit (Codebase Evidence)

| ID | Gap / Failure Mode | Severity | Evidence |
|---|---|---|---|
| **G1** | **Raw system-prompt boilerplate leaks into composer & user bubble:** Selecting `/grill-me` inserts `"Interview me with focused questions to align on requirements and edge cases before planning:\n"` verbatim into the editable textarea and sent chat transcript. | **P0** | `frontend/src/features/chat/components/slashCommandDirectives.ts:35`, `ChatInput.tsx:1762` |
| **G2** | **No inline mode prefix or `/grill-me ` lift:** Unlike `/plan`, `/goal`, and `/flashcards`, `/grill-me` has no `[icon] grill-me \|` inline prefix and manual `/grill-me ` typing stays raw text. | **P0** | `frontend/src/features/chat/components/ChatInput.tsx:3317-3433` |
| **G3** | **No structured question surface:** Backend instructs one question at a time with a recommended answer, yet users see a plain markdown paragraph and must manually type `"A"` / `"accept recommended"` every turn. | **P1** | `backend/src/domains/chat/application/chat.service.ts:617-619` |
| **G4** | **No persistent session bar or progress indicator:** Unlike `GoalStatusBar`, `/grill-me` gives zero visibility into topic, questions answered vs remaining, or quick exit/`Draft /plan`. | **P1** | `frontend/src/features/chat/components/GoalStatusBar.tsx` |
| **G5** | **No structured Alignment Brief handoff into `/plan`:** Decisions stay buried across prose chat turns with no copyable summary, per-decision re-open, or one-click transition into `/plan`. | **P1** | `frontend/src/features/chat/components/ChatMessages.tsx` |
| **G6** | **Minor copy density & inconsistency:** Picker subtitle is slightly dense at 382px (prior `N1`) and `KeyboardShortcutsModal.tsx` ends with a period unlike neighboring slash commands. | **P1** | `composerAutocomplete.ts:427`, `KeyboardShortcutsModal.tsx:45` |
| **G7** | **Right-side live Decision Brief dock:** Optional 3-pane dock (`lab_dock` pattern) to review prior decisions mid-interview. | **Scale-Gated** | Requires real usage signal showing users re-open earlier answers mid-session. |
| **G8** | **Quick/Deep preset DB persistence & project memory sync:** Persisting interview depth presets or briefs across threads. | **Scale-Gated** | Adds schema/migration overhead before retention justifies it. |
| **G9** | **Full-screen wizard modal or multi-question form dump:** Breaks conversational context and violates the one-question-at-a-time promise. | **Reject** | Anti-pattern vs Claude Code / Codex / Sara’s core chat flow. |

---

## Security & Resilience Notes

1. **Zero new DB tables or migrations:** Structured question/brief payloads ride inside fenced ```` ```sara-grill-question ```` / ```` ```sara-grill-brief ```` blocks inside assistant messages, validated strictly on the client with bounded lengths and safe plain-text rendering (no `dangerouslySetInnerHTML`).
2. **Graceful markdown fallback:** If a BYOK model omits or malforms the JSON block, the message renders as ordinary markdown without crashing or hiding content.
3. **Backward compatibility:** Existing `/grill-me` messages and the legacy boilerplate prefix continue to trigger `grillMeMode` server-side.
4. **Read-only lock preserved:** `grillMeMode` remains strictly read-only (`swarmMode: "plan"`) until the user explicitly moves to planning/execution.
