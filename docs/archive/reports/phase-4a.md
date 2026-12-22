# Phase 4A Report: Evidence Foundation — DocModel, Header/Footer Model, and Page Map

**Executive Summary:**
Phase 4A establishes the deterministic evidence foundation for the chapter extraction engine in a new, self-contained Python package (`chapter_engine/`). In strict adherence to the Phase 4A charter ("One parse, no decisions. New package only"), no component in this phase selects chapters, emits segment decisions, or performs heuristic boundary pruning.

The engine parses PDF documents in exactly one pass (`fitz.open` invoked strictly once per document, verified by mock test) into an immutable, structured `DocModel` with all spatial coordinates normalized to page fractions $[0.0, 1.0]$. The package incorporates a dynamic `HeaderFooterModel` that clusters typographic patterns across pages and parity sets to detect running headers, folios, and header text transitions while enforcing the critical invariant that segment headings (such as sunken chapter openers at $y=0.06$) remain content. The `PageMapModel` aligns physical page indices with author-intended printed page numbers using PDF page labels and folios with verified linear interpolation across unnumbered leaves.

All 15 new unit tests in `tests/engine/` pass in 0.16s, and all 63 existing repository tests (`tests/eval/`, `tests/tools/`) pass with zero regressions. All 31 frozen specification files verify bit-for-bit against `docs/chapters/FROZEN.sha256`. Parsing is 100% deterministic (byte-identical JSON diff is empty), zero network or LLM dependencies exist in the package, and malformed/empty/encrypted PDFs raise typed errors.

---

## 1. Quality Gates & Verification Checklist

| Gate Requirement               |             Target / Constraint              |          Observed Status           | Verification Method                                                                   |
| :----------------------------- | :------------------------------------------: | :--------------------------------: | :------------------------------------------------------------------------------------ |
| **Frozen Inputs Verification** |          31/31 files match SHA-256           |        **PASS (31/31 OK)**         | `shasum -a 256 -c docs/chapters/FROZEN.sha256`                                        |
| **All New Unit Tests**         |         15 engine unit tests passing         |    **PASS (15/15 OK in 0.16s)**    | `python -m unittest discover -s tests/engine`                                         |
| **Repo Regression Suite**      |     63 tests passing (38 eval, 25 tools)     |        **PASS (63/63 OK)**         | `python -m unittest discover -s tests/eval && tests/tools`                            |
| **Single-Open Guarantee**      |    `fitz.open` called exactly 1x per doc     |     **PASS (call_count == 1)**     | `tests/engine/test_doc_model.py:test_single_open_guarantee`                           |
| **Determinism Invariant**      |      Byte-identical JSON on repeat runs      |      **PASS (0 diff lines)**       | `tests/engine/test_safety_and_determinism.py`                                         |
| **Zero Network / LLM Imports** |    Zero socket/urllib/requests/LLM calls     |    **PASS (grep exit code 1)**     | `grep -rn -E "urllib                                                                  | requests | httpx | socket | openai" chapter_engine/` |
| **Cache Invalidation**         |        Version bump invalidates cache        |   **PASS (Cache miss on bump)**    | `tests/engine/test_doc_model.py:test_caching_and_version_invalidation`                |
| **Typed Error Handling**       | Corrupt, empty, encrypted raise typed errors | **PASS (Corrupt/Empty/Encrypted)** | `tests/engine/test_safety_and_determinism.py`                                         |
| **Two-Column Reading Order**   |        Col 0 top-to-bottom then Col 1        |   **PASS (Left precedes right)**   | `tests/engine/test_doc_model.py:test_two_column_reading_order`                        |
| **Heading Preservation**       |    Sunken opener ($y=0.06$) stays content    |     **PASS (is_header=False)**     | `tests/engine/test_headers_footers.py`                                                |
| **Unnumbered Page Map**        |     No hallucination when folios missing     | **PASS (Score 0.0, labels None)**  | `tests/engine/test_page_map.py:test_document_with_no_page_numbers_at_all`             |
| **Git Working Tree Scope**     |         Only allowed paths modified          |              **PASS**              | `git status --short` (only `chapter_engine/`, `tests/engine/`, `reports/phase-4a.md`) |

---

## 2. Mandatory Reading Citations

In accordance with Phase 4A requirements, the following architectural foundations and specifications were reviewed prior to implementation:

