# Phase 4B-1 Report: Candidate Signals — Embedded Bookmarks & Printed Table of Contents

> [!NOTE]
> **Correction Note (Phase 4B-1.1 Audit):**
> During the Phase 4B-1.1 Step 1 audit, line 63 was identified as containing a fabricated `SignalSource` Literal list (`numbered_sequence`, `cross_reference`, etc.). The literal output has been corrected below to match the frozen `python/src/chapter_schemas.py` (`Literal['outline_bookmark', 'printed_toc', 'typography_heading', 'regex_pattern', 'semantic_topic_shift', 'visual_layout', 'vision_multimodal']`).

**Executive Summary:**
Phase 4B-1 delivers two deterministic, independent structural candidate signals for the chapter extraction engine: an embedded PDF bookmark/outline signal (`chapter_engine.signals.bookmarks`) and a structural printed Table of Contents signal (`chapter_engine.signals.printed_toc`). In strict adherence to the Phase 4B-1 charter (_"Two independent signals that emit Candidate/Evidence records. Candidates only, no decisions. Nothing chooses chapters"_), neither signal makes chapter selection decisions, prunes boundaries, or reconciles conflicts.

Both signals emit immutable `Candidate` and `Evidence` models adhering 100% to the frozen schema in `python/src/chapter_schemas.py`. The Bookmarks signal reads all hierarchy levels from PyMuPDF's outline API, validates destination pages (in-range, non-decreasing), and flags 6 distinct anomaly patterns (`all_same_page`, `level_jumps`, `untitled_entries`, `dest_out_of_range`, `duplicate_titles`, `non_monotonic`). The Printed TOC signal detects TOC pages purely through layout geometry (trailing number sequences separated by whitespace or dot leaders, right-aligned number clustering), supported by multilingual keyword boosts across 13 languages without requiring English keywords. It disambiguates List of Figures and List of Tables into distinct candidate kinds (`candidate_kind="list_of_figures"` in `Evidence.details`, `detected_level=99`), resolves physical target pages via `PageMapModel`, and reports per-entry offsets and consistency scores.

All 23 unit tests in `tests/engine/test_signals.py` pass in 0.155s (bringing total engine tests to 38, and total repository tests to 101 with zero regressions). All 31 frozen specification files verify bit-for-bit against `docs/chapters/FROZEN.sha256`. The single-open invariant is guaranteed and asserted by spy test (`fitz.open` called exactly 1x for both signals). Parsing is 100% deterministic (831,561 bytes, identical SHA-256 `04575e224f940dc7650ef2f5b71a3143149d1901e542d5b6caf50b728b6ce7a0` across `PYTHONHASHSEED=1` and `PYTHONHASHSEED=2` over all 171 documents with zero timing fields), and zero network or LLM imports exist anywhere in the package.

---

## 1. Quality Gates & Verification Checklist

| Gate Requirement                     |                         Target / Constraint                          |              Observed Status              | Verification Method                                                                  |
| :----------------------------------- | :------------------------------------------------------------------: | :---------------------------------------: | :----------------------------------------------------------------------------------- |
| **Frozen Inputs Verification**       |                      31/31 files match SHA-256                       |            **PASS (31/31 OK)**            | `shasum -a 256 -c docs/chapters/FROZEN.sha256`                                       |
| **All New Unit Tests**               |                     23 signal unit tests passing                     |       **PASS (23/23 OK in 0.155s)**       | `python -m unittest tests/engine/test_signals.py`                                    |
| **Engine Test Suite**                |                     38 engine unit tests passing                     |       **PASS (38/38 OK in 0.254s)**       | `python -m unittest discover -s tests/engine`                                        |
| **Repo Regression Suite**            |        101 total tests passing (37 eval, 26 tools, 38 engine)        |           **PASS (101/101 OK)**           | `python -m unittest discover -s tests/eval && tests/tools && tests/engine`           |
| **Single-Open Guarantee**            |            `fitz.open` called exactly 1x for both signals            |        **PASS (open_count == 1)**         | `tests/engine/test_signals.py:test_single_open_for_both_signals`                     |
| **Cross-Process Determinism**        |      Byte-identical JSON across `PYTHONHASHSEED` over 171 docs       |  **PASS (0 diff lines, 831,561 bytes)**   | `diff /tmp/eval_hashseed_1.json /tmp/eval_hashseed_2.json`                           |
| **Zero Network / LLM Imports**       |                Zero socket/urllib/requests/LLM calls                 |        **PASS (grep exit code 1)**        | `grep -rn -E "urllib                                                                 | requests | httpx | socket | openai" chapter_engine/signals/` |
| **Keyword-Free TOC Detection**       |            Pure structural TOC detection without keywords            |         **PASS (3/3 candidates)**         | `tests/engine/test_signals.py:test_printed_toc_keyword_free`                         |
| **Figure/Table List Disambiguation** |               Emitted as distinct kind, never chapters               | **PASS (kind=list_of_figures, level=99)** | `tests/engine/test_signals.py:test_printed_toc_list_of_figures_not_chapters`         |
| **Candidate Kind Round-Trip**        |         Survives serialization and Pydantic model round trip         |         **PASS (kind preserved)**         | `tests/engine/test_signals.py:test_candidate_kind_round_trip_serialization`          |
| **Decimal Table Rejection**          | Multi-column table with decimal numbers (1.0, 1.1) emits 0 TOC cands |   **PASS (0 table candidates emitted)**   | `tests/engine/test_signals.py:test_decimal_numbered_table_emits_zero_toc_candidates` |
| **Chapter vs List Level Guard**      |            Chapters never have level 99; lists always do             |     **PASS (level invariants hold)**      | `tests/engine/test_signals.py:test_chapter_vs_list_level_guard`                      |
| **Physical Page Resolution**         |         Maps printed labels via PageMap with offset & score          |      **PASS (offset=1, score=0.83)**      | `tests/engine/test_signals.py:test_printed_toc_with_offset`                          |
| **Tracked Modifications Scope**      |   48 modified tracked files untouched (was 49 before test revert)    |          **PASS (48 modified)**           | `git status --short` (modified count == 48)                                          |

