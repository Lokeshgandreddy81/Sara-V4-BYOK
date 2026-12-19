# Chapter Extraction Specification (SPEC.md)

**Document Version:** 1.0.0  
**Status:** APPROVED (Rulings 1–12 Approved 2026-11-22; Section 7 Quantitative Target Metrics Proposed)  
**Schema Definition:** `packages/contracts/src/schemas/chapterExtraction.ts`  
**Python Model:** `python/src/chapter_schemas.py`  
**TypeScript Types:** `packages/contracts/src/types/chapterExtraction.ts`

---

## 1. Scope & Objective

The Chapter Extraction Pipeline parses PDF documents into structured logical segments (front matter, parts, chapters, back matter, and sections) to support downstream AI features, including Chapter Chat (`ChapterChatPanel.tsx`), proof reading (`ProofPanel.tsx`), and curriculum roadmapping.

This specification formalizes:

1. Exact definitions and decision procedures for segment types.
2. 12 concrete rulings for ambiguous document structures with real-world examples.
3. Precise spatial boundary definitions and slicing mechanics.
4. Content-based definition of `end_page` (excluding header/footer bands) with a worked example for a sunken chapter opener.
5. Contiguity ($start_{i+1} == end_i$) and coverage invariants with enforced leading and trailing rules.
6. Configurable confidence thresholds carried directly in the extraction result.
7. Backward-compatibility mapping to legacy 1-based page interfaces.
8. Target metrics matching the Playbook measures (all marked `[PROPOSED]`).

---

## 2. Segment Types & Decision Procedures

Every extracted segment must be classified into exactly one of five structural types:

```
                            [Document Entity]
                                    |
          +-------------------------+-------------------------+
          |                         |                         |
   [front_matter]              [Structural]             [back_matter]
          |                         |                         |
  (Preface, Foreword,        +------+------+            (Epilogue, Index,
   Dedication, TOC)          |             |             Appendix, Biblio)
                           [part]      [chapter]
                         (Volume /     (Core Unit of
                          Section)      Content)
                                    |
                             [other] (Sections, Slides, Papers)
```

### 2.1 `front_matter`

- **Definition**: Introductory material preceding the primary body of the text.
- **Typical Elements**: Title page, copyright page, dedication, table of contents, foreword, preface, acknowledgments, epigraph.
- **Decision Procedure**:
  1. Does the block precede the first numbered or primary body chapter?
  2. Does the title or bookmark match recognized preliminary headings (e.g., "Preface", "Foreword", "Prologue", "Dedication", "Contents", "About the Authors")?
  3. Are pages numbered with roman numerals (e.g., _i, ii, iii, iv_)?
  - If **YES** to (1) and ((2) or (3)), classify as `front_matter`.
  - Display number is set to `null`.

### 2.2 `part`

- **Definition**: A high-level organizational container that groups multiple chapters into thematic divisions.
- **Typical Elements**: "Part I: Foundations", "Volume 2", "Book Three", "Section A".
- **Decision Procedure**:
  1. Does the heading contain keywords such as "Part", "Volume", "Book", or "Division" followed by a Roman/Arabic numeral or spelled-out number?
  2. Does the entity encompass subsequent chapters without containing continuous standalone chapter narrative?
  3. In the PDF bookmark tree, is the entity at hierarchy level 1 with child bookmarks corresponding to chapters?
  - If **YES**, classify as `part`.
  - Chapters contained within this part must reference the part's identifier via `parent_part_id`.

### 2.3 `chapter`

- **Definition**: A primary self-contained structural unit of the main intellectual or narrative body of the document.
- **Typical Elements**: "Chapter 1: Introduction to RAG", "2. Vector Indexing", "The Nature of Proof".
- **Decision Procedure**:
  1. Does the entity represent a primary body division located between `front_matter` and `back_matter`?
  2. Does the heading follow explicit numbering (e.g., "Chapter 1", "Section 1" where section is the top-level body unit, or roman "Chapter IV") OR is it a major unnumbered titled essay/story within an anthology?
  3. Does the text contain continuous explanatory, narrative, or technical exposition?
  - If **YES**, classify as `chapter`.
  - `display_number` reflects the author's formal numbering (e.g. `"1"`, `"IV"`).

### 2.4 `back_matter`

- **Definition**: Supplementary, reference, or concluding material following the main body of the document.
- **Typical Elements**: Epilogue, afterword, appendices, glossary, bibliography, references, index, author biography.
- **Decision Procedure**:
  1. Does the block follow the final primary body chapter?
  2. Does the title or bookmark match reference headings (e.g., "Appendix", "Bibliography", "References", "Index", "Glossary", "Afterword", "Colophon")?
  - If **YES**, classify as `back_matter`.
  - Appendices retain their letter/number in `display_number` (e.g., `"A"`, `"Appendix B"`), while indices and bibliographies have `display_number: null`.