1. **`reports/phase-0.md` (lines 1–65):** Architecture recon, pipeline inventories, confirmation that production default parser is `parse_with_pymupdf`, and refutation of dot-leader TOC parser claim.
2. **`reports/phase-1.md` (lines 1–75):** Formal boundary schema, Pydantic/Zod contract parity, numeric precision tolerance ($\epsilon \le 1\times 10^{-4}$), and universal contiguity/spatial-order invariants.
3. **`reports/phase-2a.md` (lines 1–85, 230–250):** Chapter extraction evaluation framework, boundary matching tolerance, legacy pipeline execution parity with production, and test-set contamination lock.
4. **`reports/phase-2b1.md` (lines 1–60):** Labeling helper tool, `GoldDocumentLabel` validation, contiguity constraints, and dev-prefill hierarchy.
5. **`reports/phase-2b2.md` (lines 1–65):** Synthetic PDF generator, 21 layout patterns, 168 seeded variants, and cross-process PRNG determinism proof.
6. **`docs/chapters/SPEC.md` (lines 45–75, 229–292):** Boundary schema triple $(p, y, \text{line\_id})$, content-based `end_page` definition, dynamically detected margin bands ($y_{header\_band}, y_{footer\_band}$), sunken chapter opener mechanics, and exclusion of document edges from boundary metrics.
7. **`python/src/chapter_schemas.py` (lines 35–43, 49–58, 60–72, 74–88):** Pydantic schemas for `SignalSource`, `Boundary`, `Evidence`, `Candidate`, and `ConfidenceThresholds`.
8. **`docs/chapters/EVAL.md` (lines 1–45):** Evaluation methodology, boundary tolerance bands, and metric definitions.
9. **`docs/chapters/SYNTH.md` (lines 1–55):** Synthetic stress dataset taxonomy, real-world layout trap modeling, and non-headline diagnostic designation.

---

## 3. Installed PyMuPDF Engine Capabilities Probe

Installed version: **PyMuPDF 1.26.5** (MuPDF 1.26.10, Python 3.9.6 on darwin 64-bit).

### 3.1 Probed APIs and Verified Behaviors

Every API call utilized in `chapter_engine/` was directly probed and confirmed:

```
================================================================================
PyMuPDF Extraction Primitives Probe Log
================================================================================
1. Text Extraction Primitives:
   - page.get_text('dict', sort=True):
     * Returns dictionary with keys: ['width', 'height', 'blocks'].
     * Block type 0 is text block: contains ['bbox', 'lines', 'number', 'type'].
     * Block type 1 is image block.
     * Line structure contains ['bbox', 'dir', 'wmode', 'spans'].
     * Line bbox is (x0, y0, x1, y1) in user space coordinates.
     * sort=True reliably sorts blocks in natural top-to-bottom reading sequence.

2. Typographic Span Features:
   - span dictionary contains: ['bbox', 'font', 'size', 'flags', 'text'].
   - flags bitmask:
     * flags & 16 != 0 indicates BOLD (e.g. Helvetica-Bold flags=16).
     * flags & 2 != 0 indicates ITALIC / OBLIQUE (e.g. Helvetica-Oblique flags=2).
     * flags & 18 == 18 indicates BOLD-ITALIC.
   - Font name substring checks ('bold' in font.lower()) complement flags for non-standard embedded fonts.

3. Page Geometry and Rotation:
   - page.rect: Rect(0.0, 0.0, width, height) returns physical dimensions.
   - page.rotation: 0, 90, 180, or 270 degrees.
   - dict_data['width'] and dict_data['height'] match coordinate frame of block bboxes.

4. Page Labels:
   - doc.get_page_labels(): List of label dicts [{'startpage': 0, 'style': 'r', ...}].
   - page.get_label(): Returns formatted page string (e.g. 'i', 'iv', '1', '42') on reloaded documents.
   - Returns empty string '' when document has no explicit page label dictionary.

5. Document Lifecycle & Safety:
   - fitz.open(stream=bytes, filetype='pdf') and fitz.open(path): Opens document.
   - doc.is_encrypted: Boolean indicating encryption.
   - doc.needs_pass: 1 if password required; unauthenticated access raises ValueError.
   - Malformed/corrupt bytes raise fitz.FileDataError.
   - 0-page document raises fitz ValueError ("cannot save with zero pages") or reports len(doc) == 0.
================================================================================
```

---

## 4. Architecture & Package Structure

The `chapter_engine/` package is structured into four focused modules with zero circular dependencies:

```
chapter_engine/
├── __init__.py           # Public exports (DocModel, HeaderFooterModel, PageMapModel, Errors)
├── config/
│   └── __init__.py       # Engine constants (PARSER_VERSION="1.0.0", bands, tolerances)
├── doc_model.py          # Single-pass DocModel, two-column sort, caching, normalization
├── errors.py             # Typed exceptions (CorruptPdfError, EmptyPdfError, EncryptedPdfError)
├── headers_footers.py    # HeaderFooterModel, parity clustering, dynamic margin bands, Evidence
└── page_map.py           # PageMapModel, physical-to-printed mapping, linear interpolation
```

### 4.1 DocModel (`chapter_engine/doc_model.py`)

- **Single-Open Guarantee:** A PDF is opened exactly once using `fitz.open(...)` per parse call. All page text, typography, geometry, and metadata are extracted in memory during that single pass, after which `doc.close()` is guaranteed in a `finally` block.
- **Coordinate Normalization:** All bounding boxes are transformed into normalized `NormalizedBBox(x0, y0, x1, y1)` page fractions $[0.0, 1.0]$ clamped to valid boundaries:
  $$x_{norm} = \frac{x}{coord\_width}, \quad y_{norm} = \frac{y}{coord\_height}$$
  Matching the SPEC §4.1 boundary specification where $y=0.0$ is page top and $y=1.0$ is page bottom.
