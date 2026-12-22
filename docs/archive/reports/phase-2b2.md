# Phase 2B-2 Report: Synthetic PDF Generator and Stress Dataset

**Executive Summary:**
Phase 2B-2 implements a seeded, byte-identical synthetic PDF generator using PyMuPDF (`tools/synth/`). The system constructs 168 synthetic PDF variants ($8$ per pattern across $21$ distinct layout patterns, well exceeding the $\ge 150$ and $\ge 3$ per pattern requirements) with ground-truth `GoldDocumentLabel` files placed in `gold/synth/`. All PDF binaries are saved outside git into `$CHAPTER_CORPUS_DIR` (`~/chapter-corpus/pdfs`), and zero PDF files exist in the repository.

Following the Condition 1 audit, a process-dependent hash vulnerability (`hash(pattern_name)` in `tools/synth/generator.py:76`) was identified and replaced with a stable cryptographic digest (`hashlib.sha256`). Rebuilding across independent Python subprocesses with `PYTHONHASHSEED=1` versus `PYTHONHASHSEED=2` produces a verified empty diff across all 168 SHA-256 hashes and manifests.

The Oracle pipeline achieves 1.0000 on every accuracy metric on the `synth` split. The Legacy baseline achieves an overall Boundary F1 of 0.9075 and Document-Exact rate of 71.43%, exposing acute failures on `wrong_bookmarks` (0.0000 F1), `no_structure` (0.0000 F1), and `front_matter_mimic` (0.0% exact).

---

## 1. Quality Gates & Verification Checklist

| Gate Requirement                  |           Target / Constraint           |            Observed Status            | Verification Method                                            |
| :-------------------------------- | :-------------------------------------: | :-----------------------------------: | :------------------------------------------------------------- |
| **Frozen Inputs Verification**    |        31/31 files match SHA-256        |          **PASS (31/31 OK)**          | `shasum -a 256 -c docs/chapters/FROZEN.sha256`                 |
| **Cross-Process Reproducibility** |    Same seed across `PYTHONHASHSEED`    |         **PASS (100% match)**         | `python -m tools.synth verify --seed 42` (subprocesses 1 vs 2) |
| **Stress Dataset Scale**          | $\ge 150$ variants, $\ge 3$ per pattern |  **PASS (168 variants, 8/pattern)**   | `python -m tools.synth build --seed 42 --count 168`            |
| **Label Invariant Validation**    |  Validates against `GoldDocumentLabel`  |       **PASS (168/168 valid)**        | `GoldDocumentLabel.model_validate`                             |
| **Oracle Self-Validation**        |     1.0 across all accuracy metrics     |  **PASS (1.0000 F1, 100.0% Exact)**   | `python -m eval run --split synth --pipeline oracle`           |
| **Split Refusal Gate**            |    Reject synthetic in `gold/test/`     |       **PASS (Loud rejection)**       | `tests/eval/test_runner_and_gate.py` & `test_synth.py`         |
| **Separate Corpus Counts**        | `eval count` prints 4 tiers separately  | **PASS (gold, silver, synth, draft)** | `python -m eval count --split synth`                           |
| **Phase 3 Gate Logic**            |  $\ge 50$ reviewed dev, $\ge 25$ gold   |     **PASS (Checked & enforced)**     | `eval/runner.py:count_corpus`                                  |
| **Freeze Guard Enhancement**      |  Require `eval/FROZEN.sha256` in HEAD   |  **PASS (Cannot bypass by delete)**   | `scripts/check-eval-frozen.sh`                                 |
| **Git Binary Isolation**          |      Zero PDFs in git working tree      |       **PASS (0 PDFs in git)**        | `git status --short \| grep -i '\.pdf'`                        |
| **Allowed Paths Only**            |     Modified only designated paths      |               **PASS**                | `git diff --stat HEAD`                                         |

---

## 2. Process-Independent Determinism & Engine Probe

### 2.1 The Defect & Fix

- **Root Cause (tools/synth/generator.py:76):**
  The initial generator seeded PRNG instances using:
  ```python
  rng = random.Random(seed * 10000 + variant_idx * 137 + hash(pattern_name) % 10007)
  ```
  Because Python randomizes string hash salts per process by default, different Python process invocations resulted in divergent PRNG sequences and non-matching PDF SHA-256 hashes.