### 2.5 `other`

- **Definition**: Segment divisions within unstructured or non-book documents, such as academic papers, technical memos, slide decks, or single-chapter pamphlets.
- **Typical Elements**: "1. Abstract", "3. Methodology", "Slide 4: Experimental Results".
- **Decision Procedure**:
  1. Does the document lack book-length macro-structure (e.g., < 25 pages, academic conference format, slide deck)?
  2. Are headings sub-sections rather than book chapters?
  - If **YES**, classify as `other`.

---

## 3. Rulings on Ambiguous Document Structures

The following 12 rulings establish authoritative resolution procedures for document edge cases. Rulings marked **[PROPOSED]** extend beyond current regex capabilities and require human sign-off (see Section 6).

### Ruling 1: Preface, Foreword, and Introduction

- **Ruling [PROPOSED]**:
  - `Preface` and `Foreword` are always classified as `front_matter` (`display_number: null`).
  - `Introduction` is classified based on position and numbering:
    - If titled "Introduction" without chapter numbering and located in roman-numeral front pages prior to Chapter 1, it is `front_matter`.
    - If titled "1. Introduction" or "Chapter 1: Introduction", or if it introduces the core technical/intellectual framework with substantial body page count, it is classified as `chapter`.
- **Real-World Examples**:
  1. _Designing Data-Intensive Applications (Kleppmann)_: Has a "Preface" (pp. xi–xvi, `front_matter`), followed by "Part I: Foundations of Data Systems" and "Chapter 1: Reliable, Scalable, and Maintainable Applications" (`chapter`).
  2. _Deep Learning (Goodfellow, Bengio, Courville)_: Contains "Chapter 1: Introduction" (pp. 1–25, `chapter`) following roman-numeral acknowledgments.

### Ruling 2: Unnumbered Chapters

- **Ruling [PROPOSED]**:
  - Works of fiction, essays, or modern trade non-fiction often feature chapters with titles but no explicit numbers.
  - If an entity possesses major heading typography (top-half of page, large font scale relative to body text > 1.4x, preceded by a page break) and is situated in the main body, it is classified as `chapter` with `display_number: null`.
- **Real-World Examples**:
  1. _The Cathedral & the Bazaar (Raymond)_: Individual sections like "The Cathedral and the Bazaar", "The Mail Must Go Through", and "Noosphere" serve as unnumbered chapters (`segment_type: "chapter"`, `display_number: null`).
  2. _Reflections on the Death of a Porcupine (Lawrence)_: Anthology of titled essays without chapter numbers.

### Ruling 3: Parts vs. Chapters vs. Sections

- **Ruling [PROPOSED]**:
  - `part`: Structural grouping encompassing one or more chapters. Does not own body text except an optional introductory blurb.
  - `chapter`: Primary unit. Child of `part` (if parts exist).
  - `section`: Sub-unit inside a chapter (e.g. "12.1 The core idea"). Sections are NOT extracted as independent top-level segments in `ExtractionResult.segments`. They remain inside the chapter's content and are optionally surfaced in `key_topics` or a future hierarchical section contract.
- **Real-World Examples**:
  1. _RAG Masterclass (loki/PDF Library)_: Has "Part I — Foundations" (page 2), "Chapter 1: What RAG Actually Solves" (page 4), and subheadings like "12.1 The core idea" (page 42). Under this ruling, Part I is `part`, Chapter 1 is `chapter`, and 12.1 is retained within Chapter 12's body.
  2. _Operating Systems: Three Easy Pieces (Arpaci-Dusseau)_: Organized into three Parts ("Virtualization", "Concurrency", "Persistence"), each containing 10–15 distinct chapters.

### Ruling 4: Appendices

- **Ruling [PROPOSED]**:
  - Appendices are classified as `back_matter`.
  - `display_number` must preserve the appendix designation (e.g. `"A"`, `"B"`, `"Appendix 1"`).
  - In `sort_order`, appendices sort strictly after the final body chapter and before the general index.
- **Real-World Examples**:
  1. _Compilers: Principles, Techniques, and Tools (Aho et al.)_: Contains "Appendix A: A Complete Front End" and "Appendix B: Finding Minimum Spanning Trees" (`segment_type: "back_matter"`, `display_number: "A"`).
  2. _Reinforcement Learning: An Introduction (Sutton & Barto)_: "Appendix: Solved Exercises" (`segment_type: "back_matter"`).

### Ruling 5: Glossary, Index, and Bibliography

- **Ruling [PROPOSED]**:
  - All are classified as `back_matter` with `display_number: null`.
  - Distinct titles are preserved: "Glossary", "Bibliography" / "References", "Index" / "Author Index" / "Subject Index".