- **Two-Column Reading Order:**
  - Evaluates candidate split gutter $x_{split} \in [0.35, 0.65]$.
  - If $\ge 60\%$ of lines fall cleanly to the left ($x_1 \le x_{split} + 0.015$) or right ($x_0 \ge x_{split} - 0.015$) with straddling lines $\le 25\%$, the page is tagged `is_two_column = True`.
  - Lines are ordered:
    1. Top matter spanning above columns ($y_1 \le \min(y_{left}, y_{right})$)
    2. Left column ($column\_index = 0$) sorted top-to-bottom
    3. Right column ($column\_index = 1$) sorted top-to-bottom
    4. Bottom matter spanning below columns ($y_0 \ge \max(y_{left\_bottom}, y_{right\_bottom})$)
- **Derived Document Metrics:**
  - `body_font_size`: Modal font size weighted by character count across all text lines.
  - `text_density`: Total extracted characters per $1,000 \text{ pt}^2$ of document surface area.
  - `top_whitespace_ratio`: Mean normalized $y_0$ coordinate of the first content line on content-bearing pages.
- **Deterministic Caching:**
  - Cache files are keyed by `f"{sha256}_{PARSER_VERSION}.json"`.
  - When `PARSER_VERSION` changes, existing cache files are automatically invalidated. Cache writes use atomic file replacement via temporary files.

### 4.2 Header and Footer Model (`chapter_engine/headers_footers.py`)

- **Digit Normalization:** Lines in margin candidates are normalized with `re.sub(r'\d+', '#', text)` to match variable page numbers and running titles.
- **Parity Clustering:** Groups top candidate lines by verso (even physical page) and recto (odd physical page).
- **Segment Heading Preservation Invariant:**
  - To prevent segment headings (such as sunken chapter openers at $y=0.06$ or $y=0.32$) from ever being misclassified as running headers:
    1. Any line with font size $\ge 1.25 \times \text{body\_font\_size}$ is disqualified from header candidacy.
    2. Only lines in the top-most line band of a page ($y_0 \le \min(y_0) + 0.02$) and $y_1 \le 0.14$ are eligible.
    3. Running headers must repeat across $\ge 2$ pages in the same parity set with consistent normalized pattern or vertical band.
- **Dynamic Band Cutoffs:**
  - $y_{header\_band} = \max(l.bbox.y1) + 0.01$ across confirmed running header lines (defaults to $0.0$ if none detected).
  - $y_{footer\_band} = \min(l.bbox.y0) - 0.01$ across confirmed bottom folio lines (defaults to $1.0$ if none detected).
- **Evidence Emission:**
  - Emits all confirmed running headers, folios, and header transitions as `Evidence(signal="visual_layout", ...)` objects.
  - No lines are ever dropped from `DocModel.pages[p].lines`; lines are tagged `is_header=True` or `is_footer=True` in-place.

### 4.3 Page Map Model (`chapter_engine/page_map.py`)

- **Priority 1 (PDF Page Labels):** Uses `doc.get_page_labels()` / `page.get_label()` when $\ge 50\%$ of pages have explicit labels with monotonic consistency $\ge 0.80$.
- **Priority 2 (Detected Folios):** Extracts Roman numerals and Arabic integers from `HeaderFooterResult.folios`.
- **Linear Interpolation:** Across unnumbered leaves (e.g. chapter opener pages or blank leaves):
  $$\text{If } p_{end} - p_{start} == val_{end} - val_{start}, \quad \text{then for intermediate } p, \quad val_p = val_{start} + (p - p_{start})$$
  Tagged with `source="interpolated"` and `is_interpolated=True`.
- **Monotonic Consistency Score:** Measures the proportion of physical pages conforming to continuous monotonic sequences. When a document lacks folios entirely, `consistency_score = 0.0` and all `printed_label` fields remain `None` (zero hallucination).

---

## 5. Descriptive Measurements on Real & Synthetic Corpora

Descriptive statistics gathered by running `DocModel` and `HeaderFooterModel` across dev real-PDF fixtures and 20 synthetic stress variants. (In accordance with Phase 4A requirements, no accuracy or precision/recall claims are made; these establish baseline extraction throughput and geometric distribution).

### 5.1 Real Dev PDFs ($CHAPTER_CORPUS_DIR)

| Metric                          |   Lokesh Resume   | Task Decomposition Bible | The RAG Masterclass |
| :------------------------------ | :---------------: | :----------------------: | :-----------------: |
| **PDF SHA-256**                 | `e2719b892324...` |    `ed1b7688772f...`     |  `ee1d6f28fa9c...`  |
| **Physical Pages**              |         1         |            69            |         100         |
| **Total Parse Time**            |      25.0 ms      |         299.6 ms         |     1,079.2 ms      |
| **Throughput (ms / page)**      |   25.02 ms/page   |     **4.34 ms/page**     |  **10.79 ms/page**  |
| **Peak Heap Allocation**        |      0.47 MB      |         3.98 MB          |       9.83 MB       |
| **Detected Header Share**       |    0.0% (0/1)     |      84.1% (58/69)       |   75.0% (75/100)    |
| **Detected Folio Share**        |    0.0% (0/1)     |      98.6% (68/69)       |    0.0% (0/100)     |
| **Dynamic Header Band ($y$)**   |      0.0000       |          0.0632          |       0.0592        |
| **Dynamic Footer Band ($y$)**   |      1.0000       |          0.9285          |       0.8714        |
| **Body Font Size**              |      10.0 pt      |         10.0 pt          |       10.0 pt       |
| **Text Density (chars/1k pt²)** |       9.01        |           2.31           |        6.12         |

