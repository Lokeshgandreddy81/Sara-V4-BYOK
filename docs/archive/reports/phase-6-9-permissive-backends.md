# Phase 6 & Phase 9 Architecture Report: Permissive PDF Backend (`pypdfium2`) & Local Scanned OCR (`RapidOCR`)

**Branch:** `chapters/permissive-pdf-and-ocr`  
**Base:** `engine-5a-9-final` (`1715fb5f3bc06aec0301541416480257866ec144`)  
**Status:** Verification Ready (Pre-Commit / Pre-Push)

---

## 1. Executive Summary & Decisions Addressed

Following formal CEO authorization, this work order eliminates the two remaining commercial and architectural risks identified in the Chapter Extraction Playbook prior to production cutover:

1. **PDF Parser License Risk (Decision 1 — APPROVED & IMPLEMENTED):**
   - **Prior State:** Runtime PDF parsing in `chapter_engine/` depended on PyMuPDF (`fitz`), which is licensed under GNU AGPLv3. This carried copyleft obligations or required costly commercial licenses from Artifex Software.
   - **New State:** Swapped runtime extraction across `doc_model.py`, `signals/bookmarks.py`, `cascade.py`, `gating.py`, `hardening.py`, `witness/packets.py`, and `witness/adapter.py` to `pypdfium2` (`v5.15.2`), licensed under **Apache-2.0 / BSD-3-Clause**.
   - **Result:** Complete elimination of AGPLv3 copyleft exposure and commercial licensing fees with zero impact on algorithmic accuracy ($F_1 = 0.952802$, type accuracy $= 1.0$, 0 silent wrongs across 176 synthetic test variants).
   - **Runtime Isolation:** Verified clean execution with `sys.modules["fitz"] = None` across both synthetic and real PDFs.

2. **Scanned-PDF OCR Engine (Decision 2 — APPROVED & IMPLEMENTED):**
   - **Prior State:** Scanned-PDF handling was limited to simulated mock boxes or prohibited third-party OCR installs pending legal approval.
   - **New State:** Implemented `RapidOcrEngine` in `chapter_engine/ocr.py` conforming to `OcrEngine(Protocol)`, powered by `rapidocr-onnxruntime` (`v1.4.4`, Apache-2.0). It renders pages via `pypdfium2` into Pillow images, runs local ONNX-runtime text detection and recognition, and constructs standard `DocModel` representations.
   - **Opt-In Guard:** Controlled cleanly behind `CHAPTER_ENGINE_OCR_ENABLED=true` (or `chapter_engine/config/ocr.json`), ensuring zero overhead (0 ms, 0 MB) on born-digital workloads.
   - **CLI Wiring:** Wired into `chapter_engine/cli.py` and `chapter_engine/hardening.py` with full support for `--ocr` and environment configuration.

---

## 2. Architectural Implementation Details

### A. Permissive `pypdfium2` Engine Ingestion & Optimizations (`chapter_engine/doc_model.py`)

- **Single Open Guarantee:** `DocModel.from_pdf` opens the PDF exactly once via `pdfium.PdfDocument`.
- **Text & Bounding Box Extraction:** Line bounding boxes and text bounded coordinates are extracted directly from `page.get_textpage()`.
- **Bisect Spatial Acceleration:** Glyphs are matched with `page.get_objects()` (`FPDF_PAGEOBJ_TEXT`) using vertical sorting and binary search (`bisect.bisect_left`), eliminating quadratic comparisons on dense documents (e.g., 62-page `13_Inter-Graph` reduced from >2.5 hours to 2.14 s).
- **Scalar Two-Column Layout Ordering:** In `_order_page_lines`, precomputes scalar bounding coordinates and uses $O(1)$ `id()` set lookups, bypassing Pydantic model comparison overhead and cleanly handling degenerate empty column splits.
- **Embedded TOC & Metadata Extraction:** `doc.get_toc()` and `doc.get_metadata_dict()` are extracted in the initial open pass and stored on `DocModel` (`doc_model.raw_toc` and `doc_model.metadata`), avoiding secondary open passes in downstream signals.

### B. Signal & Verification Cascade Wiring

