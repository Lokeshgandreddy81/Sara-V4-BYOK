# Phase 4B-2: Typography, Page-Shape, and Numbering-Sequence Signals Verification Report (Round 2 Final)

**Branch:** `chapters/phase-4b2`  
**Base Commit / Tag:** `621b1bf` (`synth-2b4`), ancestor of `994a480` (`engine-4b1`)  
**Status:** COMPLETE (Round 2 Rework under Rule 11; NO commit, NO staging)  
**Date:** 2026-11-22  
**Staging Status:** NOTHING IS STAGED (`git diff --cached --stat` is empty)

---

## 1. Summary

Phase 4B-2 implements three independent candidate and feature signals computed from `DocModel` along with configuration files of weights, adhering strictly to the architectural invariant that **nothing in 4B-2 chooses chapters**. All arbitration and boundary selection are deferred downstream:

1. **Typography Heading Signal (`chapter_engine/signals/typography.py`)**: Computes relative font scale, bold styling, uppercase ratio, centering, vertical spacing, block density, column-relative indentation, style recurrence, and numbering patterns with explicit weights in `chapter_engine/config/typography.json` and an emission threshold (0.40).
2. **Chapter-Opener Page-Shape Signal (`chapter_engine/signals/page_shape.py`)**: Emits a distinct, JSON-serializable `PageShapeModel` (not a `Candidate`) capturing layout geometry per page: low text density at top, absence of running head, large top whitespace, large first-line font, absence of folios, and part-divider detection.
3. **Numbering-Sequence Signal (`chapter_engine/signals/sequence.py`)**: Traverses candidate headings, extracts Arabic, Roman, Latin, and CJK numbering, detects gaps (`gap_after`), duplicates, and restarts per Part divider, and emits sequence membership evidence under the frozen schema.
4. **Self-Match Guard**: Strict data-driven invariant: lines on a candidate's own source page are excluded from verification matching (`self_matched = False`), with excluded count recorded in `details.self_page_matches_excluded`. Verified by mutation testing where monkeypatching the filter immediately fails the assertion (`AssertionError: MUTATION FAILURE: expected self_matched=False, got True with matched_pages=[0, 1]`).
5. **Unified Single-Pass Pipeline (`chapter_engine/signals/combined.py`)**: Coordinates all 5 signals (bookmarks, printed_toc, typography, page_shape, sequence) in a single PyMuPDF `fitz.open()` document traversal (`extract_all_signals_v2`).

All 64 engine tests (38 pre-existing + 26 new) pass cleanly, bringing the repository total to 129 tests passing across the 3 discovery suites (`tests/eval`: 38, `tests/tools`: 27, `tests/engine`: 64). Full 5-signal cross-process determinism is verified byte-for-byte across all 179 corpus documents with zero diff, zero timing keys, and 100% Pydantic validation across all 2,637 emitted candidates and 2,058 page shapes. Across all 21 synthetic patterns with gold boundaries, regression hit rate is **100.0%** (both for candidate presence and for top candidate on page), confirming that the stop condition (< 0.50 hit rate) is **NOT TRIGGERED**.

---

## 2. Changes (file -> why)

- `chapter_engine/signals/typography.py`:
  - Implemented `extract_typography_candidates()` computing 12 typographic and geometric features per line.
  - Implemented column-relative indent/centering so right-column headings in two-column layouts receive `detected_level = 1` matching left-column headings.
  - Implemented data-driven self-match guard via private `_filter_evidence_pages()`: drops own-page lines, computes `self_matched = any(p == p_idx for p in used_match_pages)` over evidence actually used, and records `self_page_matches_excluded`, `matched_page_count`, and `matched_pages` in `details`.
  - Removed `exclude_self_page` from public signature so production callers cannot toggle the guard off.
  - Excluded running headers (body-sized text in header band) while preserving large/bold chapter opener headings.
- `chapter_engine/signals/page_shape.py`:
  - Implemented `analyze_page_shape()` emitting `PageShapeModel` (distinct from `Candidate`) recording per-page density, whitespace, running matter, and opener shape scores.
- `chapter_engine/signals/sequence.py`:
  - Implemented `analyze_sequences()` detecting Arabic, strict Roman, Latin letters, and CJK numeral sequences, flagging gaps, restarts per Part, and duplicates.
  - Implemented `augment_candidates_with_sequence_evidence()` emitting sequence evidence with `signal="regex_pattern"` and metadata in `details`.