- **Real-World Examples**:
  1. _Computer Networks (Tanenbaum)_: Contains separate "Bibliography" (pp. 910–935) and "Index" (pp. 936–960) at the end of the volume (`back_matter`).
  2. _Database Systems Concepts (Silberschatz)_: Contains "Bibliography" and "Index".

### Ruling 6: Lists of Figures and Lists of Tables

- **Ruling [PROPOSED]**:
  - Classified as `front_matter` with `display_number: null`.
  - Must not be conflated with the main Table of Contents or parsed as chapters.
- **Real-World Examples**:
  1. _IEEE & ACM Dissertations / Theses_: Typically mandate "List of Figures" on page _vii_ and "List of Tables" on page _ix_ (`front_matter`).
  2. _RFCs and Technical Monographs_: Architectural specifications containing introductory figure catalogues.

### Ruling 7: Chapter Starting Mid-Page

- **Ruling [PROPOSED]**:
  - When an author begins a new chapter directly below the end of the previous chapter on the same physical sheet, the pipeline records identical physical page indexes with fractional vertical coordinates:
    - Previous chapter `end_boundary`: `{ page_index: P, y: y_split }`
    - New chapter `start_boundary`: `{ page_index: P, y: y_split }`
  - Text slicing extracts text from `y=0` to `y=y_split` for the first segment, and `y=y_split` to `y=1.0` (or next chapter) for the second segment.
  - Slicing avoids word drops (addressing the 25.4% word shortfall INFERENCE from Phase 0 Section 4.1).
- **Real-World Examples**:
  1. _Short Story Collections & Condensed Anthologies_: Where stories start immediately beneath a divider rule on the same page.
  2. _RAG Masterclass_: Pages 41–43 where sections and mini-modules begin mid-page.

### Ruling 8: Unstructured Documents (Papers, Slide Decks)

- **Ruling [PROPOSED]**:
  - Documents lacking macro book structure (< 25 pages, two-column conference papers, technical memos, or slide presentations) are assigned `status: "no_structure"`.
  - Discovered top-level headings (e.g. "Abstract", "Introduction", "Related Work", or slide titles) are typed as `segment_type: "other"`.
  - Overall extraction confidence must be strictly less than `thresholds.auto_accept` ($\text{confidence} < \text{thresholds.auto\_accept}$); documents lacking macro chapter structure cannot be blindly auto-accepted as book extractions.
  - **Invariants Relaxation**: Unstructured documents are exempt from whole-document spatial framing. Specifically:
    - **Leading Edge Relaxation**: The first segment does not need to start at `(0, 0.0)`.
    - **Contiguity Relaxation**: Segments do not need to be contiguous ($start_{i+1} == end_i$); slides or sections may appear as isolated islands with gaps.
    - **Trailing Edge Relaxation**: The last segment does not need to terminate at `(total_pages - 1, 1.0)`.
    - **Preserved Invariants**: Segments within `no_structure` documents must still preserve local boundary monotonicity ($start\_page \le end\_page$ and within-page $y_{end} - y_{start} > 1\times 10^{-4}$), strictly increasing `sort_order`, non-empty titles, and valid confidence scores ($[0.0, 1.0]$).
  - Diagnostic explanatory markers may be provided via `flags` (e.g., `["NO_CHAPTER_HEADINGS_DETECTED", "SLIDE_DECK_LAYOUT"]`).
- **Real-World Examples & Synthetic Valid Fixtures**:
  1. _Synthetic Academic Research Paper_: `docs/chapters/examples/valid/synthetic_paper_without_chapters.json` (3-page "[Synthetic] Attention Is All You Need" paper, `status: "no_structure"`, sections parsed as `other`, `confidence: 0.45`).
  2. _Synthetic Executive Slide Deck_: `docs/chapters/examples/valid/synthetic_presentation_slide_deck.json` (10-page "[Synthetic] Enterprise Cloud Migration Strategy" presentation, `status: "no_structure"`, islanded non-contiguous slide titles with gaps across slides, `flags: ["NO_CHAPTER_HEADINGS_DETECTED", "SLIDE_DECK_LAYOUT"]`, `confidence: 0.38`).

### Ruling 9: Omnibus / Multi-Volume PDFs

- **Ruling [PROPOSED]**:
  - When multiple distinct books or volumes are combined into one single PDF:
    - Each Volume/Book is typed as `part` (e.g. `title: "Book I: The Fellowship of the Ring"`).
    - Chapters within each volume carry `parent_part_id: "book_1"`.
    - `sort_order` is continuous and strictly increasing across volumes ($1.0, 2.0, \dots$).
- **Real-World Examples**:
  1. _The Lord of the Rings (Tolkien single-volume 50th Anniversary Edition)_: 3 volumes in 1 file, with chapter numbering restarting in each volume.
  2. _Edward Gibbon's Decline and Fall of the Roman Empire (Complete 6 Volumes in 1 PDF)_.

