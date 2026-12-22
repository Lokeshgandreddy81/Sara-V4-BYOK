# Phase 2B-4 Report: Synthetic Generator TOC/Folio Alignment & Adversarial Mismatch Calibration

**Executive Summary:**
Phase 2B-4 resolves the pagination/TOC arithmetic inconsistency in `tools/synth/generator.py` where printed Table of Contents page labels previously disagreed by $\pm 2$ with printed target page folios in `offset_page_numbers` and `toc_with_offset`. Ground-truth chapter boundaries, physical target pages, and printed page folios were preserved 100% unchanged; only the printed TOC text was calibrated so that printed TOC page numbers faithfully reference the printed page folios visible on the chapter opener leaves.

To preserve synthetic stress testing against defective or mismatched publisher TOCs, an explicit 22nd pattern, `toc_folio_mismatch`, was authored and appended at the end of `tools/synth/patterns.py` (8 variants, `synth_169` through `synth_176`), intentionally reproducing the $\pm 2$ mismatch behavior under controlled adversarial conditions.

Rebuilding the synthetic corpus with seed 42 yielded **176 variants across 22 patterns** (8 variants per pattern):

- **152 untouched variants** are 100% byte-identical (identical SHA-256) to pre-2B-4 baselines.
- **16 variants** from `offset_page_numbers` and `toc_with_offset` changed SHA-256 as expected due to the updated TOC text.
- **8 new variants** were generated for `toc_folio_mismatch`.
- **100% cross-process determinism** verified across subprocesses with differing `PYTHONHASHSEED=1` and `2`.
- **Independent DocModel Audit:** 100% of all 672 internal boundaries match the extracted heading line top within 0.005 (max delta 0.000033, 0 failures).
- **Oracle Pipeline:** Achieves 1.0000 across all metrics on the 176-document `synth` split (0 failing documents).
- **Signal Hit Rate:** On the two fixed patterns, `printed_toc` hit rate jumped from 51.4% and 26.9% to **100.0%** (35/35 and 26/26). Across all 24 TOC-bearing documents in the 3 standard TOC patterns, the hit rate is **100.0%** (95/95).
- **Stop Condition:** The title-aware hit rate on the two fixed patterns is 100.0% ($\ge 0.50$), so the STOP condition was **NOT TRIGGERED**.

---

## 1. Quality Gates & Verification Checklist

| Gate Requirement                |                  Target / Constraint                   |              Observed Status               | Verification Method                                                       |
| :------------------------------ | :----------------------------------------------------: | :----------------------------------------: | :------------------------------------------------------------------------ |
| **Frozen Inputs Verification**  |               31/31 files match SHA-256                |            **PASS (31/31 OK)**             | `shasum -a 256 -c docs/chapters/FROZEN.sha256`                            |
| **Untouched PDF Invariance**    |       152/152 untouched variants byte-identical        |    **PASS (152/152 exact SHA matches)**    | Manifest comparison against pre-2B-4 baseline                             |
| **Targeted Pattern Changes**    |            Only 16 variants changed SHA-256            |     **PASS (16 changed, 8 new added)**     | Audit against pre-2B-4 `/tmp/baseline_2b4.json`                           |
| **Cross-Process Determinism**   |     Byte-identical under `PYTHONHASHSEED=1` & `2`      |          **PASS (0 mismatches)**           | `python -m tools.synth verify --seed 42`                                  |
| **Independent DocModel Audit**  |       Heading line top matches $y$ within 0.005        | **PASS (672/672 boundaries, 0 failures)**  | `DocModel` parse on all 176 variants (max $\Delta=0.000033$)              |
| **Oracle Self-Test**            |          1.0000 across all metrics on `synth`          | **PASS (1.0000 F1, 100% Exact, 0 errors)** | `python -m eval run --split synth --pipeline oracle --include-synthetic`  |
| **Stop Condition Evaluation**   |   Title-aware hit rate on fixed patterns $\ge 0.50$    |     **PASS (100.0% hit rate, 61/61)**      | Read-only candidate measurement script                                    |
| **Read-Only Codebase Hygiene**  | 0 diff in `eval/`, `gold/dev`, `chapter_engine/`, etc. |          **PASS (0 diff lines)**           | `git diff eval gold/dev gold/test chapter_engine tests/engine tests/eval` |
| **Tracked Modifications Count** |        Exactly 48 unrelated repo modifications         |            **PASS (48 files)**             | `git status --short \| grep -E '^ M' \| grep -v 'tools\|gold\|docs'`      |
| **Unit Test Suites**            |    100% pass across eval, tools, engine (103 total)    |  **PASS (38 eval, 27 tools, 38 engine)**   | `python -m unittest discover`                                             |

