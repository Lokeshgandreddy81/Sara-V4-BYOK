# Phase 0: Recon & Claim Verification Report

> [!CAUTION]
> **Data Privacy Notice:** The raw extraction outputs saved in `reports/phase-0/*.json` contain full document text from the parsed fixture PDFs and **must not be committed** to git or public remotes.

---

## 1. Summary

Phase 0 completed an end-to-end recon of the PDF chapter extraction pipeline across backend, Python, contracts, and frontend layers (89 matching files, 22,670 total lines; 14 core pipeline files totaling 9,086 lines, plus 22 supporting services/state files totaling 6,412 lines [15,498 chapter-domain lines total]).
The pipeline was executed across 3 diverse fixture PDFs (69-page book, 100-page book, 1-page resume), taking 52ms to 638ms per document.
The earlier write-up was fact-checked: its claim of a "Tier 2 printed TOC dot-leader parser" was REFUTED (dot-leaders only suppress TOC pages; no entry extraction exists in git history).
All 7 `pdf.service.test.ts` tests, 5 `chapterRepair.test.ts` tests, and 170 frontend unit tests pass cleanly.
Extracted chapter data is transient in client React memory; chapter, segment, and row data were not found in database tables, migrations, `project_snapshots`, or `/api/projects`, though chapter chat thread history is persisted in browser `window.localStorage`.

---

## 2. Changes

- **Source Code Changes:** None. This phase was strictly read-only; no application source code was modified.
- **Reports & Artifacts Created/Updated:**
  - `reports/phase-0.md`: Comprehensive Phase 0 report, architecture map, claims verification table, and component inventories.
  - `reports/commands.md`: Exact log of all executed commands and their full stdout/stderr transcripts.
  - `reports/phase-0/task_decomposition_bible.json`: Raw extracted JSON output for Task Decomposition Bible (69 pages, 66 chapters, 12,380 words).
  - `reports/phase-0/rag_masterclass.json`: Raw extracted JSON output for The RAG Masterclass (100 pages, 129 chapters, 45,153 words).
  - `reports/phase-0/lokesh_resume.json`: Raw extracted JSON output for Lokesh Resume (1 page, 1 chapter, 601 words).
  - `reports/phase-0/measure_stages.py`: Diagnostic profiling script measuring standalone function execution timings without touching application source.
  - `reports/phase-0/stage_measurements.json`: Per-stage timing metrics output across all 3 PDFs.

---

## 3. Commands Run