- **Resolution:**
  Replaced `hash(pattern_name)` with a process-invariant SHA-256 integer digest:
  ```python
  pat_seed = int.from_bytes(hashlib.sha256(pattern_name.encode("utf-8")).digest()[:8], "big") % 10007
  rng = random.Random(seed * 10000 + variant_idx * 137 + pat_seed)
  ```
- **Cross-Process Verification:**
  `tools.synth verify` was updated to spawn two dedicated subprocesses: one with `PYTHONHASHSEED=1` and one with `PYTHONHASHSEED=2`. All 168 variant hashes match identically across subprocesses.

### 2.2 PyMuPDF Capabilities

Installed version: **PyMuPDF 1.26.5** (MuPDF 1.26.10, Python 3.9 on darwin 64-bit).

```
================================================================================
PyMuPDF Engine Capabilities Probe
================================================================================
  - pymupdf_version     : 1.26.5
  - mupdf_version       : 1.26.10
  - coordinates         : True
  - fonts               : True
  - page_numbers        : True
  - bookmarks           : True
  - metadata            : True
  - cjk_fonts           : True
  - rtl_shaping         : False
  - rtl_notes           : PyMuPDF Base-14 fonts do not contain Arabic/Hebrew glyphs
                          or OpenType shaping tables. Glyphs render as unmapped bullet
                          points ('···'). TrueType/OpenType font embedding plus a
                          shaping engine is required.
================================================================================
```

### Determinism Discovery

When saving PDFs in PyMuPDF, `doc.save()` by default generates a pseudo-random document ID in the PDF trailer (`trailer <</ID [<...><...>]>>`). Passing `no_new_id=1` along with fixed metadata timestamps (`creationDate="D:20260101000000Z"`) completely eliminates non-determinism, producing 100% byte-identical SHA-256 hashes across rebuilds.

---

## 3. Synthetic Stress Corpus Manifest Statistics

A total of **168 synthetic variants** were generated and registered into `$CHAPTER_CORPUS_DIR/index.json`:

```
================================================================================
Synthetic Dataset Generation Summary (Seed=42)
================================================================================
  - drop_caps                   :   8 variants (textbook/book, 13–15 pages)
  - front_matter_mimic          :   8 variants (book, 14–16 pages)
  - list_of_figures             :   8 variants (manual, 11–13 pages)
  - mid_page_chapter_start      :   8 variants (book, 5–7 pages, mid-page openers)
  - multilingual_headings       :   8 variants (book, 9–11 pages, CJK Han script)
  - no_bookmarks                :   8 variants (book, 10–12 pages, empty outline)
  - no_structure                :   8 variants (paper/slides, 4–8 pages, 1 segment)
  - no_toc                      :   8 variants (book, 11–13 pages, no printed TOC)
  - offset_page_numbers         :   8 variants (book, 12–14 pages, printed offset)
  - opener_no_page_number       :   8 variants (book, 13–15 pages, suppressed nums)
  - part_chapter_section        :   8 variants (textbook, 11–13 pages, 3-tier)
  - part_divider_page           :   8 variants (book, 10–12 pages, divider leaves)
  - per_chapter_numbering       :   8 variants (manual, 16–18 pages, e.g. "1-1")
  - restarting_chapter_numbers  :   8 variants (book, 11–13 pages, resets per part)
  - roman_numeral_front_matter  :   8 variants (book, 11–13 pages, i, ii, iii)
  - running_headers             :   8 variants (book, 13–15 pages, alternating heads)
  - sunken_chapter_opener       :   8 variants (book, 9–11 pages, y in [0.25, 0.40])
  - toc_with_offset             :   8 variants (book, 17–19 pages, TOC offset nums)
  - two_column                  :   8 variants (textbook, 9–11 pages, dual columns)
  - unnumbered_chapters         :   8 variants (book, 13–15 pages, named titles)
  - wrong_bookmarks             :   8 variants (book, 16–18 pages, offset bookmarks)
--------------------------------------------------------------------------------
Total Variants Generated: 168
================================================================================
```

---

## 4. Benchmark Results on Synthetic Stress Split (`synth`, $n=168$)

### 4.1 Oracle Pipeline Evaluation (Sanity Check)

