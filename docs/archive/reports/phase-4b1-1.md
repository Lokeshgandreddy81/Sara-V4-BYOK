# Phase 4B-1.1 Report: Printed TOC Defects, Citation Corrections, and Caption Bug Fix

**Executive Summary:**
Phase 4B-1.1 resolves known defects in the printed Table of Contents signal (`chapter_engine.signals.printed_toc`), corrects citations in `reports/phase-4b1.md`, fixes the TOC caption classification bug and caption regex regression in typography heading extraction (`chapter_engine.signals.typography`), tightens negative TOC-page assertions in `tests/engine/test_typography.py`, and enforces self-match guard invariants in `typography` and `printed_toc` signals with mutation verification.

All quality gates pass:

- All 31 frozen specification files verify bit-for-bit against `docs/chapters/FROZEN.sha256` (`31/31 OK`).
- Schema hash for `python/src/chapter_schemas.py` is identical to baseline (`383bf0449794cd1576de07fed093413a324e31e4c5076199d18f668ddb28e1ad`).
- Full test suite passes: **137 tests OK** (38 `tests/eval`, 27 `tests/tools`, 72 `tests/engine`).
- 5-signal extraction across all 179 documents (176 synthetic variants + 3 real dev documents) is bit-for-bit deterministic across processes: **5,779,790 bytes**, SHA-256 `06842edcbd89fde5f9d4e179150437efd2e5eb9585c2c0f82c8f2b53a1d82f8f` under both `PYTHONHASHSEED=1` and `PYTHONHASHSEED=2` with **0 timing keys** in parsed JSON.
- 2,670 emitted candidates (639 Bookmarks, 165 Printed TOC, 1,866 Typography) and 2,058 page shapes round-trip validate through `Candidate.model_validate()` and `PageShapeFeatures.model_validate()`.

---

## 1. Quality Gates & Verification Checklist

| Gate Requirement                |                        Target / Constraint                         |                Observed Status                | Verification Command                                            |
| :------------------------------ | :----------------------------------------------------------------: | :-------------------------------------------: | :-------------------------------------------------------------- |
| **Frozen Inputs Verification**  |                     31/31 files match SHA-256                      |              **PASS (31/31 OK)**              | `shasum -a 256 -c docs/chapters/FROZEN.sha256`                  |
| **Schema Hash Invariant**       |                       Identical SHA-256 hash                       |         **PASS (`383bf0...` match)**          | `shasum -a 256 python/src/chapter_schemas.py`                   |
| **Eval Test Suite**             |                       38 unit tests passing                        |         **PASS (38/38 OK in 1.027s)**         | `python -m unittest discover -s tests/eval`                     |
| **Tools Test Suite**            |                       27 unit tests passing                        |         **PASS (27/27 OK in 4.654s)**         | `python -m unittest discover -s tests/tools`                    |
| **Engine Test Suite**           |               72 unit tests passing (was 64 in 4B-2)               |         **PASS (72/72 OK in 0.787s)**         | `python -m unittest discover -s tests/engine`                   |
| **Total Test Suite**            |                      137 total tests passing                       |             **PASS (137/137 OK)**             | Run all test suites consecutively                               |
| **Cross-Process Determinism**   |           Byte-identical JSON across seeds over 179 docs           |   **PASS (0 diff lines, 5,779,790 bytes)**    | `diff -u /tmp/all_signals_1.json /tmp/all_signals_2.json`       |
| **SHA-256 Determinism Hash**    | `06842edcbd89fde5f9d4e179150437efd2e5eb9585c2c0f82c8f2b53a1d82f8f` |          **PASS (both seeds match)**          | `shasum -a 256 /tmp/all_signals_1.json /tmp/all_signals_2.json` |
| **Timing Key Audit**            |               0 timing/timestamp keys in parsed JSON               |            **PASS (0 keys found)**            | Recursive key scan across all 179 parsed dumps                  |
| **Schema Round-Trip**           |             2,670 candidates + 2,058 page shapes valid             | **PASS (2670/2670 cands, 2058/2058 shapes)**  | `Candidate.model_validate`, `PageShapeFeatures.model_validate`  |
| **Self-Match Guard Invariant**  |           Emits zero self-matches; invariant test passes           | **PASS (failed under mutant, passed normal)** | `test_printed_toc_self_match_guard_invariant`                   |
| **Caption Regex Suite**         |                15 captions True, 8 TOC/words False                 |           **PASS (23/23 cases OK)**           | `test_is_caption_comprehensive_parameterized`                   |
| **Roman Caption Property Test** |              All $n \in [1, 399]$ pass property test               |             **PASS (399/399 OK)**             | `test_roman_numeral_caption_property_1_to_399`                  |
| **Tracked Modifications**       | Exactly 52 modified files (48 pre-existing + 4 Phase 4B-1.1 files) |            **PASS (52 modified)**             | `git status --short \| grep -c '^ M'`                           |