### Ruling 10: Non-English Headings

- **Ruling [PROPOSED]**:
  - Heading detection must support multilingual prefix lexicons:
    - German: "Kapitel", "Teil", "Band"
    - French: "Chapitre", "Partie", "Tome"
    - Spanish: "Capítulo", "Parte", "Tomo"
    - Italian: "Capitolo", "Parte"
    - Portuguese: "Capítulo", "Parte"
    - Russian / Cyrillic: "Глава", "Часть"
    - Japanese / Chinese: "第X章", "第X部"
  - Regex patterns must not be hardcoded to English `"chapter"` and `"part"`.
- **Real-World Examples**:
  1. _Goethe's Faust (German original)_: Headings titled "Zweiter Teil", "Erster Akt".
  2. _Borges' Ficciones (Spanish edition)_: Headings titled "El jardín de senderos que se bifurcan" under "Primera Parte".

### Ruling 11: Part Divider Pages

- **Ruling [PROPOSED]**:
  - Often a PDF contains an isolated page containing only "Part II: Distributed Systems" with no body text.
  - The pipeline must extract this as a `part` segment:
    - `segment_type: "part"`
    - `start_boundary`: `{ page_index: 12, y: 0.0 }`
    - `end_boundary`: `{ page_index: 12, y: 1.0 }`
    - `word_count`: < 50
  - It must NEVER be treated as a chapter or merged into the preceding chapter. Subsequent chapters point to this part via `parent_part_id`.
- **Real-World Examples**:
  1. _RAG Masterclass_: Pages 12, 18, 23 (Phase 0 Finding: Currently parsed as phantom chapters).
  2. _O'Reilly Software Architecture Books_: Single-leaf monochrome part title pages.

### Ruling 12: Chapter Numbers Restarting Inside Each Part

- **Ruling [PROPOSED]**:
  - In books where each Part restarts numbering at Chapter 1:
    - `display_number` reflects the printed numbering (`"1"`, `"2"`).
    - `id` disambiguates using the part: `part1_ch1`, `part2_ch1`.
    - `sort_order` is strictly monotonic across the entire document ($1.0, 2.0, 3.0, \dots$).
    - This maintains UI sorting integrity while displaying the author's intended chapter number.
- **Real-World Examples**:
  1. _Feynman Lectures on Physics_: Volume I Chapters 1–52, Volume II Chapters 1–42.
  2. _Knuth's The Art of Computer Programming_: Chapters numbered continuously within volumes, but independent across monographs.

---

## 4. Boundary Definition & Content-Based Page Ranges

### 4.1 Boundary Schema & Numeric Precision

A structural boundary is defined by the triple:

```json
{
  "page_index": 7,
  "y": 0.125,
  "line_id": "p7_line3"
}
```

- `page_index` (integer, $\ge 0$): 0-based physical page index within the PDF document file.
- `y` (float, $0.0 \le y \le 1.0$): Normalized vertical distance from the top of the physical page boundary (`0.0` = very top edge, `1.0` = very bottom edge).
- `line_id` (string, optional): Unique deterministic bounding box identifier from the extraction engine.
- **Numeric Precision / Tolerance ($\epsilon = 1\times 10^{-4}$)**:
  All floating-point vertical coordinate comparisons across TypeScript and Python schemas enforce a strict numeric tolerance of $\epsilon = 1\times 10^{-4}$ ($0.0001$). Two coordinates $y_1, y_2$ are deemed contiguous if and only if $|y_1 - y_2| \le 1\times 10^{-4}$. Within the same page, monotonicity requires $y_{end} - y_{start} > 1\times 10^{-4}$ (equivalently, the difference must strictly exceed the tolerance).
- **Document Edges**:
  The document opening boundary $(0, 0.0)$ and terminating boundary $(total\_pages - 1, 1.0)$ are classified as **document edges**. While they are enforced by schema invariants on structured documents to prevent unsegmented leading and trailing gaps, **Phase 2 boundary evaluation metrics (Precision, Recall, F1) strictly exclude document edges** to avoid artificially inflating boundary detection scores with trivial whole-document outer bounds.

### 4.2 Content-Based Definition of `end_page` & Detected Margin Band Exclusion

In earlier iterations, `end_page` was approximated using an arbitrary coordinate heuristic ($y \le 0.02$). This heuristic fails on real books with sunken chapter openers (drop heads) where a chapter title begins 20% to 35% down the page ($y = 0.20$ to $0.35$), leaving blank whitespace above.

**The Content-Based Rule:**

- `start_page` is the 1-based physical page containing the **first line of primary content** (heading or body) belonging to the segment:
  $$\text{start\_page} = B_{start}.\text{page\_index} + 1$$