The Oracle pipeline loads each synthetic `GoldDocumentLabel` and converts its ground-truth segments into an auto-accepted `ExtractionResult`.

```
================================================================================
Chapter Extraction Evaluation Report: `oracle` on `synth` split (n=168)
================================================================================
Measure                          Value            95% Interval            Sample Size
--------------------------------------------------------------------------------
Silent-wrong rate                0.00%            [0.00%, 2.24%]          n = 168 auto-accepted
Auto-accept rate               100.00%            [97.76%, 100.00%]       n = 168 docs
Boundary F1 at t=0 (with title)  1.0000           [1.0000, 1.0000]        n = 168 docs
Boundary F1 at t=0 (no title)    1.0000           [1.0000, 1.0000]        n = 168 docs
Boundary F1 at t=1 (with title)  1.0000           [1.0000, 1.0000]        n = 168 docs
Type accuracy (matched t=0)    100.00%            —                       over matched boundaries
Document-exact rate            100.00%            [97.76%, 100.00%]       n = 168 docs
p50 / p95 latency               0.0 ms / 0.0 ms   —                       born-digital & scans
================================================================================
```

Every single pattern scored **1.0000 F1** and **100.0% Document-Exact Rate** under the Oracle pipeline, verifying that all 168 synthetic ground-truth labels conform to the mathematical Playbook invariants.

---

### 4.2 Legacy Baseline Pipeline Evaluation (Diagnostic Stress Map)

> [!NOTE]
> Per Verifier guidance, synthetic evaluation figures serve strictly as regression test cases and layout diagnostic stress maps, never as headline accuracy claims or priority selectors. Real model priorities must be driven from human-reviewed gold labels.

```
================================================================================
Chapter Extraction Evaluation Report: `legacy` on `synth` split (n=168)
================================================================================
Measure                          Value            95% Interval            Sample Size
--------------------------------------------------------------------------------
Silent-wrong rate               28.57%            [22.28%, 35.82%]        n = 168 auto-accepted
Auto-accept rate               100.00%            [97.76%, 100.00%]       n = 168 docs
Error-detection recall           0.00%            [0.00%, 3.00%]          n = 124 boundary errors
Boundary F1 at t=0 (with title)  0.9075           [0.8703, 0.9383]        n = 168 docs
Document-exact rate             71.43%            [64.18%, 77.72%]        n = 168 docs
p50 / p95 latency              11.5 ms / 17.0 ms  —                       born-digital & scans
================================================================================
```

#### Per-Pattern Performance Breakdown (Legacy on Synthetic Stress Map)

| Pattern                      | Documents ($n$) | Boundary F1 ($t=0$, title) | Document-Exact Rate | Silent-Wrong Rate | Diagnostic Failure Hypothesis                                       |
| :--------------------------- | :-------------: | :------------------------: | :-----------------: | :---------------: | :------------------------------------------------------------------ |
| `drop_caps`                  |        8        |           1.0000           |       100.0%        |       0.0%        | Standard headings detected despite drop capital text block.         |
| `front_matter_mimic`         |        8        |           0.8889           |      **0.0%**       |    **100.0%**     | Misclassified "Preface & Foreword" as a numbered chapter.           |
| `list_of_figures`            |        8        |           1.0000           |       100.0%        |       0.0%        | Disregarded figure lists without chapter keywords.                  |
| `mid_page_chapter_start`     |        8        |           1.0000           |       100.0%        |       0.0%        | Boundary detection captured mid-page title line.                    |
| `multilingual_headings`      |        8        |           1.0000           |       100.0%        |       0.0%        | PyMuPDF text extractor extracted CJK characters cleanly.            |
| `no_bookmarks`               |        8        |           1.0000           |       100.0%        |       0.0%        | Fell back successfully to body text regex matching.                 |
| `no_structure`               |        8        |         **0.0000**         |      **0.0%**       |    **100.0%**     | Failed to route to `no_structure`; hallucinated chapter boundaries. |
| `no_toc`                     |        8        |           1.0000           |       100.0%        |       0.0%        | Fell back successfully to body headings.                            |
| `offset_page_numbers`        |        8        |           0.8974           |      **0.0%**       |    **100.0%**     | Printed page offset confused boundary mapping.                      |
| `opener_no_page_number`      |        8        |           1.0000           |       100.0%        |       0.0%        | Extracted body heading without footer cue.                          |
| `part_chapter_section`       |        8        |           1.0000           |       100.0%        |       0.0%        | Correctly identified chapters within three-tier hierarchy.          |
| `part_divider_page`          |        8        |           1.0000           |       100.0%        |       0.0%        | Divider leaves handled without segment disruption.                  |
| `per_chapter_numbering`      |        8        |           1.0000           |       100.0%        |       0.0%        | Headings matched independent of page numbering style.               |
| `restarting_chapter_numbers` |        8        |           1.0000           |       100.0%        |       0.0%        | Resetting chapter numbers handled cleanly.                          |
| `roman_numeral_front_matter` |        8        |           0.8947           |      **0.0%**       |    **100.0%**     | Roman front matter shifted boundaries by 1 leaf.                    |
| `running_headers`            |        8        |           1.0000           |       100.0%        |       0.0%        | Running headers not confused for chapter headings.                  |
| `sunken_chapter_opener`      |        8        |           1.0000           |       100.0%        |       0.0%        | Sunken headings ($y \approx 0.32$) detected.                        |
| `toc_with_offset`            |        8        |           0.8667           |      **0.0%**       |    **100.0%**     | Printed TOC page numbers caused offset misalignment.                |
| `two_column`                 |        8        |           1.0000           |       100.0%        |       0.0%        | Heading spanning both columns detected.                             |
| `unnumbered_chapters`        |        8        |           1.0000           |       100.0%        |       0.0%        | Bookmarks provided named chapter titles.                            |
| `wrong_bookmarks`            |        8        |         **0.0000**         |      **0.0%**       |    **100.0%**     | **Acute failure:** Pipeline blindly trusted corrupt bookmarks.      |