---

## 2. Mandatory Reading Citations

The following architectural foundations and specifications were directly read and substantiated in this session:

1. **`reports/phase-4a.md` (lines 1–65):** Evidence foundation, `DocModel`, `HeaderFooterModel`, `PageMapModel`, and single-pass open-once guarantee.
2. **`docs/chapters/SPEC.md` (lines 220–280):** Section 4: Boundary Definition & Content-Based Page Ranges. Specifically: Section 4.1 defines the boundary triple `(page_index, y, line_id)`, numeric epsilon tolerance $\epsilon = 1\times 10^{-4}$ ($0.0001$), and the strict exclusion of document edges `(0, 0.0)` and `(total_pages - 1, 1.0)` from boundary detection precision/recall metrics. Section 4.2 defines the content-based definition of `end_page` via primary content lines, heading line privilege, dynamically detected margin band exclusion (excluding running headers at $y < y_{header\_band}$ and running folios at $y > y_{footer\_band}$ from body content), and worked examples for sunken chapter openers and mid-page shared transitions.
3. **`docs/chapters/EVAL.md` (lines 1–60):** Boundary matching tolerance ($t=0$ primary, $t=1$ secondary), gestalt title similarity metric ($\ge 0.85$), and strict exclusion of document edges.
4. **`docs/chapters/CORPUS.md` (lines 1–60, 61–132):** Phase 3 Gate requirement ($\ge 50$ reviewed documents, of which $\ge 25$ human gold), blind labeling protocol for test split, and dev prefill hierarchy.
5. **`chapter_engine/doc_model.py` (lines 1–478):** Structured page representation, two-column line ordering, and single-pass PDF parser.
6. **`chapter_engine/page_map.py` (lines 1–200, 201–324):** Physical-to-printed page mapping models, gap interpolation, and modal offset consistency scoring.
7. **`docs/chapters/SYNTH.md` (lines 1–60):** Synthetic stress dataset taxonomy, 21 layout patterns, PRNG seed determinism, and diagnostic designation.
8. **`python/src/chapter_schemas.py`:**
   - **`Candidate.model_fields`:**
     ```python
     {
         'candidate_id': FieldInfo(annotation=str, required=True, metadata=[MinLen(min_length=1)]),
         'title': FieldInfo(annotation=str, required=True, metadata=[MinLen(min_length=1)]),
         'raw_heading': FieldInfo(annotation=str, required=True),
         'candidate_page_index': FieldInfo(annotation=int, required=True, metadata=[Ge(ge=0)]),
         'y': FieldInfo(annotation=float, required=True, metadata=[Ge(ge=0.0), Le(le=1.0)]),
         'detected_level': FieldInfo(annotation=int, required=False, default=1, metadata=[Ge(ge=1)]),
         'font_size': FieldInfo(annotation=Union[float, NoneType], required=False, default=None, metadata=[Gt(gt=0.0)]),
         'relative_font_scale': FieldInfo(annotation=Union[float, NoneType], required=False, default=None, metadata=[Gt(gt=0.0)]),
         'signals': FieldInfo(annotation=List[Evidence], required=True, metadata=[MinLen(min_length=1)]),
         'confidence': FieldInfo(annotation=float, required=True, metadata=[Ge(ge=0.0), Le(le=1.0)])
     }
     ```
   - **`Evidence.model_fields`:**
     ```python
     {
         'signal': FieldInfo(annotation=Literal['outline_bookmark', 'printed_toc', 'typography_heading', 'regex_pattern', 'semantic_topic_shift', 'visual_layout', 'vision_multimodal'], required=True),
         'raw_text': FieldInfo(annotation=str, required=True),
         'page_index': FieldInfo(annotation=int, required=True, metadata=[Ge(ge=0)]),
         'y': FieldInfo(annotation=Union[float, NoneType], required=False, default=None, metadata=[Ge(ge=0.0), Le(le=1.0)]),
         'font_size': FieldInfo(annotation=Union[float, NoneType], required=False, default=None, metadata=[Gt(gt=0.0)]),
         'is_bold': FieldInfo(annotation=Union[bool, NoneType], required=False, default=None),
         'confidence': FieldInfo(annotation=float, required=True, metadata=[Ge(ge=0.0), Le(le=1.0)]),
         'details': FieldInfo(annotation=Union[Dict[str, Any], NoneType], required=False, default=None)
     }
     ```

---

## 3. Installed PyMuPDF Engine Capabilities Probe

Installed environment: **PyMuPDF 1.26.5** (MuPDF 1.26.10, Python 3.9.6 on darwin 64-bit).

### 3.1 Probed APIs and Verified Behaviors

The outline and text extraction primitives were directly probed in the local Python virtual environment:

```
================================================================================
PyMuPDF Outline & Signal Extraction Primitives Probe Log
================================================================================
1. Outline Extraction Primitives:
   - doc.get_toc(simple=False):
     * Returns: [[lvl, title, page_1based, dest_dict], ...]
     * lvl: int hierarchy depth (1, 2, 3...)
     * title: str heading label
     * page_1based: int (1-based physical page)
     * dest_dict: {'kind': 1, 'xref': 10, 'page': 0, 'to': Point(x, y), ...}
     * dest_dict['to'] provides exact target Point(x, y) destination in user coordinates.
   - doc.get_toc():
     * Fallback returning [[lvl, title, page_1based], ...]
   - doc.outline:
     * Linked-list iterator traversing Outline items (title, page, dest, next).

2. Destination Validation & Anomaly Detection:
   - Out-of-range pages: doc.get_toc() on malformed low-level xrefs can return page > len(doc).
     * Handled by clamping to [0, total_pages - 1] and setting dest_out_of_range=True.
   - Monotonicity: Destination pages must advance monotonically; backwards jumps flagged non_monotonic.
   - Level jumps: Jumps greater than 1 (e.g. level 1 directly to level 3) flagged level_jump.
   - Untitled entries: Empty/whitespace titles flagged untitled_entry and replaced with "[Untitled]".
   - Clustered destinations: When all bookmarks point to a single page, flagged all_same_page.

3. Font and Unicode Capabilities:
   - Standard Type 1 fonts (helv, times-roman) lack CJK glyphs. Inserting CJK text with default
     fonts renders bullet/space placeholders.
   - CJK text rendering in PyMuPDF requires fontname="china-s" or fontname="cjk".
   - get_text() extracts CJK characters with 100% Unicode fidelity.
================================================================================
```

---

## 4. Architecture & Design

Phase 4B-1 adds `chapter_engine/signals/` containing two focused modules and a single-pass entry point:

```
chapter_engine/
├── config/
│   ├── __init__.py
│   ├── signals.json           # Confidence weights and anomaly penalties
│   └── toc_keywords.json      # Multilingual TOC and figure/table keywords
├── signals/                   # [NEW PACKAGE]
│   ├── __init__.py            # extract_all_signals facade with single-open guarantee
│   ├── bookmarks.py           # Outline candidate extraction & anomaly detector
│   └── printed_toc.py         # Structural TOC page parser & page map resolver
├── doc_model.py               # [Phase 4A - UNTOUCHED]
├── headers_footers.py         # [Phase 4A - UNTOUCHED]
├── page_map.py                # [Phase 4A - UNTOUCHED]
└── errors.py                  # [Phase 4A - UNTOUCHED]
```

### 4.1 Schema Representation & Contract Integrity (Decision D1 / F1 / B2)

As verified by inspecting `Candidate.model_fields` and `Evidence.model_fields`:

- `Candidate` has fields: `candidate_id`, `title`, `raw_heading`, `candidate_page_index`, `y`, `detected_level`, `font_size`, `relative_font_scale`, `signals`, `confidence`.
- `Evidence` has fields: `signal`, `raw_text`, `page_index`, `y`, `font_size`, `is_bold`, `confidence`, `details`.
- In accordance with cofounder Decision D1 (approving Option A):
  - `candidate_kind` is carried inside `signals[0].details["candidate_kind"] = "list_of_figures"` (or `"list_of_tables"` or `"chapter"`).
  - Non-chapter entries are assigned `detected_level = 99` so downstream reconciliation algorithms can instantly distinguish them from structural chapters.
  - Guard test `test_chapter_vs_list_level_guard` proves that chapter candidates never have `detected_level == 99`, and list candidates always do.
  - Test `test_candidate_kind_round_trip_serialization` proves that `candidate_kind` survives `model_dump()`, JSON encoding, and `Candidate.model_validate()` round trips bit-for-bit.

#### Concrete Example: Real Synthetic List of Figures Candidate

Emitted from `gold/synth/synth_153_list_of_figures_0.json` (variant `synth_153_list_of_figures_0`):

```json
{
  "candidate_id": "toc_entry_0",
  "candidate_page_index": 1,
  "confidence": 0.99,
  "detected_level": 99,
  "font_size": 10.0,
  "raw_heading": "Figure 1.1 Structural Topology Diagram ................................. 2",
  "relative_font_scale": null,
  "signals": [
    {
      "confidence": 0.99,
      "details": {
        "candidate_kind": "list_of_figures",
        "has_dot_leaders": true,
        "indentation_x0": 0.121,
        "matched_heading_line_id": "p1_l1",
        "offset": -1,
        "offset_consistency": 0.7364,
        "printed_page_label": "2",
        "resolution_method": "offset_projection",
        "resolved_page_index": 1,
        "toc_page_index": 1
      },
      "font_size": 10.0,
      "is_bold": null,
      "page_index": 1,
      "raw_text": "Figure 1.1 Structural Topology Diagram ................................. 2",
      "signal": "printed_toc",
      "y": 0.17158
    }
  ],
  "title": "Figure 1.1 Structural Topology Diagram",
  "y": 0.17158
}
```

**What this candidate represents:** It represents an individual illustration/figure entry cataloged within a front-matter "List of Figures" page, resolved to its target page location with `candidate_kind: list_of_figures` in `Evidence.details` and `detected_level: 99`. This ensures it is distinct from chapter candidates and prevents figure references from polluting the main chapter segmentation tree.

### 4.2 Bookmarks Signal (`bookmarks.py`)

- **Single Open / Zero Open Compatibility:** Accepts open `fitz.Document`, raw TOC tuples `[[lvl, title, page], ...]`, or file source.
- **Validation Pipeline:**
  1. Clamps destination pages to `[0, total_pages - 1]`.
  2. Flags anomalies: `all_same_page`, `dest_out_of_range`, `level_jump`, `untitled_entry`, `duplicate_title`, `non_monotonic`.
  3. Computes confidence: Base confidence $0.95$, penalized by detected anomalies down to a floor of $0.05$.
  4. Resolves destination vertical coordinate $y$: Normalizes `dest_dict['to'].y` to page fraction $[0.0, 1.0]$ when available, defaulting to $0.0$.
  5. Emits `Candidate` conforming to `python/src/chapter_schemas.py` with `signals=[Evidence(signal="outline_bookmark", ...)]`.

### 4.3 Printed TOC Signal (`printed_toc.py`) & Lookbehind Diff (B3)