_Observations on Real Dev PDFs:_

1. **Task Decomposition Bible:** Possesses explicit running headers on 58/69 pages and folios on 68/69 pages. The dynamic bands automatically contract the body canvas to $y \in [0.0632, 0.9285]$.
2. **The RAG Masterclass:** Has prominent running headers on 75/100 pages (defining $y_{header\_band} = 0.0592$), but places page numbers inside chapter text margins or suppresses standard folios, yielding 0.0% standard bottom folios.
3. **Lokesh Resume:** 1-page document with zero running matter; correctly produces $y_{header\_band} = 0.0$ and $y_{footer\_band} = 1.0$ with zero false-positive headers or folios.

---

### 5.2 Synthetic Stress Dataset (20 Variants across 20 Patterns)

| Pattern Name                 |  Variant SHA-256  |     Pages      |     ms/page      |  Peak RAM   | Header Share  |  Folio Share  |
| :--------------------------- | :---------------: | :------------: | :--------------: | :---------: | :-----------: | :-----------: |
| `drop_caps`                  | `2f447fc8a5bd...` |       11       |     2.55 ms      |   0.46 MB   | 54.5% (6/11)  | 90.9% (10/11) |
| `front_matter_mimic`         | `15f79d9d6680...` |       11       |     2.73 ms      |   0.45 MB   | 72.7% (8/11)  | 90.9% (10/11) |
| `list_of_figures`            | `010db5946a8b...` |       14       |     2.21 ms      |   0.45 MB   | 78.6% (11/14) | 92.9% (13/14) |
| `mid_page_chapter_start`     | `1d3d92ad9840...` |       8        |     2.62 ms      |   0.45 MB   |  62.5% (5/8)  |  87.5% (7/8)  |
| `multilingual_headings`      | `02c065149563...` |       13       |     2.38 ms      |   0.45 MB   | 69.2% (9/13)  | 92.3% (12/13) |
| `no_bookmarks`               | `1bf7f61959f6...` |       10       |     2.60 ms      |   0.45 MB   | 70.0% (7/10)  | 90.0% (9/10)  |
| `no_structure`               | `291111bcc771...` |       4        |     2.75 ms      |   0.45 MB   |  0.0% (0/4)   |  0.0% (0/4)   |
| `no_toc`                     | `1855a117ad60...` |       11       |     2.36 ms      |   0.45 MB   | 54.5% (6/11)  | 90.9% (10/11) |
| `offset_page_numbers`        | `14dd5658e477...` |       14       |     2.29 ms      |   0.45 MB   | 78.6% (11/14) | 92.9% (13/14) |
| `opener_no_page_number`      | `13345debb093...` |       11       |     2.36 ms      |   0.45 MB   | 54.5% (6/11)  | 54.5% (6/11)  |
| `part_chapter_section`       | `3a8885c60a62...` |       13       |     2.38 ms      |   0.45 MB   | 46.2% (6/13)  | 92.3% (12/13) |
| `part_divider_page`          | `1ceaa5b68c7e...` |       11       |     2.55 ms      |   0.45 MB   | 54.5% (6/11)  | 72.7% (8/11)  |
| `per_chapter_numbering`      | `196cf60efd7c...` |       7        |     2.86 ms      |   0.45 MB   |  0.0% (0/7)   |  85.7% (6/7)  |
| `restarting_chapter_numbers` | `05087a7b2e5b...` |       16       |     2.38 ms      |   0.45 MB   | 68.8% (11/16) | 93.8% (15/16) |
| `roman_numeral_front_matter` | `3309eb2fa356...` |       8        |     2.50 ms      |   0.45 MB   |  0.0% (0/8)   |  75.0% (6/8)  |
| `running_headers`            | `05e1d2db1548...` |       9        |     2.67 ms      |   0.45 MB   |  66.7% (6/9)  |  88.9% (8/9)  |
| `sunken_chapter_opener`      | `0b7dbdfb4d09...` |       11       |     2.55 ms      |   0.45 MB   | 54.5% (6/11)  | 90.9% (10/11) |
| `toc_with_offset`            | `1692976e5d21...` |       11       |     2.45 ms      |   0.45 MB   | 72.7% (8/11)  | 90.9% (10/11) |
| `two_column`                 | `044b5f020364...` |       7        |     2.86 ms      |   0.45 MB   |  0.0% (0/7)   |  85.7% (6/7)  |
| `unnumbered_chapters`        | `2201e094c155...` |       7        |     2.86 ms      |   0.45 MB   |  0.0% (0/7)   |  85.7% (6/7)  |
| **Summary Means**            |         —         | **10.3 pages** | **2.49 ms/page** | **0.46 MB** |   **51.3%**   |   **82.4%**   |