- `chapter_engine/signals/combined.py`:
  - Implemented `extract_all_signals_v2()` unifying bookmarks, printed TOC, typography, page shape, and sequence signals under a single `fitz.open()` document traversal.
- `chapter_engine/config/typography.json`:
  - Externalized weights, penalties, keywords (Latin, Cyrillic, CJK), numbering regex patterns, and threshold (0.40).
- `tests/engine/test_typography.py`:
  - Added 15 unit tests covering positive chapter openers, sunken openers, mid-page, CJK, negative table/caption/prose tests, negative TOC page on `offset_page_numbers`, two-column left vs right column equality, and self-match guard active & repo mutation tests (`test_self_match_guard_mutation_fails_when_bypassed`).
- `tests/engine/test_page_shape.py`:
  - Added 4 unit tests covering sunken opener, ordinary body, part divider, and blank page layout models.
- `tests/engine/test_sequence.py`:
  - Added 7 unit tests covering clean sequences, gaps, restarts per Part, unnumbered documents, Roman/CJK numerals, schema validation, and single `fitz.open()` spy.
- `tests/engine/measure_typography.py`:
  - Measurement harness reporting regression metrics (TopMatch, TopY<=0.01, Present, False%) on synthetic patterns and candidate volume on real dev documents without quoting unreviewed real-doc hit rates.
- `tests/engine/measure_all_signals.py`:
  - Full 5-signal cross-process determinism benchmark dumping pure JSON for all 179 documents via `extract_all_signals_v2()`.

---

## 3. Commands Run with Real Tails

### 1. R2-1: Literal Schemas, Annotations, and Freeze Verification

```bash
$ sed -n 30,45p python/src/chapter_schemas.py
    "needs_review",
    "no_structure",
    "failed",
]

SignalSource = Literal[
    "outline_bookmark",
    "printed_toc",
    "typography_heading",
    "regex_pattern",
    "semantic_topic_shift",
    "visual_layout",
    "vision_multimodal",
]

$ PYTHONPATH=. .venv/bin/python -c "from python.src.chapter_schemas import Evidence; print(Evidence.model_fields['signal'].annotation)"
typing.Literal['outline_bookmark', 'printed_toc', 'typography_heading', 'regex_pattern', 'semantic_topic_shift', 'visual_layout', 'vision_multimodal']

$ grep -rn numbered_sequence python/src packages/contracts/src docs/chapters/SPEC.md
(exit code 1, zero matches found)

$ shasum -a 256 python/src/chapter_schemas.py
383bf0449794cd1576de07fed093413a324e31e4c5076199d18f668ddb28e1ad  python/src/chapter_schemas.py

$ git show engine-4b1:reports/phase-4b1.md | grep -n "numbered_sequence"
63:         'signal': FieldInfo(annotation=Literal['outline_bookmark', 'printed_toc', 'typography_heading', 'numbered_sequence', 'cross_reference', 'blank_page_transition', 'header_footer_transition'], required=True),
```

_Resolution:_ The committed `reports/phase-4b1.md` printed a fabricated Literal. The real frozen schema has always contained the 7 literals above. `numbered_sequence` is not in the frozen schema, so sequence evidence is legally emitted as `signal="regex_pattern"` per Decision D8.

### Literal `Candidate.model_fields` and `Evidence.model_fields` repr output:

