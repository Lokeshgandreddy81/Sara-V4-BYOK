# Phase 1 Report: Chapter Extraction Specification & Data Contracts

## 1. Summary

Phase 1 formalizes document chapter semantics, data contracts, and boundary invariants before any extraction code is written. Dual schemas in TypeScript (Zod) and Python (Pydantic v2) pass 100% of 28 test fixtures (9 valid, 19 invalid with asserted rule matching) across both environments. Contiguity ($start_{i+1} == end_i$), spatial ordering and no-overlap (enforced universally across all statuses including `no_structure`), leading edge, trailing edge, and uncertain boundary / flags gating rules are strictly enforced with numeric tolerance $\epsilon \le 1\times 10^{-4}$. All Playbook measures and the 200 dev + 300 test corpus targets were integrated, and 18 decisions were consolidated into a unified register marked PROPOSED under Needs Human Decision.

---

## 2. Changes

All modifications are strictly additive and confined to Phase 1 files:

| File Path                                             | Why Modified / Created                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| :---------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/contracts/src/schemas/chapterExtraction.ts` | Zod schema defining `ConfidenceThresholdsSchema` (`auto_accept`, `review`), `flags: string[]`, content-based `end_page` (excluding detected margin bands, heading line always content), numeric tolerance $\epsilon \le 1\times 10^{-4}$, document edge framing, and invariants: status/confidence agreement (including `needs_review` floor $\ge \text{thresholds.review}$, `no_structure` ceiling $< \text{thresholds.auto\_accept}$, and $\text{auto\_accept} > \text{review}$), universal spatial-order and no-overlap (enforced across all statuses including `no_structure`), contiguity ($start_{i+1} == end_i$), enforced leading/trailing (relaxed for `no_structure`), and `needs_review` gating by uncertain boundaries or flags.     |
| `packages/contracts/src/types/chapterExtraction.ts`   | Derives TypeScript types directly from Zod schemas via `z.infer`, exports `Y_TOLERANCE`, eliminating internal type drift and documenting Zod-Pydantic drift risk.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `python/src/chapter_schemas.py`                       | Pydantic v2 schemas mirroring the Zod contracts for the Python extraction engine.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `docs/chapters/SPEC.md`                               | Formalizes segment types, 12 rulings with 2 real-world citations each, full specification of `no_structure` with synthetic fixtures, universal spatial-order and no-overlap invariant, content-based `end_page` with sunken opener and mid-page examples, detected header/footer bands ($y_{header\_band}, y_{footer\_band}$), numeric precision $\epsilon \le 1\times 10^{-4}$, document edges excluded from Phase 2 metrics, invariants, unified decision register, and Playbook target metrics.                                                                                                                                                                                                                                               |
| `docs/chapters/ASSUMPTIONS.md`                        | Consolidated register of all 18 proposed decisions, `no_structure` confidence cap architectural decision, Pydantic MIT license citation from `.venv`, fresh venv reproduction commands, and the 200 dev + 300 test corpus requirement.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `docs/chapters/examples/valid/*.json` (9 files)       | Test fixtures carrying `thresholds` and `flags`: `clean_book.json`, `scanned_book.json`, `synthetic_paper_without_chapters.json`, `toc_with_offset.json`, `failure.json`, `needs_review_flagged.json`, `shared_page_book.json`, `book_with_parts.json`, `synthetic_presentation_slide_deck.json`.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `docs/chapters/examples/invalid/*.json` (19 files)    | Broken fixtures carrying `expected_rule`: `broken_confidence_out_of_range.json`, `broken_coverage_gap.json`, `broken_empty_title.json`, `broken_failed_with_segments.json`, `broken_invalid_status.json`, `broken_leading_gap.json`, `broken_needs_review_below_threshold.json`, `broken_needs_review_without_uncertainty.json`, `broken_no_structure_high_confidence.json`, `broken_no_structure_overlap.json`, `broken_one_page_gap.json`, `broken_overlapping_segments.json`, `broken_segments_out_of_order.json`, `broken_status_confidence_disagreement.json`, `broken_thresholds_inverted.json`, `broken_trailing_gap.json`, `broken_uncertain_auto_accepted.json`, `broken_unordered_boundaries.json`, `broken_zero_length_segment.json`. |
| `scripts/validate-chapter-schemas.ts`                 | TypeScript/Zod validation test runner asserting acceptance of all 9 valid fixtures and asserted rule matching on all 19 invalid fixtures.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `scripts/validate_chapter_schemas.py`                 | Python/Pydantic v2 validation runner asserting identical validation and rule assertions on all 28 fixtures.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `reports/phase-1.md`                                  | Phase 1 verification report in Master format.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

---

## 3. Commands Run

### 3.1 Fresh Virtualenv Setup & Package Installation

```bash
python3 -m venv .venv && source .venv/bin/activate && pip install --upgrade pip && pip install -r python/requirements.txt "pydantic>=2.0.0"
```

**Output Tail:**

```
Collecting pydantic>=2.0.0
  Downloading pydantic-2.13.5-py3-none-any.whl.metadata (110 kB)
Collecting pypdf>=4.0.0 (from -r python/requirements.txt (line 1))
  Downloading pypdf-6.21.4-py3-none-any.whl.metadata (7.6 kB)
Collecting pymupdf>=1.24.0 (from -r python/requirements.txt (line 2))
  Downloading pymupdf-1.26.5-cp39-abi3-macosx_11_0_arm64.whl.metadata (3.4 kB)
Collecting annotated-types>=0.6.0 (from pydantic>=2.0.0)
  Downloading annotated_types-0.7.0-py3-none-any.whl.metadata (15 kB)
Collecting pydantic-core==2.46.5 (from pydantic>=2.0.0)
  Downloading pydantic_core-2.46.5-cp39-cp39-macosx_11_0_arm64.whl.metadata (6.6 kB)
Collecting typing-extensions>=4.14.1 (from pydantic>=2.0.0)
  Using cached typing_extensions-4.16.0-py3-none-any.whl.metadata (3.3 kB)
Collecting typing-inspection>=0.4.2 (from pydantic>=2.0.0)
  Using cached typing_inspection-0.4.2-py3-none-any.whl.metadata (2.6 kB)
Installing collected packages: typing-extensions, pymupdf, annotated-types, typing-inspection, pypdf, pydantic-core, pydantic
Successfully installed annotated-types-0.7.0 pydantic-2.13.5 pydantic-core-2.46.5 pymupdf-1.26.5 pypdf-6.21.4 typing-extensions-4.16.0 typing-inspection-0.4.2
```

### 3.2 License Inspection in Fresh Virtualenv

```bash
cat .venv/lib/python3.9/site-packages/pydantic-2.13.5.dist-info/licenses/LICENSE
```

**Output:**

```
The MIT License (MIT)

Copyright (c) 2017 to present Pydantic Services Inc. and individual contributors.
[Full MIT text verified]
```

### 3.3 TypeScript Typecheck Initial Run (Exit Code 2 $\to$ Fix History)

Initial invocation of TypeScript compiler against `packages/contracts`:

```bash
npx tsc -p packages/contracts/tsconfig.json --noEmit
```

**Output (exited with code 2, 14 errors):**

```
packages/contracts/src/schemas/chapterExtraction.ts:56:14 - error TS2554: Expected 2-3 arguments, but got 1.
56   details: z.record(z.unknown()).optional(),
                ~~~~~~
packages/contracts/src/schemas/chapterExtraction.ts:172:13 - error TS2554: Expected 2-3 arguments, but got 1.
172   stages: z.record(z.number().nonnegative()).optional(),
                ~~~~~~
packages/contracts/src/schemas/chapterExtraction.ts:246:11 - error TS18048: 'current' is possibly 'undefined'.
246       if (current.sort_order >= next.sort_order) {
              ~~~~~~~
packages/contracts/src/schemas/chapterExtraction.ts:246:33 - error TS18048: 'next' is possibly 'undefined'.
...
Found 14 errors in the same file, starting at: packages/contracts/src/schemas/chapterExtraction.ts:56
```

**Root Causes & Fix Applied:**

1. In Zod 4 (`node_modules/zod/v4/classic/schemas.d.cts:577`), `z.record(keyType, valueType)` requires two arguments. Fixed by supplying explicit key types: `z.record(z.string(), z.unknown())` and `z.record(z.string(), z.number().nonnegative())`.
2. `packages/contracts/tsconfig.json:8` enforces `"noUncheckedIndexedAccess": true`. Array indexing `val.segments[i]` typed elements as `Segment | undefined`. Fixed by adding explicit array guard: `if (!current || !next) continue;`.

### 3.4 TypeScript Full Workspace Typecheck Verification After Fix

```bash
npm run typecheck --workspaces --if-present
```

**Output Tail:**

```
> @charan-interiors/contracts@0.1.0 typecheck
> tsc --noEmit


> @charan-interiors/backend@0.1.0 typecheck
> tsc --noEmit


> @charan-interiors/frontend@0.1.0 typecheck
> tsc --noEmit
```

### 3.5 Workspace Unit Tests Verification

```bash
npm run test --workspaces --if-present
```

**Output Tail:**

```
ok 169 - local chat skills survive an unsaved conversation and stay scoped to its account
  ---
  duration_ms: 0.64175
  type: 'test'
  ...
# Subtest: a failed skill update for a server conversation does not overwrite local storage
ok 170 - a failed skill update for a server conversation does not overwrite local storage
  ---
  duration_ms: 0.958375
  type: 'test'
  ...
1..170
# tests 170
# suites 0
# pass 170
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 6393.690958
```

### 3.6 Full Project Build Verification

```bash
npm run build
```

**Output Tail:**

```
dist/assets/katex-lSQMRAYK.js                                  258.91 kB │ gzip:  77.72 kB
dist/assets/pdfjs-F5TU0z-h.js                                  328.64 kB │ gzip:  96.91 kB
dist/assets/pdf-lib-BIakoMGZ.js                                419.82 kB │ gzip: 175.53 kB
dist/assets/cytoscape.esm-Bn1wUjr1.js                          434.71 kB │ gzip: 137.73 kB
dist/assets/benchmark-data-DJFzGQIT.js                         438.74 kB │ gzip:  48.12 kB
dist/assets/chunk-NGNAAXSQ-Bw6tHVuc.js                         629.04 kB │ gzip: 127.32 kB
dist/assets/heic2any-CwIhwGoW.js                             1,352.13 kB │ gzip: 344.71 kB
dist/assets/elk-XV6XMXQE-BxpoBLUm.js                         1,499.00 kB │ gzip: 465.96 kB

✓ built in 1.62s
```

### 3.7 TypeScript Schema Validation Suite (28 Fixtures with Asserted Rule Matches)

```bash
npx tsx scripts/validate-chapter-schemas.ts
```

**Output Tail:**

```
================================================================================
CHAPTER EXTRACTION SCHEMA VALIDATION SUITE (TypeScript / Zod)
================================================================================

>>> Validating Expected VALID Examples (Must Pass)...
  [PASS] book_with_parts.json: expected='valid', actual='valid'
  [PASS] clean_book.json: expected='valid', actual='valid'
  [PASS] failure.json: expected='valid', actual='valid'
  [PASS] needs_review_flagged.json: expected='valid', actual='valid'
  [PASS] scanned_book.json: expected='valid', actual='valid'
  [PASS] shared_page_book.json: expected='valid', actual='valid'
  [PASS] synthetic_paper_without_chapters.json: expected='valid', actual='valid'
  [PASS] synthetic_presentation_slide_deck.json: expected='valid', actual='valid'
  [PASS] toc_with_offset.json: expected='valid', actual='valid'

>>> Validating Expected INVALID Examples (Must Fail with Asserted Rule Match)...
  [PASS] broken_confidence_out_of_range.json: expected_rule='confidence_range', actual_rule='confidence_range' (MATCH)
         -> path=[confidence] code=too_big msg=Too big: expected number to be <=1
  [PASS] broken_coverage_gap.json: expected_rule='contiguity', actual_rule='contiguity' (MATCH)
         -> path=[segments.1.start_boundary] code=custom msg=Contiguity violation (start_{i+1} != end_i): segment seg_002 starts at (p50, y=0.1) but preceding segment seg_001 ends at (p10, y=0.9)
  [PASS] broken_empty_title.json: expected_rule='non_empty_title', actual_rule='non_empty_title' (MATCH)
         -> path=[segments.0.title] code=too_small msg=Segment title must not be empty
  [PASS] broken_failed_with_segments.json: expected_rule='failed_empty_segments', actual_rule='failed_empty_segments' (MATCH)
         -> path=[segments] code=custom msg=Failed extraction must contain 0 segments
  [PASS] broken_invalid_status.json: expected_rule='invalid_status', actual_rule='invalid_status' (MATCH)
         -> path=[status] code=invalid_value msg=Invalid option: expected one of "auto_accepted"|"needs_review"|"no_structure"|"failed"
  [PASS] broken_leading_gap.json: expected_rule='leading_edge', actual_rule='leading_edge' (MATCH)
         -> path=[segments.0.start_boundary] code=custom msg=Leading gap: first segment seg_001 starts at (page_index: 2, y: 0), expected (page_index: 0, y: 0.0)
  [PASS] broken_needs_review_below_threshold.json: expected_rule='needs_review_confidence_floor', actual_rule='needs_review_confidence_floor' (MATCH)
         -> path=[confidence] code=custom msg=Status needs_review requires confidence >= thresholds.review (0.5), got 0.35. Documents below review threshold must be classified as no_structure or failed.
  [PASS] broken_needs_review_without_uncertainty.json: expected_rule='needs_review_uncertainty_or_flags', actual_rule='needs_review_uncertainty_or_flags' (MATCH)
         -> path=[uncertain_boundaries] code=custom msg=Status needs_review requires at least one uncertain_boundary or at least one flag explaining the review requirement
  [PASS] broken_no_structure_high_confidence.json: expected_rule='no_structure_confidence_cap', actual_rule='no_structure_confidence_cap' (MATCH)
         -> path=[confidence] code=custom msg=Status no_structure requires confidence < thresholds.auto_accept (0.85), got 0.9
  [PASS] broken_no_structure_overlap.json: expected_rule='spatial_order_no_overlap', actual_rule='spatial_order_no_overlap' (MATCH)
         -> path=[segments.1.start_boundary] code=custom msg=Spatial order / overlap violation: segment slide_002 starts at (p2, y=0.2) before preceding segment slide_001 ends at (p3, y=0.8)
  [PASS] broken_one_page_gap.json: expected_rule='contiguity', actual_rule='contiguity' (MATCH)
         -> path=[segments.1.start_boundary] code=custom msg=Contiguity violation (start_{i+1} != end_i): segment seg_002 starts at (p12, y=0) but preceding segment seg_001 ends at (p10, y=1)
  [PASS] broken_overlapping_segments.json: expected_rule='spatial_order_no_overlap', actual_rule='spatial_order_no_overlap' (MATCH)
         -> path=[segments.1.start_boundary] code=custom msg=Spatial order / overlap violation: segment seg_002 starts at (p12, y=0.2) before preceding segment seg_001 ends at (p15, y=0.8); path=[segments.1.start_boundary] code=custom msg=Contiguity violation (start_{i+1} != end_i): segment seg_002 starts at (p12, y=0.2) but preceding segment seg_001 ends at (p15, y=0.8)
  [PASS] broken_segments_out_of_order.json: expected_rule='segment_order', actual_rule='segment_order' (MATCH)
         -> path=[segments.1.sort_order] code=custom msg=Segments out of order: sort_order index 0 (2) >= index 1 (1)
  [PASS] broken_status_confidence_disagreement.json: expected_rule='status_confidence_agreement', actual_rule='status_confidence_agreement' (MATCH)
         -> path=[confidence] code=custom msg=Status auto_accepted requires confidence >= thresholds.auto_accept (0.85), got 0.62
  [PASS] broken_thresholds_inverted.json: expected_rule='thresholds_order', actual_rule='thresholds_order' (MATCH)
         -> path=[thresholds] code=custom msg=thresholds.auto_accept (0.5) must be > thresholds.review (0.7)
  [PASS] broken_trailing_gap.json: expected_rule='trailing_edge', actual_rule='trailing_edge' (MATCH)
         -> path=[segments.0.end_boundary] code=custom msg=Trailing gap: last segment seg_001 ends at (page_index: 35, y: 1), expected (page_index: 49, y: 1.0)
  [PASS] broken_uncertain_auto_accepted.json: expected_rule='auto_accepted_no_uncertainty', actual_rule='auto_accepted_no_uncertainty' (MATCH)
         -> path=[uncertain_boundaries] code=custom msg=auto_accepted status must not have uncertain_boundaries (found 1)
  [PASS] broken_unordered_boundaries.json: expected_rule='boundary_order', actual_rule='boundary_order' (MATCH)
         -> path=[segments.0.end_boundary.page_index] code=custom msg=start_boundary page_index must be <= end_boundary page_index; path=[segments.0.end_page] code=custom msg=end_page (11) must be >= start_page (16); path=[segments.0.start_boundary] code=custom msg=Leading gap: first segment seg_001 starts at (page_index: 15, y: 0.1), expected (page_index: 0, y: 0.0); path=[segments.0.end_boundary] code=custom msg=Trailing gap: last segment seg_001 ends at (page_index: 10, y: 0.9), expected (page_index: 49, y: 1.0)
  [PASS] broken_zero_length_segment.json: expected_rule='boundary_monotonicity', actual_rule='boundary_monotonicity' (MATCH)
         -> path=[segments.0.end_boundary.y] code=custom msg=start_boundary y must be < end_boundary y for segments on the same page; path=[segments.0.start_boundary] code=custom msg=Leading gap: first segment seg_001 starts at (page_index: 5, y: 0.65), expected (page_index: 0, y: 0.0); path=[segments.0.end_boundary] code=custom msg=Trailing gap: last segment seg_001 ends at (page_index: 5, y: 0.35), expected (page_index: 49, y: 1.0)

================================================================================
VALIDATION SUMMARY
================================================================================
Total fixtures tested: 28
Passed: 28 / 28
Status: ALL TESTS PASSED (100%)
```

### 3.8 Python Pydantic Schema Validation Suite in Fresh `.venv` (28 Fixtures with Asserted Rule Matches)

```bash
.venv/bin/python scripts/validate_chapter_schemas.py
```

**Output Tail:**

```
================================================================================
CHAPTER EXTRACTION SCHEMA VALIDATION SUITE (Python / Pydantic v2)
================================================================================

>>> Validating Expected VALID Examples (Must Pass)...
  [PASS] book_with_parts.json: expected='valid', actual='valid'
  [PASS] clean_book.json: expected='valid', actual='valid'
  [PASS] failure.json: expected='valid', actual='valid'
  [PASS] needs_review_flagged.json: expected='valid', actual='valid'
  [PASS] scanned_book.json: expected='valid', actual='valid'
  [PASS] shared_page_book.json: expected='valid', actual='valid'
  [PASS] synthetic_paper_without_chapters.json: expected='valid', actual='valid'
  [PASS] synthetic_presentation_slide_deck.json: expected='valid', actual='valid'
  [PASS] toc_with_offset.json: expected='valid', actual='valid'

>>> Validating Expected INVALID Examples (Must Fail with Asserted Rule Match)...
  [PASS] broken_confidence_out_of_range.json: expected_rule='confidence_range', actual_rule='confidence_range' (MATCH)
         -> 1 validation error for ExtractionResult confidence   Input should be less than or equal to 1 [type=less_than_equal, inpu...
  [PASS] broken_coverage_gap.json: expected_rule='contiguity', actual_rule='contiguity' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, Contiguity violation (start_{i+1} != end_i): segment seg_002 star...
  [PASS] broken_empty_title.json: expected_rule='non_empty_title', actual_rule='non_empty_title' (MATCH)
         -> 1 validation error for ExtractionResult segments.0.title   Value error, Segment title must not be empty or whitespace [t...
  [PASS] broken_failed_with_segments.json: expected_rule='failed_empty_segments', actual_rule='failed_empty_segments' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, Failed extraction must contain 0 segments [type=value_error, inpu...
  [PASS] broken_invalid_status.json: expected_rule='invalid_status', actual_rule='invalid_status' (MATCH)
         -> 1 validation error for ExtractionResult status   Input should be 'auto_accepted', 'needs_review', 'no_structure' or 'fai...
  [PASS] broken_leading_gap.json: expected_rule='leading_edge', actual_rule='leading_edge' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, Leading gap: first segment seg_001 starts at (page_index: 2, y: 0...
  [PASS] broken_needs_review_below_threshold.json: expected_rule='needs_review_confidence_floor', actual_rule='needs_review_confidence_floor' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, Status needs_review requires confidence >= thresholds.review (0.5...
  [PASS] broken_needs_review_without_uncertainty.json: expected_rule='needs_review_uncertainty_or_flags', actual_rule='needs_review_uncertainty_or_flags' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, Status needs_review requires at least one uncertain_boundary or a...
  [PASS] broken_no_structure_high_confidence.json: expected_rule='no_structure_confidence_cap', actual_rule='no_structure_confidence_cap' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, Status no_structure requires confidence < thresholds.auto_accept ...
  [PASS] broken_no_structure_overlap.json: expected_rule='spatial_order_no_overlap', actual_rule='spatial_order_no_overlap' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, Spatial order / overlap violation: segment slide_002 starts at (p...
  [PASS] broken_one_page_gap.json: expected_rule='contiguity', actual_rule='contiguity' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, Contiguity violation (start_{i+1} != end_i): segment seg_002 star...
  [PASS] broken_overlapping_segments.json: expected_rule='spatial_order_no_overlap', actual_rule='spatial_order_no_overlap' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, Spatial order / overlap violation: segment seg_002 starts at (p12...
  [PASS] broken_segments_out_of_order.json: expected_rule='segment_order', actual_rule='segment_order' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, Segments out of order: sort_order index 0 (2.0) >= index 1 (1.0) ...
  [PASS] broken_status_confidence_disagreement.json: expected_rule='status_confidence_agreement', actual_rule='status_confidence_agreement' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, Status auto_accepted requires confidence >= thresholds.auto_accep...
  [PASS] broken_thresholds_inverted.json: expected_rule='thresholds_order', actual_rule='thresholds_order' (MATCH)
         -> 1 validation error for ExtractionResult thresholds   Value error, auto_accept (0.5) must be > review (0.7) [type=value_e...
  [PASS] broken_trailing_gap.json: expected_rule='trailing_edge', actual_rule='trailing_edge' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, Trailing gap: last segment seg_001 ends at (page_index: 35, y: 1....
  [PASS] broken_uncertain_auto_accepted.json: expected_rule='auto_accepted_no_uncertainty', actual_rule='auto_accepted_no_uncertainty' (MATCH)
         -> 1 validation error for ExtractionResult   Value error, auto_accepted status must not have uncertain_boundaries (found 1)...
  [PASS] broken_unordered_boundaries.json: expected_rule='boundary_order', actual_rule='boundary_order' (MATCH)
         -> 1 validation error for ExtractionResult segments.0   Value error, start_boundary.page_index (15) must be <= end_boundary...
  [PASS] broken_zero_length_segment.json: expected_rule='boundary_monotonicity', actual_rule='boundary_monotonicity' (MATCH)
         -> 1 validation error for ExtractionResult segments.0   Value error, start_boundary.y (0.65) must be < end_boundary.y (0.35...

================================================================================
VALIDATION SUMMARY
================================================================================
Total fixtures tested: 28
Passed: 28 / 28
Status: ALL TESTS PASSED (100%)
```

---

## 4. Metrics Before $\to$ After

| Measure                                                           |  Starting Target [PROPOSED]  |      Definitional baseline (not measured)      |                            Phase 1 Status                             |
| :---------------------------------------------------------------- | :--------------------------: | :--------------------------------------------: | :-------------------------------------------------------------------: |
| **Silent-wrong rate** (auto-accepted with $\ge 1$ wrong boundary) |     $\le 1\%$ [PROPOSED]     | Unmeasured (no status/confidence gate existed) | Contract formalizes `auto_accepted` gated by `thresholds.auto_accept` |
| **Auto-accept rate** (no human review needed)                     |    $\ge 80\%$ [PROPOSED]     |          100% (all blindly accepted)           |                     Gated by `status` schema enum                     |
| **Error-detection recall** (wrong boundaries flagged)             |    $\ge 95\%$ [PROPOSED]     |           0% (0 boundaries flagged)            |      Schema mandates `uncertain_boundaries` or `flags` agreement      |
| **Boundary F1 at exact page** ($t = 0$)                           |   Beat baseline [PROPOSED]   |      Unmeasured (regex coarse full page)       | Slicing mechanics defined $(p, y)$, document edges excluded from eval |
| **p95 latency** (born-digital PDF $\le 300$ pages, no LLM)        | $\le 10\text{ s}$ [PROPOSED] |                  NOT MEASURED                  |                   Timings schema contract enforced                    |
| **LLM calls per document**                                        |     $\le 1.5$ [PROPOSED]     |        0 (regex path) / 1 (vision path)        |                  `LlmUsageSchema` contract enforced                   |
| **Schema validation test pass rate**                              |             100%             |           0% (schemas did not exist)           |   28/28 (100%) in TS Zod & Python Pydantic with asserted rule match   |

---

## 5. Facts, Inferences, Assumptions

### Facts (Verified this session)

1. `packages/contracts/tsconfig.json:8` sets `"noUncheckedIndexedAccess": true`, requiring guarded array lookups (`packages/contracts/src/schemas/chapterExtraction.ts:348-350, 401-403`).
2. Zod version in `node_modules/zod/v4/classic/schemas.d.cts:577` requires `keyType` and `valueType` for `z.record()`.
3. Pydantic version installed in `.venv` is `2.13.5`, licensed under MIT at `.venv/lib/python3.9/site-packages/pydantic-2.13.5.dist-info/licenses/LICENSE`.
4. System `/usr/bin/python3` does not have `pydantic` installed (`ModuleNotFoundError: No module named 'pydantic'`).
5. All 28 test fixtures (9 valid, 19 invalid) validate with identical verdicts in TypeScript and Python test runners, with all 19 invalid fixtures failing on their exact asserted `expected_rule`.
6. Numeric tolerance comparisons across TypeScript Zod and Python Pydantic schemas consistently use $\le 1\times 10^{-4}$ for contiguity and document edge checks, and difference $> 1\times 10^{-4}$ for within-page monotonicity.
7. `thresholds.review` carries testable validation rules: `needs_review` documents must satisfy $\text{confidence} \ge \text{thresholds.review}$, and `no_structure` documents must satisfy $\text{confidence} < \text{thresholds.auto\_accept}$.
8. Universal Spatial Order & No-Overlap Rule: Enforced across all statuses (`auto_accepted`, `needs_review`, `no_structure`). Adjacent peer segments cannot overlap spatially; verified with dedicated invalid fixtures `broken_no_structure_overlap.json` and `broken_overlapping_segments.json`.
9. Both unstructured valid fixtures are explicitly marked as synthetic in their file names (`synthetic_paper_without_chapters.json`, `synthetic_presentation_slide_deck.json`) and titles (`[Synthetic] Attention Is All You Need...`, `[Synthetic] Enterprise Cloud Migration Strategy...`).

### Decision on `no_structure` Confidence Cap

- **Ruling:** Confidence for `status: "no_structure"` is strictly capped at $\text{confidence} < \text{thresholds.auto\_accept}$.
- **Rationale:** An unstructured document (e.g. conference paper, technical brief, presentation deck) does not possess book chapter architecture and must never be auto-accepted as a book. However, capping it at `thresholds.review` (0.50) would artificially suppress reported confidence on cleanly parsed sections/slides (which may legitimately score 0.60–0.75). The cap $< \text{thresholds.auto\_accept}$ allows full expressive range while guaranteeing that no unstructured document enters `auto_accepted`.

### Inferences

1. **25.4% Word Count Shortfall Mechanism**: INFERENCE based on Phase 0 Section 4.1 (`reports/phase-0.md:84-180, 220`). Slicing subpage text via `python/src/pdf_chapter_extractor.py:797-854` dropped words preceding `pos1` on heading pages and truncated trailing text when pages were partitioned coarsely. Continuous coordinate slicing $(p, y)$ resolves this.

### Assumptions (Logged for human decision)

1. **Corpus Target**: Assumed stakeholders will provide 200 dev and 300 test ground-truth PDFs across 5 layout strata as mandated by Playbook line 169.
2. **Pydantic Adoption**: Assumed adding `pydantic>=2.0.0` to `python/requirements.txt` is acceptable to eliminate manual schema validation.

---

## 6. Needs Human Decision (Unified Register)

The consolidated register of 18 architectural choices, legal requirements, and proposed rulings from [`docs/chapters/SPEC.md`](file:///Users/lokeshgandreddy/Desktop/PEERS/journal/docs/chapters/SPEC.md) and [`docs/chapters/ASSUMPTIONS.md`](file:///Users/lokeshgandreddy/Desktop/PEERS/journal/docs/chapters/ASSUMPTIONS.md):

| #   | Item / Ruling                                       |  Status  | Proposed Decision                                                                                                                                                          | Alternative                                                                  | Risk                                                                                     | Decision Owner           |
| :-- | :-------------------------------------------------- | :------: | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------- | :----------------------- |
| 1   | **Chapter Data Persistence Intent**                 | PROPOSED | Persist `ExtractionResult` in Supabase `document_chapters` table.                                                                                                          | Retain transient in-memory / Redux state only.                               | Repeated uploads re-parse documents from scratch, burning CPU/tokens.                    | Product / Lead Architect |
| 2   | **PyMuPDF License Strategy**                        | PROPOSED | Verify commercial Artifex license or isolate/replace with AGPL-safe engine.                                                                                                | Rely on ambiguous AGPL distribution terms.                                   | Commercial distribution copyright exposure.                                              | Legal / Head of Eng      |
| 3   | **Local OCR vs Multimodal Vision**                  | PROPOSED | Native text extraction ($0.00); local OCR (Tesseract/RapidOCR) for scans; vision LLM only for uncertain packets.                                                           | Full-document multimodal vision API on all scanned pages.                    | $0.20–$0.80 API cost per book; rate-limiting.                                            | Infra / Finance          |
| 4   | **Evaluation Corpus (200 dev + 300 test)**          | PROPOSED | Human stakeholders provide/license 200 dev and 300 test real-world PDFs across 5 strata.                                                                                   | Use only synthetic or local `loki/` PDFs.                                    | Extractor overfits uniform markdown templates; cannot verify 1% silent-wrong rate.       | AI Lead / Product        |
| 5   | **Separation of Chapter Number vs Sort Order**      | PROPOSED | Replace magic sorting (`chapterSorting.ts:62-85`) with explicit `display_number: string \| null` and `sort_order: float`.                                                  | Keep synthetic numbers (`0` for TOC, `1001` for Appendix, `2000` for Index). | Distorts chapter title in Chat and AI prompts.                                           | Full Technical Team      |
| 6   | **Pydantic Dependency Adoption**                    | PROPOSED | Approve `pydantic>=2.0.0` (installed v2.13.5, MIT License at `.venv/lib/python3.9/site-packages/pydantic-2.13.5.dist-info/licenses/LICENSE`) in `python/requirements.txt`. | Use Python stdlib `dataclasses` with manual validation.                      | Duplicated schema validation logic; higher drift risk with TypeScript Zod.               | Python / Backend Lead    |
| 7   | **Ruling 1: Preface, Foreword, Introduction**       | PROPOSED | Preface/Foreword always `front_matter`. Introduction is `chapter` if numbered or main content, else `front_matter`.                                                        | Blindly classify all intros as chapters.                                     | Chat guides created for personal author notes or main intro omitted.                     | Product Lead             |
| 8   | **Ruling 2: Unnumbered Chapters**                   | PROPOSED | Detect unnumbered chapters via typographic hierarchy (top-half, scale > 1.4x, page break) with `display_number: null`.                                                     | Require strict regex numbering prefix.                                       | 100% failure on literary non-fiction and essay anthologies.                              | ML / Extractor Engineers |
| 9   | **Ruling 3: Parts vs Chapters vs Sections**         | PROPOSED | `part` is container; `chapter` is primary unit; sections remain inside chapter content body.                                                                               | Flatten all headings or build complex deep trees.                            | Over-segmentation into dozens of 50-word fragments.                                      | UX / Full Stack Lead     |
| 10  | **Ruling 4: Appendices**                            | PROPOSED | Classify as `back_matter`, retain `display_number: "A"`, sort after final body chapter.                                                                                    | Treat appendices as numbered chapters.                                       | Skews book chapter count metrics.                                                        | Content Architect        |
| 11  | **Ruling 5: Glossary, Index, Bibliography**         | PROPOSED | Classify as `back_matter` with `display_number: null`.                                                                                                                     | Treat as generic chapters.                                                   | Chapter chat creates flashcards for the index.                                           | Product Lead             |
| 12  | **Ruling 6: Lists of Figures and Tables**           | PROPOSED | Classify as `front_matter` with `display_number: null`.                                                                                                                    | Conflate with TOC or drop.                                                   | Gaps in page navigation or empty chat segments.                                          | UX Lead                  |
| 13  | **Ruling 7: Mid-Page Slicing**                      | PROPOSED | Record exact $(p, y)$ coordinates; slice continuous text without dropping interstitial content.                                                                            | Snap all boundaries to full physical pages ($y=0$ to $y=1$).                 | Snapping drops or duplicates words on shared pages (INFERENCE from Phase 0 Section 4.1). | Lead Architect           |
| 14  | **Ruling 8: Unstructured Documents (Papers/Decks)** | PROPOSED | Assign `status: "no_structure"` and type detected sections as `segment_type: "other"`. Relax leading, trailing, and contiguity framing invariants.                         | Fail extraction or force sections into chapters.                             | Users unable to navigate or chat with research papers.                                   | Product / UX             |
| 15  | **Ruling 9: Omnibus / Multi-Volume PDFs**           | PROPOSED | Model Volumes as `part` containers; nested chapters link to `parent_part_id`.                                                                                              | Treat volumes as chapters or split PDF files.                                | Loss of book macro-structure.                                                            | Lead Architect           |
| 16  | **Ruling 10: Multilingual Heading Lexicons**        | PROPOSED | Support multilingual keywords (Kapitel, Chapitre, Capítulo, Глава, 第X章).                                                                                                 | English-only extraction.                                                     | 0% detection on foreign-language uploads.                                                | Product / Localization   |
| 17  | **Ruling 11: Part Divider Page Isolation**          | PROPOSED | Classify single-leaf part dividers as `part`; never treat as phantom chapters.                                                                                             | Merge part page into adjacent chapters.                                      | Corrupts chapter summaries with divider text.                                            | Content Architect        |
| 18  | **Ruling 12: Restarting Chapter Numbers**           | PROPOSED | Preserve printed number in `display_number: "1"`, disambiguate `id`, sort monotonically.                                                                                   | Overwrite with synthetic sequential numbers.                                 | Mismatch between UI chapter numbers and printed page headings.                           | Full Technical Team      |

---

## 7. Risks

1. **Schema Drift Hazard**: Discrepancies between TypeScript Zod and Python Pydantic definitions could cause runtime serialization crashes. Currently mitigated by running shared validation scripts on identical fixtures asserting exact rule matching.
2. **Missing Ground Truth**: Without 300 real test documents, the $\le 1\%$ silent-wrong rate cannot be statistically verified at 95% confidence ($3/300 = 0.01$).
3. **Environment Isolation**: System Python lacks Pydantic. Reproducing validation requires `.venv` (`python3 -m venv .venv && pip install -r python/requirements.txt "pydantic>=2.0.0"`).

---

## 8. Prerequisites for the Next Phase (Phase 2)

1. Human sign-off on the Unified Decision Register in `SPEC.md` and `ASSUMPTIONS.md` (specifically Items 4, 5, and 6).
2. Freezing `docs/chapters/SPEC.md` as Version 1.0.0.
3. Access to or provisioning of the 200 dev real-world documents to begin labeling in Phase 2.

---

## Git Status & Scoped Diff Stat

### 1. Tracked Working Tree State

The repository contains 48 tracked modified files (including the single tracked change in `packages/contracts/src/utils/visualValidation.ts`). The provenance of all 48 tracked changes is unconfirmed. None of these 48 files were touched by Phase 1, which created only new untracked schema, documentation, fixture, script, and report files.

### 2. Scoped Git Check: `packages/contracts python scripts docs reports`

Running git checks strictly scoped to the chapter extraction directories:

```bash
$ git status -- packages/contracts python scripts docs reports
On branch mobile-round-3
Your branch is up to date with 'origin/mobile-round-3'.

Changes not staged for commit:
  (use "git add <file>..." to update what will be committed)
  (use "git restore <file>..." to discard changes in working directory)
	modified:   packages/contracts/src/utils/visualValidation.ts

Untracked files:
  (use "git add <file>..." to include in what will be committed)
	docs/chapters/
	packages/contracts/src/schemas/chapterExtraction.ts
	packages/contracts/src/types/chapterExtraction.ts
	python/src/chapter_schemas.py
	reports/
	scripts/validate-chapter-schemas.ts
	scripts/validate_chapter_schemas.py

no changes added to commit (use "git add" and/or "git commit -a")

$ git diff --stat -- packages/contracts python scripts docs reports
 packages/contracts/src/utils/visualValidation.ts | 2 +-
 1 file changed, 1 insertion(+), 1 deletion(-)
```

### 3. Untracked Phase 1 Deliverables

All deliverables for Phase 1 are newly created, untracked files:

- `docs/chapters/SPEC.md`
- `docs/chapters/ASSUMPTIONS.md`
- `docs/chapters/examples/valid/*.json` (9 fixtures)
- `docs/chapters/examples/invalid/*.json` (19 fixtures)
- `packages/contracts/src/schemas/chapterExtraction.ts`
- `packages/contracts/src/types/chapterExtraction.ts`
- `python/src/chapter_schemas.py`
- `scripts/validate-chapter-schemas.ts`
- `scripts/validate_chapter_schemas.py`
- `reports/phase-1.md`

---

## 9. Phase 1 Close-out (2026-11-22)

### 9.1 Human Decisions Applied

All 18 register rows changed from PROPOSED → APPROVED in both `docs/chapters/SPEC.md` §6 and `docs/chapters/ASSUMPTIONS.md` §1, with a `Decision (2026-11-22)` column recording the notes below:

| #   | Item                                       | Decision                                                                                            |
| :-- | :----------------------------------------- | :-------------------------------------------------------------------------------------------------- |
| 1   | Chapter Data Persistence Intent            | Deferred to Phase 8.                                                                                |
| 2   | PyMuPDF License Strategy                   | Allowed for dev and eval. Legal sign-off required before shipping.                                  |
| 3   | Local OCR vs Multimodal Vision             | Direction approved. Engine to be chosen in Phase 6 after reading its LICENSE.                       |
| 4   | Evaluation Corpus                          | Approved at 200 dev + 300 test. First milestone is 50 labeled dev documents. Test labels are blind. |
| 5   | Separation of Chapter Number vs Sort Order | Approved as written.                                                                                |
| 6   | Pydantic Dependency Adoption               | Approved as written.                                                                                |
| 7   | Ruling 1: Preface, Foreword, Introduction  | Approved as written.                                                                                |
| 8   | Ruling 2: Unnumbered Chapters              | Approved as written. The 1.4x typography numbers are hints for Phase 4, not normative.              |
| 9   | Ruling 3: Parts vs Chapters vs Sections    | Approved as written.                                                                                |
| 10  | Ruling 4: Appendices                       | Approved as written.                                                                                |
| 11  | Ruling 5: Glossary, Index, Bibliography    | Approved as written.                                                                                |
| 12  | Ruling 6: Lists of Figures and Tables      | Approved as written.                                                                                |
| 13  | Ruling 7: Mid-Page Slicing                 | Approved as written.                                                                                |
| 14  | Ruling 8: Unstructured Documents           | Approved as written. Confidence cap (`confidence < auto_accept`) kept for v1.                       |
| 15  | Ruling 9: Omnibus / Multi-Volume PDFs      | Approved for v1. Revisit if more than about 3% of the corpus is omnibus.                            |
| 16  | Ruling 10: Multilingual Heading Lexicons   | Approved as written.                                                                                |
| 17  | Ruling 11: Part Divider Page Isolation     | Approved as written.                                                                                |
| 18  | Ruling 12: Restarting Chapter Numbers      | Approved as written.                                                                                |

**Additional decisions recorded:**

- Default thresholds: `auto_accept = 0.85`, `review = 0.50` (config defaults, recalibrated in Phase 5). Recorded in SPEC §5.7.
- `no_structure` confidence cap (`confidence < auto_accept`) kept for v1.
- SPEC version changed: `1.0.0-PROPOSED` → `1.0.0`.
- Rule 11 appended to `AGENTS.md`.

### 9.2 Known Issues (not blocking v1)

Added to `docs/chapters/ASSUMPTIONS.md` §3:

| #   | Issue                                                                                      | Owner Phase                |
| :-- | :----------------------------------------------------------------------------------------- | :------------------------- |
| 1   | `no_structure` confidence cap and its effect on calibration.                               | Phase 5                    |
| 2   | `thresholds.review` semantics.                                                             | Phase 5                    |
| 3   | Header and footer bands are detected per document, not constants.                          | Phase 4                    |
| 4   | Zod and pydantic schemas are two hand-written sources, so drift risk.                      | Phase 4 (codegen decision) |
| 5   | Git provenance of the 48 unrelated tracked changes is unconfirmed. Not touched by Phase 1. | User                       |
| 6   | Fixtures are synthetic and never count as gold data.                                       | Phase 2                    |

### 9.3 Pre-Freeze Gate Results

| Gate                                                 | Result                                                     |
| :--------------------------------------------------- | :--------------------------------------------------------- |
| TypeScript validator (Zod)                           | 28/28 passed (9 valid, 19 invalid with exact rule matches) |
| Python validator (Pydantic v2)                       | 28/28 passed (9 valid, 19 invalid with exact rule matches) |
| Contracts typecheck (`tsc --noEmit`)                 | 0 errors, exit 0                                           |
| Workspace tests (`npm run test --workspace=backend`) | 328 pass, 0 fail, 1 skipped (live Anthropic E2E, expected) |

### 9.4 Commits

| Order | Hash      | Message                                            | Files                                                                                                                                                                                                                                                                          |
| :---- | :-------- | :------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `57405ab` | `python: add pydantic for chapter schemas`         | `python/requirements.txt`                                                                                                                                                                                                                                                      |
| 2     | (pending) | `chapters: Phase 1 spec v1.0.0 and data contracts` | `docs/chapters/`, `packages/contracts/src/schemas/chapterExtraction.ts`, `packages/contracts/src/types/chapterExtraction.ts`, `python/src/chapter_schemas.py`, `scripts/validate-chapter-schemas.ts`, `scripts/validate_chapter_schemas.py`, `reports/phase-1.md`, `AGENTS.md` |
| tag   | —         | `chapters-spec-v1.0.0`                             | —                                                                                                                                                                                                                                                                              |
| 3     | (pending) | `chapters: freeze spec hashes`                     | `docs/chapters/FROZEN.sha256`                                                                                                                                                                                                                                                  |

### 9.5 Freeze Hashes

(To be filled after commit 2 and hash computation.)