---

## 2. Architectural Problem & Arithmetic Root Cause Analysis

### A. The Discrepancy in Phase 2B-2 Generator

In Phase 2B-2, two synthetic layout patterns modeled front-matter page offsets with different conventions:

1. **`offset_page_numbers`**:
   - Front matter leaves: 2 pages (Page 0 = Cover, Page 1 = TOC).
   - Chapter 1 starts on physical page 2.
   - Body folios were printed using `printed_val = max(1, p_phys - fm_pages + 1)`.
   - On physical page 2 (Chapter 1), the printed folio was $2 - 2 + 1 = 1$.
   - On physical page $p_{phys} = 2 + ch\_i \times pages\_per\_ch$, the printed folio was $ch\_i \times pages\_per\_ch + 1$.
   - **The Bug:** In `generator.py`, `offset_page_numbers` fell into the generic `else` branch of the TOC renderer, which formatted the TOC line as:
     $$t\_line = \text{"Chapter } \dots \text{ " } + (ch\_i \times pages\_per\_ch + fm\_pages + 1)$$
   - Because $fm\_pages = 2$, the TOC printed $ch\_i \times pages\_per\_ch + 3$.
   - Chapter 1's TOC line listed page "3", while the chapter opener displayed printed folio "1". Discrepancy: $+2$.

2. **`toc_with_offset`**:
   - Front matter leaves: 2 pages (Page 0 = Cover, Page 1 = TOC).
   - Chapter 1 starts on physical page 2.
   - Body folios were printed using 1-based physical numbering: $p_{phys} + 1$.
   - On physical page 2 (Chapter 1), the printed folio was $2 + 1 = 3$.
   - **The Bug:** In `generator.py`, the explicit `elif pattern_name == "toc_with_offset":` block formatted the TOC line as:
     $$t\_line = \text{"Chapter } \dots \text{ " } + (ch\_i \times pages\_per\_ch + 1)$$
   - Chapter 1's TOC line listed page "1", while the chapter opener displayed printed folio "3". Discrepancy: $-2$.

### B. Impact on Downstream Extraction Signals

When `chapter_engine.signals.printed_toc` extracted the printed numbers from the TOC and resolved physical target pages via `PageMapModel`, the $\pm 2$ offset caused candidates to point 2 pages away from the actual chapter openers:

- In `offset_page_numbers`, `printed_toc` achieved only 51.4% hit rate (18/35).
- In `toc_with_offset`, `printed_toc` achieved only 26.9% hit rate (7/26).

---

## 3. Pattern Calibration & Authoring of Pattern 22 (`toc_folio_mismatch`)

### A. Generator Calibration

In `tools/synth/generator.py`:

1. **`offset_page_numbers`**:
   - Retained body folio formula: `max(1, p_phys - fm_pages + 1)` (Chapter 1 has folio 1).
   - Calibrated TOC line:
     ```python
     elif pattern_name == "offset_page_numbers":
         p_fm.insert_text(fitz.Point(72, 90), "Table of Contents", fontsize=16, fontname="hebo")
         for ch_i in range(num_chapters):
             t_line = f"Chapter {ch_i+1}: {SAMPLE_TOPICS[ch_i % len(SAMPLE_TOPICS)]} .................... {ch_i * pages_per_ch + 1}"
             p_fm.insert_text(fitz.Point(72, 130 + ch_i * 25), t_line, fontsize=10, fontname="times-roman")
     ```
   - Result: TOC page number ($ch\_i \times pages\_per\_ch + 1$) exactly matches target page printed folio ($ch\_i \times pages\_per\_ch + 1$).