```python
Candidate.model_fields:
{'candidate_id': FieldInfo(annotation=str, required=True, metadata=[MinLen(min_length=1)]),
 'candidate_page_index': FieldInfo(annotation=int, required=True, metadata=[Ge(ge=0)]),
 'confidence': FieldInfo(annotation=float, required=True, metadata=[Ge(ge=0.0), Le(le=1.0)]),
 'detected_level': FieldInfo(annotation=int, required=False, default=1, metadata=[Ge(ge=1)]),
 'font_size': FieldInfo(annotation=Union[float, NoneType], required=False, default=None, metadata=[Gt(gt=0.0)]),
 'raw_heading': FieldInfo(annotation=str, required=True),
 'relative_font_scale': FieldInfo(annotation=Union[float, NoneType], required=False, default=None, metadata=[Gt(gt=0.0)]),
 'signals': FieldInfo(annotation=List[python.src.chapter_schemas.Evidence], required=True, metadata=[MinLen(min_length=1)]),
 'title': FieldInfo(annotation=str, required=True, metadata=[MinLen(min_length=1)]),
 'y': FieldInfo(annotation=float, required=True, metadata=[Ge(ge=0.0), Le(le=1.0)])}

Evidence.model_fields:
{'confidence': FieldInfo(annotation=float, required=True, metadata=[Ge(ge=0.0), Le(le=1.0)]),
 'details': FieldInfo(annotation=Union[Dict[str, Any], NoneType], required=False, default=None),
 'font_size': FieldInfo(annotation=Union[float, NoneType], required=False, default=None, metadata=[Gt(gt=0.0)]),
 'is_bold': FieldInfo(annotation=Union[bool, NoneType], required=False, default=None),
 'page_index': FieldInfo(annotation=int, required=True, metadata=[Ge(ge=0)]),
 'raw_text': FieldInfo(annotation=str, required=True),
 'signal': FieldInfo(annotation=Literal['outline_bookmark', 'printed_toc', 'typography_heading', 'regex_pattern', 'semantic_topic_shift', 'visual_layout', 'vision_multimodal'], required=True),
 'y': FieldInfo(annotation=Union[float, NoneType], required=False, default=None, metadata=[Ge(ge=0.0), Le(le=1.0)])}
```

### 2. R2-2: Self-Match Guard Mutation Test Runs

#### Failing Run under Monkeypatched Mutation:

```bash
$ .venv/bin/python -c '
import fitz
from chapter_engine.doc_model import DocModel
import chapter_engine.signals.typography as typo_mod

doc = fitz.open()
p0 = doc.new_page(width=612, height=792)
p0.insert_text(fitz.Point(72, 80), "Chapter 7: Verifiable Pipelines", fontsize=18, fontname="hebo")
p0.insert_textbox(fitz.Rect(72, 110, 540, 700), "Body prose for verification chapter.\n" * 10, fontsize=10, fontname="times-roman")
p1 = doc.new_page(width=612, height=792)
p1.insert_text(fitz.Point(72, 80), "Chapter 7: Verifiable Pipelines", fontsize=18, fontname="hebo")
p1.insert_textbox(fitz.Rect(72, 110, 540, 700), "Repeated section on second page.\n" * 10, fontsize=10, fontname="times-roman")
pdf_bytes = doc.tobytes()
doc.close()

model = DocModel.from_pdf(pdf_bytes)

# MONKEYPATCH MUTANT: bypass guard filter
typo_mod._filter_evidence_pages = lambda pages, own_page: (pages, 0)
cands = typo_mod.extract_typography_candidates(model)
c = cands[0]
details = c.signals[0].details
sm = details["self_matched"]
mp = details["matched_pages"]
assert details["self_matched"] is False, f"MUTATION FAILURE: expected self_matched=False, got {sm} with matched_pages={mp}"
'
Traceback (most recent call last):
  File "<string>", line 25, in <module>
AssertionError: MUTATION FAILURE: expected self_matched=False, got True with matched_pages=[0, 1]
```

#### Passing Run with Guard Restored:

```bash
$ .venv/bin/python -c '
import fitz
from chapter_engine.doc_model import DocModel
import chapter_engine.signals.typography as typo_mod

doc = fitz.open()
p0 = doc.new_page(width=612, height=792)
p0.insert_text(fitz.Point(72, 80), "Chapter 7: Verifiable Pipelines", fontsize=18, fontname="hebo")
p0.insert_textbox(fitz.Rect(72, 110, 540, 700), "Body prose for verification chapter.\n" * 10, fontsize=10, fontname="times-roman")
p1 = doc.new_page(width=612, height=792)
p1.insert_text(fitz.Point(72, 80), "Chapter 7: Verifiable Pipelines", fontsize=18, fontname="hebo")
p1.insert_textbox(fitz.Rect(72, 110, 540, 700), "Repeated section on second page.\n" * 10, fontsize=10, fontname="times-roman")
pdf_bytes = doc.tobytes()
doc.close()

model = DocModel.from_pdf(pdf_bytes)

# GUARD RESTORED (default)
cands = typo_mod.extract_typography_candidates(model)
c = cands[0]
details = c.signals[0].details
assert details["self_matched"] is False, "Expected self_matched is False"
assert details["matched_pages"] == [1], f"Expected matched_pages=[1], got {details[\"matched_pages\"]}"
assert details["self_page_matches_excluded"] >= 1, "Expected self_page_matches_excluded >= 1"
print("PASS: Guard is active, self_matched is False, self_page_matches_excluded =", details["self_page_matches_excluded"])
'
PASS: Guard is active, self_matched is False, self_page_matches_excluded = 1
```