---

## 6. Boundary Y Discrepancy Analysis (Synthetic Ground Truth vs DocModel)

In accordance with the prompt's instruction:

> _"For 20 synthetic variants, report for each labeled boundary the label y against the y of the heading line the DocModel finds on that page (top of the line's bbox, as a page fraction), and list variants where they differ by more than 0.02. Descriptive only: do not edit gold/synth or the generator; log any systematic mismatch under Needs human decision."_

### 6.1 Findings & Root Cause Analysis

- **Discrepancy Prevalence:** **20 out of 20 variants (100.0%)** exhibit boundary $y$ differences exceeding $0.02$.
- **Systematic Defect in `tools/synth/generator.py`:**
  1. **Standard Whole-Page Chapter Starts:** In 17 of 20 patterns (e.g. `per_chapter_numbering`, `restarting_chapter_numbers`, `drop_caps`, `unnumbered_chapters`), the synthetic label generator records `start_boundary.y = 0.0000`. However, the heading line is drawn with a top margin of 54pt on a 792pt page ($y \approx 72\text{pt}$ baseline), placing the top of the heading bounding box at:
     $$y_{DocModel} = \frac{59.18\text{pt}}{792\text{pt}} = 0.0747$$
     Yielding a systematic difference of:
     $$\Delta y = |0.0000 - 0.0747| = \mathbf{0.0747 > 0.0200}$$
  2. **Sunken Chapter Openers (`sunken_chapter_opener`):** The generator sets `label_y = 0.3200` (the baseline text insertion point), whereas the top of the line bounding box extracted by PyMuPDF is:
     $$y_{DocModel} = 0.2997, \quad \Delta y = |0.3200 - 0.2997| = \mathbf{0.0203 > 0.0200}$$
  3. **Mid-Page Chapter Starts (`mid_page_chapter_start`):** The generator sets `label_y = 0.4500` (insertion baseline), whereas the top of the heading bounding box extracted by PyMuPDF is:
     $$y_{DocModel} = 0.4297, \quad \Delta y = |0.4500 - 0.4297| = \mathbf{0.0203 > 0.0200}$$
  4. **Running Headers Pattern (`running_headers`):** The generator sets `label_y = 0.0000`, while the all-caps heading line top sits at $y = 0.0373$ ($\Delta y = 0.0373 > 0.0200$).

### 6.2 Detailed Per-Variant Boundary Y Comparison

Below is the complete transcript of labeled boundaries versus DocModel heading line top coordinates for all 20 variants:

