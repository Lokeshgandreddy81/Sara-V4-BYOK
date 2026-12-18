# Chapter Separation Quality — Design Choices

## 2026-12-18 — Phase 0 Baseline & Worktree Isolation

- **Worktree isolation:** Workers A (`feat/chapter-signals`), B (`feat/chapter-reconciliation`), and C (`feat/chapter-review-merge`) run in separate git worktrees under `/tmp/sara-chapter-wt/` branched from the Phase 0 commit on `main`. This keeps the main working tree clean (preserving uncommitted work such as `ConnectorsPanel.tsx`) and prevents `eslint` / `tsc` in the main repo from scanning worktree directories.
- **Python runtime & linter:** Use `./.venv/bin/python` (Python 3.9.6, with `pypdfium2` and `fitz`/`pymupdf` pre-installed) and `./.venv/bin/ruff` (0.17.7) across `chapter_engine/` and `python/`.
- **Regression fixture design:** `tests/engine/test_chapter_separation_regression.py` builds synthetic PDFs via `fitz` covering:
  1. Multi-line cover page (page 1: large title, subtitle, marketing blurb ending in `.`, wrapped lowercase continuation `"to designing the loops..."`), preface on page 2, and two full chapters with dense same-page subheadings (`< 200` words each) — typography-only (no bookmarks/TOC).
  2. Same structure with embedded PDF bookmarks (`toc`) to verify bookmarks remain authoritative and micro-subheadings do not inflate top-level chapters.
- **Preserving existing invariants:** All changes must preserve SPEC v1.0.0 invariants (`ExtractionResult` Pydantic validation, single-parse invariant, monotonic boundaries, and no regression on existing `tests/engine/` suites).