- `end_page` is the 1-based physical page containing the **last line of primary content** (heading or body) belonging to the segment:
  $$\text{start\_page} \le \text{end\_page} \le B_{end}.\text{page\_index} + 1$$
- **Heading Line Privilege**: The segment's own heading line is **always classified as primary content**, regardless of its vertical position on the page.
- **Detected Header/Footer Band Exclusion Rule:**
  Rather than using arbitrary fixed constants (e.g. 0.08 / 0.92), the pipeline dynamically detects the document's header band $y_{header\_band}$ and footer band $y_{footer\_band}$ from repeated typographic elements across pages. Text residing inside the detected margin bands—specifically running book/chapter headers in the top header band ($y < y_{header\_band}$) and page numbers (folios) or printer marks in the bottom footer band ($y > y_{footer\_band}$)—**DO NOT constitute segment body content**.
  Therefore, if physical page $P$ contains only running headers or folios and no segment heading or body prose, physical page $P$ contains 0 content words of the segment and **must NOT be counted in `end_page`**.
- Physical page $P$ is a **shared page** if and only if both the preceding segment has concluding content on page $P$ and the subsequent segment has opening content on page $P$. In that case, $S_{current}.\text{end\_page} = P$ and $S_{next}.\text{start\_page} = P$.

#### Worked Example: Sunken Chapter Opener

