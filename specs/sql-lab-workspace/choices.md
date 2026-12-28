# Choices & Anti-Bloat Triage — `/sql` Lab 3-Pane Workspace

Source audit: [2026-12-28-sql-lab-workspace.md](../../docs/audits/2026-12-28-sql-lab-workspace.md)

| Finding | Decision | Verdict | Rationale |
|---|---|---|---|
| **S1** | Reuse the existing `coding-challenge-workspace` 3-pane layout shell (`Problem/Schema left` · `Editor + Tray center` · `Sara right`) for `mode === "sql"` and collapse the inline chat card to a clean `Open workspace` row. | **`ACT NOW (P0)`** | Eliminates the duplicated card and delivers 85% code reuse with zero duplicated CSS layout rules. |
| **S2** | Add `@codemirror/lang-sql` and create `SqlCodeEditor.tsx` with schema-aware table/column autocomplete, `JetBrains Mono`, solid non-blinking cursor, `⌘/Ctrl+Enter` Run, and `Auto` toggle. | **`ACT NOW (P0)`** | Huge jump in learner UX for Sara's #2 interview/practice workflow; single tiny official CodeMirror 6 package. |
| **S3** | Add theme-token parity (`data-keep-theme="true"`, semantic CSS vars instead of hardcoded `bg-sky-100` / `bg-neutral-900` / `bg-emerald-100`). | **`ACT NOW (P0)`** | Fixes light/dark theme clashes across all 22 built-in themes. |
| **S4** | Add `Description | Solution` tabs (left) and `Schema | Test Result` bottom tray (center) with clean tabular `Actual` vs `Expected` result diff. | **`ACT NOW (P1)`** | Exact LeetCode SQL 50 / DataLemur workflow. |
| **S5** | External Postgres / MySQL live database connectors or multi-query notebooks. | **`REJECT / KILL`** | Violates Rule 13 anti-bloat; existing sandboxed in-memory SQLite runner is fast, safe, and zero-config. |
| **S6** | Custom SQL execution planner / EXPLAIN visualizer. | **`SCALE-GATED (DEFER)`** | Trigger: explicit learner demand after SQL 3-pane workspace adoption. |