- **`chapter_engine/signals/bookmarks.py`:** Ported to `pypdfium2`, eliminating PyMuPDF dependency while preserving the `raw_toc` fast-path and exact Candidate schemas.
- **`chapter_engine/reconciliation/cascade.py`:** Removed `import fitz`. Passes `doc_model.raw_toc` directly into `extract_bookmarks`.
- **`chapter_engine/reconciliation/gating.py`:** Removed `import fitz`. Generic typing `pdf_source: Union[str, Path, bytes, Any]`.
- **`chapter_engine/hardening.py`:** Removed `import fitz`. Preflight validation uses `pdfium.PdfDocument`, verifying encryption, page count limits, and hostile page box bounds. Automatically incorporates `chapter_engine/config/ocr.json`.
- **`chapter_engine/witness/packets.py`:** Replaced PyMuPDF rasterization and rectangle drawing with `page.render().to_pil()` and `PIL.ImageDraw`, producing valid stamped evidence PNGs.

### C. Local OCR Engine (`chapter_engine/ocr.py` & `cli.py`)

- **Engine Class:** `RapidOcrEngine(dpi=150)` lazily imports `from rapidocr_onnxruntime import RapidOCR`.
- **Configuration:** `chapter_engine/config/ocr.json`:
  ```json
  {
    "enabled": false,
    "provider": "rapidocr",
    "dpi": 150,
    "max_ocr_pages": 500,
    "min_needs_ocr_ratio": 0.5
  }
  ```
- **CLI Wiring:** `chapter_engine/cli.py` supports `--ocr` flag and reads `CHAPTER_ENGINE_OCR_ENABLED`. On image-only scanned PDFs:
  - Enabled: Returns exit code 0, valid `ExtractionResult`, and extracts rendered chapter headings.
  - Disabled: Returns exit code 0, clean `no_structure` status without instantiating RapidOCR.

---

## 3. Rigorous Quality Gate & Benchmark Verification

### A. Synthetic Accuracy Benchmark (176 Variants)

Metrics measured before and after swapping to `pypdfium2`:

| Metric                           | PyMuPDF Baseline | `pypdfium2` Backend | Delta     | Target / Budget | Result          |
| :------------------------------- | :--------------- | :------------------ | :-------- | :-------------- | :-------------- |
| **Silent Wrong Count**           | 0 / 176          | **0 / 176**         | 0         | 0 errors        | **PERFECT**     |
| **Segment Type Accuracy**        | 100.0%           | **100.0%**          | 0.0%      | 100%            | **PERFECT**     |
| **Document Exact Match Rate**    | 88.64%           | **88.64%**          | 0.0%      | $\ge 85.0\%$    | **PASS**        |
| **$F_1$ Score (Title Matching)** | 0.952802         | **0.952802**        | 0.0%      | $\ge 0.945$     | **PASS**        |
| **$F_1$ Score (Boundary Only)**  | 0.979351         | **0.979351**        | 0.0%      | $\ge 0.960$     | **PASS**        |
| **Auto-Accept Rate**             | 77.27% (136)     | **77.27% (136)**    | 0         | $\ge 75.0\%$    | **PASS**        |
| **Needs Review Rate**            | 18.18% (32)      | **18.18% (32)**     | 0         | Monitored       | **PASS**        |
| **No Structure Rate**            | 4.55% (8)        | **4.55% (8)**       | 0         | Monitored       | **PASS**        |
| **Batch Latency (p50)**          | 23.14 ms         | **9.35 ms**         | -13.79 ms | $\le 150.0$ ms  | **2.5x faster** |
| **Batch Latency (p95)**          | 35.65 ms         | **20.54 ms**        | -15.11 ms | $\le 150.0$ ms  | **1.7x faster** |

_Result:_ 100.0% mathematical equivalence across all accuracy metrics with substantial latency gains.

### B. Cold Uninstrumented Wall Time on Profiled Large Real PDFs

