# Decisions

- **2026-12-28 — T1 command-picker copy:** `ACT NOW (P1)` as a scoped copy/UI polish within the existing slash-command pattern. The current picker exposes the internal id `grill-me` and a broad description; use an action label and tell users it asks one focused question at a time before planning. Preserve the existing command syntax and read-only interview flow. No new command, feature, dependency, or backend behavior.
- **T1 verification:** Integrated `fad5c441`. Independent review returned `PASS`. Root typecheck, focused unit tests (15/15), full slash-command E2E (12/12 Chromium/WebKit), production build, targeted Prettier, and ESLint passed. Fresh visual critique found no clipping; the subtitle is slightly denser at 382px [N1].