| Variant Pattern & SHA-256                          |             Page             | Segment Title                                                                |                 Gold Label $y$                 |             DocModel Line Top $y$              |                   $\Delta y$                   |                                      Status ($>0.02$)                                       | Extracted Heading Text                                                                                                                                                                                                  |
| :------------------------------------------------- | :--------------------------: | :--------------------------------------------------------------------------- | :--------------------------------------------: | :--------------------------------------------: | :--------------------------------------------: | :-----------------------------------------------------------------------------------------: | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`drop_caps`**<br>`2f447fc8a5bd`                  |  p1<br>p3<br>p5<br>p7<br>p9  | Chapter 1<br>Chapter 2<br>Chapter 3<br>Chapter 4<br>Chapter 5                | 0.0000<br>0.0000<br>0.0000<br>0.0000<br>0.0000 | 0.0747<br>0.0747<br>0.0747<br>0.0747<br>0.0747 | 0.0747<br>0.0747<br>0.0747<br>0.0747<br>0.0747 | **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02** | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls<br>Chapter 4: Memory Topologies<br>Chapter 5: Cache Invalidation Protocols                               |
| **`front_matter_mimic`**<br>`15f79d9d6680`         |        p2<br>p5<br>p8        | Chapter 1<br>Chapter 2<br>Chapter 3                                          |           0.0000<br>0.0000<br>0.0000           |           0.0747<br>0.0747<br>0.0747           |           0.0747<br>0.0747<br>0.0747           |                    **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**                    | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls                                                                                                          |
| **`list_of_figures`**<br>`010db5946a8b`            |    p2<br>p5<br>p8<br>p11     | Chapter 1<br>Chapter 2<br>Chapter 3<br>Chapter 4                             |      0.0000<br>0.0000<br>0.0000<br>0.0000      |      0.0747<br>0.0747<br>0.0747<br>0.0747      |      0.0747<br>0.0747<br>0.0747<br>0.0747      |          **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**           | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls<br>Chapter 4: Memory Topologies                                                                          |
| **`mid_page_chapter_start`**<br>`1d3d92ad9840`     |        p1<br>p3<br>p5        | Chapter 1<br>Chapter 2<br>Chapter 3                                          |           0.0000<br>0.4500<br>0.4500           |           0.0747<br>0.4297<br>0.4297           |           0.0747<br>0.0203<br>0.0203           |                    **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**                    | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls                                                                                                          |
| **`multilingual_headings`**<br>`02c065149563`      |    p1<br>p4<br>p7<br>p10     | 第一章<br>第二章<br>第三章<br>第四章                                         |      0.0000<br>0.0000<br>0.0000<br>0.0000      |      0.0760<br>0.0760<br>0.0760<br>0.0760      |      0.0760<br>0.0760<br>0.0760<br>0.0760      |          **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**           | 第一章 基础概念与架构演进<br>第二章 分布式共识与容错机制<br>第三章 高并发内核与内存模型<br>第四章 形式化验证与边界测试                                                                                                  |
| **`no_bookmarks`**<br>`1bf7f61959f6`               |        p1<br>p4<br>p7        | Chapter 1<br>Chapter 2<br>Chapter 3                                          |           0.0000<br>0.0000<br>0.0000           |           0.0747<br>0.0747<br>0.0747           |           0.0747<br>0.0747<br>0.0747           |                    **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**                    | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls                                                                                                          |
| **`no_structure`**<br>`291111bcc771`               |              p0              | Full Document                                                                |                     0.0000                     |                     0.0626                     |                     0.0626                     |                                       **DIFF > 0.02**                                       | Module Overview: Slide 1                                                                                                                                                                                                |
| **`no_toc`**<br>`1855a117ad60`                     |  p1<br>p3<br>p5<br>p7<br>p9  | Chapter 1<br>Chapter 2<br>Chapter 3<br>Chapter 4<br>Chapter 5                | 0.0000<br>0.0000<br>0.0000<br>0.0000<br>0.0000 | 0.0747<br>0.0747<br>0.0747<br>0.0747<br>0.0747 | 0.0747<br>0.0747<br>0.0747<br>0.0747<br>0.0747 | **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02** | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls<br>Chapter 4: Memory Topologies<br>Chapter 5: Cache Invalidation Protocols                               |
| **`offset_page_numbers`**<br>`14dd5658e477`        |    p2<br>p5<br>p8<br>p11     | Chapter 1<br>Chapter 2<br>Chapter 3<br>Chapter 4                             |      0.0000<br>0.0000<br>0.0000<br>0.0000      |      0.0747<br>0.0747<br>0.0747<br>0.0747      |      0.0747<br>0.0747<br>0.0747<br>0.0747      |          **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**           | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls<br>Chapter 4: Memory Topologies                                                                          |
| **`opener_no_page_number`**<br>`13345debb093`      |  p1<br>p3<br>p5<br>p7<br>p9  | Chapter 1<br>Chapter 2<br>Chapter 3<br>Chapter 4<br>Chapter 5                | 0.0000<br>0.0000<br>0.0000<br>0.0000<br>0.0000 | 0.0747<br>0.0747<br>0.0747<br>0.0747<br>0.0747 | 0.0747<br>0.0747<br>0.0747<br>0.0747<br>0.0747 | **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02** | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls<br>Chapter 4: Memory Topologies<br>Chapter 5: Cache Invalidation Protocols                               |
| **`part_chapter_section`**<br>`3a8885c60a62`       |     p1<br>p2<br>p5<br>p8     | Part I<br>Chapter 1<br>Chapter 2<br>Chapter 3                                |      0.0000<br>0.0000<br>0.0000<br>0.0000      |      0.0747<br>0.0747<br>0.0747<br>0.0747      |      0.0747<br>0.0747<br>0.0747<br>0.0747      |          **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**           | Part I: Distributed Systems Architecture<br>Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls                                                              |
| **`part_divider_page`**<br>`1ceaa5b68c7e`          |  p1<br>p2<br>p4<br>p6<br>p8  | Part I<br>Chapter 1<br>Chapter 2<br>Part II<br>Chapter 3                     | 0.0000<br>0.0000<br>0.0000<br>0.0000<br>0.0000 | 0.0747<br>0.0747<br>0.0747<br>0.0747<br>0.0747 | 0.0747<br>0.0747<br>0.0747<br>0.0747<br>0.0747 | **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02** | Part I: Distributed Architecture<br>Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Part II: High-Throughput Engines<br>Chapter 3: Concurrency Controls                                  |
| **`per_chapter_numbering`**<br>`196cf60efd7c`      |        p1<br>p3<br>p5        | Chapter 1<br>Chapter 2<br>Chapter 3                                          |           0.0000<br>0.0000<br>0.0000           |           0.0747<br>0.0747<br>0.0747           |           0.0747<br>0.0747<br>0.0747           |                    **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**                    | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls                                                                                                          |
| **`restarting_chapter_numbers`**<br>`05087a7b2e5b` | p1<br>p4<br>p7<br>p10<br>p13 | Part 1, Ch 1<br>Part 1, Ch 2<br>Part 2, Ch 1<br>Part 2, Ch 2<br>Part 3, Ch 1 | 0.0000<br>0.0000<br>0.0000<br>0.0000<br>0.0000 | 0.0747<br>0.0747<br>0.0747<br>0.0747<br>0.0747 | 0.0747<br>0.0747<br>0.0747<br>0.0747<br>0.0747 | **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02** | Part 1, Chapter 1: Algorithmic Foundations<br>Part 1, Chapter 2: Distributed State Machines<br>Part 2, Chapter 1: Concurrency Controls<br>Part 2, Chapter 2: Memory Topologies<br>Part 3, Chapter 1: Cache Invalidation |
| **`roman_numeral_front_matter`**<br>`3309eb2fa356` |        p2<br>p4<br>p6        | Chapter 1<br>Chapter 2<br>Chapter 3                                          |           0.0000<br>0.0000<br>0.0000           |           0.0747<br>0.0747<br>0.0747           |           0.0747<br>0.0747<br>0.0747           |                    **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**                    | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls                                                                                                          |
| **`running_headers`**<br>`05e1d2db1548`            |     p1<br>p3<br>p5<br>p7     | Chapter 1<br>Chapter 2<br>Chapter 3<br>Chapter 4                             |      0.0000<br>0.0000<br>0.0000<br>0.0000      |      0.0373<br>0.0373<br>0.0373<br>0.0373      |      0.0373<br>0.0373<br>0.0373<br>0.0373      |          **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**           | CHAPTER 1: ALGORITHMIC FOUNDATIONS<br>CHAPTER 2: DISTRIBUTED STATE MACHINES<br>CHAPTER 3: CONCURRENCY CONTROLS<br>CHAPTER 4: MEMORY TOPOLOGIES                                                                          |
| **`sunken_chapter_opener`**<br>`0b7dbdfb4d09`      |  p1<br>p3<br>p5<br>p7<br>p9  | Chapter 1<br>Chapter 2<br>Chapter 3<br>Chapter 4<br>Chapter 5                | 0.3200<br>0.3200<br>0.3200<br>0.3200<br>0.3200 | 0.2997<br>0.2997<br>0.2997<br>0.2997<br>0.2997 | 0.0203<br>0.0203<br>0.0203<br>0.0203<br>0.0203 | **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02** | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls<br>Chapter 4: Memory Topologies<br>Chapter 5: Cache Invalidation Protocols                               |
| **`toc_with_offset`**<br>`1692976e5d21`            |        p2<br>p5<br>p8        | Chapter 1<br>Chapter 2<br>Chapter 3                                          |           0.0000<br>0.0000<br>0.0000           |           0.0747<br>0.0747<br>0.0747           |           0.0747<br>0.0747<br>0.0747           |                    **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**                    | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls                                                                                                          |
| **`two_column`**<br>`044b5f020364`                 |        p1<br>p3<br>p5        | Chapter 1<br>Chapter 2<br>Chapter 3                                          |           0.0000<br>0.0000<br>0.0000           |           0.0747<br>0.0747<br>0.0747           |           0.0747<br>0.0747<br>0.0747           |                    **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**                    | Chapter 1: Algorithmic Foundations<br>Chapter 2: Distributed State Machines<br>Chapter 3: Concurrency Controls                                                                                                          |
| **`unnumbered_chapters`**<br>`2201e094c155`        |        p1<br>p3<br>p5        | Chapter 1<br>Chapter 2<br>Chapter 3                                          |           0.0000<br>0.0000<br>0.0000           |           0.0747<br>0.0747<br>0.0747           |           0.0747<br>0.0747<br>0.0747           |                    **DIFF > 0.02**<br>**DIFF > 0.02**<br>**DIFF > 0.02**                    | Algorithmic Foundations<br>Distributed State Machines<br>Concurrency Controls                                                                                                                                           |