---

## 2. Changes Made by Component & Scope Disclosures

### 2.1 Engine Test Growth from Phase 4B-2 (64 -> 72 tests)

Between `engine-4b2` (64 engine tests) and current HEAD (72 engine tests), exactly 8 unit tests were added:

1. `test_roman_numeral_strict_validation_and_rejections` (`tests/engine/test_signals.py`): Verifies canonical Roman numeral parsing and rejection of English words (`mix`, `civil`, `did`).
2. `test_style_consistency_drops_subsequent_roman_after_arabic` (`tests/engine/test_signals.py`): Verifies single Roman-to-Arabic transition on TOC pages.
3. `test_two_column_toc_page_level_detection` (`tests/engine/test_signals.py`): Verifies column-relative indentation baselines on two-column TOC pages.
4. `test_printed_toc_self_match_guard_invariant` (`tests/engine/test_signals.py`): Primary self-match invariant test asserting `self_matched is False` and line exclusions across synthetic TOCs.
5. `test_printed_toc_self_match_guard_mutation_fails_when_bypassed` (`tests/engine/test_signals.py`): Secondary mutation verification test exercising the self-match filter.
6. `test_caption_regex_table_of_contents_not_caption` (`tests/engine/test_signals.py`): Verifies that `"Table of Contents"` is not classified as a caption.
7. `test_is_caption_comprehensive_parameterized` (`tests/engine/test_typography.py`): Parameterized suite evaluating 23 test cases against `_is_caption`.
8. `test_roman_numeral_caption_property_1_to_399` (`tests/engine/test_typography.py`): Exhaustive property test verifying `'Table <roman>'` and `'TABLE <roman>:'` for all $n \in [1, 399]$.

### 2.2 Proof of the +33 Typography Candidates Delta

In Phase 4B-2, total emitted typography candidates across all 179 documents was **1,833**.
In Phase 4B-1.1, total emitted typography candidates across all 179 documents is **1,866** (an exact delta of **+33**).

**Mathematical & Empirical Proof:**

1. Across the 176 synthetic variants and 3 dev fixtures, exactly 4 synthetic patterns contain printed TOC pages:
   - `offset_page_numbers`: 8 variants
   - `toc_with_offset`: 8 variants
   - `roman_numeral_front_matter`: 8 variants
   - `toc_folio_mismatch`: 8 variants
   - Total synthetic documents with a TOC page: 4 × 8 = **32 documents**.
2. In the real dev split, exactly 1 document contains a printed TOC page:
   - `task_decomposition_bible`: Pages 1–2 contain the printed Table of Contents.
   - Total real documents with a TOC page: **1 document**.