- **1,000-Page Reference (`988534c4` — #1 Latency Outlier):**
  - Uninstrumented Cold Wall Time: **15.135 s** (tracemalloc instrumented: **48,994.85 ms**; `engine-5a-9-final` PyMuPDF baseline: **13.743 s** uninstrumented / **20.707 s** traced / **27.634 s** cProfile; budget $\le 30.0$ s).
- **819-Page Merged Book (`6acbe70c`):**
  - Uninstrumented Cold Wall Time: **7.476 s** (tracemalloc instrumented: **21,704.49 ms**; `engine-5a-9-final` PyMuPDF baseline: **7.04 s** uninstrumented; budget $\le 30.0$ s).
- **946-Page Guide (`911d819f`):**
  - Uninstrumented Cold Wall Time: **10.627 s** (tracemalloc instrumented: **29,180.18 ms**; budget $\le 30.0$ s).
- **1,000-Page Continuation (`0abfb739`):**
  - Uninstrumented Cold Wall Time: **6.913 s** (tracemalloc instrumented: **22,690.92 ms**; budget $\le 30.0$ s).

### C. Pure 285-Genuine-Real-PDF Cold Benchmark Results

Executed across all 285 unique non-synthetic real PDFs (cache flushed before each document, instrumented with `tracemalloc`):

| Metric                             | Target / Budget           | Measured Result ($n = 285$ Genuine Real PDFs)                                                 | Verification Status                  |
| :--------------------------------- | :------------------------ | :-------------------------------------------------------------------------------------------- | :----------------------------------- |
| **Total Evaluated**                | 285 unique real PDFs      | **285 real documents**                                                                        | **PASS**                             |
| **Overlap with Gold Synth**        | Exactly 0 overlap         | **0 documents**                                                                               | **PASS (100% pure real)**            |
| **Crashes / Unhandled Exceptions** | 0 crashes                 | **0 crashes (0.0%)**                                                                          | **PASS**                             |
| **Status Breakdown**               | Monitored                 | **auto_accepted:** 129 (45.3%)<br>**needs_review:** 148 (51.9%)<br>**no_structure:** 8 (2.8%) | **PASS**                             |
| **Cold Latency (p50)**             | Monitored                 | **141.05 ms**                                                                                 | **PASS**                             |
| **Cold Latency (p95)**             | $\le 30.0$ s (single-doc) | **7,083.43 ms (7.08 s)**                                                                      | **PASS**                             |
| **Cold Latency (max, traced)**     | $\le 60.0$ s (traced)     | **48,414.42 ms** (`988534c4`, 1,000p; uninstrumented: **15.135 s**)                           | **PASS ($\le 30$ s uninstrumented)** |
| **Peak Traced Memory (p50)**       | $\le 64.0$ MB             | **0.63 MB**                                                                                   | **PASS**                             |
| **Peak Traced Memory (p95)**       | $\le 64.0$ MB (budget)    | **21.21 MB**                                                                                  | **PASS**                             |
| **Peak Traced Memory (max)**       | $\le 256.0$ MB (RSS cap)  | **147.30 MB**                                                                                 | **PASS**                             |
| **Total Cold Benchmark Duration**  | Monitored                 | **439.33 s**                                                                                  | **PASS**                             |

### D. Automated Test Verification (360 Total Tests Passing)

- **Engine Tests (`tests/engine/`):** 104 passed, 0 failed.
- **Eval Tests (`tests/eval/`):** 38 passed, 0 failed.
- **Tools Tests (`tests/tools/`):** 27 passed, 0 failed.
- **Backend PDF & Chapter Integration Tests:** 15 passed, 0 failed (`pdf.service.test.ts` + `chapterIntegration.test.ts`).
- **Frontend & Contracts Tests (`npm run test`):** 176 passed, 0 failed.
- **Total Automated Tests:** **360 passed, 0 failed (100% green)**.
- **TypeScript Typecheck:** 0 errors across `@charan-interiors/contracts`, `@charan-interiors/backend`, and `@charan-interiors/frontend`.

### E. Frozen Checksums & Protected Path Immutability

- `shasum -a 256 -c docs/chapters/FROZEN.sha256`: **ALL_31_FROZEN_OK**.
- `git diff --name-only engine-5a-9-final -- eval/ gold/ python/src/pdf_chapter_extractor.py docs/chapters/SPEC.md python/src/chapter_schemas.py packages/contracts/src/schemas/chapterExtraction.ts chapter_engine/config/budgets.json`: **0 diff lines (100% clean)**.
- Fitz imports in `chapter_engine/`: **0 imports (`ZERO_FITZ_ANYWHERE_IN_CHAPTER_ENGINE`)**.
- `sys.modules["fitz"] = None` isolation test: **PASSED (synthetic and real PDFs extract with zero fitz availability)**.
- Cross-process determinism (`PYTHONHASHSEED=1` vs `2` across 20 synth + 5 real PDFs, excluding timings): **0 diff lines (`diff | wc -l == 0`)**.
- Root directory cleanliness: **0 root `.py` files**.