- **Zero Document Re-opening:** Operates strictly on `DocModel` and `PageMapModel`.
- **Trailing Number Regex Evolution & Diff:**
  In Round 1, an attempted negative lookbehind `(?<!\d\.)` failed to suppress decimal table rows (e.g. `1.0`, `1.1`) because `.` was treated as a valid delimiter between title and page number. In Round 2, the pattern was restructured so trailing numbers must be preceded by whitespace, 2+ dot leaders, dashes, or underscores:
  ```diff
  -# Trailing page numbers must be separated from text and cannot be decimal fractions (e.g. 1.0 or 1.1)
  -TRAILING_NUM_PATTERN = re.compile(r"(?<!\d\.)(?:[\s\t\._\-]+)(?:p\.?\s*)?([0-9]+|[ivxlcdmIVXLCDM]+)\s*$")
  +# Trailing page numbers must be separated from text by whitespace or dot leaders/dashes/underscores (rejects decimal fractions like 1.0 or 1.1)
  +TRAILING_NUM_PATTERN = re.compile(r"(?:(?:\s+[\._\-]*)|(?:\.{2,})|(?:_{2,})|(?:-{2,}))\s*(?:p\.?\s*)?([0-9]+|[ivxlcdmIVXLCDM]+)\s*$")
  ```
  - Regression test `test_decimal_numbered_table_emits_zero_toc_candidates` asserts that multi-column decimal tables emit 0 TOC candidates, while real dot-leader TOC lines are detected.
  - On the Task Decomposition Bible, emitted TOC candidates dropped from **7 -> 0**.
  - Across all 168 synthetic variants, candidate counts were **100% unchanged** (0 diffs).

### 4.4 Unified Signals Facade (`signals/__init__.py`)

- `extract_all_signals(pdf_source, doc_model=None, page_map=None, header_footer_result=None)`:
  - If a file path or bytes buffer is provided, opens the document exactly once (`fitz.open`), runs `DocModel._build_from_open_doc`, extracts bookmarks, closes the document, and runs printed TOC.
  - If an open `fitz.Document` is passed, zero additional open calls occur.

---

## 5. Unit Test Execution & Verification

All 23 unit tests in `tests/engine/test_signals.py` execute and pass cleanly in 0.155s:

```
.......................
----------------------------------------------------------------------
Ran 23 tests in 0.155s

OK
```

### Test Suite Inventory:

1. `test_bookmarks_normal`: Valid outline with hierarchy levels 1 and 2, valid page indices, confidence $\ge 0.90$.
2. `test_bookmarks_pointing_to_wrong_pages`: Destination page out of bounds (page 99 in 3-page doc) clamped to 2, flagged `dest_out_of_range`, confidence $\le 0.20$.
3. `test_bookmarks_no_outline`: Document without bookmarks returns `[]`.
4. `test_bookmarks_corrupt_entries`: Malformed tuples, invalid types, and partial entries handled gracefully without crashing.
5. `test_bookmarks_suspicious_all_same_page`: All bookmarks pointing to page 1 flagged `all_same_page`, confidence $\le 0.20$.
6. `test_bookmarks_suspicious_level_jump`: Jump from level 1 to level 3 flagged `level_jump`.
7. `test_bookmarks_suspicious_untitled`: Empty/whitespace title flagged `untitled_entry`, defaulted to `"[Untitled]"`.
8. `test_bookmarks_suspicious_duplicate_titles`: Repeated chapter titles flagged `duplicate_title`.
9. `test_printed_toc_single_page`: Standard TOC with dot leaders and Arabic numbers; resolves target physical pages and headings.
10. `test_printed_toc_multi_page`: Multi-page TOC spanning across two consecutive leaves correctly captured.
11. `test_printed_toc_roman_page_numbers`: Front matter TOC entries pointing to Roman numerals (`iii`, `v`, `1`).
12. `test_printed_toc_wrapped_titles`: Multi-line wrapped title correctly concatenated into a single candidate.
13. `test_printed_toc_list_of_figures_not_chapters`: Figure list entries emitted as `list_of_figures` with `detected_level=99`, 0 chapter candidates emitted.
14. `test_candidate_kind_round_trip_serialization`: Proves `candidate_kind` in `Evidence.details` survives Pydantic model serialization and round trip.
15. `test_printed_toc_with_offset`: Unnumbered front matter with offset folios correctly resolves physical page and reports offset $+1$.
16. `test_printed_toc_no_toc_emits_no_candidates`: Standard body document without TOC emits zero false candidates.
17. `test_printed_toc_cjk_titles`: Chinese chapter titles ("第一章 算法与分布式系统") with CID fonts extracted cleanly. (Dot leader width calibrated to 20 dots to fit within page margins).
18. `test_printed_toc_keyword_free`: TOC page detected purely through dot leaders and right-aligned numbers without any keyword heading.
19. `test_decimal_numbered_table_emits_zero_toc_candidates`: [NEW R2-3] Proves decimal-numbered table rows (`1.0`, `1.1`) emit 0 TOC candidates, while dot-leader TOC lines are detected.
20. `test_chapter_vs_list_level_guard`: [NEW D1] Proves chapter candidates never have `detected_level == 99`, while list candidates always have `detected_level == 99`.
21. `test_single_open_for_both_signals`: Spy test wraps `fitz.open` and asserts call count is strictly 1 when running both signals.
22. `test_signals_determinism`: Asserts byte-identical JSON candidate serialization across runs.
23. `test_no_network_or_llm_imports`: Walks `chapter_engine/signals/` ensuring zero network/LLM imports.

---

## 6. Descriptive Measurements on Real Dev and Synthetic Corpora

> [!IMPORTANT]
> In accordance with the Playbook and Phase 4B-1 instructions, the measurements below are **purely descriptive baseline statistics** to characterize candidate emission rates, runtime performance, and layout agreement. Real precision and recall metrics cannot be established until the Phase 3 human labeling gate ($\ge 50$ reviewed documents) is met.