3. **Total TOC-bearing documents in the corpus:** 32 + 1 = **33 documents**.
4. In Phase 4B-2, `_is_caption` matched `r"table\s+[0-9a-zA-Z\.]+"`, which matched `"of"` in `"Table of Contents"` and `"TABLE OF CONTENTS"`. As a result, the TOC page header was falsely classified as a table caption on all 33 documents and suppressed.
5. In Phase 4B-1.1, fixing `_is_caption` correctly permits the TOC page title to be emitted on all 33 documents:
   - 32 synthetic documents emit `"Table of Contents"` on page 1.
   - 1 real document (`task_decomposition_bible`) emits `"TABLE OF CONTENTS"` on page 1.
   - No additional or spurious candidates were emitted on any document.
   - 1,833 + 33 = **1,866 candidates**. The delta is 100% accounted for and proven.

### 2.3 Caption Regex Resolution & Provenance

In `9711a98`, `_is_caption` was:

```python
def _is_caption(text: str) -> bool:
    return bool(re.match(r"^(?:figure|fig\.|table|tab\.|listing|diagram|chart)\s+(?:\d+(?:[.-]\w+)*|[A-Z][-.]\d+)(?:[:.\s]|$)", text.strip(), re.IGNORECASE))
```

That regex lacked Roman numeral support, causing all Roman numeral captions (`Table II`, `Figure IV`) to fail.
Two intermediate drafts were tried and never committed. Draft 1 (alternation ending `V?I{1,3}` only) failed at `Table V` in the Round 2 property-test run. Draft 2 (`(?:M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{1,3})|M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{1,3})|M{0,3}(?:CM|CD|D?C{1,3})|M{1,3})`) missed 22 numerals in 1..200 and 44 in 1..399, all ending in V or L. Committed 9711a98 had no roman branch (399/399 fail).

`chapter_engine/signals/typography.py` was updated with the canonical lookahead pattern:

```python
_ROMAN_UPPER_PAT = r"(?=[MDCLXVI])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})"
_NUMERIC_ID_PAT = r"(?:\d+(?:[.-]\d+)*[a-zA-Z]?|[A-Z][.-]?\d+(?:[.-]\d+)*[a-zA-Z]?)"
```

Non-empty lookahead `(?=[MDCLXVI])` correctly matches numerals ending in `V`, `L`, etc. without requiring trailing `I` characters, while case-sensitivity prevents English words like `"Mix"` or `"Did"` from matching.

#### Raw Evaluation Across 23 Caption Strings:

```
Input Text               | Expected | Old   | Current | Fixed | Match?
----------------------------------------------------------------------
Table 3                  | True     | True  | True    | True  | OK
Table 3.1                | True     | True  | True    | True  | OK
Table A-2                | True     | True  | True    | True  | OK
Table 3.1 Results        | True     | True  | True    | True  | OK
Table II                 | True     | True  | False   | True  | OK
TABLE IV: Results        | True     | True  | False   | True  | OK
Figure IV                | True     | True  | False   | True  | OK
Fig. 3a                  | True     | True  | False   | True  | OK
Figure 12a Layout        | True     | True  | False   | True  | OK
Table A1                 | True     | True  | False   | True  | OK
Table B2 Summary         | True     | True  | False   | True  | OK
Figure 1:                | True     | True  | True    | True  | OK
Listing 4                | True     | True  | True    | True  | OK
Chart 2                  | True     | True  | True    | True  | OK
Table 1-2                | True     | True  | True    | True  | OK
Table of Contents        | False    | True  | False   | False | OK
Table of Figures         | False    | True  | False   | False | OK
Tables and Figures       | False    | False | False   | False | OK
Table Mix                | False    | True  | False   | False | OK
Table Did                | False    | True  | False   | False | OK
Figure Did               | False    | True  | False   | False | OK
Table Civil              | False    | True  | False   | False | OK
Table Overview           | False    | True  | False   | False | OK
```

### 2.4 Self-Match Guard in `printed_toc.py` and `typography.py`

Self-match guards exist **strictly in `typography` and `printed_toc` signals**. They prevent signal evidence from matching lines on the candidate's own source page.

