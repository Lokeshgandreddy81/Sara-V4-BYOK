# Brutal Audit — `/sql` Lab: 3-Pane LeetCode-Parity Workspace

**Date:** 2026-12-28
**Status:** Approved for V1 implementation (see `specs/sql-lab-workspace/choices.md`)
**Trigger:** User screenshot of `/sql` showing duplicated card across chat & docked panel, plain `<textarea>` editor, and single-column scrolling stack.

---

## 1. External SOTA Reference (LeetCode SQL 50 / DataLemur / SQLBolt)

- **Three-pane split workspace:** Problem + Schema + Hints on left (`Description | Solution` tabs), full-height syntax-highlighted SQL editor center with bottom `Schema | Test Result` tray, and optional assistant chat on right.
- **Schema-aware SQL autocomplete:** Suggests SQL keywords (`SELECT`, `WHERE`, `GROUP BY`, `JOIN`, etc.) **plus** the active problem's exact table names and column names (with data types & `PK` markers).
- **Tabular result & diff view:** Displays clean scrollable `Actual` vs `Expected` result tables (`tabular-nums`, row cap indicator, runtime ms, distinct `NULL` styling).

---

## 2. Sara V4 Current-State Audit (Evidence)

- `frontend/src/features/chat/components/sql-lab/SqlLabCard.tsx`: uses a plain `<textarea>` (`rows={6}`), zero syntax highlighting, zero autocomplete, zero `⌘/Ctrl+Enter` shortcut, and renders hardcoded light-only Tailwind colors (`bg-sky-100 text-sky-800`, `bg-neutral-900 text-white`, `bg-emerald-100 text-emerald-800`) that clash in dark themes.
- `frontend/src/features/chat/components/workspace-panels/DockedLabPanel.tsx`: renders `SqlLabSession` inside a single-column padded box (`p-4`), not the full-height 3-pane workspace shell already used for `/coding`.
- `frontend/src/features/chat/components/ChatWindow.tsx`: `isCodingWorkspaceActive` only recognizes `mode === "coding"`, leaving `/sql` duplicated in both the chat transcript and the right dock simultaneously.

---

## 3. Security & Compatibility

- Keep the existing backend sandboxed in-memory SQLite runner (`200-row cap`, read-only `SELECT`/`WITH`) completely unchanged.
- Mark all SQL `<pre>` blocks with `data-keep-theme="true"` so `data-code-syntax` overrides cannot corrupt light/dark workspace surfaces.
- Preserve all existing `data-testid` attributes and exported helper functions in `SqlLabCard.tsx` so `sqlLabCard.test.ts` stays green.