2. **`toc_with_offset`**:
   - Retained body folio formula: `p_phys + 1` (Chapter 1 has folio 3).
   - Calibrated TOC line:
     ```python
     elif pattern_name == "toc_with_offset":
         p_fm.insert_text(fitz.Point(72, 90), "Table of Contents", fontsize=16, fontname="hebo")
         for ch_i in range(num_chapters):
             printed_num = ch_i * pages_per_ch + fm_pages + 1
             t_line = f"Chapter {ch_i+1}: {SAMPLE_TOPICS[ch_i % len(SAMPLE_TOPICS)]} .................... {printed_num}"
             p_fm.insert_text(fitz.Point(72, 130 + ch_i * 25), t_line, fontsize=10, fontname="times-roman")
     ```
   - Result: TOC page number ($ch\_i \times pages\_per\_ch + 3$) exactly matches target page printed folio ($p_{phys} + 1 = 2 + ch\_i \times pages\_per\_ch + 1 = ch\_i \times pages\_per\_ch + 3$).

### B. New 22nd Pattern: `toc_folio_mismatch`

To retain an adversarial stress case modeling defective books where publisher TOCs do not match printed folios, a new pattern was added:

- **Specification (`tools/synth/patterns.py`):**
  ```python
  PatternSpec(
      name="toc_folio_mismatch",
      category="navigation",
      description="Printed Table of Contents numbers disagree with printed page folios (adversarial stress)",
      doc_type="book",
      language="en",
      script="Latin",
  )
  ```
- **Generator Implementation (`tools/synth/generator.py`):**
  - Included in `fm_pages = 2`.
  - Body folios printed as standard physical numbers: $p_{phys} + 1$ (starts at 3 for Chapter 1).
  - TOC printed with offset starting at 1: $ch\_i \times pages\_per\_ch + 1$ (starts at 1 for Chapter 1).
  - Intentional discrepancy: $\Delta = -2$.

---

## 4. Invariance & Rebuild Verification

The synthetic corpus was rebuilt using:

```bash
CHAPTER_CORPUS_DIR=~/chapter-corpus .venv/bin/python -m tools.synth build --seed 42 --count 176
```

### Manifest Reconciliation vs `/tmp/baseline_2b4.json`:

- **Total pre-2B-4 variants:** 168
- **Total post-2B-4 variants:** 176 (across 22 patterns, exactly 8 per pattern)
- **Untouched patterns (19 patterns, 152 variants):**
  - 152 of 152 variants produced **100% byte-identical PDF binaries** with matching SHA-256 hashes.
- **Modified patterns (2 patterns, 16 variants):**
  - Exactly 8 variants of `offset_page_numbers` changed SHA-256.
  - Exactly 8 variants of `toc_with_offset` changed SHA-256.
  - The 16 stale label files in `gold/synth/` were removed and replaced with new valid schema labels.
- **New pattern (1 pattern, 8 variants):**
  - Exactly 8 variants of `toc_folio_mismatch` were created (`synth_169` through `synth_176`).

### Determinism Verification:

Executed `python -m tools.synth verify --seed 42`, running two isolated subprocesses under `PYTHONHASHSEED=1` and `PYTHONHASHSEED=2`.

- Result: **0 mismatches**. All 176 variants are byte-identical across processes.

---

## 5. Independent Measurement Proof with DocModel & PyMuPDF

### A. Independent DocModel Boundary Y Audit

Every labeled boundary across all 176 synthetic variants was evaluated against the extracted heading line top ($y_{top} = \text{line.bbox.y0}$) measured by `DocModel`:

- **Total synthetic variants evaluated:** 176
- **Total internal boundaries evaluated:** 672
- **Boundaries with $\Delta \le 0.005$:** 672 (100.0%)
- **Boundaries with $\Delta > 0.005$:** 0 (0.0%)
- **Maximum observed $\Delta$:** 0.000033
- **Status:** **PASSED**

### B. Direct PyMuPDF Alignment Unit Test

A new regression test was added to `tests/tools/test_synth.py` (`test_toc_page_folio_alignment_and_mismatch`):

1. Verifies `offset_page_numbers`: TOC entry has label "1", Chapter 1 page has printed folio "1".
2. Verifies `toc_with_offset`: TOC entry has label "3", Chapter 1 page has printed folio "3".
3. Verifies `toc_folio_mismatch`: TOC entry has label "1", Chapter 1 page has printed folio "3" (asserts intentional mismatch).

---

## 6. Descriptive Signal Measurements