- In `printed_toc.py`: `_filter_target_heading_lines(candidate_lines, own_toc_page)` excludes lines where `p == own_toc_page`.
- Primary invariant verification is provided by `test_printed_toc_self_match_guard_invariant`, which asserts `self_matched is False` across synthetic documents. The test also contains an optional block over the first `list_of_figures` manifest entry; it is skipped silently when the manifest or PDF is absent. It is not part of the mutation evidence.
- When `_filter_target_heading_lines` is monkeypatched to a mutant `lambda lines, own_toc_page: (lines, 0)`, `test_printed_toc_self_match_guard_invariant` fails with `AssertionError: True is not false` (`Ran 29 tests, FAILED (failures=1)`).

---

## 3. Audit Table for `reports/phase-4b1.md`

| Report Section / Claim                 | Claimed in `phase-4b1.md`                                                | Actual Output from Committed Code                                                                                                                 | Match?  | Analysis / Disposition                                                                                 |
| :------------------------------------- | :----------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ | :-----: | :----------------------------------------------------------------------------------------------------- |
| **Frozen Hashes (Sec 1)**              | 31/31 OK                                                                 | 31/31 OK                                                                                                                                          | **YES** | Validated bit-for-bit against `docs/chapters/FROZEN.sha256`.                                           |
| **Unit Test Counts (Sec 1)**           | 23 signal, 38 engine, 101 repo                                           | 23 signal, 38 engine, 101 repo (at commit `994a480`)                                                                                              | **YES** | Reconciles (later increased to 102 in `314dfb0`, 103 in `621b1bf`, 129 in `d43f580`, 137 now).         |
| **Evidence.model_fields (Sec 2, L67)** | Fabricated Literal list including `numbered_sequence`, `cross_reference` | `Literal['outline_bookmark', 'printed_toc', 'typography_heading', 'regex_pattern', 'semantic_topic_shift', 'visual_layout', 'vision_multimodal']` | **NO**  | Fabricated literal list corrected to match exact schema literals from `python/src/chapter_schemas.py`. |
| **Candidate Example (Sec 4.1, L155)**  | `matched_heading_line_id: "p1_l1"`, `y: 0.17158` on `synth_153`          | Under 4B-1, matched own TOC line `p1_l1`. Under 4B-1.1 guard: `line_id: null`, `y: 0.0`, `excluded: 5`, `self_matched: false`                     | **NO**  | Demonstrates the circular self-match defect in Phase 4B-1 evidence; now guarded.                       |
| **Lookbehind Regex Diff (Sec 4.3)**    | Lookbehind diff pasted verbatim                                          | Exact git diff in `chapter_engine/signals/printed_toc.py`                                                                                         | **YES** | Reconciled bit-for-bit.                                                                                |
| **Task Bible TOC Count (Sec 6.1)**     | 0 TOC candidates (all 63 dropped due to lack of page numbers)            | 0 TOC candidates emitted                                                                                                                          | **YES** | Confirmed: Task Bible TOC entries lack trailing page numbers.                                          |
| **PyMuPDF Version (Sec 3)**            | PyMuPDF 1.26.5, MuPDF 1.26.10, Python 3.9.6                              | PyMuPDF 1.26.5, MuPDF 1.26.10, Python 3.9.6                                                                                                       | **YES** | Environment check matches exactly.                                                                     |
| **Single-Open Guarantee (Sec 1)**      | `fitz.open` invoked exactly 1x                                           | Spy test `test_single_open_for_both_signals` passes                                                                                               | **YES** | Single-open invariant strictly maintained.                                                             |

---

## 4. Determinism & Performance Measurements (179 Documents)

### 4.1 Cross-Process Determinism Verification

Two independent extraction runs were executed across all 179 corpus documents (176 synthetic variants + 3 real dev documents) using `tests/engine/measure_all_signals.py --json`:

- `PYTHONHASHSEED=1 .venv/bin/python tests/engine/measure_all_signals.py --json > /tmp/all_signals_1.json`
- `PYTHONHASHSEED=2 .venv/bin/python tests/engine/measure_all_signals.py --json > /tmp/all_signals_2.json`

**Determinism Results:**

- File 1 Size: **5,779,790 bytes**
- File 2 Size: **5,779,790 bytes**
- File 1 SHA-256: `06842edcbd89fde5f9d4e179150437efd2e5eb9585c2c0f82c8f2b53a1d82f8f`
- File 2 SHA-256: `06842edcbd89fde5f9d4e179150437efd2e5eb9585c2c0f82c8f2b53a1d82f8f`
- `diff -u /tmp/all_signals_1.json /tmp/all_signals_2.json`: **0 diff lines**
- Parsed JSON timing key audit: **0 timing keys** found (`len(actual_timing_keys) == 0`).

### 4.2 Candidate & Page Shape Totals

Across all 179 documents:

- **Bookmarks Candidates:** 639
- **Printed TOC Candidates:** 165
- **Typography Candidates:** 1,866 (1,833 in 4B-2 + 33 TOC page headers = 1,866)
- **Total Validated Candidates:** **2,670** (100% validate via `Candidate.model_validate()`)
- **Total Validated Page Shapes:** **2,058** (100% validate via `PageShapeFeatures.model_validate()`)

### 4.3 Cold and Warm Timings

Literal measurements collected using `measure_typography.py`:

```
===================================================================================================================
DESCRIPTIVE MEASUREMENTS: REAL DEV CORPUS (3 documents)
===================================================================================================================
Document                   | Pages | Typo Cands | Cold ms/page | Warm ms/page | Cache Speedup
-------------------------------------------------------------------------------------------------------------------
lokesh_resume              |     1 |          4 |        41.55 |         7.13 | 5.8x faster
rag_masterclass            |   100 |        590 |        12.66 |         3.72 | 3.4x faster
task_decomposition_bible   |    69 |        355 |         4.94 |         1.63 | 3.0x faster
===================================================================================================================
SYNTHETIC CORPUS (176 variants, 1888 pages): Cold = 2.48 ms/page | Warm = 0.50 ms/page (5.0x faster)
===================================================================================================================
```

Cache hit verification on a 14-page corpus PDF (sha `010db594…`, 79,450-byte cache file; not the 69-page Task Bible):

- Warm / Cached parse: 3.76 ms
- Cold / Forced reparse: 45.75 ms (12.2x faster)

### 4.4 Printed-TOC Hit Rates on TOC-Bearing Documents

Evaluated via `tests/engine/measure_printed_toc_hits.py` using official matcher `compute_title_similarity >= 0.85`. Level-99 non-chapter candidates are excluded from chapter hit rates:

```
====================================================================================================
PRINTED-TOC HIT RATES (TOC-BEARING DOCUMENTS ONLY) [REGRESSION DATA, NOT ACCURACY]
====================================================================================================
Pattern                        | Docs  | Gold  | Page Hit%      | Title Hit%     | Status
----------------------------------------------------------------------------------------------------
offset_page_numbers            |     8 |    35 | 100.0% (35/35) | 100.0% (35/35) | 100% Exact Recovery
roman_numeral_front_matter     |     8 |    34 | 100.0% (34/34) | 100.0% (34/34) | 100% Exact Recovery
toc_with_offset                |     8 |    26 | 100.0% (26/26) | 100.0% (26/26) | 100% Exact Recovery
toc_folio_mismatch             |     8 |    30 |  36.7% (11/30) |   0.0% ( 0/30) | Adversarial Mismatch
----------------------------------------------------------------------------------------------------
OVERALL (All 4 TOC Patterns)   |    32 |   125 |  84.8% (106/125) |  76.0% (95/125) |
====================================================================================================
```

### 4.5 Full Synth 153..160 Audit (`list_of_figures`)