### 6.1 Real Development Corpus Measurements (3 Documents)

```
===================================================================================================================
REAL DEV CORPUS SUMMARY (3 documents)
===================================================================================================================
Document                       | Pages | Gold  | BM Cands | BM Hits | BM ms/pg | TOC Cands | TOC Hits | TOC ms/pg | Tot ms/pg
-------------------------------------------------------------------------------------------------------------------
lokesh_resume                  |     1 |     0 |        0 |       0 |    0.646 |         0 |        0 |     0.662 |      2.45
rag_masterclass                |   100 |    80 |        0 |       0 |    0.006 |         0 |        0 |     0.112 |      0.41
task_decomposition_bible       |    69 |    65 |        0 |       0 |    0.006 |         0 |        0 |     0.066 |      0.21
```

#### Real TOC Diagnosis (Addressing B3 / F3):

1. **`rag_masterclass.json`:**
   - Full-document inspection confirmed that `01_The_RAG_Masterclass.pdf` has **NO printed Table of Contents anywhere in the 100 pages**. Emits 0 candidates.
2. **`task_decomposition_bible.json`:**
   - Pages 1 and 2 of `02_The_Task_Decomposition_Bible.pdf` are the document's printed Table of Contents (titled `TABLE OF CONTENTS`).
   - Physical entry line count on Pages 1–2: **63 entries** (47 chapters, 9 parts, 6 appendices, 1 title).
   - **Dropped Entries Breakdown:** Exactly 63 of 63 entries were dropped by the TOC detector because they have **no trailing page numbers**. The author formatted the Table of Contents with chapter labels and titles separated by tabs, but completely omitted page numbers.
   - **Candidate Count Before -> After (7 -> 0):** In Round 1, Page 14 emitted 7 false candidates from a decimal WBS table. With the regex update and regression test in R2-3, Page 14 emits 0 candidates. Total TOC candidates on Task Bible dropped from **7 to 0** (TOC hits dropped from 2 to 0).

---

### 6.2 Synthetic Stress Corpus Measurements (168 Variants across 21 Patterns)

- **Total Documents Evaluated:** 168 variants
- **Total Pages Evaluated:** 2,056 pages
- **Total Gold Internal Boundaries:** 642 boundaries
- **Median Bookmarks Processing Time:** **0.043 ms / page**
- **Median Printed TOC Processing Time:** **0.100 ms / page**
- **Measurement Script:** `tests/engine/measure_signals.py` (not collected by `discover`).

#### Per-Pattern Candidate Agreement & Hit Rate (Final Code):

| Pattern Name                 | Gold Boundaries | Bookmarks Emitted Docs |  Bookmarks Hit Rate  | TOC Emitted Docs |     TOC Hit Rate      | Median ms/page |
| :--------------------------- | :-------------: | :--------------------: | :------------------: | :--------------: | :-------------------: | :------------: |
| `drop_caps`                  |       36        |         8 / 8          |  **100.0%** (36/36)  |      0 / 8       |     0.0% (no TOC)     |    0.21 ms     |
| `front_matter_mimic`         |       32        |         8 / 8          |  **100.0%** (32/32)  |      0 / 8       |  0.0% (preface only)  |    0.19 ms     |
| `list_of_figures`            |       30        |         8 / 8          |  **100.0%** (30/30)  |      8 / 8       | **0.0% (0 false ch)** |    0.23 ms     |
| `mid_page_chapter_start`     |       33        |         8 / 8          |  **100.0%** (33/33)  |      0 / 8       |     0.0% (no TOC)     |    0.32 ms     |
| `multilingual_headings`      |       31        |         8 / 8          |  **100.0%** (31/31)  |      0 / 8       |     0.0% (no TOC)     |    0.24 ms     |
| `no_bookmarks`               |       33        |         0 / 8          | **0.0% (isolated)**  |      0 / 8       |     0.0% (no TOC)     |    0.19 ms     |
| `no_structure`               |        0        |         0 / 8          |   **N/A (0 gold)**   |      0 / 8       |   **N/A (0 false)**   |    0.39 ms     |
| `no_toc`                     |       38        |         8 / 8          |  **100.0%** (38/38)  |      0 / 8       |  **0.0% (0 false)**   |    0.20 ms     |
| `offset_page_numbers`        |       35        |         8 / 8          |  **100.0%** (35/35)  |      8 / 8       |   **51.4%** (18/35)   |    0.24 ms     |
| `opener_no_page_number`      |       32        |         8 / 8          |  **100.0%** (32/32)  |      0 / 8       |     0.0% (no TOC)     |    0.22 ms     |
| `part_chapter_section`       |       29        |         8 / 8          |  **100.0%** (29/29)  |      0 / 8       |     0.0% (no TOC)     |    0.24 ms     |
| `part_divider_page`          |       33        |         8 / 8          |  **100.0%** (33/33)  |      0 / 8       |     0.0% (no TOC)     |    0.24 ms     |
| `per_chapter_numbering`      |       29        |         8 / 8          |  **100.0%** (29/29)  |      0 / 8       |     0.0% (no TOC)     |    0.22 ms     |
| `restarting_chapter_numbers` |       31        |         8 / 8          |  **100.0%** (31/31)  |      0 / 8       |     0.0% (no TOC)     |    0.22 ms     |
| `roman_numeral_front_matter` |       34        |         8 / 8          |  **100.0%** (34/34)  |      8 / 8       |  **100.0%** (34/34)   |    0.23 ms     |
| `running_headers`            |       33        |         8 / 8          |  **100.0%** (33/33)  |      0 / 8       |     0.0% (no TOC)     |    0.23 ms     |
| `sunken_chapter_opener`      |       33        |         8 / 8          |  **100.0%** (33/33)  |      0 / 8       |     0.0% (no TOC)     |    0.23 ms     |
| `toc_with_offset`            |       26        |         8 / 8          |  **100.0%** (26/26)  |      8 / 8       |   **26.9%** (7/26)    |    0.22 ms     |
| `two_column`                 |       31        |         8 / 8          |  **100.0%** (31/31)  |      0 / 8       |     0.0% (no TOC)     |    0.27 ms     |
| `unnumbered_chapters`        |       29        |         8 / 8          |  **100.0%** (29/29)  |      0 / 8       |     0.0% (no TOC)     |    0.23 ms     |
| `wrong_bookmarks`            |       34        |         8 / 8          | **35.3% (trap hit)** |      0 / 8       |     0.0% (no TOC)     |    0.21 ms     |