---

## 5. Visual Sanity Check Gallery

Ten variants were deterministically sampled (`seed=42`) and rendered to small PNG thumbnails in `reports/phase-2b2/thumbnails/` (full gallery in [`reports/phase-2b2/visual_check.md`](visual_check.md)):

1. **`synth_152_unnumbered_chapters_7`** (Pattern: `unnumbered_chapters`, 13 pages, 5 segments)
   - Visual: Centered literary titles ("Origins", "The Expansion") without chapter numbers.
2. **`synth_030_per_chapter_numbering_5`** (Pattern: `per_chapter_numbering`, 16 pages, 6 segments)
   - Visual: Section numbered headers and footers ("1-1", "1-2").
3. **`synth_128_sunken_chapter_opener_7`** (Pattern: `sunken_chapter_opener`, 9 pages, 5 segments)
   - Visual: Generous top whitespace, heading located at $y = 0.32$.
4. **`synth_098_multilingual_headings_1`** (Pattern: `multilingual_headings`, 9 pages, 5 segments)
   - Visual: CJK Simplified Chinese titles ("第一章 基础概念与架构演进") rendered cleanly with `china-s` font.
5. **`synth_074_part_divider_page_1`** (Pattern: `part_divider_page`, 10 pages, 4 segments)
   - Visual: Standalone part divider leaf followed by chapter opener.
6. **`synth_059_two_column_2`** (Pattern: `two_column`, 9 pages, 5 segments)
   - Visual: Two-column layout with central gutter.
7. **`synth_079_restarting_chapter_numbers_6`** (Pattern: `restarting_chapter_numbers`, 11 pages, 6 segments)
   - Visual: "Part 1, Chapter 1" followed by "Part 2, Chapter 1".
8. **`synth_047_running_headers_6`** (Pattern: `running_headers`, 13 pages, 5 segments)
   - Visual: Running book title on even pages, chapter title on odd pages.
9. **`synth_164_no_structure_3`** (Pattern: `no_structure`, 6 pages, 1 segment)
   - Visual: Two-column research paper with abstract, sections, references, zero chapters. Single `other` segment.
10. **`synth_106_drop_caps_1`** (Pattern: `drop_caps`, 13 pages, 5 segments)
    - Visual: 36pt initial capital "T" with wrapped body text.

---

## 6. Freeze Guard & Eval Runner Updates