- **Scenario:** Chapter 4 ends on physical page 75 (`page_index: 74`) with its final concluding paragraph finishing at $y = 0.88$. Chapter 5 begins on physical page 76 (`page_index: 75`) with a traditional book design "sink": a 2.5-inch white space margin where the heading "Chapter 5: The Memory Hierarchy" appears at $y = 0.32$. Running headers appear at $y = 0.04$ on page 76, inside the document's detected header band ($y_{header\_band} = 0.075$).
- **Boundary Recording:**
  - Chapter 4 `start_boundary`: `{ page_index: 55, y: 0.10 }`
  - Chapter 4 `end_boundary`: `{ page_index: 75, y: 0.32 }` (pointing to Chapter 5's opening line)
  - Chapter 5 `start_boundary`: `{ page_index: 75, y: 0.32 }`
- **Content-Based `end_page` Resolution:**
  - Applying the detected header band exclusion rule, the running header at $y = 0.04 < y_{header\_band}$ on page 76 is excluded from body content.
  - Chapter 4 contains 0 lines of content on physical page 76. Its final content line resides on physical page 75.
  - Applying the content rule: Chapter 4 `start_page = 56`, Chapter 4 `end_page = 75`.
  - Chapter 5's opening heading resides on physical page 76: Chapter 5 `start_page = 76` (heading line is always content).
  - **Verdict:** Chapter 4 does not falsely include physical page 76 in `ProofPanel` or `ChapterChatPanel`, despite Chapter 5's sunken opening line appearing at $y = 0.32 > 0.02$.

#### Worked Example: Mid-Page Shared Transition

- **Scenario:** Chapter 12 ends mid-page on physical page 42 (`page_index: 41`) at $y = 0.42$. Chapter 13 starts on the same page at $y = 0.42$.
- **Resolution:** Physical page 42 contains concluding text of Chapter 12 ($y < 0.42$) and opening text of Chapter 13 ($y \ge 0.42$).
  - Chapter 12 `end_page = 42`.
  - Chapter 13 `start_page = 42`.
  - Both segments legitimately list page 42, while continuous spatial slicing $(p, y)$ ensures zero word overlap and zero dropped words.

### 4.3 Slicing Mechanics & Margin Band Exclusion

Given a segment with $B_{start} = (p_s, y_s)$ and $B_{end} = (p_e, y_e)$:

1. **Single-Page Segment ($p_s == p_e$)**:
   - Extract text on page $p_s$ where $y \ge y_s$ and $y < y_e$, excluding text in detected header band ($y < y_{header\_band}$) and footer band ($y > y_{footer\_band}$). The segment's own heading line is always extracted.
2. **Multi-Page Segment ($p_s < p_e$)**:
   - On page $p_s$: Extract text where $y \ge y_s$ (below the detected header band, plus the heading line).
   - On intermediate pages $p \in (p_s, p_e)$: Extract body text strictly within the detected body canvas: $y_{header\_band} \le y \le y_{footer\_band}$.
   - On page $p_e$: Extract text where $y < y_e$ (above the detected footer band).
3. **No Dropped Words**: Text preceding $y_s$ on page $p_s$ belongs to the preceding segment. Text after $y_e$ on page $p_e$ belongs to the subsequent segment. Header and footer lines are routed to candidate metadata signals (`signals_used: ['typography_heading']`), preventing body contamination.

---

## 5. Formal Invariants

Every valid `ExtractionResult` must satisfy the following testable invariants:

1. **Strict Ordering Invariant**:
   For any two adjacent segments $S_i$ and $S_{i+1}$:
   $$S_i.\text{sort\_order} < S_{i+1}.\text{sort\_order}$$

2. **Boundary Monotonicity Invariant**:
   For every segment $S$:
   $$S.B_{start}.\text{page\_index} \le S.B_{end}.\text{page\_index}$$
   If $S.B_{start}.\text{page\_index} == S.B_{end}.\text{page\_index}$, then $S.B_{end}.y - S.B_{start}.y > 1\times 10^{-4}$.

3. **Content-Based Page Compatibility Invariant**:
   For every segment $S$:
   $$S.\text{start\_page} == S.B_{start}.\text{page\_index} + 1$$
   $$S.\text{start\_page} \le S.\text{end\_page} \le S.B_{end}.\text{page\_index} + 1$$

4. **Enforced Leading Rule (Document Edge)**:
   For structured extractions (`status == "auto_accepted"` or `"needs_review"`), the first segment $S_0$ must begin at the document's opening edge:
   $$S_0.B_{start}.\text{page\_index} == 0 \quad \land \quad |S_0.B_{start}.y - 0.0| \le 1\times 10^{-4}$$
   _Relaxation_: For `status == "no_structure"`, this rule is relaxed because academic papers or short unstructured reports contain ad-hoc sections that do not frame the entire volume.
   _Metric Note_: Excluded from Phase 2 boundary evaluation metrics.

5. **Enforced Contiguity Rule for Peers ($start\_{i+1} == end_i$)**:
   For structured extractions, for any two adjacent peer segments $S_i$ and $S_{i+1}$ (excluding when $S_i$ is a `part` container containing child chapter $S_{i+1}$):
   $$S_{i+1}.B_{start}.\text{page\_index} == S_i.B_{end}.\text{page\_index} \quad \land \quad |S_{i+1}.B_{start}.y - S_i.B_{end}.y| \le 1\times 10^{-4}$$
   Any difference is rejected as a contiguity violation.

6. **Enforced Trailing Rule (Document Edge)**:
   For structured extractions, the final segment $S_{last}$ must terminate at the document's closing edge:
   $$S_{last}.B_{end}.\text{page\_index} == total\_pages - 1 \quad \land \quad |S_{last}.B_{end}.y - 1.0| \le 1\times 10^{-4}$$
   _Relaxation_: For `status == "no_structure"`, this rule is relaxed.
   _Metric Note_: Excluded from Phase 2 boundary evaluation metrics.

7. **Configurable Status & Confidence Agreement Invariant**:
   - `thresholds.auto_accept` is the minimum pipeline confidence for auto-acceptance (config default: 0.85, recalibrated in Phase 5).
   - `thresholds.review` is the minimum pipeline confidence floor (config default: 0.50, recalibrated in Phase 5); documents below this threshold cannot be classified as `needs_review` and must route to `no_structure` or `failed`.
   - Invariant: $\text{thresholds.auto\_accept} > \text{thresholds.review}$.
   - $\text{status} == \text{"auto\_accepted"} \implies \text{confidence} \ge \text{thresholds.auto\_accept}$.
   - $\text{status} == \text{"needs\_review"} \implies \text{thresholds.review} \le \text{confidence} < \text{thresholds.auto\_accept}$.
   - $\text{status} == \text{"no\_structure"} \implies \text{confidence} < \text{thresholds.auto\_accept}$.
   - $\text{status} == \text{"failed"} \implies \text{len}(\text{segments}) == 0 \land \text{error} \ne \text{null}$.

8. **Review Requirement & Uncertainty/Flags Agreement**:
   - If $\text{status} == \text{"auto\_accepted"}$, then $\text{len}(\text{uncertain\_boundaries}) == 0$.
   - If $\text{status} == \text{"needs\_review"}$, the extraction must provide explanation:
     $$\text{len}(\text{uncertain\_boundaries}) > 0 \quad \lor \quad \text{len}(\text{flags}) > 0$$

9. **Completeness Invariant**:
   Every segment must have $\text{len}(\text{title}) > 0$ and $\text{word\_count} \ge 0$.

10. **Spatial Order & No-Overlap Invariant (Universal Across All Statuses)**:
    For all non-failed extractions with segments (including `no_structure`, `needs_review`, and `auto_accepted`), adjacent peer segments $S_i$ and $S_{i+1}$ (excluding when $S_i$ is a `part` container containing child chapter $S_{i+1}$) must never overlap spatially and must progress monotonically in physical reading order:
    $$S_{i+1}.B_{start}.\text{page\_index} > S_i.B_{end}.\text{page\_index} \quad \lor \quad \Big(S_{i+1}.B_{start}.\text{page\_index} == S_i.B_{end}.\text{page\_index} \;\land\; S_{i+1}.B_{start}.y \ge S_i.B_{end}.y - 1\times 10^{-4}\Big)$$
    Any negative offset (where $S_{i+1}$ starts on a page or vertical coordinate prior to where $S_i$ concludes) is rejected as a spatial overlap violation. While `no_structure` extractions are exempt from contiguity ($start_{i+1} == end_i$), they are strictly subject to this no-overlap invariant.

---

## 6. Needs Human Decision (Unified Decision Register)

The consolidated register of 18 architectural choices, legal requirements, and proposed rulings. All approved 2026-11-22.

| #   | Item / Ruling                                       |  Status  | Decision (2026-11-22)                                                                               | Proposed Decision                                                                                                                                                          | Alternative                                                                  | Risk                                                                                     | Decision Owner           |
| :-- | :-------------------------------------------------- | :------: | :-------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------- | :----------------------- |
| 1   | **Chapter Data Persistence Intent**                 | APPROVED | Deferred to Phase 8.                                                                                | Persist `ExtractionResult` in Supabase `document_chapters` table.                                                                                                          | Retain transient in-memory / Redux state only.                               | Repeated uploads re-parse documents from scratch, burning CPU/tokens.                    | Product / Lead Architect |
| 2   | **PyMuPDF License Strategy**                        | APPROVED | Allowed for dev and eval. Legal sign-off required before shipping.                                  | Verify commercial Artifex license or isolate/replace with AGPL-safe engine.                                                                                                | Rely on ambiguous AGPL distribution terms.                                   | Commercial distribution copyright exposure.                                              | Legal / Head of Eng      |
| 3   | **Local OCR vs Multimodal Vision**                  | APPROVED | Direction approved. Engine to be chosen in Phase 6 after reading its LICENSE.                       | Native text extraction ($0.00); local OCR (Tesseract/RapidOCR) for scans; vision LLM only for uncertain packets.                                                           | Full-document multimodal vision API on all scanned pages.                    | $0.20–$0.80 API cost per book; rate-limiting.                                            | Infra / Finance          |
| 4   | **Evaluation Corpus (200 dev + 300 test)**          | APPROVED | Approved at 200 dev + 300 test. First milestone is 50 labeled dev documents. Test labels are blind. | Human stakeholders provide/license 200 dev and 300 test real-world PDFs across 5 strata.                                                                                   | Use only synthetic or local `loki/` PDFs.                                    | Extractor overfits uniform markdown templates; cannot verify 1% silent-wrong rate.       | AI Lead / Product        |
| 5   | **Separation of Chapter Number vs Sort Order**      | APPROVED | Approved as written.                                                                                | Replace magic sorting (`chapterSorting.ts:62-85`) with explicit `display_number: string \| null` and `sort_order: float`.                                                  | Keep synthetic numbers (`0` for TOC, `1001` for Appendix, `2000` for Index). | Distorts chapter title in Chat and AI prompts.                                           | Full Technical Team      |
| 6   | **Pydantic Dependency Adoption**                    | APPROVED | Approved as written.                                                                                | Approve `pydantic>=2.0.0` (installed v2.13.5, MIT License at `.venv/lib/python3.9/site-packages/pydantic-2.13.5.dist-info/licenses/LICENSE`) in `python/requirements.txt`. | Use Python stdlib `dataclasses` with manual validation.                      | Duplicated schema validation logic; higher drift risk with TypeScript Zod.               | Python / Backend Lead    |
| 7   | **Ruling 1: Preface, Foreword, Introduction**       | APPROVED | Approved as written.                                                                                | Preface/Foreword always `front_matter`. Introduction is `chapter` if numbered or main content, else `front_matter`.                                                        | Blindly classify all intros as chapters.                                     | Chat guides created for personal author notes or main intro omitted.                     | Product Lead             |
| 8   | **Ruling 2: Unnumbered Chapters**                   | APPROVED | Approved as written. The 1.4x typography numbers are hints for Phase 4, not normative.              | Detect unnumbered chapters via typographic hierarchy (top-half, scale > 1.4x, page break) with `display_number: null`.                                                     | Require strict regex numbering prefix.                                       | 100% failure on literary non-fiction and essay anthologies.                              | ML / Extractor Engineers |
| 9   | **Ruling 3: Parts vs Chapters vs Sections**         | APPROVED | Approved as written.                                                                                | `part` is container; `chapter` is primary unit; sections remain inside chapter content body.                                                                               | Flatten all headings or build complex deep trees.                            | Over-segmentation into dozens of 50-word fragments.                                      | UX / Full Stack Lead     |
| 10  | **Ruling 4: Appendices**                            | APPROVED | Approved as written.                                                                                | Classify as `back_matter`, retain `display_number: "A"`, sort after final body chapter.                                                                                    | Treat appendices as numbered chapters.                                       | Skews book chapter count metrics.                                                        | Content Architect        |
| 11  | **Ruling 5: Glossary, Index, Bibliography**         | APPROVED | Approved as written.                                                                                | Classify as `back_matter` with `display_number: null`.                                                                                                                     | Treat as generic chapters.                                                   | Chapter chat creates flashcards for the index.                                           | Product Lead             |
| 12  | **Ruling 6: Lists of Figures and Tables**           | APPROVED | Approved as written.                                                                                | Classify as `front_matter` with `display_number: null`.                                                                                                                    | Conflate with TOC or drop.                                                   | Gaps in page navigation or empty chat segments.                                          | UX Lead                  |
| 13  | **Ruling 7: Mid-Page Slicing**                      | APPROVED | Approved as written.                                                                                | Record exact $(p, y)$ coordinates; slice continuous text without dropping interstitial content.                                                                            | Snap all boundaries to full physical pages ($y=0$ to $y=1$).                 | Snapping drops or duplicates words on shared pages (INFERENCE from Phase 0 Section 4.1). | Lead Architect           |
| 14  | **Ruling 8: Unstructured Documents (Papers/Decks)** | APPROVED | Approved as written. Confidence cap (`confidence < auto_accept`) kept for v1.                       | Assign `status: "no_structure"` and type detected sections as `segment_type: "other"`.                                                                                     | Fail extraction or force sections into chapters.                             | Users unable to navigate or chat with research papers.                                   | Product / UX             |
| 15  | **Ruling 9: Omnibus / Multi-Volume PDFs**           | APPROVED | Approved for v1. Revisit if more than about 3% of the corpus is omnibus.                            | Model Volumes as `part` containers; nested chapters link to `parent_part_id`.                                                                                              | Treat volumes as chapters or split PDF files.                                | Loss of book macro-structure.                                                            | Lead Architect           |
| 16  | **Ruling 10: Multilingual Heading Lexicons**        | APPROVED | Approved as written.                                                                                | Support multilingual keywords (Kapitel, Chapitre, Capítulo, Глава, 第X章).                                                                                                 | English-only extraction.                                                     | 0% detection on foreign-language uploads.                                                | Product / Localization   |
| 17  | **Ruling 11: Part Divider Page Isolation**          | APPROVED | Approved as written.                                                                                | Classify single-leaf part dividers as `part`; never treat as phantom chapters.                                                                                             | Merge part page into adjacent chapters.                                      | Corrupts chapter summaries with divider text.                                            | Content Architect        |
| 18  | **Ruling 12: Restarting Chapter Numbers**           | APPROVED | Approved as written.                                                                                | Preserve printed number in `display_number: "1"`, disambiguate `id`, sort monotonically.                                                                                   | Overwrite with synthetic sequential numbers.                                 | Mismatch between UI chapter numbers and printed page headings.                           | Full Technical Team      |

---

## 7. Target Metrics (Playbook Measures)

All metrics below are derived directly from the Chapter Extraction Playbook (`.user_uploaded/media_1795292743085_bd4d370e.md:35-43`). Baseline values reflect unmeasured or estimated performance observed in Phase 0:

| Measure                                                                         |      Starting Target [PROPOSED]      |      Definitional baseline (not measured)      | How It Gets Fixed                                   |
| :------------------------------------------------------------------------------ | :----------------------------------: | :--------------------------------------------: | :-------------------------------------------------- |
| **Silent-wrong rate**: auto-accepted documents with at least one wrong boundary |         $\le 1\%$ [PROPOSED]         | Unmeasured (no status/confidence gate existed) | Hard gate on locked test set of $\ge 300$ documents |
| **Auto-accept rate**: documents that need no human review                       |        $\ge 80\%$ [PROPOSED]         |          100% (all blindly accepted)           | Proposal, confirm after Phase 3 baseline            |
| **Error-detection recall**: wrong boundaries the system flags as uncertain      |        $\ge 95\%$ [PROPOSED]         |           0% (0 boundaries flagged)            | Proposal, confirm after baseline                    |
| **Boundary F1 at exact page ($t = 0$)**, all documents, before review           | Beat baseline every phase [PROPOSED] |      Unmeasured (regex coarse full page)       | The baseline sets the number                        |
| **p95 latency**, born-digital PDF up to 300 pages, no LLM call                  |     $\le 10\text{ s}$ [PROPOSED]     |                  NOT MEASURED                  | Proposal, confirm after Phase 7 profile             |
| **LLM calls per document**, average                                             |         $\le 1.5$ [PROPOSED]         |        0 (regex) / 1 (vision fallback)         | Proposal, confirm after baseline                    |