Using `tests/engine/measure_signals.py` and direct candidate evaluation across the 24 TOC-bearing documents:

### Before vs After Signal Comparison (Chapter Candidate Hit Rate):

| Pattern                       | Variants | Gold Ch. | Pre-2B-4 Hits | Pre-2B-4 Hit% | Post-2B-4 Hits | Post-2B-4 Hit% | Post-2B-4 Title Hit% |
| :---------------------------- | :------: | :------: | :-----------: | :-----------: | :------------: | :------------: | :------------------: |
| `offset_page_numbers`         |    8     |    35    |    18 / 35    |     51.4%     |  **35 / 35**   |   **100.0%**   |  **100.0% (35/35)**  |
| `toc_with_offset`             |    8     |    26    |    7 / 26     |     26.9%     |  **26 / 26**   |   **100.0%**   |  **100.0% (26/26)**  |
| `roman_numeral_front_matter`  |    8     |    34    |    34 / 34    |    100.0%     |  **34 / 34**   |   **100.0%**   |  **100.0% (34/34)**  |
| **Combined Standard TOCs**    |  **24**  |  **95**  |  **59 / 95**  |   **62.1%**   |  **95 / 95**   |   **100.0%**   |  **100.0% (95/95)**  |
| `toc_folio_mismatch` (Stress) |    8     |    30    |      N/A      |      N/A      |  **11 / 30**   |   **36.7%**    |   **0.0% (0/30)**    |

- In `offset_page_numbers`, all 35 chapter starts are now discovered with exact title and page match ($100.0\%$).
- In `toc_with_offset`, all 26 chapter starts are now discovered with exact title and page match ($100.0\%$).
- In `toc_folio_mismatch`, the intentional offset causes 19 of 30 targets to miss, providing the exact failure stress test intended for downstream conflict reconciliation.

---

## 7. Known Issues, Risks & Stop Conditions Evaluation

### A. Stop Condition Evaluation

- **Condition:** _"STOP IF: Title-aware hit rate on the two fixed patterns falls below 0.5."_
- **Observed Data:**
  - `offset_page_numbers`: Title-aware hit rate = $35 / 35 = \mathbf{100.0\%} \ge 0.50$
  - `toc_with_offset`: Title-aware hit rate = $26 / 26 = \mathbf{100.0\%} \ge 0.50$
  - Combined fixed patterns: $61 / 61 = \mathbf{100.0\%}$
- **Conclusion:** Condition is **NOT TRIGGERED**.

### B. Known Issues Catalog

1. **Adversarial Mismatch Discards:** In `toc_folio_mismatch`, candidates emitted from the mismatched TOC map to pages offset by 2. Downstream signals (heading geometric detection, bookmarks, running headers) in Phase 4B-2 and Phase 5 will be responsible for resolving candidate conflicts.
2. **Phase 3 Gate:** Corpus count on real documents remains at 0/50 reviewed documents (0/25 gold). Phase 3 human labeling is the gating prerequisite before releases.

---

## 8. Verifiable Output Tails & Command Logs

### A. Frozen Inputs Verification

```bash
$ shasum -a 256 -c docs/chapters/FROZEN.sha256
```