1. **Anti-Tampering Guard (`scripts/check-eval-frozen.sh`):**
   - After a freeze is committed to `HEAD`, the guard uses `git rev-parse --verify HEAD:eval/FROZEN.sha256` to ensure the freeze file is committed.
   - If `eval/FROZEN.sha256` is deleted from the working tree, the script exits with code 1:
     `ERROR: eval/FROZEN.sha256 was committed in git HEAD but is missing from working tree! The freeze guard cannot be bypassed by deleting eval/FROZEN.sha256.`
   - Verified via unit test `test_check_eval_frozen_script_behavior` in `tests/eval/test_runner_and_gate.py`.
2. **Strict Test Split Gate (`eval/runner.py`):**
   - Synthetic labels are strictly prohibited from entering `gold/test/`. If loaded, `find_labels_for_split` raises a `ValueError` immediately.
3. **Four-Tier Corpus Breakdown (`eval/runner.py:count_corpus`):**
   - `eval count` prints separate counts for `gold`, `silver`, `synthetic`, and `agent_draft_unreviewed`.
   - Phase 3 gate logic enforced: requires $\ge 50$ reviewed real dev documents (`gold` + `silver`), of which $\ge 25$ must be human `gold`. Silver labels count toward the 50 but not toward the 25.

---

## 7. Needs Human Decision

1. **Right-to-Left (Arabic / Hebrew) Strategy:**
   - **Finding:** Built-in PyMuPDF Base-14 fonts do not contain Arabic/Hebrew glyphs or OpenType shaping tables (unshaped characters render as bullet points `···`). CJK text is fully supported natively using PyMuPDF's built-in `china-s` and `japan` CID fonts.
   - **Decision:** As recommended by user guidance, synthetic RTL generation is deferred to Phase 4. Instead, the dev corpus will include at least 2 real RTL documents (Arabic or Hebrew) to represent that stratum authentically.

---

## 8. Verifiable Output Tails

### A. Frozen Inputs Verification

```
$ shasum -a 256 -c docs/chapters/FROZEN.sha256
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
[... 19 invalid examples verify OK ...]
Result: All 31 frozen files verified OK.
```

### B. Cross-Process Determinism Proof (Empty Diff across PYTHONHASHSEED=1 vs 2)

```
$ .venv/bin/python -c '
import json
with open("/tmp/synth_seed1/manifest.json") as f: m1 = json.load(f)
with open("/tmp/synth_seed2/manifest.json") as f: m2 = json.load(f)
lines1 = [e["variant_id"] + " " + e["pdf_sha256"] + "\n" for e in sorted(m1, key=lambda x: x["variant_id"])]
lines2 = [e["variant_id"] + " " + e["pdf_sha256"] + "\n" for e in sorted(m2, key=lambda x: x["variant_id"])]
with open("/tmp/synth_seed1_hashes.txt", "w") as f: f.writelines(lines1)
with open("/tmp/synth_seed2_hashes.txt", "w") as f: f.writelines(lines2)
' && diff -u /tmp/synth_seed1_hashes.txt /tmp/synth_seed2_hashes.txt
[Empty diff: Exit code 0]
```

### C. Byte-Identical Subprocess Reproducibility Command

```
$ .venv/bin/python -m tools.synth verify --seed 42
REPRODUCIBILITY VERIFICATION PASSED: All variants generated byte-identical SHA-256 hashes.
```

### D. Full Test Suite Execution

```
$ .venv/bin/python -m unittest discover -s tests/eval && .venv/bin/python -m unittest discover -s tests/tools
Ran 38 tests in 1.018s
OK
Ran 25 tests in 4.207s
OK
Total: 63 tests passing (0 failures, 0 errors).
```

### E. Corpus Count Summary

```
$ CHAPTER_CORPUS_DIR=~/chapter-corpus .venv/bin/python -m eval count --split synth
================================================================================
Corpus Count Summary: 'synth' split (168 total documents)
================================================================================
  - gold                      :    0
  - silver                    :    0
  - synthetic                 :  168
  - agent_draft_unreviewed    :    0
--------------------------------------------------------------------------------
Total Reviewed Real Documents (gold + silver): 0 (target: >= 50)
Human Gold Documents: 0 (target: >= 25)
Phase 3 Gate Status: NOT MET (0/50 reviewed, 0/25 gold)
================================================================================
```

### F. Git Clean Status (No PDF Binaries)

```
$ git status --short | grep -i -E 'corpus|\.pdf'
[Empty output - Zero PDFs in repository]
```