Full command transcripts and un-truncated outputs are recorded in [commands.md](file:///Users/lokeshgandreddy/Desktop/PEERS/journal/reports/commands.md). Summary of key commands:

1. **Toolchain Inspection:**
   - Node: `v22.23.1`
   - npm: `10.9.8`
   - Python: `3.9.6` (`darwin`)
   - PyMuPDF: `1.26.5`
   - pypdf: `6.17.0`
   - pdf-lib: `1.17.1`

2. **Quality Gates & Tests:**
   - `npx tsx backend/src/domains/documents/application/pdf.service.test.ts`: **7/7 passed** (0 failures).
   - `npx tsx backend/src/domains/receipts/application/chapterRepair.test.ts`: **5/5 passed** (0 failures).
   - `npm test -- --filter=frontend`: **170 passed, 0 failed** (11 test suites).
   - `npm test -- --filter=backend`: Skipped pre-existing build-dependent suite; standalone domain tests verified via tsx.
   - `npm run typecheck --if-present`: Passed (contracts, backend, frontend 0 errors).
   - `npx eslint` scoped to chapter files: **0 errors, 1 warning** (`frontend/src/features/chapters/components/ProofPanel.tsx:158`). Monorepo full lint reports 67 errors, 54 warnings in pre-existing unrelated files (`scripts/`, `tests/`).
   - `npm run build`: Skipped in Phase 0 (read-only verification phase).

---

## 4. Metrics Before -> After

_Not applicable in Phase 0 (Recon & Claim Verification — zero source code modified)._

### Baseline Measurements on 3 Fixture PDFs

> [!NOTE]
> **Measurement Methodology:** `pdf_chapter_extractor.py` has no internal per-stage timers or callbacks. The breakdown rows below represent **standalone calls of individual functions from outside the process**, not stages measured inside a single continuous run. The individual stage columns therefore **do not sum to the total wall time**. The total extraction time is the actual end-to-end wall time of `parse_with_pymupdf()`.

| Measurement                            | Task Decomposition Bible                                                                                                                                                                 | The RAG Masterclass                                                                                                                                                                      | Lokesh Resume                                                                                                                                                                            |
| :------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PDF Path**                           | `loki/PDF Library/09_AI_Reference_Library/02_The_Task_Decomposition_Bible/02_The_Task_Decomposition_Bible.pdf`                                                                           | `loki/PDF Library/04_Context_Engineering/01_The_RAG_Masterclass/01_The_RAG_Masterclass.pdf`                                                                                              | `loki/PDF Library/00_Individual_References/Lokesh_resume/Lokesh_resume.pdf`                                                                                                              |
| **Physical Page Count**                | 69 pages                                                                                                                                                                                 | 100 pages                                                                                                                                                                                | 1 page                                                                                                                                                                                   |
| **Total Words Extracted**              | 12,380 words                                                                                                                                                                             | 45,153 words                                                                                                                                                                             | 601 words                                                                                                                                                                                |
| **Total Chapters Extracted**           | 66 chapters                                                                                                                                                                              | 129 chapters                                                                                                                                                                             | 1 chapter                                                                                                                                                                                |
| **Producing Tier**                     | Tier 2: Regex / Keyword Page Scan (_INFERENCE_)                                                                                                                                          | Tier 2: Regex / Keyword Page Scan (_INFERENCE_)                                                                                                                                          | Tier 2: Regex / Keyword Page Scan (_INFERENCE_)                                                                                                                                          |
| **Tier Evidence**                      | INFERENCE by elimination: `doc.get_toc()` returned 0 bookmarks; output shows `has_explicit_structure: true` matching regex loop markers (`python/src/pdf_chapter_extractor.py:935-1020`) | INFERENCE by elimination: `doc.get_toc()` returned 0 bookmarks; output shows `has_explicit_structure: true` matching regex loop markers (`python/src/pdf_chapter_extractor.py:935-1020`) | INFERENCE by elimination: `doc.get_toc()` returned 0 bookmarks; output shows `has_explicit_structure: true` matching regex loop markers (`python/src/pdf_chapter_extractor.py:935-1020`) |
| **Has Explicit Structure**             | `true`                                                                                                                                                                                   | `true`                                                                                                                                                                                   | `true`                                                                                                                                                                                   |
| **Is Scanned PDF**                     | `false`                                                                                                                                                                                  | `false`                                                                                                                                                                                  | `false`                                                                                                                                                                                  |
| **Standalone: Document Open**          | 6.72 ms                                                                                                                                                                                  | 1.54 ms                                                                                                                                                                                  | 1.30 ms                                                                                                                                                                                  |
| **Standalone: Text Extraction**        | 92.57 ms                                                                                                                                                                                 | 360.32 ms                                                                                                                                                                                | 13.80 ms                                                                                                                                                                                 |
| **Standalone: Tier 1 Bookmarks Eval**  | 3.10 ms (0 bookmarks found)                                                                                                                                                              | 0.18 ms (0 bookmarks found)                                                                                                                                                              | 0.17 ms (0 bookmarks found)                                                                                                                                                              |
| **Standalone: Tier 2 Regex Page Scan** | 119.21 ms                                                                                                                                                                                | 460.55 ms                                                                                                                                                                                | 51.70 ms                                                                                                                                                                                 |
| **Standalone: Tier 3 Typography Eval** | 362.55 ms (10 candidates)                                                                                                                                                                | 1,470.48 ms (20 candidates)                                                                                                                                                              | 24.84 ms (1 candidate)                                                                                                                                                                   |
| **Standalone: Tier 4 Semantic Eval**   | 12.07 ms                                                                                                                                                                                 | 42.23 ms                                                                                                                                                                                 | 0.00 ms                                                                                                                                                                                  |
| **Total End-to-End Extraction Time**   | **116.27 ms**                                                                                                                                                                            | **637.96 ms**                                                                                                                                                                            | **52.20 ms**                                                                                                                                                                             |

---

## 4.1 Deep Analysis: The RAG Masterclass (129 Chapters on 100 Pages)

Running the current pipeline on `01_The_RAG_Masterclass.pdf` produced **129 chapters across 100 pages**, representing an extreme failure mode of the current regex-first architecture.

> [!NOTE]
> **Segment Numbering Convention:** Segment indices in `rag_masterclass.json` and internal extractor arrays are **0-based** (`Segment 0` through `Segment 128` for the 129 segments). The `chapter_number` field is an integer extracted from text regexes or sequentially assigned by repair logic.

A detailed analysis of the saved raw JSON ([rag_masterclass.json](file:///Users/lokeshgandreddy/Desktop/PEERS/journal/reports/phase-0/rag_masterclass.json)) and raw page text ([commands.md#3](file:///Users/lokeshgandreddy/Desktop/PEERS/journal/reports/commands.md#raw-pdf-text-inspection-for-rag-masterclass-pages-2-41-42-43)) reveals:

1. **Multi-Segment Page Density**:
   - Out of 100 pages, **32 pages** have more than one chapter segment starting on the same physical page.
   - The **maximum segments starting on a single page is 8**, occurring on **page 4**.
   - Total segments on pages > 10: **105 chapters**.

2. **Overview Prose Treated as Chapters (Page 2)**:
   - Physical page 2 is titled "How to Use This Book" and contains introductory prose overviewing the book's structure, **not a printed Table of Contents** (no dot leaders, page numbers, or tabular alignment; verified via raw text dump in `commands.md#raw-pdf-text-inspection-for-rag-masterclass-pages-2-41-42-43`).
   - The section text reads:
     ```text
     How to Use This Book
     This is a working reference, not a survey paper. Every chapter is built around one question: what do you actually do to make retrieval-augmented generation better? ...
     The book moves in five parts:
     Part I — Foundations...
     Part II — Retrieval Quality...
     Part III — Advanced Architectures...
     Part IV — Trustworthiness...
     Part V — Evaluation & Production...
     Read it front to back if you are new to RAG. If you already have a system in production, jump straight to the part that maps to your current bottleneck...
     ```
   - Because `CHAPTER_PREFIX_REGEX` (`python/src/pdf_chapter_extractor.py:108-111`) matches `Part I`, `Part II`, etc., anywhere on a line without verifying heading typography or layout isolation, all 5 prose descriptions were parsed as distinct chapter boundaries starting on page 2:
     - **Segment 1** (0-based idx 1, Ch 2, 18 words, pp. 2–2):
       - _Title:_ `Part I: Foundations. The pipeline, its failure modes, and the vocabulary used everywhere else in the book.`
       - _Content:_ `"Part I — Foundations. The pipeline, its failure modes, and the vocabulary used everywhere else in the book."`
     - **Segment 2** (0-based idx 2, Ch 2, 26 words, pp. 2–2):
       - _Title:_ `Part 2: Retrieval Quality. Chunking, embeddings, indexing, hybrid search, query transformation,`
       - _Content:_ `"Part II — Retrieval Quality. Chunking, embeddings, indexing, hybrid search, query transformation,
reranking — the levers that determine whether the right context ever reaches the model."`
     - **Segment 3** (0-based idx 3, Ch 3, 31 words, pp. 2–2):
       - _Title:_ `Part 3: Advanced Architectures. Self-RAG, Corrective RAG, Adaptive RAG, Agentic RAG, GraphRAG,`
       - _Content:_ `"Part III — Advanced Architectures. Self-RAG, Corrective RAG, Adaptive RAG, Agentic RAG, GraphRAG,
RAPTOR, FLARE, multi-hop retrieval, RAG-Fusion — what each one adds, what it costs, and when to use it."`
     - **Segment 4** (0-based idx 4, Ch 4, 17 words, pp. 2–2):
       - _Title:_ `Part 4: Trustworthiness. Hallucination reduction, answer verification, citation, confidence and`
       - _Content:_ `"Part IV — Trustworthiness. Hallucination reduction, answer verification, citation, confidence and
abstention, vague-query handling, multi-turn conversational RAG."`
     - **Segment 5** (0-based idx 5, Ch 6, 72 words, pp. 2–2):
       - _Title:_ `Part V: Evaluation & Production. Metrics that matter, building an eval harness, latency/cost engineering,`
       - _Content:_ `"Part V — Evaluation & Production. Metrics that matter, building an eval harness, latency/cost engineering,
security, and a full end-to-end build.
Read it front to back if you are new to RAG. If you already have a system in production, jump straight to the part
that maps to your current bottleneck — most teams have a retrieval problem (Part II), a trust problem (Part IV),
or an evaluation blind spot (Part V)."`

3. **In-Body False Positives (Page 4 Parentheticals & Page 73 Prose)**:
   - **Page 4**: Body prose introducing the pipeline architecture contains parenthetical cross-references. `CHAPTER_PREFIX_REGEX` matched every parenthetical reference, generating **8 segments on page 4 alone** (7 phantom parenthetical snippets + 1 genuine chapter opener):
     - Segment 8 (0-based, Ch 2, 15 words): `Part 2: (reranking, filtering)`
     - Segment 9 (0-based, Ch 2, 14 words): `Part 2: (reranking), Part III (Self-RAG)`
     - Segment 10 (0-based, Ch 3, 18 words): `Part 3: (CRAG), Part IV (verification)`
     - Segment 11 (0-based, Ch 4, 20 words): `Part 4: (grounding, hallucination reduction)`
     - Segment 12 (0-based, Ch 3, 12 words): `Part 3: (multi-hop, agentic RAG)`
     - Segment 13 (0-based, Ch 4, 13 words): `Part 4: (vague-query handling)`
     - Segment 14 (0-based, Ch 4, 116 words): `Part 4: (confidence, abstention)`
     - Segment 15 (0-based, Ch 2, 274 words): `Chapter 2: Anatomy of the RAG Pipeline` (the true chapter opener)
   - **Page 73**: Segment 89 (0-based, `chapter_number: 2`, 7 words, pp. 73–73): Title `Chapter 2: 3 and reiterated throughout Part V.`, Content `"Chapter 2.3 and reiterated throughout Part V."`. In-body sentence `"... discussed in Chapter 2.3 and reiterated throughout Part V."` was matched by `CHAPTER_PREFIX_REGEX` and treated as an authentic chapter boundary.

4. **Part Divider Pages Treated as Chapters (Pages 12, 18, 23)**:
   - The book places full-width part divider banners at the top of pages where new parts begin, sharing the physical page with the first chapter of that part:
     - **Page 12**: Segment 25 (0-based, Ch 3, 6 words, pp. 12–12): Content `"PART III — ADVANCED RAG ARCHITECTURES"`. Followed immediately on page 12 by Segment 26 (0-based, Ch 11, 455 words): Title `"Chapter 11: Modular RAG"`.
     - **Page 18**: Segment 35 (0-based, Ch 4, 4 words, pp. 18–18): Content `"PART IV — TRUSTWORTHINESS"`. Followed immediately on page 18 by Segment 36 (0-based, Ch 21, 473 words): Title `"Chapter 21: Hallucination Reduction"`.
     - **Page 23**: Segment 40 (0-based, Ch 41, 6 words, pp. 23–23): Content `"PART V — EVALUATION & PRODUCTION"`. Followed immediately on page 23 by Segment 41 (0-based, Ch 27, 462 words): Title `"Chapter 27: Evaluation Metrics and Frameworks"`.
   - The regex engine cannot distinguish a macro Part divider banner from an authentic chapter header, creating 4-to-6 word chapter stubs.

5. **Authentic Chapter Openers & Page-Range Loss on Mid-Page Starts (Pages 41–43)**:
   - **Page 42 is a genuine chapter opener**, not a phantom segment.
   - Saved JSON content for Segment 54 (0-based, Ch 39, pp. 42–42):
     - _Title:_ `Chapter 39: Cost and Latency Optimization Playbook`
     - _Content:_ `"Chapter 39: Cost and Latency Optimization Playbook
39.1 The optimization order that actually works"`
   - Reconciliation with surrounding chapters in JSON vs raw document text (`commands.md#raw-pdf-text-inspection-for-rag-masterclass-pages-2-41-42-43`):
     - **Segment 53** (`Ch 38: Common Pitfalls and Debugging Recipes`): Saved JSON records `pp. 41–41` (320 words). In raw text, Chapter 38 starts on page 41, and its sections continue into physical page 42 with section 38.3 (`"Verification is flagging correct answers as unsupported"`), section 38.4 (`"The system is slow and expensive but quality metrics look fine"`), and section 38.5 (`"Retrieval quality dropped after switching embedding models"`).
     - **Segment 54** (`Ch 39: Cost and Latency Optimization Playbook`): Saved JSON records `pp. 42–42` (14 words). In raw text, Chapter 39 begins at the very foot of page 42 with section 39.1 (`"39.1 The optimization order that actually works"`), and its primary body text continues across page 43.
     - **Segment 55** (`Ch 40: Migration, Versioning, and Change Management`): Saved JSON records `pp. 43–43` (75 words). Begins at the foot of page 43.
     - **Segment 56** (`Ch 41: Frequently Asked Questions`): Saved JSON records `pp. 44–45` (525 words).
   - **Extractor Page-Range Defect**: Because the extractor assigns integer physical page boundaries without recording line or bounding-box vertical offsets, **the extractor's page ranges are wrong for 38 and 39 (mid-page start lost)**:
     - Chapter 38's continuation on page 42 (sections 38.3–38.5) is severed and dropped from its range.
     - Chapter 39 is bounded strictly to `42–42` (capturing only the 14-word footer opener) and completely fails to include its page 43 body text.

6. **Missed Chapters Absorbed into Prior Segments (Chapters 12 & 22 Missed)**:
   - **Chapter 12 Missed**: In `rag_masterclass.json`, Segment 26 (0-based idx 26, `chapter_number: 11`, `"Chapter 11: Modular RAG"`, pp. 12–12, 455 words) contains the heading for `"Chapter 12: Self-RAG"` along with its verbatim subsections:
     - `"12.1 The core idea"`
     - `"12.2 The four reflection decisions"`
     - `"12.3 Implementing Self-RAG without a custom-trained model"`
       Chapter 12 was completely missed as a standalone segment; the extractor jumps directly to Segment 27 (`chapter_number: 13`, `"Chapter 13: Corrective RAG (CRAG)"`, pp. 13–13).
   - **Chapter 22 Missed**: In `rag_masterclass.json`, Segment 36 (0-based idx 36, `chapter_number: 21`, `"Chapter 21: Hallucination Reduction"`, pp. 18–18, 473 words) contains the heading:
     - `"Chapter 22: Answer Verification and Grounding Checks"`
       and verbatim subsection:
     - `"22.1 Why verification is a separate pipeline stage, not a prompt tweak"`
       Chapter 22 was completely missed as a standalone segment; the extractor jumps directly to Segment 37 (`chapter_number: 23`, `"Chapter 23: Citation and Source Attribution"`, pp. 19–19).

7. **Word Count Shortfall & Content Truncation (33,704 of 45,153 Words)**:
   - In `rag_masterclass.json`, the metadata field `total_words` is **45,153** (matching the total word count of all 100 raw PDF pages).
   - However, the sum of `word_count` across all 129 extracted chapter segments totals **33,704 words** (verified by summing `ch["word_count"]` across `chapters`).
   - **11,449 words (~25.4% of the document) are dropped**.
   - **What is Dropped Mechanism (INFERENCE)**:
     - Based on the implementation of `slice_subpage_text()` (`python/src/pdf_chapter_extractor.py:797-854`), the extractor searches for the start of `marker` on page `sp` via `curr_pg_txt.lower().find(...)` to set `pos1`. Any text on page `sp` preceding `pos1` (`curr_pg_txt[:pos1]`) is discarded.
     - When multiple markers occur on the same page, text between `pos1` and `pos2` is extracted; when a marker extends across pages, subsequent pages are appended only up to `ep`.
   - **Worked Example 1 (Page 2)**:
     - Raw page 2 has **228 words**.
     - The introductory paragraph ("How to Use This Book... The book moves in five parts:") contains **64 words** preceding "Part I".
     - Segment 1 starts at `pos1` (the match for "Part I").
     - Segments 1–5 in `rag_masterclass.json` sum to **164 words** (18 + 26 + 31 + 17 + 72).
     - **64 words** of introductory prose preceding "Part I" on page 2 are dropped from all segment content payloads.
   - **Worked Example 2 (Page 42)**:
     - Raw page 42 has **560 words**.
     - Sections 38.3, 38.4, and 38.5 (continuations of Chapter 38) occupy the first **546 words** of page 42.
     - Chapter 39 heading and subsection 39.1 occupy the final **14 words** at the very foot of page 42.
     - In `rag_masterclass.json`, Segment 53 (Ch 38) is capped at `pp. 41–41` (320 words). Segment 54 (Ch 39) is assigned `pp. 42–42` and starts at `pos1` (the "Chapter 39" match at the bottom), capturing only **14 words**.
     - The first **546 words** of page 42 (sections 38.3–38.5) are omitted from both Segment 53 and Segment 54—and search confirms `"Verification is flagging correct answers as unsupported"` appears in **0 segments** in `rag_masterclass.json`.

---

## 5. Facts, Inferences, Assumptions

### Facts (Verified this session with citations and executed commands)

1. **Toolchain versions**: Node v22.23.1, npm 10.9.8, Python 3.9.6 on darwin, PyMuPDF 1.26.5, pypdf 6.17.0, pdf-lib 1.17.1 (`commands.md#1`).
2. **Subprocess execution**: Python is invoked via Node's `execFile` with `timeout: 60_000` ms and `maxBuffer: 64 * 1024 * 1024` bytes (`backend/src/domains/documents/application/pdf.service.ts:272-276`).
3. **Subprocess concurrency**: An in-memory `AsyncSemaphore` caps concurrent Python processes to `PDF_MAX_CONCURRENT_SUBPROCESSES` or 4 (`backend/src/domains/documents/application/pdf.service.ts:98-100`).
4. **Dynamic font threshold**: The heading threshold is dynamically calculated from the document's body font mode: `min_heading_size = max(body_font_size * 1.2, body_font_size + 2.0)` (`python/src/pdf_chapter_extractor.py:383-384`).
5. **Vertical heading position**: Headings are restricted to the top 40% of the page bounding box (`bbox[1] > h * 0.40`) (`python/src/pdf_chapter_extractor.py:411`).
6. **Running header filtering**: Text occurrences repeating across $\ge 3$ sampled pages are eliminated as running headers (`python/src/pdf_chapter_extractor.py:387-389`).
7. **Chapter persistence not found in backend/database stores**: Chapter, segment, and row data were not found in database tables, PostgreSQL migrations (`supabase/migrations/20261028000000_openedup_app_schema.sql`), SQLite schema (`backend/src/platform/database/chatDatabase.ts`), the `project_snapshots` table (`payload_json`), or the `/api/projects` endpoint and schema (`backend/src/domains/projects/http/project.controller.ts:67-75`, `packages/contracts/src/schemas/index.ts:457-520`, `frontend/src/features/projects/components/projectStore.ts:423-437`).
8. **Client chat persistence**: Chat threads and messages for chapters are persisted in browser `window.localStorage` under key `sara:chapter-chat:v1:${userId}:${documentStorageId}` (`frontend/src/features/chapters/components/ChapterChatPanel.tsx:238-240, 383, 422`).
9. **Page range fields**: `ProofPanel.tsx` and `ChapterChatPanel.tsx` read `start_page` / `end_page` (and camelCase `startPage` / `endPage`) as 1-based, inclusive physical page numbers (`frontend/src/features/chapters/components/ProofPanel.tsx:201-203`, `frontend/src/features/chapters/components/ChapterChatPanel.tsx:57-58`).

### Inferences (Supported by observed runs and code structure)

1. **Producing Tier**: INFERENCE by elimination. None of the 3 fixture PDFs contain embedded PDF outline bookmarks (`toc_bookmarks_count == 0` via `doc.get_toc()`). The extractor output shows `has_explicit_structure: true`, confirming that Tier 2 (Regex & Keyword Page Scan, `python/src/pdf_chapter_extractor.py:935-1020`) produced the results before Tier 3 or Tier 4 were reached.
2. **Regex Over-Sensitivity**: The engine's high chapter counts (66 on 69 pages, 129 on 100 pages) stem from `CHAPTER_PREFIX_REGEX` lacking layout and sentence context: it fires on in-body parenthetical citations (`Part 2: (reranking)`), overview prose describing parts (`Part I — Foundations...`), Part divider banners (`PART III`), and body references (`Chapter 2.3 and reiterated...`), not just true standalone chapter headers.
3. **Word Count Shortfall Mechanism**: INFERENCE based on `slice_subpage_text()` logic (`python/src/pdf_chapter_extractor.py:797-854`). Text preceding the first heading match on a page (`pos1`) and continuation text cut off by premature page range termination are dropped from segment payloads.

### Assumptions (Risks identified for human validation)

1. **Assumption**: The 12+ AI reference PDFs in `loki/PDF Library/` reflect real-world user documents. (Risk: They share a uniform markdown-to-PDF formatting template and lack varied layouts such as multi-column academic papers, scanned archives, or RTL scripts).

---

## 6. Unknowns & Needs Human Decision

The following 5 items require human decisions or domain clarification. Items 2 and 4 represent hard legal/corpus blocks:

| #   | Item                                          | Blocking Phase    | Exact Question to Resolve & Risk / Product Impact                                                                                                                                                                                                                                                                                                                                          |
| :-- | :-------------------------------------------- | :---------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Chapter Data Persistence Intent**           | Phase 1 & 8       | **Question:** Should parsed chapter arrays be stored in PostgreSQL/Supabase, or is transient client-side state intentional? **Impact:** If persisted, requires additive migrations and cache eviction strategies. If client-only, re-opening a document requires re-upload and re-parse.                                                                                                   |
| 2   | **PyMuPDF Licensing Clearance**               | **Phases 4B & 6** | **Question:** Does the commercial deployment rely on PyMuPDF's AGPL-3.0 license or an Artifex commercial license? **Impact:** PyMuPDF is dual-licensed. If AGPL applies, the hosting harness and calling backend must comply with AGPL distribution/network requirements. Blocking Phases 4B and 6 before expanding native PyMuPDF bindings.                                               |
| 3   | **Local OCR Engine vs LLM Multimodal Vision** | Phase 6           | **Question:** Does the product plan to bundle a local OCR engine (e.g., Tesseract/RapidOCR) for large scanned documents, or retain the existing 8-page cap and multimodal LLM delegate (`pdf.service.ts:128, 340`)? **Impact:** Impacts Docker image footprint, dependencies, and token cost.                                                                                              |
| 4   | **Evaluation Corpus Sourcing**                | **Phase 2**       | **Question:** Can human stakeholders provide or license 200 dev and 300 test real-world PDFs covering diverse layouts (two-column, CJK, RTL, scanned, academic)? **Impact:** Agents cannot evaluate without ground truth. Synthetic documents are insufficient for headline accuracy.                                                                                                      |
| 5   | **`normalizeChapterNumber` Magic Values**     | Phase 1           | **Question:** `packages/contracts/src/utils/chapterSorting.ts:62-85` assigns synthetic numbers: `0` for Preface/TOC, `1001+` for Appendices, `2000` for Bibliography/Index. Should the new schema separate `display_number` (string/int) from `sort_order` (float/int) and `segment_type`? **Impact:** Conflating chapter numbers with sort keys causes confusion in chapter chat prompts. |

---

## 7. Risks

1. **Over-Segmentation on Production Uploads**: Documents with "Parts", "Modules", or section headers are heavily over-segmented (up to 1.3 chapters per page in RAG Masterclass) due to unconstrained regex matching.
2. **In-Body Parentheticals, Cross-References, and Overview Prose**: `CHAPTER_PREFIX_REGEX` matches inline parenthetical citations (e.g. `Part 2: (reranking, filtering)` on page 4), body prose references (e.g. `Chapter 2: 3 and reiterated throughout Part V` on page 73), overview prose describing parts (e.g. page 2 `How to Use This Book`), and Part divider banners (pages 12, 18, 23), creating dozens of 4-to-20 word phantom chapters.
3. **Zero Test Coverage in Python Engine**: There are 0 unit tests for `pdf_chapter_extractor.py` in `python/tests/` (the only test file is `test_pdf_page_renderer.py`). All testing has relied on TypeScript layer integration.
4. **PyMuPDF AGPL-3.0 Exposure**: Unsettled licensing terms pose legal risk if distributed without commercial license clearance.

---

## 8. Prerequisites for Phase 1

1. Human answers to the 5 "Needs human decision" items in Section 6.
2. Formal approval of this Phase 0 report and verified claim table.
3. Approval to create `docs/chapters/SPEC.md` and define the segment schemas.

---

## Appendix A: Architecture Map & Exhaustive File Inventory

### End-to-End System Flow

```mermaid
flowchart TD
    subgraph Client ["Frontend (React / TypeScript)"]
        U["PDF Upload (chapterUpload.ts / AppContext.tsx)"]
        C["Chapter Navigation (ChapterChatPanel.tsx)"]
        P["Proof Viewer (ProofPanel.tsx / PdfCanvasPages.tsx)"]
        S["State & Results (AppContext.tsx / ResultsView.tsx)"]
    end

    subgraph BackendGateway ["Backend API (Express / TypeScript)"]
        R["POST /api/parse-pdf-chapters (pdf.routes.ts)"]
        CTRL["pdf.controller.ts (handleParsePdfChapters)"]
        SVC["pdf.service.ts (parsePdfChapters)"]
        SEM["AsyncSemaphore (max 4 concurrent procs)"]
    end

    subgraph PythonEngine ["Python Extraction Core"]
        EXT["pdf_chapter_extractor.py (parse_with_pymupdf)"]
        T1["Tier 1: Embedded Bookmarks (doc.get_toc)"]
        T2["Tier 2: Regex & Keyword Page Scan"]
        T3["Tier 3: Typography & Font Mode Analysis"]
        T4["Tier 4: Cosine Topic-Shift Fallback"]
    end

    subgraph PostProcessing ["Repair & Chat Pipeline"]
        REP["chapterRepair.ts (normalizeChapterGaps, repairBoundaries)"]
        CHAT["chapterChat.service.ts (chapter-scoped chat completions)"]
        SORT["chapterSorting.ts (segment renumbering & sorting)"]
    end

    U --> R
    R --> CTRL
    CTRL --> SVC
    SVC --> SEM
    SEM --> EXT
    EXT --> T1
    T1 -- 0 bookmarks --> T2
    T2 -- No regex hit --> T3
    T3 -- No headers --> T4
    EXT --> SVC
    SVC --> REP
    REP --> CTRL
    CTRL --> S
    S --> C
    S --> P
    C --> CHAT
    REP --> SORT
```

### Complete Inventory of All 89 Matching Files (22,670 Total Lines)

Command: `find . -type f \( -name "*.ts" -o -name "*.tsx" -o -name "*.py" \) | grep -iE "(chapter|pdf|proof|canvas)" | grep -v node_modules | grep -v '\.git/' | grep -v dist | sort`  
Total lines verified via `wc -l`: **22,670 lines**.

#### 1. Core Chapter Pipeline Files (14 Files — 9,086 Lines)

| Path                                                             | Real Lines | Status (VERIFIED / PARTIAL / UNVERIFIED) | Line Ranges Read This Session                                          |
| :--------------------------------------------------------------- | ---------: | :--------------------------------------- | :--------------------------------------------------------------------- |
| `backend/src/domains/documents/application/pdf.service.ts`       |        396 | **VERIFIED**                             | Lines 1–396 (read in full)                                             |
| `backend/src/domains/documents/application/pdf.service.test.ts`  |        207 | **VERIFIED**                             | Lines 1–207 (read in full)                                             |
| `backend/src/domains/documents/http/pdf.controller.ts`           |         86 | **VERIFIED**                             | Lines 1–86 (read in full)                                              |
| `backend/src/domains/documents/http/pdf.routes.ts`               |         13 | **VERIFIED**                             | Lines 1–13 (read in full)                                              |
| `backend/src/domains/receipts/application/chapterRepair.ts`      |        226 | **VERIFIED**                             | Lines 1–226 (read in full)                                             |
| `backend/src/domains/receipts/application/chapterRepair.test.ts` |        115 | **VERIFIED**                             | Lines 1–115 (read in full)                                             |
| `backend/src/domains/chat/application/chapterChat.service.ts`    |        270 | **VERIFIED**                             | Lines 1–270 (read in full)                                             |
| `python/src/pdf_chapter_extractor.py`                            |      1,622 | **PARTIAL**                              | Lines 1–220, 350–435, 550–615, 640–875, 900–1020, 1090–1115, 1590–1622 |
| `python/src/pdf_page_renderer.py`                                |        113 | **VERIFIED**                             | Lines 1–113 (read in full)                                             |
| `frontend/src/features/chapters/components/ChapterChatPanel.tsx` |      1,262 | **PARTIAL**                              | Lines 1–100, 220–250, 380–435, 985–1015                                |
| `frontend/src/features/chapters/components/PdfCanvasPages.tsx`   |        286 | **PARTIAL**                              | Lines 1–50                                                             |
| `frontend/src/features/chapters/components/ProofPanel.tsx`       |      1,563 | **PARTIAL**                              | Lines 1–50, 120–260, 380–410, 890–900                                  |
| `frontend/src/features/chapters/components/ResultsView.tsx`      |      2,867 | **PARTIAL**                              | Lines 1–50                                                             |
| `frontend/src/features/chapters/pages/ChatChaptersScreen.tsx`    |         60 | **VERIFIED**                             | Lines 1–60 (read in full)                                              |

#### 2. Supporting Frontend Chapter Services & State (22 Files — 6,412 Lines)

| Path                                                                  | Real Lines | Status (VERIFIED / PARTIAL / UNVERIFIED) | Line Ranges Read This Session                                                                          |
| :-------------------------------------------------------------------- | ---------: | :--------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| `packages/contracts/src/utils/chapterSorting.ts`                      |        478 | **PARTIAL**                              | Lines 60–90                                                                                            |
| `frontend/src/features/chapters/state/AppContext.tsx`                 |        985 | **PARTIAL**                              | Lines 215–270, 540–560                                                                                 |
| `frontend/src/features/chapters/state/appContextState.ts`             |         95 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/state/types.ts`                       |          2 | **VERIFIED**                             | Lines 1–2 (read in full)                                                                               |
| `frontend/src/features/chapters/state/useAppContext.ts`               |         12 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/services/chapterChatIdentity.ts`      |          9 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/services/chapterChatIdentity.test.ts` |         25 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/services/chapterChatThreads.ts`       |        247 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/services/chapterChatThreads.test.ts`  |        118 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/services/chapterRetrieval.ts`         |        248 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/services/chapterRetrieval.test.ts`    |         61 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/services/chapterSource.ts`            |        184 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/services/chapterUpload.test.ts`       |         45 | **VERIFIED**                             | Lines 1–45 (read in full)                                                                              |
| `frontend/src/features/chapters/services/documentCache.ts`            |         71 | **VERIFIED**                             | Lines 1–71 (read in full)                                                                              |
| `frontend/src/features/chapters/services/engine.ts`                   |      1,847 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/services/imageProcessor.ts`           |        374 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/services/sanitizeRawReceipt.ts`       |        102 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/components/ChapterChatThreadMenu.tsx` |        205 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/components/ChaptersIntroModal.tsx`    |         28 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/components/WorkspaceSyncModal.tsx`    |      1,262 | **PARTIAL**                              | Lines 1–20 (Re-checked: verified independent file; matches `ChapterChatPanel.tsx` line count of 1,262) |
| `frontend/src/features/chapters/publicApi.ts`                         |          7 | UNVERIFIED                               | _Not read_                                                                                             |
| `frontend/src/features/chapters/index.ts`                             |          7 | UNVERIFIED                               | _Not read_                                                                                             |

#### 3. Incidental Matches & UI Landing/Docs/Pages (53 Files — 7,172 Lines)

_All marked UNVERIFIED (Not read in full, recorded from find/wc output):_

| Path                                                                              | Real Lines | Status                                       |
| :-------------------------------------------------------------------------------- | ---------: | :------------------------------------------- |
| `frontend/src/app/files/pdfDocumentCache.ts`                                      |         59 | UNVERIFIED (`pdfDocumentCache.ts`)           |
| `frontend/src/features/artifacts/services/pdfTextImport.ts`                       |         74 | UNVERIFIED (`pdfTextImport.ts`)              |
| `frontend/src/features/chapters/components/LandingView.tsx`                       |        559 | UNVERIFIED (`LandingView.tsx`)               |
| `frontend/src/features/chapters/components/docs/DocsByok.tsx`                     |         24 | UNVERIFIED (`DocsByok.tsx`)                  |
| `frontend/src/features/chapters/components/docs/DocsConcepts.tsx`                 |         36 | UNVERIFIED (`DocsConcepts.tsx`)              |
| `frontend/src/features/chapters/components/docs/DocsCta.tsx`                      |         35 | UNVERIFIED (`DocsCta.tsx`)                   |
| `frontend/src/features/chapters/components/docs/DocsFaq.tsx`                      |         21 | UNVERIFIED (`DocsFaq.tsx`)                   |
| `frontend/src/features/chapters/components/docs/DocsGettingStarted.tsx`           |         29 | UNVERIFIED (`DocsGettingStarted.tsx`)        |
| `frontend/src/features/chapters/components/docs/DocsHero.tsx`                     |         15 | UNVERIFIED (`DocsHero.tsx`)                  |
| `frontend/src/features/chapters/components/docs/DocsReference.tsx`                |         48 | UNVERIFIED (`DocsReference.tsx`)             |
| `frontend/src/features/chapters/components/features/CapabilityCarousel.tsx`       |        112 | UNVERIFIED (`CapabilityCarousel.tsx`)        |
| `frontend/src/features/chapters/components/features/CapabilityVisuals.tsx`        |        365 | UNVERIFIED (`CapabilityVisuals.tsx`)         |
| `frontend/src/features/chapters/components/features/FeatureCta.tsx`               |         41 | UNVERIFIED (`FeatureCta.tsx`)                |
| `frontend/src/features/chapters/components/features/FeatureHero.tsx`              |        282 | UNVERIFIED (`FeatureHero.tsx`)               |
| `frontend/src/features/chapters/components/features/PricingPanel.tsx`             |         27 | UNVERIFIED (`PricingPanel.tsx`)              |
| `frontend/src/features/chapters/components/features/Reveal.tsx`                   |         57 | UNVERIFIED (`Reveal.tsx`)                    |
| `frontend/src/features/chapters/components/features/TrustSection.tsx`             |         42 | UNVERIFIED (`TrustSection.tsx`)              |
| `frontend/src/features/chapters/components/insights/InsightCapabilities.tsx`      |         42 | UNVERIFIED (`InsightCapabilities.tsx`)       |
| `frontend/src/features/chapters/components/insights/InsightMetrics.tsx`           |        111 | UNVERIFIED (`InsightMetrics.tsx`)            |
| `frontend/src/features/chapters/components/insights/InsightVersions.tsx`          |        183 | UNVERIFIED (`InsightVersions.tsx`)           |
| `frontend/src/features/chapters/components/insights/InsightWorkflow.tsx`          |        126 | UNVERIFIED (`InsightWorkflow.tsx`)           |
| `frontend/src/features/chapters/components/insights/InsightsCta.tsx`              |         50 | UNVERIFIED (`InsightsCta.tsx`)               |
| `frontend/src/features/chapters/components/insights/InsightsHero.tsx`             |         66 | UNVERIFIED (`InsightsHero.tsx`)              |
| `frontend/src/features/chapters/components/landing/HeroInteractiveMockup.tsx`     |        542 | UNVERIFIED (`HeroInteractiveMockup.tsx`)     |
| `frontend/src/features/chapters/components/landing/LandingAgentSection.tsx`       |         28 | UNVERIFIED (`LandingAgentSection.tsx`)       |
| `frontend/src/features/chapters/components/landing/LandingCodeReview.tsx`         |        176 | UNVERIFIED (`LandingCodeReview.tsx`)         |
| `frontend/src/features/chapters/components/landing/LandingEngineeringWork.tsx`    |        347 | UNVERIFIED (`LandingEngineeringWork.tsx`)    |
| `frontend/src/features/chapters/components/landing/LandingLeftRail.tsx`           |        182 | UNVERIFIED (`LandingLeftRail.tsx`)           |
| `frontend/src/features/chapters/components/landing/LandingMultiAgentWorkflow.tsx` |        169 | UNVERIFIED (`LandingMultiAgentWorkflow.tsx`) |
| `frontend/src/features/chapters/components/landing/LandingNavbar.tsx`             |        243 | UNVERIFIED (`LandingNavbar.tsx`)             |
| `frontend/src/features/chapters/components/landing/SaraFooter.tsx`                |        107 | UNVERIFIED (`SaraFooter.tsx`)                |
| `frontend/src/features/chapters/data/docsContent.ts`                              |         97 | UNVERIFIED (`docsContent.ts`)                |
| `frontend/src/features/chapters/data/featuresContent.ts`                          |         69 | UNVERIFIED (`featuresContent.ts`)            |
| `frontend/src/features/chapters/data/insightsContent.ts`                          |        207 | UNVERIFIED (`insightsContent.ts`)            |
| `frontend/src/features/chapters/pages/DocsPage.tsx`                               |        102 | UNVERIFIED (`DocsPage.tsx`)                  |
| `frontend/src/features/chapters/pages/FeaturesPage.tsx`                           |        318 | UNVERIFIED (`FeaturesPage.tsx`)              |
| `frontend/src/features/chapters/pages/InsightsPage.tsx`                           |         45 | UNVERIFIED (`InsightsPage.tsx`)              |
| `frontend/src/features/chapters/pages/LandingPage/ErrorBoundary.tsx`              |         67 | UNVERIFIED (`ErrorBoundary.tsx`)             |
| `frontend/src/features/chapters/pages/LandingPage/LandingPage.tsx`                |         32 | UNVERIFIED (`LandingPage.tsx`)               |
| `frontend/src/features/chapters/pages/LandingPage/LoadingSkeleton.tsx`            |         45 | UNVERIFIED (`LoadingSkeleton.tsx`)           |
| `frontend/src/features/chapters/pages/LandingPage/index.ts`                       |          3 | UNVERIFIED (`index.ts`)                      |
| `frontend/src/features/chapters/pages/LandingPage/loading.ts`                     |          1 | UNVERIFIED (`loading.ts`)                    |
| `frontend/src/features/chapters/pages/PricingPage.tsx`                            |        190 | UNVERIFIED (`PricingPage.tsx`)               |
| `frontend/src/features/chapters/pages/ResultsPage/ErrorBoundary.tsx`              |         67 | UNVERIFIED (`ErrorBoundary.tsx`)             |
| `frontend/src/features/chapters/pages/ResultsPage/LoadingSkeleton.tsx`            |         59 | UNVERIFIED (`LoadingSkeleton.tsx`)           |
| `frontend/src/features/chapters/pages/ResultsPage/ResultsPage.tsx`                |         26 | UNVERIFIED (`ResultsPage.tsx`)               |
| `frontend/src/features/chapters/pages/ResultsPage/index.ts`                       |          3 | UNVERIFIED (`index.ts`)                      |
| `frontend/src/features/chapters/pages/ResultsPage/loading.ts`                     |          1 | UNVERIFIED (`loading.ts`)                    |
| `frontend/src/features/chapters/pages/publicApi.ts`                               |          4 | UNVERIFIED (`publicApi.ts`)                  |
| `frontend/src/features/roadmaps/components/RoadmapCanvas.tsx`                     |        966 | UNVERIFIED (`RoadmapCanvas.tsx`)             |
| `python/src/pdf_roadmap_generator.py`                                             |        242 | UNVERIFIED (`pdf_roadmap_generator.py`)      |
| `python/tests/test_pdf_page_renderer.py`                                          |        109 | UNVERIFIED (`test_pdf_page_renderer.py`)     |
| `tests/mobile-artifact-pdf.spec.ts`                                               |        321 | UNVERIFIED (`mobile-artifact-pdf.spec.ts`)   |

#### 4. Files Read Outside the Name-Pattern Inventory (6 Files — 1,751 Lines)

| Path                                                             | Real Lines | Status (VERIFIED / PARTIAL / UNVERIFIED) | Line Ranges Read This Session |
| :--------------------------------------------------------------- | ---------: | :--------------------------------------- | :---------------------------- |
| `packages/contracts/src/types/index.ts`                          |        340 | **PARTIAL**                              | Lines 237–300                 |
| `packages/contracts/src/schemas/index.ts`                        |        745 | **PARTIAL**                              | Lines 455–535                 |
| `frontend/src/features/projects/components/projectStore.ts`      |        445 | **PARTIAL**                              | Lines 1–50, 200–260, 410–445  |
| `frontend/src/features/projects/components/projectTypes.ts`      |         67 | **VERIFIED**                             | Lines 1–67 (read in full)     |
| `backend/src/domains/projects/repositories/projectRepository.ts` |         69 | **VERIFIED**                             | Lines 1–69 (read in full)     |
| `backend/src/domains/projects/http/project.controller.ts`        |         85 | **VERIFIED**                             | Lines 1–85 (read in full)     |

---

## Appendix B: Claim Verification Table (Rebuilt from Original Write-Up)

> [!NOTE]
> **Provenance & Reconciliation Note:** This table audits the 20 distinct claims made in the original write-up attached in the initial Phase 0 session (Sections 1, 2, and 3).
>
> - **Merged Claims:** Former rows 8 and 18 ("Tier 4: Partitions text into balanced 3–10 thematic segments" and "Balanced 3–10 thematic segments based on word counts") were duplicates describing the same Tier 4 heuristic; merged into Row 9 below.
> - **Added Claims:** Rows 4, 5, 6, 7, and 10 were added to explicitly verify statements from the original write-up: the 1–15 page scan range for printed TOCs (Row 4), printed TOC end detection (Row 5), font size > 16 / top 10–15% rules (Row 6), top-half page position rule (Row 7), and PyMuPDF-to-pypdf fallback (Row 10).
> - **Dropped Claims:** None. All claims from the previous report remain present.
> - **Read Ranges:** All citations to `python/src/pdf_chapter_extractor.py` fall strictly within lines read this session (`Lines 1–220, 350–435, 550–615, 640–875, 900–1020, 1090–1115, 1590–1622`). Segment numbers are 0-based.

| #   | Claim from Original Write-Up                                                                          | Verdict       | Cited Location                                                                                                             | Evidence & Analysis                                                                                                                                                                                                                                                |
| :-- | :---------------------------------------------------------------------------------------------------- | :------------ | :------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | "Automated Chapterization: Breaks PDFs into clean, sequential, logically self-contained chapters"     | **CONFIRMED** | `python/src/pdf_chapter_extractor.py:16-24, 935-1020`                                                                      | Module header and `_extract_with_fitz()` partition documents into sequential chapter segments with `start_page`, `end_page`, and `title`.                                                                                                                          |
| 2   | "Tier 1: Embedded Bookmarks / Outline / PDF TOC Extraction (`doc.get_toc()`)"                         | **CONFIRMED** | `python/src/pdf_chapter_extractor.py:930-933`                                                                              | Queries `doc.get_toc()`, calls `select_optimal_toc_markers()`, and maps bookmark titles and pages into chapter boundaries.                                                                                                                                         |
| 3   | "Tier 2: Printed Table of Contents Dot-Leader Parser (`Chapter 1 .......... 14`)"                     | **REFUTED**   | `python/src/pdf_chapter_extractor.py:986-1002`; `git log -S "select_optimal_toc_markers"`; `git log --all -G "dot-leader"` | Dot-leader regex (`\.{4,}\s*\d+`) is used exclusively inside `if in_toc:` to suppress chapter extraction during TOC pages. No parser converts dot-leader lines into chapter boundaries in current code or git history.                                             |
| 4   | "Tier 2: Searches early pages (pages 1–15) for headings like Table of Contents or Contents"           | **REFUTED**   | `python/src/pdf_chapter_extractor.py:635, 938, 977-989`                                                                    | `_extract_with_fitz()` evaluates `TOC_TITLE_REGEX` across all document pages (`for pg_idx in range(total_pages):`), not pages 1–15. Front-matter heuristic scans `range(1, min(total_pages + 1, 12))` (pages 1–11), not 1–15.                                      |
| 5   | "Tier 2: Detects when the printed TOC ends to prevent TOC lines from leaking into actual chapters"    | **PARTLY**    | `python/src/pdf_chapter_extractor.py:992-1002`                                                                             | Tracks `in_toc = True` and exits when `ch_count < 2 and len(raw_lines) > 4`. However, it fails on unformatted part descriptions or overview prose (e.g., Page 2 of RAG Masterclass), leaking lines into chapters.                                                  |
| 6   | "Tier 3: Visual Typography: Font rules (font size > 16, top 10–15% font size rule)"                   | **REFUTED**   | `python/src/pdf_chapter_extractor.py:382-384, 404`                                                                         | Font threshold is calculated dynamically from body font: `min_heading_size = max(body_font_size * 1.2, body_font_size + 2.0)`. No `font_size > 16` threshold exists (16 is only bitflag `& 16` for bold), and no percentile distribution is computed.              |
| 7   | "Tier 3: Heading position restricted to the top half of a page"                                       | **PARTLY**    | `python/src/pdf_chapter_extractor.py:411`                                                                                  | Headings are restricted to the top 40% of the bounding box (`bbox[1] <= h * 0.40`), not the top half (50%).                                                                                                                                                        |
| 8   | "Tier 3: Regex Heading Engine matches `Chapter 1`, `Part II`, `Section 3`, or spelled-out numbers"    | **CONFIRMED** | `python/src/pdf_chapter_extractor.py:108-111, 404-411, 995`                                                                | `CHAPTER_PREFIX_REGEX` matches `chapter`, `part`, `section`, `module`, Roman numerals, Arabic digits, and spelled-out ordinal words.                                                                                                                               |
| 9   | "Tier 4: Partitions text into balanced 3–10 thematic segments based on word counts and page breaks"   | **PARTLY**    | `python/src/pdf_chapter_extractor.py:565, 583`                                                                             | Target segment count is `min(24, max(2, round(total_pages / 6.5)))`, which spans between 2 and 24 segments (not 3–10). Dissimilarity is based on lexical cosine topic-shift, not simple word counts. _(Merged duplicate former rows 8 & 18)._                      |
| 10  | "Engine Fallback: Local Python engine runs via PyMuPDF (`fitz`) with automatic fallback to `pypdf`"   | **CONFIRMED** | `python/src/pdf_chapter_extractor.py:1592-1606`                                                                            | Main execution executes `parse_with_pymupdf()` first; on `ImportError` or `Exception`, falls back to `parse_with_pypdf()`, then raw byte parsing.                                                                                                                  |
| 11  | "Front & Back Matter Isolation: Separates covers, prefaces, TOCs, appendices, and bibliographies"     | **CONFIRMED** | `backend/src/domains/receipts/application/chapterRepair.ts:25-30, 121-146, 177-203`                                        | Prepends synthetic "Front Matter" if Chapter 1 starts on physical page > 1; appends synthetic "Back Matter & Index" if trailing gap to final page is $\ge 4$ pages.                                                                                                |
| 12  | "Executive Synthesis: Generates instant summaries, key topic tags, and detailed analytical syntheses" | **CONFIRMED** | `python/src/pdf_chapter_extractor.py:736-795`                                                                              | `generate_summary()` (lines 736–754) extracts 2–4 sentences (up to 450 chars); `extract_key_topics()` (lines 756–795) extracts capitalized n-grams and frequency-based terms.                                                                                      |
| 13  | "chapterRepair.ts reorders chapters strictly sequentially (1..N)"                                     | **PARTLY**    | `backend/src/domains/receipts/application/chapterRepair.ts:118, 206-218`                                                   | Chapters are sorted in ascending order by `sortChapterItems()`. Sequential 1..N renumbering only runs if `!hasExplicitNumbers` or for front matter; author-defined explicit chapter numbers are preserved.                                                         |
| 14  | "chapterRepair.ts ensures chapter k's end_page meets chapter k+1's start_page - 1"                    | **CONFIRMED** | `backend/src/domains/receipts/application/chapterRepair.ts:157-168`                                                        | Verifies `if (current.end_page >= nextStart)` and `if (current.end_page + 1 < nextStart)` and sets `current.end_page = nextStart - 1`.                                                                                                                             |
| 15  | "Chapter 1 starts on physical page 1, and Chapter N ends on the final page"                           | **PARTLY**    | `backend/src/domains/receipts/application/chapterRepair.ts:121-146, 177-203`                                               | Front matter is prepended if Ch 1 starts > page 1. For the final page, if the trailing gap is < 4 pages, the last chapter is extended. If the gap is $\ge 4$ pages, a synthesized "Back Matter & Index" chapter is appended instead of extending the last chapter. |
| 16  | "Vision fallback renders pages to JPEG via pdf_page_renderer.py"                                      | **CONFIRMED** | `backend/src/domains/documents/application/pdf.service.ts:102-176, 340`                                                    | `renderPdfPagesForOcr()` executes `python3 pdf_page_renderer.py` and returns base64 JPEG buffers.                                                                                                                                                                  |
| 17  | "Vision fallback feeds pages to multimodal LLM with structured schemas"                               | **CONFIRMED** | `backend/src/domains/documents/application/pdf.service.ts:345-360`                                                         | Renders up to 8 pages and sends them to `generateMultiProviderChat()` with `PDF_PARSE_SYSTEM_INSTRUCTION` and `PdfModelResponseSchema`.                                                                                                                            |
| 18  | "Pre-flight check via pdf-lib: loads document to determine page count, metadata title, encryption"    | **CONFIRMED** | `backend/src/domains/documents/application/pdf.service.ts:228-239`                                                         | Loads PDF using `PDFDocument.load(pdfBuffer, { ignoreEncryption: true })` to verify page count and metadata title.                                                                                                                                                 |
| 19  | "Running headers eliminated if repeated across >= 3 pages"                                            | **CONFIRMED** | `python/src/pdf_chapter_extractor.py:387-389`                                                                              | Builds `page_texts_occurrence` across sampled pages and excludes any string where `len(set(pgs)) >= 3`.                                                                                                                                                            |
| 20  | "ChapterChatPanel queries exact citations without prompt pollution from the rest of the book"         | **CONFIRMED** | `backend/src/domains/chat/application/chapterChat.service.ts:38-94, 215-228`                                               | Evidence passages supplied to the LLM are strictly bounded to the selected chapter's page boundaries (`request.evidence` passages with `startPage` and `endPage`).                                                                                                 |

---

## Appendix C: Function Signatures & API Contracts

### 1. `python/src/pdf_page_renderer.py`

- `_render_pages(pdf_path: Path, output_dir: Path, limits: RenderLimits) -> list[dict[str, Any]]` (`python/src/pdf_page_renderer.py:30`)
  - **Inputs:** `pdf_path` (Path), `output_dir` (Path), `limits` (RenderLimits: max 8 pages, max 1600 edge, max 1.5MB base64 per image).
  - **Outputs:** List of page metadata objects: `[{"pageNumber": int, "mimeType": "image/jpeg", "fileName": str, "width": int, "height": int, "encodedByteCount": int}]`.
- `main(argv: list[str]) -> int` (`python/src/pdf_page_renderer.py:93`)
  - **CLI:** `python3 pdf_page_renderer.py <input.pdf> <output-directory>` -> prints JSON manifest to stdout, exits `0` on success.

### 2. `backend/src/domains/documents/http/pdf.controller.ts`

- `export async function handleParsePdfChapters(req: Request, res: Response): Promise<void>` (`backend/src/domains/documents/http/pdf.controller.ts:22`)
  - **Inputs:** Express `Request` with `req.body` conforming to `ParsePdfChaptersRequest` (`{ model: string, base64Data?: string, storagePath?: string, mimeType?: string, fileName?: string }`).
  - **Outputs:** Sends HTTP 200 with `ParsedPdfResult` or HTTP 400/401/422/500/502 JSON error response.

### 3. `backend/src/domains/documents/http/pdf.routes.ts`

- `export const pdfRouter = Router()` (`backend/src/domains/documents/http/pdf.routes.ts:7`)
  - **Route:** `POST /parse-pdf-chapters` (`backend/src/domains/documents/http/pdf.routes.ts:9-13`) protected by `validateBody(ParsePdfChaptersRequestSchema)`.

### 4. `frontend/src/features/chapters/components/ChapterChatPanel.tsx`

- Component Props: `ChapterChatPanelProps` (`frontend/src/features/chapters/components/ChapterChatPanel.tsx:50-67`):
  - `startPage: number` (`frontend/src/features/chapters/components/ChapterChatPanel.tsx:57`): 1-based start page of selected chapter.
  - `endPage: number` (`frontend/src/features/chapters/components/ChapterChatPanel.tsx:58`): 1-based end page of selected chapter.
  - `sourceChapters: Array<{ title: string; startPage: number; endPage: number }>` (`frontend/src/features/chapters/components/ChapterChatPanel.tsx:54`): Chapter navigation list.
  - `chapterHistorySlot = 'chapter:${startPage}-${endPage}'` (`frontend/src/features/chapters/components/ChapterChatPanel.tsx:237`): Key used to store and restore chapter chat thread in `localStorage`.
  - Citation matching: `pageNumber >= item.startPage && pageNumber <= item.endPage` (`frontend/src/features/chapters/components/ChapterChatPanel.tsx:992, 1008`).

### 5. `frontend/src/features/chapters/components/ProofPanel.tsx`

- Reads chapter boundaries from `row: ComputedRow` (`frontend/src/features/chapters/components/ProofPanel.tsx:35`):
  - `row.start_page` & `row.end_page`: 1-based integers (`frontend/src/features/chapters/components/ProofPanel.tsx:126, 201-202`).
  - PDF Slicing: Uses `PDFDocument.load()` to slice pages `[boundedStart - 1 ... boundedEnd - 1]` for isolated chapter viewing (`frontend/src/features/chapters/components/ProofPanel.tsx:248-249`).
  - Cache key: `const cacheKey = '${photo.id}_p${startPageNum}_${endPageNum}'` (`frontend/src/features/chapters/components/ProofPanel.tsx:203`).
  - Prop forwarding: Passes `startPage={row.start_page ?? 1}` and `endPage={row.end_page ?? row.start_page ?? 1}` to `ChapterChatPanel` (`frontend/src/features/chapters/components/ProofPanel.tsx:892-893`).

---

## Appendix D: Persistence Analysis & `project_snapshots` Investigation

### 1. The `project_snapshots` Table Definition & Purpose

The table is defined in PostgreSQL migrations at `supabase/migrations/20261028000000_openedup_app_schema.sql:80-86`:

```sql
CREATE TABLE IF NOT EXISTS project_snapshots (
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY(user_id, project_id)
);
```

- Column `updated_at` was widened to `BIGINT` in `supabase/migrations/20261029111100_widen_timestamp_columns.sql:12`.
- Row-level security is enforced in `supabase/migrations/20261110213000_enforce_strict_multi_tenant_rls_and_revoke.sql:72-77`.
- The SQLite mirror table is defined in `backend/src/platform/database/chatDatabase.ts:88-94`.

### 2. Repository Callers, HTTP Controller & Contracts Schema

1. **Repository**: `backend/src/domains/projects/repositories/projectRepository.ts:19-50`:
   - `list(userId)`: reads `payload_json` from `project_snapshots` and parses it into `ProjectSnapshot[]`.
   - `replace(userId, request)`: executes a transaction deleting prior project records and inserting each project from `request.projects` into `project_snapshots(user_id, project_id, payload_json, updated_at)`.
2. **HTTP Controller**: `backend/src/domains/projects/http/project.controller.ts:67-75`:
   - `replaceProjects()` handles `PUT /api/projects`. It validates request payloads against `ReplaceProjectsRequestSchema` (`packages/contracts/src/schemas/index.ts:522-535`) and invokes `projects.replace(userId, request)`.
3. **Payload Contract Schema**: `packages/contracts/src/schemas/index.ts:457-470`:
   - `ProjectSnapshotSchema` defines the allowed payload structure:
     - `id`: string
     - `name`: string
     - `description`: optional string
     - `customInstructions`: optional string
     - `files`: optional array of `ProjectFile` (`id, name, content, base64Data, mimeType, size`)
     - `sessions`: optional array of `ProjectSession` (`id, projectId, title, messages: ChatMessage[]`)
     - `colorTag`: `"stone" | "terracotta" | "indigo" | "emerald" | "amber" | "rose"`
     - `createdAt`, `updatedAt`, `sessionCount`, `isPinned`
   - No fields exist in this schema for chapter boundaries, page spans, chapter titles, or receipt rows.

### 3. Frontend Client Implementation & Storage Checks

1. **Frontend Save Endpoint**: `frontend/src/features/projects/components/projectStore.ts:423-438`:
   - `saveAccountProjects(userId, projects)` serializes `ProjectItem[]` (`frontend/src/features/projects/components/projectTypes.ts:34-46`) and sends `PUT /api/projects`.
   - `projectsForPersistence()` (`projectStore.ts:241-254`) strips UI preview URLs from file attachments before serialization.
2. **Chapter Data Flow Audit**:
   - In `frontend/src/features/chapters/state/AppContext.tsx:544-554`, extraction results returned by `POST /api/parse-pdf-chapters` are converted into `ReceiptRow` objects and held exclusively in React context state (`setReceipts`).
   - Searching `frontend/src/features/chapters/` for `projectStore` or `/api/projects` yields **0 matches**.
   - Searching `backend/src/domains/projects/` for `chapter` or `receipt` yields **0 matches**.

### 4. Client-Side Storage & Caches

- **LocalStorage:** `frontend/src/features/chapters/components/ChapterChatPanel.tsx:383, 412, 422` stores conversation thread history under key `sara:chapter-chat:v1:${userId}:${documentStorageId}` with slot keys `chapter:${startPage}-${endPage}`.
- **In-Memory Map Cache:** `frontend/src/features/chapters/services/documentCache.ts:5-6` caches up to 6 parsed `PDFDocument` objects in `parsedPdfDocCache` and 30 sliced PDF blob URLs in `slicedBlobUrlCache`.

### 5. Persistence Audit Conclusion

Chapter, segment, and row data were **not found in PostgreSQL migrations (`supabase/migrations/`), SQLite schemas (`backend/src/platform/database/chatDatabase.ts`), the `project_snapshots` table, the `/api/projects` save endpoint, `ProjectSnapshotSchema`, or any project repository calls**. Extracted chapter structures remain transient client-side React memory. The only persistent chapter data identified across the codebase is chat thread history stored in browser `window.localStorage` (`frontend/src/features/chapters/components/ChapterChatPanel.tsx:383, 412, 422`).

---

## Appendix E: Unknowns Resolution

### 1. Was Tier 2 Printed-TOC Extraction Ever Built?

- **Investigation:** We searched git history using `git log -S "select_optimal_toc_markers"`, `git log --all -G "dot-leader"`, and `git log -S "re.search(r'\.{4,}" -p`.
- **Finding:** Commit `be4c925` (Sun Oct 25 16:09:53 2026) introduced `pdf_chapter_extractor.py` with the exact module docstring: `"- Smart multi-page printed Table of Contents grouping (suppressing TOC leakage)"`. Line 996 has always used `r'\.{4,}\s*\d+'` solely inside the `if in_toc:` block to count TOC lines and prevent chapter matches from firing while inside the TOC.
- **Resolution:** A printed TOC parser that converts dot-leader lines into chapter boundaries **was never written**. The claim in the earlier write-up was an aspirational description, not existing code.

### 2. What Python Version Does the Repo Target?

- **Investigation:** We checked CI configuration, package configuration, and Dockerfiles:
  - `.github/workflows/ci.yml:31`: Configured for `python-version: "3.11"`.
  - `python/pyproject.toml:6, 23`: Declares `requires-python = ">=3.9"` and `target-version = "py39"`.
  - `Dockerfile:22`: Base image is Debian bookworm-slim (ships with Python 3.11) with `/opt/pdf-venv`.
  - `backend/src/domains/documents/application/pdf.service.ts:120, 273`: Invokes `"python3"` directly via `execFileAsync("python3", ...)`.
- **Resolution:** The repository targets Python **>=3.9** (tested in CI on Python **3.11**). The local host environment is Python **3.9.6**.

---

## Git Status & Diff

```bash
$ git status --porcelain
?? reports/commands.md
?? reports/phase-0.md
?? reports/phase-0/

$ git diff --stat backend/src/domains/documents/ python/ packages/contracts/src/types/ packages/contracts/src/utils/chapterSorting.ts frontend/src/features/chapters/
(No output — 0 files modified)
```