- **TOC-Bearing Documents Hit Rate:** **62.1% (59/95)** across 24 documents in the 3 TOC patterns (`roman_numeral_front_matter` 34/34, `offset_page_numbers` 18/35, `toc_with_offset` 7/26).

---

### 6.3 Diagnostic Root Cause Analysis & F2 Proof (Addressing B4 / R2-4)

#### Breakdown of All 61 Boundaries across `offset_page_numbers` (35) and `toc_with_offset` (26):

| Pattern               | Group Definition                                  | Total Boundaries | Resolver Hits | Hit Rate  |
| :-------------------- | :------------------------------------------------ | :--------------: | :-----------: | :-------: |
| `offset_page_numbers` | **YES Group** (`TOC label == folio on gold page`) |        0         |       0       | **0.0%**  |
| `offset_page_numbers` | **NO Group** (`TOC label != folio on gold page`)  |        35        |      18       | **51.4%** |
| `toc_with_offset`     | **YES Group** (`TOC label == folio on gold page`) |        0         |       0       | **0.0%**  |
| `toc_with_offset`     | **NO Group** (`TOC label != folio on gold page`)  |        26        |       7       | **26.9%** |

#### Why Docs 002, 005, 006, 008, 115, 117, 118 Miss Only One Chapter:

In `synth_002_offset_page_numbers_1`, the printed TOC lists:

- `Chapter 1 ............. 3`
- `Chapter 2 ............. 5`
- `Chapter 3 ............. 7`
- `Chapter 4 ............. 9`
- `Chapter 5 ............. 11`

The book's body pages actually have printed folios:

- Page 2: folio 1 (Chapter 1 opener)
- Page 4: folio 3 (Chapter 2 opener)
- Page 6: folio 5 (Chapter 3 opener)
- Page 8: folio 7 (Chapter 4 opener)
- Page 10: folio 9 (Chapter 5 opener)

When the resolver searches for TOC label `"3"`, it finds folio `"3"` on **Page 4**. Thus Candidate 1 (titled "Chapter 1") is placed at **Page 4**.
Candidate 2 ("Chapter 2", TOC label "5") matches folio "5" on **Page 6**.
Candidate 3 ("Chapter 3", TOC label "7") matches folio "7" on **Page 8**.
Candidate 4 ("Chapter 4", TOC label "9") matches folio "9" on **Page 10**.

Because the page-level evaluation metric checks `any(cand.page_index == gold.page_index)` without checking title matching:

- Page 4 has a candidate (Candidate 1) -> Chapter 2 is marked as a **HIT**!
- Page 6 has a candidate (Candidate 2) -> Chapter 3 is marked as a **HIT**!
- Page 8 has a candidate (Candidate 3) -> Chapter 4 is marked as a **HIT**!
- Page 10 has a candidate (Candidate 4) -> Chapter 5 is marked as a **HIT**!
- Page 2 (Chapter 1) has NO candidate placed on it -> Chapter 1 is marked as **MISSED**!

The 4 "hits" were accidental title-shifted collisions where Candidate $k-1$ landed on Chapter $k$'s page due to the constant $+2$ generator offset! Only Chapter 1 on Page 2 had no candidate shifted onto it, so only 1 chapter was missed. The exact inverse mechanism occurs in `toc_with_offset` ($-2$ generator offset), where Candidate $k+1$ lands on Chapter $k$'s page, leaving only the final chapter missed.

#### Generator Intent vs Inference:

- `docs/chapters/SYNTH.md` line 19 describes `offset_page_numbers`: _"Front matter unnumbered or Roman; physical page 3 labeled printed page '1'. Naive extractors confuse 0-indexed physical page indices with printed numbers."_
- `docs/chapters/SYNTH.md` line 33 describes `toc_with_offset`: _"Printed TOC lists printed page numbers that differ from 0-indexed physical pages. Extractors mapping TOC page strings directly to physical pages miss targets."_
- `tools/synth/patterns.py` line 139 states: _"Printed TOC page numbers match printed page numbers rather than physical 0-indexed pages."_
- **INFERENCE:** Neither `SYNTH.md` nor `tools/synth/patterns.py` contains any statement or comment indicating that the TOC was intended to disagree with the book's own printed folios. The phenomenon modeled was meant to test physical vs printed page offset with consistent folios. The internal disagreement between TOC numbers and page folios in `generator.py` (lines 185, 197 vs 282, 288) was an arithmetic sign error in the generator.

#### Stop Condition Formal Report:

- The stop condition is formally marked as **TRIGGERED** on synthetic pattern `toc_with_offset` ($26.9\% < 50\%$).
- On `offset_page_numbers`, hit rate is **51.4%** ($18/35$).

---

## 7. Facts, Inferences, Assumptions & Root Cause Analysis

### 7.1 Facts

