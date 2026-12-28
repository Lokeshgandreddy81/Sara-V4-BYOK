# Triage & Choices — `plan-mode-antigravity-parity`

Source audit: [2026-12-28-plan-mode-antigravity-parity.md](../../docs/audits/2026-12-28-plan-mode-antigravity-parity.md)

| Finding                                                                    | Verdict               | Rationale                                                                                                               |
| -------------------------------------------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Inline `[ListChecks] plan \|` composer prefix replacing raw template text  | `ACT NOW (P1)`        | Matches user's approved inline `⏱ goal \|` pattern and removes boilerplate clutter from both composer and chat bubbles. |
| Auto-lift `/plan ` typed manually + bare `/plan` submit into inline prefix | `ACT NOW (P1)`        | Consistent behavior across menu selection, typing, and submit.                                                          |
| `Shift+Tab` toggle between `auto` and `plan` mode without clearing draft   | `ACT NOW (P1)`        | Direct parity with Antigravity composer ergonomics.                                                                     |
| Dedicated interactive plan side-panel artifact with inline comment threads | `SCALE-GATED (DEFER)` | Park behind usage trigger (>500 weekly `/plan` sessions).                                                               |
| Rewriting submitted message with hardcoded prompt template                 | `REJECT / KILL`       | Backend already honors `swarmMode: "plan"`; rewriting pollutes user messages.                                           |