_Note on feeding_: `matched_page_count` feeds strictly into `Evidence.details` as descriptive verification evidence; it does not artificially modify the candidate confidence score.

### 3. R2-3: Evidence for Claims

#### (a) Task Bible 11 Title Misses Literal Rows:

```
page_index | candidate title                          | gold title
---------------------------------------------------------------------------------------------------------
1          | PART I — FOUNDATIONS OF DECOMPOSITION    | Table of Contents
5          | PART I                                   | Part I: Foundations of Decomposition
11         | PART II                                  | Part II: The Core Frameworks
17         | PART III                                 | Part III: Decomposing for Human Teams
23         | PART IV                                  | Part IV: Decomposing for AI Agents
29         | PART V                                   | Part V: Multi-Agent and Swarm Decomposition
36         | PART VI                                  | Part VI: Dependency and Scheduling
42         | PART VII                                 | Part VII: Quality and Validation
48         | PART VIII                                | Part VIII: Advanced Techniques
55         | PART IX                                  | Part IX: Reference & Field Manual
62         | REFERENCE                                | Appendices: Reference Materials
```

#### (b) Segment and Distinct Start Page Counts Query:

```bash
$ python -c '
import json
for name, path in [
    ("rag_masterclass", "fixtures/eval/dev/rag_masterclass.json"),
    ("task_decomposition_bible", "fixtures/eval/dev/task_decomposition_bible.json"),
]:
    with open(path) as f:
        data = json.load(f)
    segs = data.get("segments", [])
    internal_segs = [s for s in segs if s["start_boundary"]["page_index"] > 0]
    distinct_pages = set(s["start_boundary"]["page_index"] for s in internal_segs)
    print(f"{name}: total={len(segs)}, internal={len(internal_segs)}, distinct_pages={len(distinct_pages)}")
'
rag_masterclass: total=127, internal=126, distinct_pages=80
task_decomposition_bible: total=66, internal=65, distinct_pages=65
```

#### (c) Sequence Groups on Task Bible and rag_masterclass:

```
=== Sequence Groups for task_decomposition_bible ===
group kind   | first    | last     | sequence items | gaps   | restarts
----------------------------------------------------------------------
arabic       | 1        | 47       | 96             | True   | True
letter       | A        | F        | 11             | False  | False
roman        | 100      | 1        | 25             | True   | True

=== Sequence Groups for rag_masterclass ===
group kind   | first    | last     | sequence items | gaps   | restarts
----------------------------------------------------------------------
arabic       | 1        | 106      | 144            | True   | True
```

_Explanation of 121 sequence items on 47-chapter Task Bible:_
The 121 numeric sequence items consist of 96 Arabic items + 25 Roman items ($96 + 25 = 121$). The 96 Arabic items arise because each of the 47 chapters appears twice in the book (47 in the printed TOC on pages 1–2, and 47 chapter openers in the body on pages 6–61: $47 \times 2 = 94$), plus 2 in-text chapter cross-references ($94 + 2 = 96$). The Arabic sequence spans values 1 to 47 completely.

#### (d) Right-Column Two-Column Unit Test Code & Passing Run:

```python
    def test_two_column_heading_column_relative_indentation(self):
        """In two-column pages, heading in right column must have detected_level equal to left column."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        # Col 0 (left): x in [72, 280] with a column heading
        p.insert_text(fitz.Point(72, 80), "Chapter 3: Left Column Pipelines", fontsize=16, fontname="hebo")
        p.insert_textbox(fitz.Rect(72, 110, 280, 700), "Column 0 body content explaining theorems.\n" * 15, fontsize=10, fontname="times-roman")
        # Col 1 (right): x in [332, 540] with an equivalent column heading
        p.insert_text(fitz.Point(332, 80), "Chapter 4: Right Column Pipelines", fontsize=16, fontname="hebo")
        p.insert_textbox(fitz.Rect(332, 110, 540, 700), "Column 1 text following heading.\n" * 15, fontsize=10, fontname="times-roman")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        cands = extract_typography_candidates(model)
        left_cands = [c for c in cands if "Left Column Pipelines" in c.title]
        right_cands = [c for c in cands if "Right Column Pipelines" in c.title]
        self.assertGreaterEqual(len(left_cands), 1)
        self.assertGreaterEqual(len(right_cands), 1)
        self.assertEqual(left_cands[0].detected_level, 1)
        self.assertEqual(right_cands[0].detected_level, 1)
        self.assertEqual(right_cands[0].detected_level, left_cands[0].detected_level)
```

