# Chapter Separation Quality — Spec & Worktree Ownership

## Problem Statement

PDF chapter extraction can over-split books and guides when:

1. Styled multi-line cover / title pages emit each line (title, subtitle, blurb, wrapped lowercase continuation like `"to designing the loops..."`) as a separate chapter (e.g., 6 chapters on page 1).
2. Sentence fragments ending in punctuation (`.`, `,`, `;`) or starting with lowercase continuations pass typographic heading filters.
3. Dense single-page subheadings (`p. 4–4`, `< 200` words) are promoted to top-level chapters instead of staying nested under their parent chapter, inflating chapter counts to 60+ tiny rows.
4. Users reviewing `needs_review` extractions lack a one-click way to collapse consecutive same-page or single-page micro-entries into their parent chapter before saving.

## Atomic Tasks & Disjoint Write Scopes

| Task                                          | Owner / Branch                           | Allowed Write Scope                                                                                                                                                                                                        | Deliverable                                                                                                                                                                                                                                                                                       |
| --------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T1 — Spec & Regression Baseline**           | Coordinator (`main`)                     | `specs/chapter-separation-quality/**`, `tests/engine/test_chapter_separation_regression.py`                                                                                                                                | Spec, `choices.md`, and Python regression suite reproducing multi-line cover over-splitting, lowercase continuations, preface, and dense single-page subheadings.                                                                                                                                 |
| **T2 — Candidate Filtering & Cover Collapse** | Worker A (`feat/chapter-signals`)        | `chapter_engine/signals/typography.py`, `chapter_engine/signals/page_shape.py`, `chapter_engine/signals/combined.py`, `tests/engine/test_typography.py`, `tests/engine/test_page_shape.py`, `tests/engine/test_signals.py` | Reject sentence fragments (`.` / `,` / `;` endings, lowercase continuations); collapse page 1–2 pre-body/TOC cover clusters into a single `Front Matter` candidate; separate top-tier chapter font sizes / explicit `Chapter N` / `Part N` markers from smaller subheadings (`detected_level=2`). |
| **T3 — Minimum Span & Parent Merging**        | Worker B (`feat/chapter-reconciliation`) | `chapter_engine/reconciliation/level_resolution.py`, `chapter_engine/reconciliation/consistency.py`, `chapter_engine/config/reconciliation.json`, `tests/engine/test_reconciliation.py`                                    | Prioritize embedded PDF bookmarks/TOC as authoritative top-level chapter boundaries; enforce minimum chapter span / word-count threshold (`< 200` words on same-page micro-entries) so micro-entries merge into their parent chapter rather than inflating chapter count.                         |
| **T4 — 1-Click Auto-Merge Subheadings UI**    | Worker C (`feat/chapter-review-merge`)   | `frontend/src/features/chapters/**`                                                                                                                                                                                        | Add `"Auto-merge subheadings"` button in the `Review chapters` header next to `Save` that collapses consecutive same-page or single-page micro-entries into their parent chapter cleanly (undoable/editable before clicking `Save`), plus unit tests.                                             |

## Verification Gates (Coordinator — Phase 2)

- `./.venv/bin/python -m unittest discover -s tests/engine -p "test_*.py"` & `./.venv/bin/python -m unittest discover -s python/tests -p "test_*.py"`
- `./.venv/bin/ruff check chapter_engine/ python/`
- `npm run typecheck`
- `npm run lint`
- `npm run build`
- `npm run check:feature-boundaries` & `npm run check:backend-domain-boundaries`
- `npm run audit:secrets`
- `npx prettier --check` on all touched TS/TSX files
- Backend/frontend chapter tests via `node --import tsx --test`