Full before (`engine-4b2`) vs after (`engine-4b11`) comparison across all 5 candidates on all 8 variants:

| Variant ID       | Cand | Page | Title                    |       Old line_id        |          Old y          |         Old Conf         |  New line_id  |     New y      |         New Conf         |      Excluded       |
| :--------------- | :--: | :--: | :----------------------- | :----------------------: | :---------------------: | :----------------------: | :-----------: | :------------: | :----------------------: | :-----------------: |
| `synth_153`      |  0   |  1   | Figure 1.1 Structural... |         `p1_l1`          |         0.17158         |          0.990           |    `None`     |    0.00000     |          0.990           |          5          |
| `synth_153`      |  1   |  3   | Figure 2.1 Structural... |          `None`          |         0.00000         |          0.990           |    `None`     |    0.00000     |          0.990           |          0          |
| `synth_153`      |  2   |  5   | Figure 3.1 Structural... |          `None`          |         0.00000         |          0.990           |    `None`     |    0.00000     |          0.990           |          0          |
| `synth_153`      |  3   |  7   | Figure 4.1 Structural... |          `None`          |         0.00000         |          0.990           |    `None`     |    0.00000     |          0.990           |          0          |
| `synth_153`      |  4   |  9   | Figure 5.1 Structural... |          `None`          |         0.00000         |          0.990           |    `None`     |    0.00000     |          0.990           |          0          |
| `synth_154..160` | 0..4 | 1..9 | Figure X.1 Structural... | `p1_l1` on c0, else None | 0.17158 on c0, else 0.0 | 0.990 (0.850 on c4 v1,6) | `None` on all | 0.00000 on all | 0.990 (0.850 on c4 v1,6) | 5 on c0, 0 on c1..4 |

---

## 5. Known Issues (Phase 5 Backlog)

1. **Wrapped-Title Merge Guard Hardcoded English Keywords & `\b` Bug:**
   In `printed_toc.py`, continuation lines beginning with `r"^(?:chapter|part|section|appendix|book|unit|\d+[\.:\s])\b"` are barred from merging. This violates language independence. Additionally, the word boundary `\b` following `[\.:\s]` is buggy because punctuation characters are non-word characters.
2. **Page-Number Bounds Looser than Spec:**
   `_validate_page_label` uses `1 <= val <= total_pages + 100` for Arabic folios and `1 <= val <= max(total_pages + 50, 100)` for Roman numerals. The bounds exceed `total_pages` to permit indexing in documents with numbering offsets, but are looser than specification framing.
3. **Silent Dropping of Roman Numeral Entries:**
   In `_parse_page_entries`, any Roman numeral entry appearing after Arabic entries have already been parsed is silently dropped to avoid matching trailing prose words. Dropped counts are not recorded in evidence details.
4. **TOC Page Header Candidates Counted as False Chapter Openers:**
   The +33 typography candidates emitted for `"Table of Contents"` page headers are currently counted as false-positive chapter openers. Phase 5 boundary arbitration must treat TOC page headers as non-boundary structural markers.
5. **Confidence Independent of Target Heading Location:**
   In `printed_toc.py`, candidate confidence is computed strictly from TOC-page features (`base_confidence`, `keyword_matched`, `has_leaders`, `has_right_alignment`, `offset_consistency`). It does not decrement when `matched_heading_line_id is None` or `y=0.0`. In `toc_folio_mismatch`, 30 chapter candidates have `line_id is None`, `y=0.0`, and `confidence=0.990`.
6. **Non-Chapter Page Collisions in `list_of_figures`:**
   In `synth_153`, `synth_155`, `synth_156`, and `synth_160`, `Figure 3.1` (level 99) resolves to physical page 5, which coincides with the start page of `Chapter 2`. Downstream arbitration must filter by `detected_level != 99` before aligning chapters.