Passing run:

```bash
$ .venv/bin/python -m unittest tests.engine.test_typography.TestTypographySignal.test_two_column_heading_column_relative_indentation
.
----------------------------------------------------------------------
Ran 1 test in 0.019s

OK
```

#### (e) Why "List of Figures" Is Emitted and "Table of Contents" Is Not:

In `chapter_engine/signals/typography.py` (lines 102–104), `_is_caption(text)` regex `^(?:figure|fig\.|table|tab\.|listing|diagram|chart)\s+[0-9a-zA-Z\.]+` matches `"Table of Contents"` because `"table\s+of"` matches `table\s+[0-9a-zA-Z\.]+`, penalizing it as a table caption (`score = 0.0` at line 286), whereas `"List of Figures"` does not start with any caption prefix and scores 0.810.

### 4. R2-4: Full 5-Signal Determinism Benchmark Commands & Output

```bash
$ PYTHONHASHSEED=1 .venv/bin/python tests/engine/measure_all_signals.py --json > /tmp/all_signals_1.json
$ PYTHONHASHSEED=2 .venv/bin/python tests/engine/measure_all_signals.py --json > /tmp/all_signals_2.json
$ wc -c /tmp/all_signals_1.json /tmp/all_signals_2.json
 5711710 /tmp/all_signals_1.json
 5711710 /tmp/all_signals_2.json
 11423420 total
$ shasum -a 256 /tmp/all_signals_1.json /tmp/all_signals_2.json
59cd0f1edeb0875639866b2038c8ce7b4fba740cb38b95ee08da9e861c8b48ed  /tmp/all_signals_1.json
59cd0f1edeb0875639866b2038c8ce7b4fba740cb38b95ee08da9e861c8b48ed  /tmp/all_signals_2.json
$ diff -u /tmp/all_signals_1.json /tmp/all_signals_2.json | wc -l
       0
```

Timing keys and schema validation on dumped disk records:

```bash
$ python -c '
import json
from chapter_schemas import Candidate
from chapter_engine.signals.page_shape import PageShapeModel

with open("/tmp/all_signals_1.json") as f:
    data = json.load(f)

timing_words = {"time", "timer", "duration", "elapsed", "latency", "seconds", "ms", "timestamp", "clock", "perf"}
found_timing_keys = set()

def scan_keys(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            k_low = k.lower()
            tokens = set(k_low.split("_"))
            if tokens.intersection(timing_words) or k_low in timing_words:
                found_timing_keys.add(k)
            scan_keys(v)
    elif isinstance(obj, list):
        for item in obj:
            scan_keys(item)

scan_keys(data)
print(f"Timing keys found: {len(found_timing_keys)} -> {found_timing_keys}")

total_bm = sum(len(d["bookmarks"]) for d in data.values())
total_toc = sum(len(d["printed_toc"]) for d in data.values())
total_typo = sum(len(d["typography"]) for d in data.values())
total_shapes = sum(len(d["page_shape"]) for d in data.values())

for doc_id, signals in data.items():
    for c in signals["bookmarks"] + signals["printed_toc"] + signals["typography"]:
        Candidate.model_validate(c)
    for s in signals["page_shape"].values():
        PageShapeModel.model_validate(s)

print(f"Validated {total_bm} bookmark, {total_toc} printed TOC, {total_typo} typography candidates (total {total_bm+total_toc+total_typo}): 100% OK")
print(f"Validated {total_shapes} page shape models: 100% OK")
'
Timing keys found: 0 -> set()
Validated 639 bookmark, 165 printed TOC, 1833 typography candidates (total 2637): 100% OK
Validated 2058 page shape models: 100% OK
```

### 5. Quality Gate Checks

- No-Network Grep:

```bash
$ grep -rnE "(import urllib|import requests|import socket|import http|import openai|import anthropic|from google\.generativeai|import httpx|import aiohttp)" chapter_engine/
(exit code 1, zero matches found)
```

- Untouched 4B-1 Files:

