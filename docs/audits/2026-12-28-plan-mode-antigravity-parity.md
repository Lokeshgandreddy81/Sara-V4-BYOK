# Brutal Audit: `/plan` Composer Parity with Google Antigravity (2026-12-28)

## Scope

Upgrade Sara's `/plan` composer interaction to match Google Antigravity's inline plan mode prefix and keyboard ergonomics, keeping Sara's existing read-only planning backend (`swarmMode: "plan"`).

## Findings vs. Shipped SOTA (Google Antigravity)

- **P1 — Raw boilerplate pasted into composer (`ChatInput.tsx`):** Selecting `/plan` currently dumps `"Create a step-by-step plan with checkpoints and wait for approval before executing:\n"` directly into the textarea instead of Antigravity's clean inline `[icon] plan |` mode prefix.
- **P1 — Missing `Shift+Tab` composer mode toggle:** Antigravity lets users cycle into/out of `plan` mode via `Shift+Tab` inside the composer without wiping their draft. Sara currently offers no keyboard shortcut.
- **P2 — Typing `/plan ` does not lift into mode prefix:** Users typing `/plan ` manually see raw `/plan ` text instead of transitioning smoothly into the inline prefix.
- **DEFER — Inline plan comment threads & dedicated side-panel Plan artifact:** Larger architectural workflow; park behind active planning-session retention metrics.
- **REJECT — Hardcoded client-side boilerplate rewriting on submit:** Backend `isPlanModeRequest()` already checks `payload.swarmMode === "plan"` cleanly; sending the user's raw task keeps chat bubbles clean.

## Sources

- Google Antigravity `/plan` & execution modes documentation (`antigravity.google/docs`).
- Sara V4 repository: `frontend/src/features/chat/components/ChatInput.tsx`, `backend/src/domains/chat/application/chat.service.ts` (`isPlanModeRequest`).