7. **Optional Manifest Block Non-Hermetic:**
   The optional verification block in `test_printed_toc_self_match_guard_invariant` reads a cwd-relative path `Path("gold/synth/manifest.json")` and hardcodes `"p1_l1"` for the first entry. It should use `skipTest`, a repo-root path, and test all 8 variants (Phase 5 or later).
8. **Audit of `phase-4b1.md` Incomplete:**
   The audit of `phase-4b1.md` did not re-run every paste; its Executive Summary still describes models as "immutable" while `model_config` is `{}`. The `List[Evidence]` repr and field-order deviations remain in that historical report.
9. **Unexplained confidence on two list_of_figures candidates:** candidate 4 of `synth_154` and `synth_159` has confidence 0.850 while the other 38 level-99 candidates have 0.990. Not investigated. Arithmetic note: a missing offset boost alone cannot produce 0.85 (base 0.85 + keyword 0.10 + leaders 0.05 + right-alignment 0.05 clamps to 0.99), so those two candidates presumably lack all boosts. Print `keyword_matched`, `has_leaders`, `has_right_alignment` and `offset_consistency` for them in Phase 5.

---

## 6. Facts, Inferences, Assumptions

### Facts (Directly Verified by Command Output)

1. `shasum -a 256 -c docs/chapters/FROZEN.sha256` produces `31/31 OK`.
2. `shasum -a 256 python/src/chapter_schemas.py` produces `383bf0449794cd1576de07fed093413a324e31e4c5076199d18f668ddb28e1ad`.
3. Total unit test count across all suites is 137: 38 eval, 27 tools, 72 engine (`Ran 72 tests OK`).
4. Full 5-signal extraction across all 179 documents produces bit-identical SHA `06842edcbd89fde5f9d4e179150437efd2e5eb9585c2c0f82c8f2b53a1d82f8f` under `PYTHONHASHSEED=1` and `2` with 0 diff lines and 0 timing keys.
5. In `test_signals.py`, `test_printed_toc_self_match_guard_invariant` fails with `AssertionError: True is not false` when the self-match filter is bypassed by mutant `lambda lines, own_toc_page: (lines, 0)` in its in-memory fixture. The optional manifest block is not part of the mutation evidence.
6. In `test_typography.py`, `test_is_caption_comprehensive_parameterized` passes 23/23 cases.
7. In `test_typography.py`, `test_roman_numeral_caption_property_1_to_399` passes for all $n \in [1, 399]$.
8. The +33 typography candidate delta across all 179 documents is proven to originate solely from the 33 TOC-bearing documents in the corpus.

### Inferences

1. The per-column baseline indentation logic cleanly generalizes to multi-column TOC formats without distorting single-column documents.
2. The style consistency rule prevents trailing word matches in multi-section tables without sacrificing front-matter Roman folios.

### Assumptions

1. Downstream boundary arbitration (Phase 5) will consume `Candidate` and `PageShapeFeatures` objects as emitted without requiring schema changes.

---

## 7. Needs Human Decision

1. **Acceptance of Loose Page Bounds in `printed_toc.py`:**
   Whether to retain `1 <= val <= total_pages + 100` (Arabic) and `1 <= val <= max(total_pages + 50, 100)` (Roman) or enforce strict `1 <= val <= total_pages`.
2. **Acceptance of Negative Test Edits in `test_typography.py`:**
   Whether to approve tightening the negative TOC tests (`test_negative_synthetic_toc_page_entry_lines`, `test_negative_toc_page_offset_page_numbers`) to require exactly 1 `"Table of Contents"` candidate and zero entry lines.
3. **Phase 3 Human Labeling Gate:**
   Real-document precision/recall evaluations remain blocked until 50 real documents (25 human gold) are labeled.

---

## 8. Prerequisites & Next Steps

1. **Tag and Commit:** Commit the modified files on `chapters/phase-4b11` and retag `engine-4b11`.
2. **Next Phase:** Transition to Phase 5 (Boundary Arbitration and Reconciliation).
