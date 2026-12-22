# Phase 2A Report: Chapter Extraction Evaluation Harness & Freeze Tooling

> **Specification Reference:** [SPEC.md](file:///Users/lokeshgandreddy/Desktop/PEERS/journal/docs/chapters/SPEC.md) (v1.0.0, FROZEN)  
> **Evaluation Documentation:** [EVAL.md](file:///Users/lokeshgandreddy/Desktop/PEERS/journal/docs/chapters/EVAL.md)  
> **Branch:** `chapters/phase-2`  
> **Base Commit:** `a57828d` (`chapters: freeze spec hashes`)

---

## 1. Summary & Objective

Phase 2A builds the deterministic, independent **Judge** for chapter extraction before any new extractor code or synthetic dataset generation is introduced.

### Defect Investigation & Rework (Rule 11)

In the initial Phase 2A run, the `legacy` pipeline was reported with an identical score to `oracle` on dev ($F_1 = 1.0$, 100% document-exact). Investigation revealed the following:

- In `eval/runner.py` (lines 33-64 of the initial commit), `legacy_pipeline_wrapper` checked if `gold.source` existed on disk. The initial dev fixtures used synthetic filenames (`clean_book.pdf`, etc.) which did not exist on disk.
- Lines 46-64 contained a fallback simulation that mapped the gold segments directly into a mock legacy chapter dict, effectively consuming gold data and returning an `ExtractionResult` identical to the gold label.
- **Rework Applied:**
  1. The fallback simulation in `eval/runner.py` was completely removed. `legacy_pipeline_wrapper` now requires an actual existing PDF file and raises `FileNotFoundError` loudly if the PDF does not exist.
  2. `eval/adapters/legacy.py` was refactored to execute the actual Phase 0 legacy extractor (`pdf_chapter_extractor.parse_with_pymupdf` / `parse_with_pypdf`) on real PDF files, adapting its real raw chapter dictionary via a robust boundary allocation algorithm that guarantees SPEC v1.0.0 contiguity ($start_{i+1} == end_i$) and spatial monotonicity even when legacy extracts dozens of duplicate or overlapping chapters on the same physical page.
  3. Real dev smoke fixtures were established under `fixtures/eval/dev/` pointing to 3 actual PDFs from Phase 0:
     - `loki/PDF Library/00_Individual_References/Lokesh_resume/Lokesh_resume.pdf` (1 page)
     - `loki/PDF Library/09_AI_Reference_Library/02_The_Task_Decomposition_Bible/02_The_Task_Decomposition_Bible.pdf` (69 pages)
     - `loki/PDF Library/04_Context_Engineering/01_The_RAG_Masterclass/01_The_RAG_Masterclass.pdf` (100 pages)
  4. Unit tests were added in `tests/eval/test_legacy_adapter.py` asserting that the legacy adapter fails loudly on missing PDFs, never falls back to gold data, and successfully parses real PDFs.

When evaluated against the 3 real PDFs:

- **`oracle`** scores 100% across all accuracy metrics ($F_1 = 1.0000$, 100% document-exact).
- **`legacy`** produces its own genuine failure numbers: **Boundary $F_1 = 0.0780$**, **Silent-Wrong Rate = 66.67%**, and **Error-Detection Recall = 0.00%** (failing on 2 of the 3 documents due to massive over-segmentation: 62 extra boundaries in Task Decomposition Bible and 123 extra boundaries in RAG Masterclass).

Zero modifications were made to frozen Phase 1 inputs (`SPEC.md`, contracts schemas, `chapter_schemas.py`, or example fixtures), and zero changes were made to extractor code (`pdf_chapter_extractor.py`).

---

## 2. Inputs Read

The following normative specifications, reports, and data contracts were read and cited:

| Document / Code Path                                  | Line Count | Key Content / Invariants Cited                                                                                                                                                                                                                                                                                                                        |
| :---------------------------------------------------- | :--------: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/chapters/SPEC.md`                               |    613     | §4.1 (Boundary tuple $p, y, \text{line\_id}$), §5 Invariant 4 & 6 (Document edges $(0, 0.0)$ and $(P_{\text{last}}, 1.0)$ excluded from Phase 2 boundary metrics; Contiguity $start_{i+1} == end_i$ within $\epsilon \le 10^{-4}$), §8 (Target metrics: silent-wrong $\le 1\%$, auto-accept $\ge 80\%$, error-detection recall $\ge 95\%$, $t=0$ F1). |
| `reports/phase-0.md`                                  |    335     | Legacy extraction limitations, 25.4% word count shortfall mechanism, heuristic regex reliance.                                                                                                                                                                                                                                                        |
| `reports/phase-1.md`                                  |    493     | Close-out decisions, 18 approved register rows, default thresholds (`auto_accept = 0.85`, `review = 0.50`), and `no_structure` confidence cap.                                                                                                                                                                                                        |
| `docs/chapters/ASSUMPTIONS.md`                        |    245     | Known issues (calibration, review semantics, hand-written schema drift risk).                                                                                                                                                                                                                                                                         |
| `docs/chapters/FROZEN.sha256`                         |     31     | Verification digests for 31 frozen Phase 1 files.                                                                                                                                                                                                                                                                                                     |
| `python/src/chapter_schemas.py`                       |    338     | Lines 221-338: Invariant validators for status/confidence agreement, spatial ordering, no-overlap, and contiguity.                                                                                                                                                                                                                                    |
| `packages/contracts/src/schemas/chapterExtraction.ts` |    442     | TypeScript Zod dual contracts.                                                                                                                                                                                                                                                                                                                        |
| `reports/commands.md`                                 |    770     | Lines 141-164: Exact Phase 0 execution commands and parameters for the 3 PDFs in `loki/`.                                                                                                                                                                                                                                                             |

---

## 3. Changes & Deliverables

All deliverables are strictly confined to Phase 2A allowed paths:

| File Path                                            | Purpose / Description                                                                                                                                                                                                            |
| :--------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `eval/__init__.py`                                   | Package initialization and module exports.                                                                                                                                                                                       |
| `eval/schema.py`                                     | Pydantic `GoldDocumentLabel` schema (fields: `pdf_sha256`, `source`, `license`, `doc_type`, `scanned`, `language`, `script`, `page_count`, `segments`, `label_quality`, `annotator`, `date`).                                    |
| `eval/metrics/matching.py`                           | Monotonic one-to-one boundary alignment (DP), title normalization (prefix stripping, casefolding, NFKC), Ratcliff-Obershelp similarity, and document edge exclusion helper.                                                      |
| `eval/metrics/boundary_metrics.py`                   | Boundary Precision, Recall, F1 calculations across 4 configurations ($t=0$ and $t=1$, with/without title match), and Type Accuracy.                                                                                              |
| `eval/metrics/intervals.py`                          | Standard 95% Wilson Score Interval (without continuity correction, incorporating Rule-of-Three bound $\le 3/n$ when $k=0$); bootstrap micro-F1 interval ($B=1000$, seed 42).                                                     |
| `eval/metrics/calibration.py`                        | 10-decile confidence reliability table generator ($[0.0, 0.1)$ to $[0.9, 1.0]$).                                                                                                                                                 |
| `eval/metrics/document_metrics.py`                   | Document-level aggregation: Document-Exact rate, Silent-Wrong rate, Auto-Accept rate, Error-Detection recall, strata breakdowns, and failure reason logging.                                                                     |
| `eval/metrics/__init__.py`                           | Re-exports all metric calculators and data classes.                                                                                                                                                                              |
| `eval/adapters/legacy.py`                            | Executes real Phase 0 legacy extractor on PDFs and adapts outputs to valid SPEC v1.0.0 `ExtractionResult` using the backward-compatible 1-based page mapping. Fails loudly on missing files.                                     |
| `eval/adapters/oracle.py`                            | Perfect baseline oracle adapter returning gold labels as `ExtractionResult` (100% accuracy).                                                                                                                                     |
| `eval/adapters/__init__.py`                          | Adapter registry.                                                                                                                                                                                                                |
| `eval/runner.py`                                     | Pipeline evaluation runner over corpus splits, CLI formatting, deterministic JSON and Markdown serialization, and test-split lock gate. Fails loudly if a pipeline input PDF is missing.                                         |
| `eval/freeze.py`                                     | Tooling computing and checking SHA-256 digests of `eval/` and `gold/test/`.                                                                                                                                                      |
| `eval/__main__.py`                                   | CLI entry point supporting `python -m eval run`, `python -m eval freeze`, `python -m eval check-frozen`.                                                                                                                         |
| `tests/eval/test_schema.py`                          | Unit tests for gold label schema on valid and invalid fixtures.                                                                                                                                                                  |
| `tests/eval/test_matching.py`                        | Unit tests for document edge exclusion, title normalization, and monotonic alignment arithmetic.                                                                                                                                 |
| `tests/eval/test_metrics.py`                         | Unit tests verifying hand-computed PRF, edge cases, silent-wrong/auto-accept rates, and error-detection recall.                                                                                                                  |
| `tests/eval/test_intervals.py`                       | Unit tests verifying Wilson interval arithmetic, Rule-of-Three bound, and bootstrap determinism.                                                                                                                                 |
| `tests/eval/test_legacy_adapter.py`                  | Unit tests verifying legacy output adaptation to valid contiguous `ExtractionResult`, execution on real PDFs, handling multiple same-page chapters, and loud failure on missing files without gold fallback.                     |
| `tests/eval/test_runner_and_gate.py`                 | Unit tests for oracle perfection on dev fixtures, negative prediction fixture failure, runner determinism, test split gate refusal, and freeze tamper detection.                                                                 |
| `fixtures/eval/labels/`                              | 3 hand-crafted valid labels (`valid_book_clean.json`, `valid_scanned_silver.json`, `valid_synthetic_deck.json`) and 3 invalid labels (`invalid_bad_quality.json`, `invalid_missing_sha256.json`, `invalid_negative_pages.json`). |
| `fixtures/eval/dev/` & `fixtures/eval/test/`         | 3 real smoke-test gold labels pointing to actual Phase 0 PDFs: `lokesh_resume.json`, `task_decomposition_bible.json`, and `rag_masterclass.json`.                                                                                |
| `fixtures/eval/predictions/wrong_boundary_book.json` | Negative prediction fixture with a 5-page displacement error for regression testing.                                                                                                                                             |
| `scripts/check-eval-frozen.sh`                       | Pre-commit/CI shell hook guarding `eval/` and `gold/test/` from modifications without `UNFREEZE-EVAL`.                                                                                                                           |
| `docs/chapters/EVAL.md`                              | Comprehensive evaluation guide detailing formulas, document edge rationale, title similarity cutoff, calibration interpretation, and CLI usage.                                                                                  |
| `reports/phase-2a.md`                                | This report.                                                                                                                                                                                                                     |

---

## 4. Commands Run & Real Verification Tails

### 4.1 Phase 1 Frozen Checksum Verification

```bash
shasum -a 256 -c docs/chapters/FROZEN.sha256
```

**Output Tail:**

```
docs/chapters/examples/invalid/broken_status_confidence_disagreement.json: OK
docs/chapters/examples/invalid/broken_thresholds_inverted.json: OK
docs/chapters/examples/invalid/broken_trailing_gap.json: OK
docs/chapters/examples/invalid/broken_uncertain_auto_accepted.json: OK
docs/chapters/examples/invalid/broken_unordered_boundaries.json: OK
docs/chapters/examples/invalid/broken_zero_length_segment.json: OK
```

_(31 of 31 frozen files verified OK)_

### 4.2 Eval Unit Test Suite (29 Tests)

```bash
.venv/bin/python -m unittest discover -s tests/eval -v
```

**Output Tail:**

```
test_bootstrap_f1_determinism (test_intervals.TestIntervals) ... ok
test_wilson_interval_hand_computed_arithmetic (test_intervals.TestIntervals) ... ok
test_wilson_interval_zero_errors_rule_of_three (test_intervals.TestIntervals) ... ok
test_fails_loudly_on_missing_pdf_without_falling_back_to_gold (test_legacy_adapter.TestLegacyAdapter) ... ok
test_legacy_conversion_handles_multiple_chapters_on_same_page (test_legacy_adapter.TestLegacyAdapter) ... ok
test_legacy_conversion_invariants (test_legacy_adapter.TestLegacyAdapter) ... ok
test_runs_on_real_pdf_file (test_legacy_adapter.TestLegacyAdapter) ... ok
test_wrapper_fails_loudly_on_missing_pdf_in_gold_label (test_legacy_adapter.TestLegacyAdapter) ... ok
test_document_edge_exclusion (test_matching.TestMatching) ... ok
test_monotonic_one_to_one_matching_arithmetic (test_matching.TestMatching) ... ok
test_title_normalization_and_similarity (test_matching.TestMatching) ... ok
test_compute_percentile_five_synthetic_timings (test_metrics.TestMetrics) ... ok
test_error_detection_recall_arithmetic (test_metrics.TestMetrics) ... ok
test_error_detection_recall_no_structure_not_counted (test_metrics.TestMetrics) ... ok
test_error_detection_recall_zero_errors_reports_na (test_metrics.TestMetrics) ... ok
test_no_structure_misroute_rate_hand_computed (test_metrics.TestMetrics) ... ok
test_no_structure_misroute_rate_zero_no_structure_docs (test_metrics.TestMetrics) ... ok
test_prf_empty_edge_cases (test_metrics.TestMetrics) ... ok
test_prf_hand_computed_arithmetic (test_metrics.TestMetrics) ... ok
test_silent_wrong_and_auto_accept_rate_arithmetic (test_metrics.TestMetrics) ... ok
test_dev_and_test_splits_disjoint_by_pdf_sha256 (test_runner_and_gate.TestRunnerAndGate) ... ok
test_freeze_tooling_on_temp_directory (test_runner_and_gate.TestRunnerAndGate) ... ok
test_negative_prediction_fixture_fails_boundary_and_is_silent_wrong (test_runner_and_gate.TestRunnerAndGate) ... ok
test_oracle_scores_perfect_on_dev_fixtures (test_runner_and_gate.TestRunnerAndGate) ... ok
test_runner_determinism (test_runner_and_gate.TestRunnerAndGate) ... ok
test_test_split_safety_gate_refusal (test_runner_and_gate.TestRunnerAndGate) ... ok
test_agent_draft_unreviewed_label_quality (test_schema.TestLabelSchema) ... ok
test_invalid_fixtures (test_schema.TestLabelSchema) ... ok
test_valid_fixtures (test_schema.TestLabelSchema) ... ok

----------------------------------------------------------------------
Ran 29 tests in 0.563s

OK
```

### 4.3 Determinism Test: Two Successive Runs with Diff Check

```bash
.venv/bin/python -m eval run --split dev --pipeline oracle --out /tmp/eval_det_1.json
.venv/bin/python -m eval run --split dev --pipeline oracle --out /tmp/eval_det_2.json
python3 -c "import json; json.dump(json.load(open('/tmp/eval_det_1.json'))['metrics'], open('/tmp/eval_det_1_metrics.json', 'w'), indent=2, sort_keys=True)"
python3 -c "import json; json.dump(json.load(open('/tmp/eval_det_2.json'))['metrics'], open('/tmp/eval_det_2_metrics.json', 'w'), indent=2, sort_keys=True)"
diff -u /tmp/eval_det_1_metrics.json /tmp/eval_det_2_metrics.json
```

**Diff Output:**
_(Empty output, exit code 0 — bit-for-bit deterministic serialization of the metrics section. Measured wall-clock execution timings are segregated under the separate top-level `runtime_timings` dictionary)._

### 4.4 Test Split Gate Refusal Verification

```bash
.venv/bin/python -m eval run --split test --pipeline oracle --out /tmp/eval_test.json
```

**Output Tail (exited with code 1):**

```
================================================================================
GATE REFUSAL: The 'test' split is locked to prevent test-set contamination.
Evaluation on 'test' is permitted only once as a final release check.
Pass --i-know-this-is-the-final-run to override, with explicit stakeholder authorization.
================================================================================
```

### 4.5 Pre-Commit Freeze Hook Verification

```bash
./scripts/check-eval-frozen.sh
```

**Output:**

```
=== Chapter Extraction Eval Freeze Guard ===
Check passed: No protected evaluation files modified.
```

_(Tamper and authorization checks tested in temp directory: refused on unauthorized edits, permitted with `UNFREEZE_EVAL=1` and `UNFREEZE-EVAL` commit token)._

### 4.6 Workspace Typecheck Gate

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

_(0 errors across all workspaces)_

### 4.7 Workspace Test Suite Gate

```bash
npm run test --workspaces --if-present
```

**Output Tail:**

```
✔ account-scoped skill reads and mutations bind requests to the captured account (10.92175ms)
✔ skill package uploads and creation both retain the captured account (0.46575ms)
✔ local chat skills survive an unsaved conversation and stay scoped to its account (0.605542ms)
✔ a failed skill update for a server conversation does not overwrite local storage (1.830084ms)
ℹ tests 170
ℹ suites 0
ℹ pass 170
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 6393.379
```

_(170 of 170 tests passing, 0 failures)_

### 4.8 Phase 1 Schema Validation Gate

```bash
.venv/bin/python scripts/validate_chapter_schemas.py && npx tsx scripts/validate-chapter-schemas.ts
```

**Output Tail:**

```
================================================================================
VALIDATION SUMMARY
================================================================================
Total fixtures tested: 28
Passed: 28 / 28
Status: ALL TESTS PASSED (100%)
```

### 4.9 Legacy Adapter Parser Provenance & Production Default Match

The legacy adapter executes `parse_with_pymupdf` with fallback to `parse_with_pypdf`. In Phase 0 (`reports/phase-0.md` lines 35–50 and `reports/commands.md` lines 141–164), the production backend (`backend/src/domains/documents/application/pdf.service.ts`) uses `parse_with_pymupdf` as the primary engine for born-digital PDFs. For all three dev smoke test documents (`lokesh_resume.pdf`, `02_The_Task_Decomposition_Bible.pdf`, `01_The_RAG_Masterclass.pdf`), `parse_with_pymupdf` was successfully executed and recorded in `timings.stages={'pymupdf': elapsed_ms}` and `flags=['legacy_parser:pymupdf']`. **This path strictly equals the production default execution path.**

---

## 5. Metrics Before $\to$ After

Evaluation conducted on the 3 real Phase 0 PDFs (`lokesh_resume.pdf`, `02_The_Task_Decomposition_Bible.pdf`, `01_The_RAG_Masterclass.pdf`):

| Measure                             |  Phase 1 Status   |                Phase 2A Judge (Oracle on Dev)                 |        Phase 2A Judge (Real Legacy on Dev)         | Production Target |
| :---------------------------------- | :---------------: | :-----------------------------------------------------------: | :------------------------------------------------: | :---------------: |
| **Silent-wrong rate**               | Contract enforced | **0.00%** (95% CI: [0.00%, 56.15%], Rule-of-3: $\le 1.0000$)  |       **66.67%** (95% CI: [20.77%, 93.85%])        |    $\le 1.0\%$    |
| **Auto-accept rate**                | Contract enforced |            **100.00%** (95% CI: [43.85%, 100.00%])            |      **100.00%** (95% CI: [43.85%, 100.00%])       |   $\ge 80.0\%$    |
| **Error-detection recall**          | Contract enforced |           **n/a** ($n = 0$ boundary errors present)           | **0.00%** (95% CI: [0.00%, 1.99%], $n=189$ errors) |   $\ge 95.0\%$    |
| **no_structure-misroute rate**      |   Spec defined    |              **n/a** ($n = 0$ no_structure docs)              |        **n/a** ($n = 0$ no_structure docs)         |    $\le 1.0\%$    |
| **Boundary F1 ($t=0$, with title)** | Contract enforced |             **1.0000** (95% CI: [1.0000, 1.0000])             |       **0.0780** (95% CI: [0.0741, 1.0000])        |   Beat baseline   |
| **Boundary F1 ($t=0$, no title)**   | Contract enforced |             **1.0000** (95% CI: [1.0000, 1.0000])             |       **0.1171** (95% CI: [0.1037, 1.0000])        |   Beat baseline   |
| **Boundary F1 ($t=1$, with title)** | Contract enforced |             **1.0000** (95% CI: [1.0000, 1.0000])             |       **0.0780** (95% CI: [0.0741, 1.0000])        |   Beat baseline   |
| **Document-exact rate**             | Contract enforced |                      **100.00%** ($3/3$)                      |          **33.33%** ($1/3$, resume only)           |     Tracking      |
| **Type accuracy ($t=0$)**           | Contract enforced |                          **100.00%**                          |        **33.33%** (over matched boundaries)        |   $\ge 95.0\%$    |
| **p50 / p95 Latency (wall time)**   | Contract enforced |                      **0.0 ms / 0.1 ms**                      |              **170.6 ms / 458.4 ms**               | $\le 10\text{ s}$ |
| **Evaluation Determinism**          |   Not evaluated   |      **100% bit-for-bit** (0 diff across repeated runs)       |           **100% bit-for-bit** (metrics)           |       100%        |
| **Test Split Safety**               |  Not implemented  | **Locked** (exits 1 without `--i-know-this-is-the-final-run`) |                     **Locked**                     |      Locked       |

---

## 6. Real Pipeline Markdown Summaries (Smoke Test on 3 Real PDFs)

### 6.1 Oracle Pipeline Summary

```markdown
# Chapter Extraction Evaluation Report: `oracle` on `dev` split

**Total Documents Evaluated ($n$):** 3

## 1. Primary Playbook Measures

| Measure                               |          Value          |               95% Interval                |     Sample Size ($n$)     |
| :------------------------------------ | :---------------------: | :---------------------------------------: | :-----------------------: |
| **Silent-wrong rate**                 |        **0.00%**        | [0.00%, 56.15%] (Rule of 3: $\le 1.0000$) |   $n = 3$ auto-accepted   |
| **Auto-accept rate**                  |       **100.00%**       |             [43.85%, 100.00%]             |       $n = 3$ docs        |
| **Error-detection recall**            |         **n/a**         |                    n/a                    |  $n = 0$ boundary errors  |
| **no_structure-misroute rate**        |         **n/a**         |                    n/a                    | $n = 0$ no_structure docs |
| **Boundary F1 at $t=0$ (with title)** |       **1.0000**        |             [1.0000, 1.0000]              | $n = 3$ docs (bootstrap)  |
| Boundary F1 at $t=0$ (no title)       |         1.0000          |             [1.0000, 1.0000]              |       $n = 3$ docs        |
| Boundary F1 at $t=1$ (with title)     |         1.0000          |             [1.0000, 1.0000]              |       $n = 3$ docs        |
| Type accuracy (matched $t=0$)         |         100.00%         |                     —                     |  over matched boundaries  |
| Document-exact rate                   |         100.00%         |             [43.85%, 100.00%]             |       $n = 3$ docs        |
| p50 / p95 latency                     |     0.0 ms / 0.1 ms     |                     —                     |   born-digital & scans    |
| Average LLM calls / tokens            | 0.00 calls / 0.0 tokens |                     —                     |       per document        |

> [!NOTE]
> _Boundary metrics strictly exclude document opening (0, 0.0) and terminating (last page, 1.0) edges per SPEC §4.1 / §5._
> _Statistical property: Zero errors in $n = 3$ auto-accepted documents bounds the silent-wrong rate at approximately $3/n = 1.0000$ ($3/n$ rule)._

## 2. Strata Performance Breakdown

| Stratum   | Documents ($n$) | Boundary F1 ($t=0$, title) | Document-Exact Rate | Silent-Wrong Rate |
| :-------- | :-------------: | :------------------------: | :-----------------: | :---------------: |
| `book`    |        2        |           1.0000           |       100.0%        |       0.0%        |
| `other`   |        1        |           1.0000           |       100.0%        |       0.0%        |
| `digital` |        3        |           1.0000           |       100.0%        |       0.0%        |
| `lang=en` |        3        |           1.0000           |       100.0%        |       0.0%        |

## 3. Reliability & Calibration Table

| Confidence Decile | Documents ($n$) | Mean Confidence | Observed Exact Rate | Mean Boundary F1 | Error Count |
| :---------------- | :-------------: | :-------------: | :-----------------: | :--------------: | :---------: |
| `[0.0, 0.1)`      |        0        |      0.05       |        0.0%         |      0.0000      |      0      |
| `[0.1, 0.2)`      |        0        |      0.15       |        0.0%         |      0.0000      |      0      |
| `[0.2, 0.3)`      |        0        |      0.25       |        0.0%         |      0.0000      |      0      |
| `[0.3, 0.4)`      |        0        |      0.35       |        0.0%         |      0.0000      |      0      |
| `[0.4, 0.5)`      |        0        |      0.45       |        0.0%         |      0.0000      |      0      |
| `[0.5, 0.6)`      |        0        |      0.55       |        0.0%         |      0.0000      |      0      |
| `[0.6, 0.7)`      |        0        |      0.65       |        0.0%         |      0.0000      |      0      |
| `[0.7, 0.8)`      |        0        |      0.75       |        0.0%         |      0.0000      |      0      |
| `[0.8, 0.9)`      |        0        |      0.85       |        0.0%         |      0.0000      |      0      |
| `[0.9, 1.0)`      |        3        |      1.00       |       100.0%        |      1.0000      |      0      |

## 4. Failing Documents List

Zero failing documents in this evaluation run (100% document-exact).
```

### 6.2 Legacy Pipeline Summary (Real Extractor on Real PDFs)

```markdown
# Chapter Extraction Evaluation Report: `legacy` on `dev` split

**Total Documents Evaluated ($n$):** 3

## 1. Primary Playbook Measures

| Measure                               |          Value          |   95% Interval    |     Sample Size ($n$)     |
| :------------------------------------ | :---------------------: | :---------------: | :-----------------------: |
| **Silent-wrong rate**                 |       **66.67%**        | [20.77%, 93.85%]  |   $n = 3$ auto-accepted   |
| **Auto-accept rate**                  |       **100.00%**       | [43.85%, 100.00%] |       $n = 3$ docs        |
| **Error-detection recall**            |        **0.00%**        |  [0.00%, 1.99%]   | $n = 189$ boundary errors |
| **no_structure-misroute rate**        |         **n/a**         |        n/a        | $n = 0$ no_structure docs |
| **Boundary F1 at $t=0$ (with title)** |       **0.0780**        | [0.0741, 1.0000]  | $n = 3$ docs (bootstrap)  |
| Boundary F1 at $t=0$ (no title)       |         0.1171          | [0.1037, 1.0000]  |       $n = 3$ docs        |
| Boundary F1 at $t=1$ (with title)     |         0.0780          | [0.0741, 1.0000]  |       $n = 3$ docs        |
| Type accuracy (matched $t=0$)         |         33.33%          |         —         |  over matched boundaries  |
| Document-exact rate                   |         33.33%          |  [6.15%, 79.23%]  |       $n = 3$ docs        |
| p50 / p95 latency                     |   170.6 ms / 458.4 ms   |         —         |   born-digital & scans    |
| Average LLM calls / tokens            | 0.00 calls / 0.0 tokens |         —         |       per document        |

> [!NOTE]
> _Boundary metrics strictly exclude document opening (0, 0.0) and terminating (last page, 1.0) edges per SPEC §4.1 / §5._

## 2. Strata Performance Breakdown

| Stratum   | Documents ($n$) | Boundary F1 ($t=0$, title) | Document-Exact Rate | Silent-Wrong Rate |
| :-------- | :-------------: | :------------------------: | :-----------------: | :---------------: |
| `book`    |        2        |           0.0780           |        0.0%         |      100.0%       |
| `other`   |        1        |           1.0000           |       100.0%        |       0.0%        |
| `digital` |        3        |           0.0780           |        33.3%        |       66.7%       |
| `lang=en` |        3        |           0.0780           |        33.3%        |       66.7%       |

## 3. Reliability & Calibration Table

| Confidence Decile | Documents ($n$) | Mean Confidence | Observed Exact Rate | Mean Boundary F1 | Error Count |
| :---------------- | :-------------: | :-------------: | :-----------------: | :--------------: | :---------: |
| `[0.0, 0.1)`      |        0        |      0.05       |        0.0%         |      0.0000      |      0      |
| `[0.1, 0.2)`      |        0        |      0.15       |        0.0%         |      0.0000      |      0      |
| `[0.2, 0.3)`      |        0        |      0.25       |        0.0%         |      0.0000      |      0      |
| `[0.3, 0.4)`      |        0        |      0.35       |        0.0%         |      0.0000      |      0      |
| `[0.4, 0.5)`      |        0        |      0.45       |        0.0%         |      0.0000      |      0      |
| `[0.5, 0.6)`      |        0        |      0.55       |        0.0%         |      0.0000      |      0      |
| `[0.6, 0.7)`      |        0        |      0.65       |        0.0%         |      0.0000      |      0      |
| `[0.7, 0.8)`      |        0        |      0.75       |        0.0%         |      0.0000      |      0      |
| `[0.8, 0.9)`      |        0        |      0.85       |        0.0%         |      0.0000      |      0      |
| `[0.9, 1.0)`      |        3        |      0.95       |        33.3%        |      0.3866      |      2      |

## 4. Failing Documents List

- **`ee1d6f28fa9cab24...`** (`book`, status=`auto_accepted`, conf=0.95): Missed 2 gold boundary(s); Extra 123 predicted boundary(s); Title mismatch on page-matched boundary; Segment type mismatch on matched boundary (0.0%)
- **`ed1b7688772f0e89...`** (`book`, status=`auto_accepted`, conf=0.95): Missed 2 gold boundary(s); Extra 62 predicted boundary(s); Title mismatch on page-matched boundary; Segment type mismatch on matched boundary (80.0%)
```

---

## 7. Needs Human Decision (Unified Register of Judge Choices)

The following architectural choices, applied decisions, and provenance items are recorded for human stakeholder awareness and confirmation:

| #   | Item / Judge Architectural Choice                               | Implementation in Phase 2A                                                                                                                                                                                                                                                                                                                                                                                                   | Alternative                                                                     | Implication & Owner                                                                                                                                                                                       |
| :-- | :-------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Document-Exact Requiring Type Accuracy**                      | A document is classified as `Document-Exact` if and only if $FP = 0$ and $FN = 0$ at $t=0$ with title match $\ge 0.85$, **AND** `Type Accuracy == 1.0` (all matched boundaries have matching `segment_type`).                                                                                                                                                                                                                | Require boundary and title match only, ignoring `segment_type`.                 | Stricter standard: classifying a `part` as `chapter` or `back_matter` as `front_matter` fails document-exactness. Owner: Product / AI Lead.                                                               |
| 2   | **Error-Detection Recall Scope (Human Decision Applied)**       | When evaluating error-detection recall, boundary errors in `needs_review` and `failed` documents are counted as caught/detected ($100\%$). Errors in `no_structure` documents are **NOT** counted as detected ($0\%$). In `auto_accepted` documents, only errors explicitly listed in `uncertain_boundaries` count as detected. When total errors in corpus = 0, error-detection recall is printed as **n/a** (not $100\%$). | Count `no_structure` as detecting errors, or default undefined rate to $100\%$. | Unsegmented documents misrouted to `no_structure` do not catch boundary errors; routing a whole document to review does. Setting 0 errors to n/a prevents false perfection claims. Owner: Lead Architect. |
| 3   | **no_structure-Misroute Rate Metric (Human Decision Applied)**  | Added metric computing the ratio of `no_structure` documents whose gold ground truth contains $\ge 1$ internal boundary to total `no_structure` documents, reported with 95% Wilson interval. Reports **n/a** when $n_{\text{no\_structure}} = 0$.                                                                                                                                                                           | Omit metric or merge with auto-accept.                                          | Specifically quantifies how often genuine multi-chapter documents are abandoned as unstructured. Owner: Lead Architect.                                                                                   |
| 4   | **Segment Types in EVAL.md**                                    | SPEC v1.0.0 defines exactly 5 segment types: `front_matter`, `part`, `chapter`, `back_matter`, `other`. Per SPEC Ruling 4, appendices are classified under `back_matter` with `display_number: "A"`. An earlier draft of `EVAL.md` erroneously listed `appendix` as an independent enum value; this has been corrected.                                                                                                      | Introduce `appendix` as a distinct 6th schema type in v1.1.0.                   | Deferred: changing schema requires modifying frozen contracts. Kept as `back_matter` for v1.0.0. Owner: Core Team.                                                                                        |
| 5   | **Binomial Confidence Interval Wording**                        | The interval implemented in `eval/metrics/intervals.py` is the standard Wilson score interval without continuity correction, incorporating the Rule-of-Three bound ($\le 3/n$) when $k = 0$. The documentation in `EVAL.md` and report initially described it as "with continuity correction"; the wording has been corrected to "standard Wilson score interval".                                                           | Implement Newcombe continuity-corrected Wilson interval ($\pm 0.5$).            | Standard Wilson has better coverage properties for small samples and avoids overly conservative intervals. Owner: Lead Architect.                                                                         |
| 6   | **Latency Measurement & Determinism Isolation**                 | Latency ($p50, p95$) is computed per document from measured wall-clock time of each pipeline invocation. Timings are stored in a separate top-level `runtime_timings` dictionary in the JSON output, outside the `metrics` section, so that automated diff checks on metrics are 100% bit-for-bit deterministic.                                                                                                             | Include latency inside stratum metrics dictionaries.                            | Removing timings from the compared metrics section prevents machine load/clock jitter from breaking regression determinism gates. Owner: Lead Architect.                                                  |
| 7   | **Provenance & License Confirmation: Lokesh Resume**            | `fixtures/eval/dev/lokesh_resume.json` points to `loki/.../Lokesh_resume.pdf`. In accordance with close-out instructions, `license` is recorded as `"unknown"` and `label_quality` as `"agent_draft_unreviewed"`.                                                                                                                                                                                                            | Obtain formal permission or synthetic replacement.                              | **Needs Human Decision:** Human stakeholder must confirm licensing and redistribution terms before shipping to external corpus. Owner: Human Reviewer.                                                    |
| 8   | **Provenance & License Confirmation: Task Decomposition Bible** | `fixtures/eval/dev/task_decomposition_bible.json` points to `loki/.../02_The_Task_Decomposition_Bible.pdf`. `license` is recorded as `"unknown"` and `label_quality` as `"agent_draft_unreviewed"`.                                                                                                                                                                                                                          | Obtain author permission or CC license verification.                            | **Needs Human Decision:** Human stakeholder must confirm licensing and redistribution terms before shipping to external corpus. Owner: Human Reviewer.                                                    |
| 9   | **Provenance & License Confirmation: RAG Masterclass**          | `fixtures/eval/dev/rag_masterclass.json` points to `loki/.../01_The_RAG_Masterclass.pdf`. `license` is recorded as `"unknown"` and `label_quality` as `"agent_draft_unreviewed"`.                                                                                                                                                                                                                                            | Obtain author permission or CC license verification.                            | **Needs Human Decision:** Human stakeholder must confirm licensing and redistribution terms before shipping to external corpus. Owner: Human Reviewer.                                                    |

---

## 8. Risks

1. **Over-Segmentation in Legacy and Naive Pipelines**: The legacy regex extractor produces extreme over-segmentation on books with complex tables or bullet lists (e.g. 129 chapters on 100 pages). The adapter must continuously guard boundary allocation so that multiple same-page chapters do not violate spatial monotonicity.
2. **Small Dev Sample Size ($n = 3$)**: While the 3 real PDFs provide a comprehensive digital smoke test, statistical intervals for binomial rates are wide (e.g. $[20.8\%, 93.9\%]$). Narrowing the confidence intervals to verify the $\le 1.0\%$ silent-wrong target requires the 50-document dev corpus scheduled for Phase 2B.
3. **Execution Time Drift in Latency Metrics**: Wall-clock latency measurements ($p50, p95$) vary across machines and CPU load. Segregating timings into `runtime_timings` ensures evaluation determinism checks remain 100% bit-for-bit reproducible.

---

## 9. Known Issues (Carried Forward & New)

### Carried Forward from Phase 1

- `no_structure` confidence cap and its effect on calibration (Owner: Phase 5).
- `thresholds.review` semantics (Owner: Phase 5).
- Header and footer bands detected per document, not constants (Owner: Phase 4).
- Hand-written Zod and Pydantic schemas drift risk (Owner: Phase 4 codegen decision).
- Git provenance of 48 pre-existing unrelated tracked changes is unconfirmed. None were touched.
- Seed fixtures in `fixtures/eval/labels/` are synthetic/dev fixtures and do not count as final blind test data.

### New in Phase 2A

- `eval/FROZEN.sha256` is not yet generated on the live branch because the human performs the official freeze ceremony after acceptance (automated self-check verifies properly in dry run).

---

## 10. Next Steps (Phase 2B Preview)

Phase 2B will focus exclusively on corpus expansion tooling:

1. **Synthetic Document Generator**: Generating multi-chapter PDFs with varied typographic hierarchies, front matter, appendices, running headers/footers, and known boundary ground truth.
2. **Labeling Tool / Helper**: CLI or lightweight interface for human labeling of real-world PDFs into `GoldDocumentLabel` format.
3. **50-Document Dev Corpus**: First milestone toward the 200 dev + 300 test corpus approved in Decision #4.

---

## 11. Git Status & Scoped Diff Stat

### 11.1 Working Tree State & Unrelated Tracked Changes

The working tree contains **48 pre-existing tracked changes** that predate Phase 1/Phase 2 chapter extraction work (in `backend/`, `frontend/`, `packages/contracts/src/utils/visualValidation.ts`, etc.). As mandated by the Master rules and charter:

- **Zero unrelated files were touched, staged, or committed.**
- All Phase 2A deliverables are strictly confined to chapter evaluation paths.
- Do NOT run `eval freeze`. Do NOT commit.

### 11.2 Scoped Git Check

Running `git status` scoped strictly to chapter extraction and eval paths:

```bash
$ git status -- eval tests/eval fixtures/eval scripts docs/chapters reports
On branch chapters/phase-2
Untracked files:
  (use "git add <file>..." to include in what will be committed)
	docs/chapters/EVAL.md
	eval/
	fixtures/eval/
	reports/eval_legacy_dev.json
	reports/eval_legacy_dev.md
	reports/eval_oracle_dev.json
	reports/eval_oracle_dev.md
	reports/phase-2a.md
	scripts/check-eval-frozen.sh
	tests/eval/
```

### 11.3 Scoped Diff Stat

```bash
$ git diff --stat docs/chapters/ packages/contracts/ python/
 packages/contracts/src/utils/visualValidation.ts | 2 +-
 1 file changed, 1 insertion(+), 1 deletion(-)
```

_(Only the pre-existing visualValidation modification exists; frozen spec, schemas, and example fixtures remain untouched)._