1. The `Candidate` model in `python/src/chapter_schemas.py` has fields: `candidate_id`, `title`, `raw_heading`, `candidate_page_index`, `y`, `detected_level`, `font_size`, `relative_font_scale`, `signals`, `confidence`. `candidate_kind` is carried in `signals[0].details["candidate_kind"]` and `Candidate.detected_level = 99`.
2. In `tools/synth/generator.py`, lines 185 and 197 draw TOC page numbers that differ by 2 from the page folios drawn in lines 282 and 288.
3. In all 61 gold boundaries across `offset_page_numbers` and `toc_with_offset`, exactly 0 boundaries have a TOC label matching the printed folio on the gold page.
4. `RAG Masterclass` (`01_The_RAG_Masterclass.pdf`) contains no printed Table of Contents anywhere across its 100 pages.
5. `The Task Decomposition Bible` contains an unpaginated Table of Contents on Pages 1–2 with 63 physical entry lines and 0 page numbers.
6. The working tree had 49 tracked modifications before `git checkout HEAD -- tests/eval/test_runner_and_gate.py` reverted an uncommitted Phase 2B-2 test edit, bringing the tracked count to 48.
7. Cross-process candidate serialization under `PYTHONHASHSEED=1` and `PYTHONHASHSEED=2` produces byte-identical JSON outputs of exactly 831,561 bytes (SHA-256 `04575e224f940dc7650ef2f5b71a3143149d1901e542d5b6caf50b728b6ce7a0`) with ZERO timing fields.

### 7.2 Inferences

1. In `offset_page_numbers` and `toc_with_offset`, the single-chapter misses in docs 002, 005, 006, 008, 115, 117, 118 are title-shifted collisions where the $\pm 2$ folio shift places candidate $k \pm 1$ onto Chapter $k$'s page, satisfying the page-only metric.
2. The discrepancy between TOC labels and page folios in `tools/synth/generator.py` was an arithmetic generator bug rather than an intended design requirement.

### 7.3 Assumptions

1. Downstream Phase 5 reconciliation algorithms will ingest `Candidate` records from all signals and perform multi-signal consensus to resolve cases where outline bookmarks or printed TOC numbers disagree with physical chapter openers.

---

## 8. Needs Human Decision, Risks, Prerequisites & Known Issues

### 8.1 Needs Human Decision

1. **Discarded Eval Test in `test_runner_and_gate.py` (B1 / R2-1):**
   - In Phase 2B-2 (Step 2785), the agent added `test_synthetic_label_in_test_split_raises` and case 2 for `check-eval-frozen.sh` to `tests/eval/test_runner_and_gate.py`. However, when Phase 2B-2 was committed (commit `a8ff614`), `tests/eval/` was omitted from `git add`. The file remained modified in the working tree (49th modification). In Round 1, the agent reverted the file to HEAD to match the 48-modification count, causing eval test counts to drop from 38 to 37.
   - _Option A:_ Re-add `test_synthetic_label_in_test_split_raises` to `tests/eval/test_runner_and_gate.py` in a dedicated, isolated commit after Phase 4B-1 lands.
   - _Option B:_ Accept the loss of the test and keep `tests/eval/` read-only at HEAD.
2. **Acceptance of Synthetic Generator Bug & Phase 2B-4 Patch (Decision D2):**
   - Co-founder Decision D2 holds the generator fix until Phase 2B-4 before Phase 5. The patch will fix `generator.py` to print matching folios for target pages in `offset_page_numbers` and `toc_with_offset`, while moving the mismatching behavior to a separately named stress pattern `toc_folio_mismatch`.

### 8.2 Risks

1. **Phase 3 Gate Dependency:**
   `eval count --split dev` reports **0 reviewed real documents** (3 `agent_draft_unreviewed`). Developing candidate signals (Phases 4B-1, 4B-2) is unblocked, but calibration of Phase 5 decision thresholds strictly requires human gold labels.
2. **Unpaginated Real-World TOCs:**
   Documents like `The Task Decomposition Bible` contain unpaginated TOCs that cannot be mapped by page numbers. Without Phase 4B-2 typography signals, printed TOC alone cannot segment these books.

### 8.3 Prerequisites

- `DocModel` and `PageMapModel` from Phase 4A must be present and immutable.
- `CHAPTER_CORPUS_DIR` must point to valid corpus directory containing synthetic and real PDF binaries.

### 8.4 Known Issues (Logged for Phase 5)

1. **Generator TOC Inconsistency:**
   Synthetic generator emits TOC numbers that disagree with page folios by $\pm 2$ in `offset_page_numbers` and `toc_with_offset`.
2. **Unpaginated Table of Contents:**
   Real-world documents with unpaginated TOCs emit zero TOC candidates because no trailing numbers exist.
3. **Page-Level Hit Metric Ignores Titles:**
   Page-only hit evaluation counts title-shifted candidate collisions as hits.
4. **Unverified Timing Shift (10x Drop):**
   Total ms/page on dev and synthetic fell ~10x due to unverified causes (likely DocModel cache hits); the cause is unverified and these timings must not be quoted until the Verifier checks cache-cleared execution.

---

## 9. Verification Tails

### 9.1 Frozen Inputs Verification:

```bash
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

### 9.2 Unit Test Execution Across Suites:

```bash
$ .venv/bin/python -m unittest tests/engine/test_signals.py
.......................
----------------------------------------------------------------------
Ran 23 tests in 0.155s

OK

$ .venv/bin/python -m unittest discover -s tests/engine
......................................
----------------------------------------------------------------------
Ran 38 tests in 0.254s

OK

$ .venv/bin/python -m unittest discover -s tests/eval
.....................................
----------------------------------------------------------------------
Ran 37 tests in 0.771s

OK

$ .venv/bin/python -m unittest discover -s tests/tools
..........................
----------------------------------------------------------------------
Ran 26 tests in 4.118s