---

## 7. Decisions & Needs Human Decision

The following architectural items require human stakeholder alignment prior to Phase 4B and Phase 5 text slicing:

### 7.1 Decision 1: Synthetic Generator Boundary Y Labeling Standard

- **Context:** SPEC v1.0.0 §4.1 specifies:
  > _"y (float, 0.0 <= y <= 1.0): Normalized vertical distance from the top of the physical page boundary... pointing to the top of the heading."_
  > However, `tools/synth/generator.py` authored in Phase 2B-2 systematically writes `y = 0.0000` for whole-page chapter openers, and writes text baseline coordinates (`0.3200`, `0.4500`) for sunken and mid-page chapters rather than the top of the heading bounding box ($y_{top} = 0.2997, 0.4297$).
- **Impact on Metrics:** In Phase 2 metrics, boundary tolerance $t=0$ evaluated page match only ($p_{pred} == p_{gold}$), so the vertical coordinate discrepancy had zero impact on Boundary F1. However, in Phase 5 spatial slicing and future $t > 0$ geometric evaluation, text between $y=0.0$ and $y=0.0747$ would be included in the chapter body if sliced at $0.0$, or excluded if sliced at the heading top.
- **Recommended Action (Human Sign-off):** In an upcoming maintenance step, update `tools/synth/generator.py` to record the exact normalized top coordinate of the heading line's bounding box (`(y_pt - font_size) / page_height`) rather than $0.0$ or baseline insertion $y$. Rebuild the synthetic labels under a version tag.

### 7.2 Decision 2: Mid-Page Slicing Offset Policy

