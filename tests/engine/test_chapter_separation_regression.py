"""
tests/engine/test_chapter_separation_regression.py

Regression fixtures for chapter over-splitting (Phase 0 baseline):
1. Multi-line cover page (title + subtitle + blurb + lowercase continuation
   "to designing the loops...") should collapse into at most one Front Matter
   entry rather than emitting one chapter per styled cover line.
2. Sentence-fragment lines (ending in '.', ',', ';', or starting with lowercase
   continuations) must never become chapter headings.
3. Dense single-page subheadings (< 200 words each) inside body chapters must
   not inflate top-level chapters.
4. Embedded PDF bookmarks remain authoritative when present.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path
from typing import List, Optional, Tuple

import fitz

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO_ROOT))
sys.path.insert(0, str(REPO_ROOT / "python" / "src"))

from chapter_engine.reconciliation import extract_chapters
from python.src.chapter_schemas import ExtractionResult


def _make_pdf(
    pages_spec: List[List[Tuple[str, float, float, str]]],
    toc: Optional[List[List[object]]] = None,
) -> bytes:
    """
    pages_spec: list of pages, each a list of (text, fontsize, y_pt, fontname)
    """
    doc = fitz.open()
    for lines in pages_spec:
        page = doc.new_page(width=612, height=792)
        for text, fontsize, y_pt, fontname in lines:
            page.insert_text((72, y_pt), text, fontsize=fontsize, fontname=fontname)
    if toc:
        doc.set_toc(toc)
    data = doc.tobytes()
    doc.close()
    return data


def _filler_lines(prefix: str, start_y: float, count: int = 8) -> List[Tuple[str, float, float, str]]:
    lines: List[Tuple[str, float, float, str]] = []
    for idx in range(count):
        text = (
            f"{prefix} paragraph {idx + 1} explains concrete system invariants, state "
            f"transitions, failure modes, and operational trade-offs in steady prose."
        )
        lines.append((text, 10.5, start_y + idx * 18, "helv"))
    return lines


def build_oversplit_book_pdf(with_bookmarks: bool = False) -> bytes:
    """
    Builds a realistic multi-page book PDF that triggers over-splitting:
    - Page 1 (idx 0): Multi-line styled cover (title, subtitle, blurb, lowercase continuation)
    - Page 2 (idx 1): Preface
    - Pages 3-4 (idx 2-3): Chapter 1 with dense single-page subheadings (< 200 words each)
    - Pages 5-6 (idx 4-5): Chapter 2 with dense single-page subheadings (< 200 words each)
    - Pages 7-8 (idx 6-7): Chapter 3 clean body
    """
    cover_page = [
        ("BUILDING RELIABLE AGENTS", 24, 140, "hebo"),
        ("A Practical Field Guide to Production Loops", 18, 195, "hebo"),
        ("From prompt architecture and tool routing,", 14, 260, "hebo"),
        ("to designing the loops that recover gracefully.", 14, 290, "hebo"),
        ("Includes real-world case studies and failure postmortems.", 13, 340, "hebo"),
        ("SECOND EDITION", 15, 420, "hebo"),
    ]

    preface_page = [
        ("Preface", 18, 100, "hebo"),
        *_filler_lines("Preface context on why agent reliability matters", 150, count=12),
    ]

    ch1_page1 = [
        ("Chapter 1: Agent Loop Architecture", 20, 95, "hebo"),
        *_filler_lines("Chapter 1 opening overview", 140, count=6),
        ("Core State Machine", 13.5, 275, "hebo"),
        ("Short note on states and transitions.", 10.5, 300, "helv"),
        ("Tool Dispatch Contract", 13.5, 355, "hebo"),
        ("Short note on schema validation and retries.", 10.5, 380, "helv"),
        ("Context Window Budgeting", 13.5, 435, "hebo"),
        ("Short note on compaction and pruning.", 10.5, 460, "helv"),
        ("Error Recovery Paths", 13.5, 515, "hebo"),
        ("Short note on bounded retries and fallbacks.", 10.5, 540, "helv"),
    ]
    ch1_page2 = _filler_lines("Chapter 1 deep dive continuation", 95, count=18)

    ch2_page1 = [
        ("Chapter 2: Memory and Grounding", 20, 95, "hebo"),
        *_filler_lines("Chapter 2 opening overview", 140, count=6),
        ("Episodic Recall", 13.5, 275, "hebo"),
        ("Short note on episodic summaries.", 10.5, 300, "helv"),
        ("Retrieval Ranking", 13.5, 355, "hebo"),
        ("Short note on hybrid lexical and semantic scores.", 10.5, 380, "helv"),
        ("Citation Verification", 13.5, 435, "hebo"),
        ("Short note on verifying claims against primary sources.", 10.5, 460, "helv"),
    ]
    ch2_page2 = _filler_lines("Chapter 2 deep dive continuation", 95, count=18)

    ch3_page1 = [
        ("Chapter 3: Evaluation and Observability", 20, 95, "hebo"),
        *_filler_lines("Chapter 3 opening overview", 140, count=16),
    ]
    ch3_page2 = _filler_lines("Chapter 3 conclusion and metrics", 95, count=18)

    pages = [
        cover_page,
        preface_page,
        ch1_page1,
        ch1_page2,
        ch2_page1,
        ch2_page2,
        ch3_page1,
        ch3_page2,
    ]
    toc = (
        [
            [1, "Preface", 2],
            [1, "Chapter 1: Agent Loop Architecture", 3],
            [1, "Chapter 2: Memory and Grounding", 5],
            [1, "Chapter 3: Evaluation and Observability", 7],
        ]
        if with_bookmarks
        else None
    )
    return _make_pdf(pages, toc=toc)


class TestChapterSeparationRegression(unittest.TestCase):
    def test_multiline_cover_and_dense_subheadings_do_not_oversplit(self) -> None:
        pdf_bytes = build_oversplit_book_pdf(with_bookmarks=False)
        result = extract_chapters(pdf_bytes)
        ExtractionResult.model_validate(result.model_dump())

        # Cover page (page 1) must collapse into at most one Front Matter entry
        page1_segments = [s for s in result.segments if s.start_page == 1]
        self.assertLessEqual(
            len(page1_segments),
            1,
            f"Cover page over-split into {len(page1_segments)} segments: "
            f"{[(s.title, s.segment_type, s.start_page) for s in page1_segments]}",
        )

        # Sentence fragments and lowercase continuations must never appear as headings
        for seg in result.segments:
            title = seg.title.strip()
            self.assertFalse(
                title.startswith("to designing"),
                f"Lowercase continuation emitted as segment: {title!r}",
            )
            self.assertFalse(
                title.endswith((".", ",", ";")),
                f"Sentence fragment ending in punctuation emitted as segment: {title!r}",
            )

        # Top-level chapters should reflect the 3 real chapters, not dense single-page subheadings
        chapters = [s for s in result.segments if s.segment_type == "chapter"]
        self.assertEqual(
            len(chapters),
            3,
            f"Expected 3 top-level chapters, got {len(chapters)}: "
            f"{[(s.title, s.start_page, s.end_page, s.word_count) for s in chapters]}",
        )
        self.assertEqual(
            [c.title for c in chapters],
            [
                "Chapter 1: Agent Loop Architecture",
                "Chapter 2: Memory and Grounding",
                "Chapter 3: Evaluation and Observability",
            ],
        )

    def test_bookmarks_remain_authoritative_over_dense_subheadings(self) -> None:
        pdf_bytes = build_oversplit_book_pdf(with_bookmarks=True)
        result = extract_chapters(pdf_bytes)
        ExtractionResult.model_validate(result.model_dump())

        chapters = [s for s in result.segments if s.segment_type == "chapter"]
        self.assertEqual(len(chapters), 3)
        self.assertEqual(
            [c.title for c in chapters],
            [
                "Chapter 1: Agent Loop Architecture",
                "Chapter 2: Memory and Grounding",
                "Chapter 3: Evaluation and Observability",
            ],
        )


if __name__ == "__main__":
    unittest.main()