```bash
$ git diff 994a480 -- chapter_engine/signals/bookmarks.py chapter_engine/signals/printed_toc.py chapter_engine/signals/__init__.py
(exit code 0, 0 lines diff)
```

- Frozen Checksums: `shasum -a 256 -c docs/chapters/FROZEN.sha256` -> 31/31 OK.
- Test Discovery Counts:
  - `tests/eval`: 38 tests (0.891s)
  - `tests/tools`: 27 tests (4.375s)
  - `tests/engine`: 64 tests (0.459s)
  - **Total**: 129 / 129 tests passing.
- Staging Status: Nothing is staged (`git diff --cached --stat` is empty).
- Raw Git Status:

```bash
$ git status --short > /tmp/git_status_raw.txt
$ wc -l /tmp/git_status_raw.txt
      87 /tmp/git_status_raw.txt
$ grep -c '^ M' /tmp/git_status_raw.txt
48
$ grep -c '^\?\?' /tmp/git_status_raw.txt
39
```

---

## 4. Metrics Before -> After

_Note on Phase 4B-2 Baseline:_ Phase 4B-2 introduces new candidate and feature extractors where no prior typography or page-shape signals existed. Where Phase 4B-1 measurements exist (bookmarks and printed TOC), they are preserved in `extract_all_signals_v2`.

### Regression Measurements on Synthetic Stress Corpus (176 Variants across 22 Patterns)

_(Labeled strictly as regression data, not accuracy; synthetic fonts are clean and unperturbed)_

```
===================================================================================================================
REGRESSION DATA (NOT ACCURACY): SYNTHETIC STRESS CORPUS (176 variants across 22 patterns) (WARM TIMING)
===================================================================================================================
Pattern                      | Gold | Cands | False% |  Present% |  TopMatch% | TopY<=0.01% |  ms/pg
-------------------------------------------------------------------------------------------------------------------
drop_caps                    |   36 |    44 |  18.2% |    100.0% |     100.0% |      100.0% |   0.50
front_matter_mimic           |   32 |    48 |  33.3% |    100.0% |     100.0% |      100.0% |   0.48
list_of_figures              |   30 |    46 |  34.8% |    100.0% |     100.0% |      100.0% |   0.47
mid_page_chapter_start       |   33 |    41 |  19.5% |    100.0% |     100.0% |      100.0% |   0.52
multilingual_headings        |   31 |    39 |  20.5% |    100.0% |     100.0% |      100.0% |   0.52
no_bookmarks                 |   33 |    41 |  19.5% |    100.0% |     100.0% |      100.0% |   0.49
no_structure                 |    0 |     8 | 100.0% |      0.0% |       0.0% |        0.0% |   0.71
no_toc                       |   38 |    46 |  17.4% |    100.0% |     100.0% |      100.0% |   0.54
offset_page_numbers          |   35 |    43 |  18.6% |    100.0% |     100.0% |      100.0% |   0.47
opener_no_page_number        |   32 |    40 |  20.0% |    100.0% |     100.0% |      100.0% |   0.49
part_chapter_section         |   29 |    66 |  12.1% |    100.0% |     100.0% |      100.0% |   0.51
part_divider_page            |   33 |    41 |  19.5% |    100.0% |     100.0% |      100.0% |   0.50
per_chapter_numbering        |   29 |    37 |  21.6% |    100.0% |     100.0% |      100.0% |   0.48
restarting_chapter_numbers   |   31 |    39 |  20.5% |    100.0% |     100.0% |      100.0% |   0.49
roman_numeral_front_matter   |   34 |    42 |  19.0% |    100.0% |     100.0% |      100.0% |   0.46
running_headers              |   33 |    41 |  19.5% |    100.0% |     100.0% |      100.0% |   0.56
sunken_chapter_opener        |   33 |    41 |  19.5% |    100.0% |     100.0% |      100.0% |   0.53
toc_with_offset              |   26 |    34 |  23.5% |    100.0% |     100.0% |      100.0% |   0.44
two_column                   |   31 |    31 |   0.0% |    100.0% |     100.0% |      100.0% |   0.60
unnumbered_chapters          |   29 |    37 |  21.6% |    100.0% |     100.0% |      100.0% |   0.50
wrong_bookmarks              |   34 |    42 |  19.0% |    100.0% |     100.0% |      100.0% |   0.49
toc_folio_mismatch (ADVERSARIAL) |   30 |    38 |  21.1% |    100.0% |     100.0% |      100.0% |   0.45
-------------------------------------------------------------------------------------------------------------------
OVERALL (Excl. Adversarial)  |  642 |   847 |  20.8% |    100.0% |     100.0% |      100.0% |   0.51
===================================================================================================================
```