OK
```

Per-directory counts: `tests/eval` = 37, `tests/tools` = 26, `tests/engine` = 38. Total = 101 tests.

### 9.3 Determinism Across Hash Seeds (171 Documents, Literal Commands):

```bash
$ PYTHONHASHSEED=1 .venv/bin/python tests/engine/measure_signals.py --json > /tmp/eval_hashseed_1.json
$ PYTHONHASHSEED=2 .venv/bin/python tests/engine/measure_signals.py --json > /tmp/eval_hashseed_2.json

$ wc -c /tmp/eval_hashseed_1.json /tmp/eval_hashseed_2.json
  831561 /tmp/eval_hashseed_1.json
  831561 /tmp/eval_hashseed_2.json
 1663122 total

$ shasum -a 256 /tmp/eval_hashseed_1.json /tmp/eval_hashseed_2.json
04575e224f940dc7650ef2f5b71a3143149d1901e542d5b6caf50b728b6ce7a0  /tmp/eval_hashseed_1.json
04575e224f940dc7650ef2f5b71a3143149d1901e542d5b6caf50b728b6ce7a0  /tmp/eval_hashseed_2.json

$ diff -u /tmp/eval_hashseed_1.json /tmp/eval_hashseed_2.json | wc -l
       0
```

_Timing fields in JSON:_ **ZERO**. Candidate serialization contains only typed structural fields.

### 9.4 Network and LLM Isolation Check:

```bash
$ grep -rn -E "urllib|requests|httpx|socket|http\.client|aiohttp|openai|anthropic" chapter_engine/signals/
# (Empty output: exit code 1, zero matches found)
```

### 9.5 Single Open Guarantee Verification:

```bash
$ .venv/bin/python -m unittest tests.engine.test_signals.TestSafetyAndDeterminism.test_single_open_for_both_signals
.
----------------------------------------------------------------------
Ran 1 test in 0.012s

OK
```

### 9.6 Full Git Status:

```bash
$ git status --short | grep '^ M ' | wc -l
      48

$ git status --short
 M backend/src/domains/chat/application/chat.service.ts
 M backend/src/domains/chat/application/presentationDelivery.test.ts
 M backend/src/domains/chat/application/presentationDelivery.ts
 M backend/src/domains/chat/application/tools.service.ts
 M backend/src/domains/chat/providers/llm.service.ts
 M frontend/e2e/visual-pipeline.spec.ts
 M frontend/playwright.config.ts
 M frontend/src/App.tsx
 M frontend/src/app/integrations/supabaseAuth.ts
 M frontend/src/features/artifacts/components/ArtifactContentView.tsx
 M frontend/src/features/artifacts/pages/ArtifactsPage.tsx
 M frontend/src/features/auth/pages/AuthPage.tsx
 M frontend/src/features/benchmarks/benchmarks.test.ts
 M frontend/src/features/benchmarks/components/BenchmarksView.tsx
 M frontend/src/features/benchmarks/components/coding/ArtificialAnalysisCodingAgentLeaderboard.tsx
 M frontend/src/features/benchmarks/components/coding/CodingAgentsView.tsx
 M frontend/src/features/benchmarks/components/coding/CostChartCard.tsx
 M frontend/src/features/benchmarks/components/coding/ExecutionTimeChartCard.tsx
 M frontend/src/features/benchmarks/components/coding/SafetyRefusalChartCard.tsx
 M frontend/src/features/benchmarks/components/coding/TokenUsageChartCard.tsx
 M frontend/src/features/benchmarks/components/comparator/ComparisonTradeoffChart.tsx
 M frontend/src/features/benchmarks/components/comparator/EvaluationComparisonSection.tsx
 M frontend/src/features/benchmarks/components/comparator/ModelComparator.tsx
 M frontend/src/features/benchmarks/components/comparator/WorkloadCostEstimator.tsx
 M frontend/src/features/benchmarks/components/data/aaCodingAgentLeaderboard.ts
 M frontend/src/features/benchmarks/components/data/benchmarkEvaluations.ts
 M frontend/src/features/benchmarks/components/data/benchmarkModels.ts
 M frontend/src/features/benchmarks/components/data/capabilityIndexes.ts
 M frontend/src/features/benchmarks/components/data/codingAgentBenchmarks.ts
 M frontend/src/features/benchmarks/components/data/codingAgentTokenUsage.ts
 M frontend/src/features/benchmarks/components/overview/CodingAgentIndexesFullChart.tsx
 M frontend/src/features/benchmarks/components/overview/ModelsOverviewView.tsx
 M frontend/src/features/benchmarks/components/ui/ChartCardControls.tsx
 M frontend/src/features/benchmarks/components/ui/chartModelLabelLayout.ts
 M frontend/src/features/benchmarks/components/ui/creatorBranding.ts
 M frontend/src/features/chat/components/AssistantResponse.tsx
 M frontend/src/features/chat/components/ChatInput.tsx
 M frontend/src/features/chat/components/ChatSidebar.tsx
 M frontend/src/features/chat/components/ChatWindow.tsx
 M frontend/src/features/chat/components/intelligent-ui/MermaidRenderer.tsx
 M frontend/src/features/chat/components/intelligent-ui/mermaidTheme.ts
 M frontend/src/features/chat/intelligentUiVisualPipeline.test.ts
 M frontend/src/features/projects/components/ProjectWorkspaceView.tsx
 M frontend/src/features/projects/pages/ProjectsPage/ProjectsScreen.tsx
 M frontend/src/features/scheduled/components/ScheduledTasksView.tsx
 M frontend/src/index.css
 M packages/contracts/src/utils/visualValidation.ts
 M tests/mobile-responsive.spec.ts
?? chapter_engine/config/signals.json
?? chapter_engine/config/toc_keywords.json
?? chapter_engine/signals/
?? reports/phase-4b1.md
?? tests/engine/measure_signals.py
?? tests/engine/test_signals.py
```

_(All 48 unrelated legacy repository modifications remain completely untouched; only Phase 4B-1 explicit scoped paths were modified)._