```text
docs/chapters/SPEC.md: OK
packages/contracts/src/schemas/chapterExtraction.ts: OK
python/src/chapter_schemas.py: OK
docs/chapters/examples/valid/book_with_parts.json: OK
docs/chapters/examples/valid/clean_book.json: OK
docs/chapters/examples/valid/failure.json: OK
docs/chapters/examples/valid/needs_review_flagged.json: OK
docs/chapters/examples/valid/scanned_book.json: OK
docs/chapters/examples/valid/shared_page_book.json: OK
docs/chapters/examples/valid/synthetic_paper_without_chapters.json: OK
docs/chapters/examples/valid/synthetic_presentation_slide_deck.json: OK
docs/chapters/examples/valid/toc_with_offset.json: OK
docs/chapters/examples/invalid/broken_confidence_out_of_range.json: OK
docs/chapters/examples/invalid/broken_coverage_gap.json: OK
docs/chapters/examples/invalid/broken_empty_title.json: OK
docs/chapters/examples/invalid/broken_failed_with_segments.json: OK
docs/chapters/examples/invalid/broken_invalid_status.json: OK
docs/chapters/examples/invalid/broken_leading_gap.json: OK
docs/chapters/examples/invalid/broken_needs_review_below_threshold.json: OK
docs/chapters/examples/invalid/broken_needs_review_without_uncertainty.json: OK
docs/chapters/examples/invalid/broken_no_structure_high_confidence.json: OK
docs/chapters/examples/invalid/broken_no_structure_overlap.json: OK
docs/chapters/examples/invalid/broken_one_page_gap.json: OK
docs/chapters/examples/invalid/broken_overlapping_segments.json: OK
docs/chapters/examples/invalid/broken_segments_out_of_order.json: OK
docs/chapters/examples/invalid/broken_status_confidence_disagreement.json: OK
docs/chapters/examples/invalid/broken_thresholds_inverted.json: OK
docs/chapters/examples/invalid/broken_trailing_gap.json: OK
docs/chapters/examples/invalid/broken_uncertain_auto_accepted.json: OK
docs/chapters/examples/invalid/broken_unordered_boundaries.json: OK
docs/chapters/examples/invalid/broken_zero_length_segment.json: OK
```

**Status: 31/31 OK.**

### B. Per-Directory Test Discovery Suites

```bash
$ .venv/bin/python -m unittest discover -s tests/eval
Ran 38 tests in 0.937s
OK

$ .venv/bin/python -m unittest discover -s tests/tools
Ran 27 tests in 4.394s
OK

$ .venv/bin/python -m unittest discover -s tests/engine
Ran 38 tests in 0.267s
OK
```

**Total Repository Test Count: 103 tests (0 failures, 0 errors).**

### C. Corpus Rebuild & Verification

```bash
$ CHAPTER_CORPUS_DIR=~/chapter-corpus .venv/bin/python -m tools.synth build --seed 42 --count 176
Building synthetic stress set: 176 variants (8 per pattern across 22 patterns, seed=42)...
Generated 176 synthetic variants.
PDFs written to: /Users/lokeshgandreddy/chapter-corpus/pdfs
Labels written to: /Users/lokeshgandreddy/Desktop/PEERS/journal/gold/synth
Manifest written to: /Users/lokeshgandreddy/Desktop/PEERS/journal/gold/synth/manifest.json

$ .venv/bin/python -m tools.synth verify --seed 42
REPRODUCIBILITY VERIFICATION PASSED: All variants generated byte-identical SHA-256 hashes.
```

### D. Oracle Evaluation on 176 Synthetic Documents

```bash
$ CHAPTER_CORPUS_DIR=~/chapter-corpus .venv/bin/python -m eval run --split synth --pipeline oracle --include-synthetic --out reports/eval_oracle_synth.json
Loaded 176 label file(s) for split 'synth'
Including 176 synthetic document(s) in evaluation.
Saved evaluation JSON: reports/eval_oracle_synth.json
Saved evaluation Markdown: reports/eval_oracle_synth.md
```

Metrics summary:

- `total_documents`: 176
- `overall.document_exact_rate`: 1.0000
- `overall.boundary_f1_t0_primary`: 1.0000
- `overall.auto_accept_rate`: 1.0000
- `overall.silent_wrong_rate`: 0.0000
- `failing_documents`: 0

### E. Real Dev Corpus Count Check

```bash
$ .venv/bin/python -m eval count --split dev
================================================================================
Corpus Count Summary: 'dev' split (3 total documents)
================================================================================
  - gold                      :    0
  - silver                    :    0
  - synthetic                 :    0
  - agent_draft_unreviewed    :    3
--------------------------------------------------------------------------------
Total Reviewed Real Documents (gold + silver): 0 (target: >= 50)
Human Gold Documents: 0 (target: >= 25)
Phase 3 Gate Status: NOT MET (0/50 reviewed, 0/25 gold)
================================================================================
```

### F. Git Status & Tracked Changes Hygiene

```bash
$ git status --short | grep -E '^ M' | grep -v 'tools/synth\|tests/tools\|gold/synth\|docs/chapters' | wc -l
      48

$ git diff eval gold/dev gold/test chapter_engine tests/engine tests/eval
(0 diff lines)
```

- No `.pyc`, `__pycache__`, or `.cache` files tracked or staged.
- Read-only directories are 100% clean.