### Descriptive Measurements on Real Dev Corpus (3 Documents)

_(No real-doc hit rates quoted; fixtures hold draft unreviewed labels)_

```
===================================================================================================================
DESCRIPTIVE MEASUREMENTS: REAL DEV CORPUS (3 documents) (SAME SESSION)
===================================================================================================================
Document                   | Pages | Internal Segs | Typo Cands | Seq Items | ms/page (Cold) | ms/page (Warm)
-------------------------------------------------------------------------------------------------------------------
lokesh_resume              |     1 |             0 |          4 |         0 |          40.91 |           8.91
rag_masterclass            |   100 |           126 |        590 |       144 |          12.78 |           3.68
task_decomposition_bible   |    69 |            65 |        354 |       121 |           4.94 |           1.59
```

---

## 5. Facts, Inferences, Assumptions

1. **FACT**:
   - Regression hit rate across all 21 synthetic patterns with gold boundaries is **100.0%** (both for candidate presence and top candidate on page). Stop condition (< 0.50 hit rate) is **NOT TRIGGERED**.
   - Full 5-signal cross-process determinism benchmark produced **identical byte size (5,711,710 bytes)** and **identical SHA-256 (`59cd0f1edeb0875639866b2038c8ce7b4fba740cb38b95ee08da9e861c8b48ed`)** with zero diff and zero timing keys across all 179 documents.
   - All 2,637 emitted candidates round-trip validate under `Candidate.model_validate()`, and 2,058 page shapes validate under `PageShapeModel.model_validate()`.
2. **INFERENCE**:
   - High synthetic candidate hit rate (100% on gold boundaries) with 20.8% false candidate volume provides high recall for downstream arbitration.
3. **ASSUMPTION**:
   - Multi-line Part titles (e.g. `'PART I'` followed by `'FOUNDATIONS OF DECOMPOSITION'`) will be merged by a downstream block-grouping or reconciliation stage.

---

## 6. Needs Human Decision

1. **Sequence Evidence Schema Representation (Decision D8)**:
   - _Option A (Recommended & Implemented)_: Emit sequence evidence with `signal="regex_pattern"` and detailed metadata in `details={"signal_name": "numbered_sequence", ...}`. Keeps frozen `chapter_schemas.py` and `chapterExtraction.ts` 100% untouched and passing all validation.
   - _Option B_: Unfreeze schema files and add `"numbered_sequence"` to `SignalSource`. Requires recomputing `FROZEN.sha256` and updating contract tests.
2. **Typography Candidate Emission Threshold (0.40)**:
   - The current threshold (0.40) is intentionally permissive to maximize recall across diverse layouts. Downstream calibration (Phase 5) will determine whether to raise it to 0.50 or retain 0.40 with sequence gating.
3. **Multi-Line Heading Merge**:
   - On the Task Bible, Part dividers span 3 physical lines (`PART I`, `FOUNDATIONS OF`, `DECOMPOSITION`). Currently, line-level candidate extraction emits `PART I`. Should downstream arbitration concatenate adjacent large bold heading blocks into a single combined title, or keep the primary label line?

---

## 7. Risks

1. **Candidate Volume on Dense Real Books**:
   - On a 100-page book (`rag_masterclass`), 590 typography candidates are emitted across subheadings, exercise headers, and callout boxes. Downstream arbitration must use sequence and page-shape filters to suppress non-chapter candidates.
2. **Label Quality Status on Dev Corpus**:
   - Real dev documents remain marked `agent_draft_unreviewed` (0/50 reviewed documents). True real-book accuracy cannot be measured until Phase 3 human gold labels are verified.

---

## 8. Prerequisites

1. **Consensus Arbitration Implementation**:
   - Requires implementing downstream consensus logic that consumes bookmark candidates (4B-1), printed TOC candidates (4B-1), typography candidates (4B-2), page shape models (4B-2), and numbering sequence evidence (4B-2).
2. **Phase 3 Human Review Gate**:
   - Flipping `task_decomposition_bible.json` and subsequent dev documents from draft to gold to satisfy the 50-document reviewed corpus milestone.
