# Spec — `/sql` Lab 3-Pane Workspace

Audit: [2026-12-28-sql-lab-workspace.md](../../docs/audits/2026-12-28-sql-lab-workspace.md)
Triage: [choices.md](choices.md)
Resolves: `S1`, `S2`, `S3`, `S4`.

## Atomic Tasks

| ID | Scope | Status |
|---|---|---|
| **T1** | Install `@codemirror/lang-sql` in `frontend` and add `SqlCodeEditor.tsx` (CodeMirror 6 SQLite + schema-aware autocomplete + solid cursor + theme parity + `⌘/Ctrl+Enter`) | done |
| **T2** | Upgrade `SqlLabCard.tsx` + `SqlLabSession.tsx` with `workspacePresentation`, `renderSections`, `Description/Solution` tabs, `Schema/Test Result` bottom tray, collapsed inline card, and 22-theme parity | done |
| **T3** | Wire `/sql` into the existing 3-pane workspace shell in `DockedLabPanel.tsx`, `ChatWindow.tsx`, and `ChatMessages.tsx` | done |
| **T4** | Verify typecheck, unit tests, boundary/secret gates, full build, Chromium/WebKit E2E, and live dark/light screenshots | done |