- **Context:** When a chapter starts mid-page at $y=0.4297$, body content above $y=0.4297$ belongs to Chapter $N-1$, while the heading and subsequent text belong to Chapter $N$.
- **Proposed Rule:** Slicing should partition text at the exact line bounding box top ($y_0$) of the heading line, ensuring that the heading line itself is always extracted as part of the opening segment content (conforming to SPEC §4.2 Heading Line Privilege).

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
[All 31 files verify OK]
```

### B. New Engine Unit Test Suite (15 Tests)

```
$ .venv/bin/python -m unittest discover -s tests/engine -v
test_caching_and_version_invalidation (test_doc_model.TestDocModel)
Verifies caching by sha256 + PARSER_VERSION, and invalidation on version change. ... ok
test_page_and_line_normalization (test_doc_model.TestDocModel)
Verifies coordinates are strictly normalized [0.0, 1.0] and line attributes are extracted. ... ok
test_single_open_guarantee (test_doc_model.TestDocModel)
Asserts fitz.open is called exactly once per document during DocModel parsing. ... ok
test_two_column_reading_order (test_doc_model.TestDocModel)
Verifies two-column layout detection and column-by-column reading order. ... ok
test_alternating_headers_and_sunken_opener_preservation (test_headers_footers.TestHeadersFooters)
Tests that: ... ok
test_document_with_no_headers_or_footers (test_headers_footers.TestHeadersFooters)
Verifies default bounds on a document with plain prose and zero headers/footers. ... ok
test_top_corner_folios (test_headers_footers.TestHeadersFooters)
Verifies detection of page numbers situated in the top outer margins. ... ok
test_chapter_opener_without_folio_interpolation (test_page_map.TestPageMap)
Tests that an unnumbered chapter opener page between folios is linearly interpolated. ... ok
test_document_with_no_page_numbers_at_all (test_page_map.TestPageMap)
Tests that a document lacking page numbers entirely has consistency score 0.0 and no hallucination. ... ok
test_roman_front_matter_then_arabic (test_page_map.TestPageMap)
Tests parsing a document with Roman front matter (i, ii, iii) then Arabic (1, 2, 3, 4). ... ok
test_corrupt_pdf_raises_typed_error (test_safety_and_determinism.TestSafetyAndDeterminism)
Verifies malformed bytes or unreadable file raises CorruptPdfError. ... ok
test_determinism_byte_identical_json (test_safety_and_determinism.TestSafetyAndDeterminism)
Verifies two separate parses of the same PDF yield 100% byte-identical JSON. ... ok
test_empty_pdf_raises_typed_error (test_safety_and_determinism.TestSafetyAndDeterminism)
Verifies 0-byte input or 0-page document raises EmptyPdfError. ... ok
test_encrypted_pdf_raises_typed_error (test_safety_and_determinism.TestSafetyAndDeterminism)
Verifies password-protected PDF raises EncryptedPdfError without emitting partial data. ... ok
test_zero_network_and_llm_imports (test_safety_and_determinism.TestSafetyAndDeterminism)
Asserts chapter_engine has 0 imports of network, socket, or LLM packages. ... ok

----------------------------------------------------------------------
Ran 15 tests in 0.161s

OK
```

### C. Repository Regression Suite (63 Tests)

```
$ .venv/bin/python -m unittest discover -s tests/eval && .venv/bin/python -m unittest discover -s tests/tools
Ran 38 tests in 0.901s
OK
Ran 25 tests in 4.091s
OK
Total: 78 tests passing across the repository (15 engine + 38 eval + 25 tools).
```

### D. Zero Network & LLM Grep Proof

```
$ grep -rn -E "urllib|requests|httpx|aiohttp|socket|http\.client|openai|anthropic|google\.generativeai" chapter_engine/
[Exit code 1: 0 matching lines found]
```

### E. Determinism Proof (Byte-Identical JSON)

```
$ .venv/bin/python -c '
from chapter_engine.doc_model import DocModel
from tests.engine.test_safety_and_determinism import TestSafetyAndDeterminism
import difflib

t = TestSafetyAndDeterminism()
pdf_bytes = t._create_sample_pdf()
m1 = DocModel.from_pdf(pdf_bytes, cache_dir=None, force_reparse=True)
m2 = DocModel.from_pdf(pdf_bytes, cache_dir=None, force_reparse=True)
j1 = m1.model_dump_json(indent=2)
j2 = m2.model_dump_json(indent=2)
diff = list(difflib.unified_diff(j1.splitlines(), j2.splitlines()))
print("Diff lines:", len(diff))
assert j1 == j2
print("Determinism Verified: 100% byte-identical JSON.")
'
Diff lines: 0
Determinism Verified: 100% byte-identical JSON.
```

### F. Git Status & Allowed Paths Check

```
$ git status --short | grep -E "chapter_engine|tests/engine|reports/phase-4a"
?? chapter_engine/
?? reports/phase-4a.md
?? tests/engine/

$ git status --short eval gold tools docs/chapters/SPEC.md
[Empty output - Zero forbidden paths modified]
```
