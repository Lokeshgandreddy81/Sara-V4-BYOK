"""
tests/engine/test_reconciliation.py

Unit, invariant, mutation-target, single-parse, and synthetic-corpus tests for
Phase 5A reconciliation (chapter_engine/reconciliation/).
"""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import fitz

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO_ROOT))
sys.path.insert(0, str(REPO_ROOT / "python" / "src"))

from chapter_engine.doc_model import DocModel, EngineLine, EnginePage, NormalizedBBox, PageQuality
from chapter_engine.headers_footers import HeaderFooterModel
from chapter_engine.page_map import PageMapModel
from chapter_engine.reconciliation import (
    AlignedEntry,
    ResolvedEntry,
    align_toc_to_pages,
    build_extraction_result,
    check_boundary_consistency,
    compute_boundary_confidence,
    compute_document_confidence,
    extract_chapters,
    load_reconciliation_config,
    reconcile_signals,
    resolve_structural_levels,
    run_verification_cascade,
    targeted_gap_search,
)
from chapter_engine.reconciliation.cascade import (
    CascadeOutput,
    VerificationMatch,
    verify_candidate_at_target_page,
)
from chapter_engine.reconciliation.gating import _build_aligned_from_bookmarks
from python.src.chapter_schemas import Candidate, Evidence, ExtractionResult, Y_TOLERANCE


def _make_pdf_bytes(pages_spec, toc=None) -> bytes:
    """
    pages_spec: list of list of (text, fontsize, y_pt)
    toc: optional fitz set_toc list [[lvl, title, page_1based], ...]
    """
    doc = fitz.open()
    for lines in pages_spec:
        page = doc.new_page(width=612, height=792)
        for text, fontsize, y_pt in lines:
            page.insert_text((72, y_pt), text, fontsize=fontsize)
    if toc:
        doc.set_toc(toc)
    data = doc.tobytes()
    doc.close()
    return data


class TestPhase5AReconciliation(unittest.TestCase):
    def test_part_container_boundary_encloses_all_child_chapters(self) -> None:
        pdf_bytes = _make_pdf_bytes(
            [
                [
                    ("Part I: Foundations", 20, 120),
                    ("The part introduction frames the following material with historical context and an overview of the central ideas.", 11, 180),
                    ("This section introduces the core themes and terminology that readers need before they explore the chapters.", 11, 220),
                    ("It provides context for the following material and explains how the ideas connect across this part.", 11, 260),
                    ("These concepts continue through the complete part and prepare readers for the detailed technical discussions.", 11, 300),
                ],
                [("Chapter 1: Core Systems", 18, 100), ("Core systems content explains the foundation.", 11, 150)],
                [("Chapter 2: Distributed Systems", 18, 100), ("Distributed systems content extends the foundation.", 11, 150)],
                [("Chapter 3: Operations", 18, 100), ("Operations content concludes the part.", 11, 150)],
                [("Appendix A: Reference", 18, 100), ("Reference material follows the part.", 11, 150)],
            ],
            toc=[
                [1, "Part I: Foundations", 1],
                [2, "Chapter 1: Core Systems", 2],
                [2, "Chapter 2: Distributed Systems", 3],
                [2, "Chapter 3: Operations", 4],
                [1, "Appendix A: Reference", 5],
            ],
        )

        result = extract_chapters(pdf_bytes)
        part = next(segment for segment in result.segments if segment.segment_type == "part")
        children = [segment for segment in result.segments if segment.parent_part_id == part.id]
        appendix = next(segment for segment in result.segments if segment.title.startswith("Appendix A"))

        self.assertEqual(len(children), 3)
        self.assertEqual(part.start_boundary.page_index, 0)
        self.assertEqual(part.end_boundary.page_index, appendix.start_boundary.page_index)
        self.assertAlmostEqual(part.end_boundary.y, appendix.start_boundary.y, places=4)

    def test_part_divider_boundary_is_isolated_to_its_page(self) -> None:
        pdf_bytes = _make_pdf_bytes(
            [
                [("Chapter 1: Opening", 18, 100), ("Opening chapter content fills the page.", 11, 150)],
                [("Part II: Advanced Topics", 22, 400)],
                [("Chapter 2: Advanced Systems", 18, 100), ("Advanced chapter content follows the divider.", 11, 150)],
                [("Chapter 3: Closing", 18, 100), ("Closing chapter content concludes the book.", 11, 150)],
            ],
            toc=[
                [1, "Chapter 1: Opening", 1],
                [1, "Part II: Advanced Topics", 2],
                [2, "Chapter 2: Advanced Systems", 3],
                [1, "Chapter 3: Closing", 4],
            ],
        )

        result = extract_chapters(pdf_bytes)
        part = next(segment for segment in result.segments if segment.segment_type == "part")
        child = next(segment for segment in result.segments if segment.parent_part_id == part.id)

        self.assertEqual(part.start_boundary.page_index, 1)
        self.assertAlmostEqual(part.start_boundary.y, 0.0, places=4)
        self.assertEqual(part.end_boundary.page_index, 1)
        self.assertAlmostEqual(part.end_boundary.y, 1.0, places=4)
        self.assertEqual(child.start_boundary.page_index, 2)

    def test_short_technical_gate_report_is_not_misclassified_as_chapters(self) -> None:
        doc = fitz.open()
        page_one = doc.new_page(width=612, height=792)
        page_one.insert_text((72, 90), "Evaluator Gate Phase 4", fontsize=22, fontname="hebo")
        page_one.insert_text((72, 145), "CRITIC LOOP — EXECUTION ARCHITECTURE", fontsize=17, fontname="hebo")
        for index, title in enumerate(
            [
                "1 INVOCATION",
                "2 ENVIRONMENT CHECK",
                "3 LINT GATE",
                "4 TYPE-CHECK GATE",
                "5 TEST GATE",
                "6 BRANCH DECISION",
            ]
        ):
            page_one.insert_text((72, 205 + index * 70), title, fontsize=15, fontname="hebo")
        page_one.insert_text((72, 650), "95 return", fontsize=11)
        page_one.insert_text((72, 670), "104 return", fontsize=11)

        page_two = doc.new_page(width=612, height=792)
        page_two.insert_text((72, 100), "EXIT CONTRACT", fontsize=17, fontname="hebo")
        page_two.insert_text((72, 145), "Run Lint || Exit", fontsize=13)
        page_two.insert_text((72, 180), "Run Typecheck || Exit", fontsize=13)
        page_two.insert_text((72, 215), "Run Tests || Exit", fontsize=13)
        for _ in range(6):
            doc.new_page(width=612, height=792)
        doc.set_toc(
            [
                [1, "95 return", 1],
                [1, "104 return", 1],
                [1, "113 return", 1],
                [1, "128 return", 1],
                [1, "152 return", 1],
                [1, "161 return", 2],
                [1, "168 Run Lint || Exit", 2],
                [1, "169 Run Typecheck || Exit", 2],
                [1, "170 Run Tests || Exit", 2],
            ]
        )
        pdf_bytes = doc.tobytes()
        doc.close()

        result = extract_chapters(pdf_bytes)

        self.assertEqual(
            result.status,
            "no_structure",
            f"status={result.status} flags={result.flags} signals={result.signals_used} "
            f"segments={[(s.title, s.segment_type, s.start_page) for s in result.segments]} error={result.error}",
        )
        self.assertEqual(result.segments, [])
        self.assertTrue(result.uncertain_boundaries or "UNVERIFIED_BOUNDARY" in result.flags)
        self.assertLess(result.confidence, result.thresholds.auto_accept)

    def test_explicit_chapter_labels_preserve_short_book_structure_despite_numbering_gap(self) -> None:
        pdf_bytes = _make_pdf_bytes(
            [
                [("A Short Book", 22, 120)],
                [("Chapter 95: Opening", 18, 100), ("Chapter body text.", 11, 160)],
                [("Chapter content continues.", 11, 120)],
                [("Chapter 104: Continuation", 18, 100), ("More chapter body text.", 11, 160)],
            ],
            toc=[
                [1, "Chapter 95: Opening", 2],
                [1, "Chapter 104: Continuation", 4],
            ],
        )

        result = extract_chapters(pdf_bytes)

        self.assertNotEqual(result.status, "no_structure", result.flags)
        self.assertTrue(any(segment.segment_type == "chapter" for segment in result.segments))

    def test_targeted_gap_search_respects_per_gap_candidate_limit(self) -> None:
        pages = [
            [(f"{page_number} Candidate Heading", 16, 100), ("Body text for this page.", 11, 150)]
            for page_number in range(1, 7)
        ]
        doc_model = DocModel.from_pdf(_make_pdf_bytes(pages), force_reparse=True)

        found = targeted_gap_search(
            doc_model,
            gap_windows=[(0, doc_model.total_pages)],
            existing_pages=set(),
            toc_pages=set(),
            config={"consistency": {"max_candidates_per_gap": 3}},
        )

        self.assertEqual(len(found), 3)
        self.assertEqual([entry.target_page_index for entry in found], [1, 2, 3])

    def test_single_parse_invariant_on_extract_chapters(self) -> None:
        pdf_bytes = _make_pdf_bytes(
            [
                [("My Clean Book", 22, 120), ("Preface", 16, 200), ("Some intro text.", 11, 240)],
                [("Chapter 1: Foundations", 18, 100), ("Body text for chapter one.", 11, 160)],
                [("Chapter 2: Systems", 18, 100), ("Body text for chapter two.", 11, 160)],
                [("Chapter 3: Conclusions", 18, 100), ("Body text for chapter three.", 11, 160)],
            ],
            toc=[
                [1, "Chapter 1: Foundations", 2],
                [1, "Chapter 2: Systems", 3],
                [1, "Chapter 3: Conclusions", 4],
            ],
        )
        import pypdfium2 as pdfium
        real_open = pdfium.PdfDocument
        open_calls = []

        def spy_open(*args, **kwargs):
            open_calls.append((args, kwargs))
            return real_open(*args, **kwargs)

        with patch("chapter_engine.doc_model.pdfium.PdfDocument", side_effect=spy_open):
            result = extract_chapters(pdf_bytes)

        self.assertEqual(len(open_calls), 1, f"Expected 1 pdfium.PdfDocument call, got {len(open_calls)}")
        ExtractionResult.model_validate(result.model_dump())
        self.assertIn(result.status, ("auto_accepted", "needs_review"))

    def test_extracted_chapter_boundaries_match_their_heading_lines(self) -> None:
        pdf_bytes = _make_pdf_bytes(
            [
                [("A Verified Book", 22, 120)],
                [
                    ("Chapter 1: Foundations", 18, 100),
                    ("Foundational content explains the central idea of the chapter.", 11, 160),
                    ("Additional prose develops the supporting concepts and examples.", 11, 190),
                    ("A further paragraph connects the ideas to the wider subject.", 11, 220),
                ],
                [
                    ("Chapter 2: Systems", 18, 100),
                    ("Systems content explains how the components work together.", 11, 160),
                    ("Additional prose develops the interactions and constraints.", 11, 190),
                    ("A further paragraph describes the resulting behavior.", 11, 220),
                ],
                [
                    ("Chapter 3: Conclusions", 18, 100),
                    ("Conclusion content summarizes the argument and findings.", 11, 160),
                    ("Additional prose reviews the evidence and implications.", 11, 190),
                    ("A final paragraph states the broader conclusion.", 11, 220),
                ],
            ],
            toc=[
                [1, "Chapter 1: Foundations", 2],
                [1, "Chapter 2: Systems", 3],
                [1, "Chapter 3: Conclusions", 4],
            ],
        )

        result = extract_chapters(pdf_bytes)
        doc_model = DocModel.from_pdf(pdf_bytes, force_reparse=True)

        chapter_segments = [segment for segment in result.segments if segment.segment_type == "chapter"]
        self.assertEqual([segment.title for segment in chapter_segments], [
            "Chapter 1: Foundations",
            "Chapter 2: Systems",
            "Chapter 3: Conclusions",
        ])
        for segment in chapter_segments:
            boundary = segment.start_boundary
            self.assertIsNotNone(boundary.line_id, segment.title)
            lines = doc_model.pages[boundary.page_index].lines
            heading = next(line for line in lines if line.line_id == boundary.line_id)
            self.assertEqual(
                heading.text.strip(),
                segment.title,
                f"boundary={boundary.model_dump()} page_lines={[line.text for line in lines]}",
            )
            self.assertAlmostEqual(boundary.y, heading.bbox.y0, delta=Y_TOLERANCE)

    def test_unverified_toc_entry_is_reviewed_but_not_used_as_a_segment_boundary(self) -> None:
        pdf_bytes = _make_pdf_bytes(
            [
                [("A Verified Book", 22, 120)],
                [
                    ("Chapter 1: Foundations", 18, 100),
                    ("Foundational content explains the central idea.", 11, 160),
                    ("Additional prose supports the first chapter.", 11, 190),
                ],
                [("Unrelated appendix material.", 11, 100), ("More unrelated text.", 11, 130)],
                [
                    ("Chapter 3: Conclusions", 18, 100),
                    ("Conclusion content summarizes the findings.", 11, 160),
                    ("Additional prose supports the final chapter.", 11, 190),
                ],
                [("Closing notes.", 11, 100)],
            ],
            toc=[
                [1, "Chapter 1: Foundations", 2],
                [1, "Chapter 2: Intergalactic Saturn", 3],
                [1, "Chapter 3: Conclusions", 4],
            ],
        )

        result = extract_chapters(pdf_bytes)

        self.assertEqual(result.status, "needs_review")
        self.assertEqual(
            [segment.title for segment in result.segments if segment.segment_type == "chapter"],
            ["Chapter 1: Foundations", "Chapter 3: Conclusions"],
        )
        self.assertTrue(any("Intergalactic Saturn" in boundary.reason for boundary in result.uncertain_boundaries))

    def test_monotonic_alignment_invariant(self) -> None:
        """
        Production invariant: align_toc_to_pages must produce strictly monotonic
        (target_page_index, target_y) across all matched entries, including mid-page
        chapter starts on the same physical page.
        """
        pdf_bytes = _make_pdf_bytes(
            [
                [("Table of Contents", 18, 80), ("Chapter 1: Alpha ..... 2", 11, 130), ("Chapter 2: Beta ..... 2", 11, 155), ("Chapter 3: Gamma ..... 3", 11, 180)],
                [("Chapter 1: Alpha", 16, 90), ("Short text.", 11, 130), ("Chapter 2: Beta", 16, 420), ("More text.", 11, 460)],
                [("Chapter 3: Gamma", 16, 90), ("Final text.", 11, 130)],
            ]
        )
        doc_model = DocModel.from_pdf(pdf_bytes, force_reparse=True)
        hf = HeaderFooterModel.analyze(doc_model)
        pm = PageMapModel.build(doc_model, hf)

        toc_cands = [
            Candidate(
                candidate_id=f"toc_{i}",
                title=title,
                raw_heading=title,
                candidate_page_index=p,
                y=0.0,
                detected_level=1,
                signals=[Evidence(signal="printed_toc", raw_text=title, page_index=0, confidence=0.85, details={"toc_page_index": 0, "printed_page_label": lbl})],
                confidence=0.85,
            )
            for i, (title, p, lbl) in enumerate([
                ("Chapter 1: Alpha", 1, "2"),
                ("Chapter 2: Beta", 1, "2"),
                ("Chapter 3: Gamma", 2, "3"),
            ])
        ]

        aligned = align_toc_to_pages(toc_cands, doc_model, page_map=pm, toc_page_indices={0})
        matched = [a for a in aligned if a.is_matched]
        self.assertEqual(len(matched), 3)
        # Verify mid-page sharing on page 1 AND strict (page, y) monotonicity
        self.assertEqual(matched[0].target_page_index, 1)
        self.assertEqual(matched[1].target_page_index, 1)
        self.assertGreater(matched[1].target_y - matched[0].target_y, Y_TOLERANCE)
        for i in range(len(matched) - 1):
            a, b = matched[i], matched[i + 1]
            self.assertTrue(
                b.target_page_index > a.target_page_index
                or (b.target_page_index == a.target_page_index and (b.target_y - a.target_y) > Y_TOLERANCE),
                f"Non-monotonic alignment: {a} -> {b}",
            )

    def test_low_similarity_toc_candidate_does_not_claim_a_heading_line(self) -> None:
        pdf_bytes = _make_pdf_bytes(
            [
                [("Table of Contents", 18, 80), ("95 return ........ 2", 11, 130)],
                [("Run Tests || Exit", 16, 100), ("The tests validate the release.", 11, 150)],
                [("Additional body text.", 11, 100)],
            ]
        )
        doc_model = DocModel.from_pdf(pdf_bytes, force_reparse=True)
        candidate = Candidate(
            candidate_id="toc_false_boundary",
            title="95 return",
            raw_heading="95 return",
            candidate_page_index=1,
            y=0.0,
            detected_level=1,
            signals=[
                Evidence(
                    signal="printed_toc",
                    raw_text="95 return ........ 2",
                    page_index=0,
                    confidence=0.85,
                    details={"toc_page_index": 0, "printed_page_label": "2"},
                )
            ],
            confidence=0.85,
        )

        aligned = align_toc_to_pages([candidate], doc_model, toc_page_indices={0})[0]

        self.assertFalse(aligned.is_matched)
        self.assertFalse(aligned.is_verified)
        self.assertIsNone(aligned.matched_line_id)
        self.assertEqual(aligned.target_page_index, 1)
        self.assertEqual(aligned.target_y, 0.0)

    def test_bookmark_verification_rejects_partial_body_text_as_heading(self) -> None:
        doc_model = DocModel.from_pdf(
            _make_pdf_bytes(
                [
                    [("A Verified Book", 22, 120)],
                    [("Chapter 1: Foundations", 18, 100), ("Foundational content.", 11, 160)],
                    [("Chapter 2: Systems", 18, 100), ("Systems content.", 11, 160)],
                    [("Chapter 3: Conclusions", 18, 100), ("Conclusion content.", 11, 160)],
                ]
            ),
            force_reparse=True,
        )
        HeaderFooterModel.analyze(doc_model)
        candidate = Candidate(
            candidate_id="chapter_one_bookmark",
            title="Chapter 1: Foundations",
            raw_heading="Chapter 1: Foundations",
            candidate_page_index=1,
            y=0.0,
            detected_level=1,
            signals=[
                Evidence(
                    signal="outline_bookmark",
                    raw_text="Chapter 1: Foundations",
                    page_index=1,
                    confidence=0.8,
                )
            ],
            confidence=0.8,
        )

        verified = verify_candidate_at_target_page(candidate, doc_model, page_window=0)

        self.assertFalse(verified.is_verified)
        self.assertIsNone(verified.matched_line_id)

    def test_unverified_bookmark_keeps_its_declared_page_instead_of_best_guess(self) -> None:
        doc_model = DocModel.from_pdf(
            _make_pdf_bytes([[("Unrelated page one", 11, 100)], [("Unrelated page two", 11, 100)]]),
            force_reparse=True,
        )
        header_footer = HeaderFooterModel.analyze(doc_model)
        page_map = PageMapModel.build(doc_model, header_footer)
        candidate = Candidate(
            candidate_id="unverified_bookmark",
            title="Chapter 95: Missing Heading",
            raw_heading="Chapter 95: Missing Heading",
            candidate_page_index=0,
            y=0.0,
            detected_level=1,
            signals=[Evidence(signal="outline_bookmark", raw_text="Chapter 95: Missing Heading", page_index=0, confidence=0.8)],
            confidence=0.8,
        )
        cascade = CascadeOutput(
            doc_model=doc_model,
            header_footer_result=header_footer,
            page_map=page_map,
            bookmarks=[candidate],
            primary_source="bookmarks",
            verifications={
                candidate.candidate_id: VerificationMatch(
                    is_verified=False,
                    verified_page_index=1,
                    matched_line_id=None,
                    matched_y=0.0,
                )
            },
        )

        aligned = _build_aligned_from_bookmarks(cascade)[0]

        self.assertFalse(aligned.is_verified)
        self.assertIsNone(aligned.matched_line_id)
        self.assertEqual(aligned.target_page_index, candidate.candidate_page_index)
        self.assertEqual(aligned.target_y, 0.0)

    def test_unverified_candidate_cannot_auto_accept_invariant(self) -> None:
        """
        Production invariant: any candidate with matched_line_id=None or is_verified=False
        must NEVER produce status='auto_accepted', and its confidence is capped at <= 0.40.
        """
        pdf_bytes = _make_pdf_bytes(
            [
                [("Book Cover", 20, 100)],
                [("Completely Unrelated Page Text", 11, 100)],
                [("More Unrelated Prose", 11, 100)],
            ],
            toc=[
                [1, "Chapter 1: Missing Heading", 2],
                [1, "Chapter 2: Also Missing", 3],
            ],
        )
        result = extract_chapters(pdf_bytes)
        ExtractionResult.model_validate(result.model_dump())
        self.assertEqual(result.status, "needs_review")
        self.assertEqual(result.segments, [])
        self.assertFalse(any(segment.segment_type == "chapter" for segment in result.segments))
        self.assertTrue(any("no verified heading line" in boundary.reason for boundary in result.uncertain_boundaries))

        # Direct confidence cap check
        unver_entry = AlignedEntry(
            toc_entry_index=0,
            candidate_id="u0",
            title="Ghost Chapter",
            raw_heading="Ghost Chapter",
            target_page_index=1,
            target_y=0.0,
            matched_line_id=None,
            is_matched=False,
            is_verified=False,
        )
        cres = compute_boundary_confidence(unver_entry, agreeing_signal_count=3)
        self.assertLessEqual(cres.confidence, 0.40)
        self.assertGreaterEqual(cres.confidence, 0.0)

    def test_ocr_line_confidence_caps_verified_boundary_confidence(self) -> None:
        entry = AlignedEntry(
            toc_entry_index=0,
            candidate_id="ocr-c1",
            title="Chapter 1: OCR",
            raw_heading="Chapter 1: OCR",
            target_page_index=1,
            target_y=0.1,
            matched_line_id="ocr_p1_l0",
            is_matched=True,
            is_verified=True,
            heading_strength=1.0,
            title_similarity=1.0,
        )

        uncapped = compute_boundary_confidence(entry, agreeing_signal_count=2)
        low_ocr = compute_boundary_confidence(
            entry, agreeing_signal_count=2, ocr_confidence=0.25
        )
        high_ocr = compute_boundary_confidence(
            entry, agreeing_signal_count=2, ocr_confidence=0.99
        )

        self.assertEqual(low_ocr.confidence, 0.25)
        self.assertLess(low_ocr.confidence, uncapped.confidence)
        self.assertEqual(high_ocr.confidence, uncapped.confidence)

    def test_level_99_excluded_and_toc_header_suppressed(self) -> None:
        pdf_bytes = _make_pdf_bytes(
            [
                [("Table of Contents", 18, 80), ("Chapter 1: One", 11, 130), ("Chapter 2: Two", 11, 150)],
                [("Chapter 1: One", 18, 90), ("Body text one.", 11, 150)],
                [("Chapter 2: Two", 18, 90), ("Body text two.", 11, 150)],
            ]
        )
        doc_model = DocModel.from_pdf(pdf_bytes, force_reparse=True)
        cands = [
            Candidate(
                candidate_id="fig_1",
                title="Figure 1: Diagram",
                raw_heading="Figure 1: Diagram",
                candidate_page_index=1,
                y=0.0,
                detected_level=99,
                signals=[Evidence(signal="printed_toc", raw_text="Figure 1", page_index=0, confidence=0.8)],
                confidence=0.8,
            ),
            Candidate(
                candidate_id="ch_1",
                title="Chapter 1: One",
                raw_heading="Chapter 1: One",
                candidate_page_index=1,
                y=0.0,
                detected_level=1,
                signals=[Evidence(signal="printed_toc", raw_text="Chapter 1: One", page_index=0, confidence=0.9, details={"toc_page_index": 0, "printed_page_label": "2"})],
                confidence=0.9,
            ),
        ]
        aligned = align_toc_to_pages(cands, doc_model, toc_page_indices={0})
        self.assertEqual(len(aligned), 1)
        self.assertEqual(aligned[0].candidate_id, "ch_1")
        self.assertNotEqual(aligned[0].target_page_index, 0)

    def test_consistency_flags_and_confidence_clamp(self) -> None:
        entries = [
            ResolvedEntry(
                entry=AlignedEntry(
                    toc_entry_index=0,
                    candidate_id="c1",
                    title="Chapter 1: Intro",
                    raw_heading="Chapter 1: Intro",
                    target_page_index=1,
                    target_y=0.1,
                    matched_line_id="p1_l0",
                    is_matched=True,
                    is_verified=True,
                ),
                segment_type="chapter",
                display_number="1",
            ),
            ResolvedEntry(
                entry=AlignedEntry(
                    toc_entry_index=1,
                    candidate_id="c3",
                    title="Chapter 3: Jump",
                    raw_heading="Chapter 3: Jump",
                    target_page_index=5,
                    target_y=0.1,
                    matched_line_id="p5_l0",
                    is_matched=True,
                    is_verified=True,
                ),
                segment_type="chapter",
                display_number="3",
            ),
        ]
        cons = check_boundary_consistency(entries, total_pages=10, expected_toc_count=3)
        self.assertIn("NUMBERING_GAP", cons.flags)
        self.assertIn("TOC_COUNT_MISMATCH", cons.flags)
        self.assertTrue(len(cons.gap_windows) >= 1)

        # Clamping check under heavy penalties
        doc_c = compute_document_confidence([0.10], ["A", "B", "C", "D", "E", "F"])
        self.assertGreaterEqual(doc_c, 0.0)
        self.assertLessEqual(doc_c, 1.0)

    def test_unverified_numbered_boundaries_do_not_create_numbering_gap_warning(self) -> None:
        entries = [
            ResolvedEntry(
                entry=AlignedEntry(
                    toc_entry_index=index,
                    candidate_id=f"unverified_{number}",
                    title=f"{number} return",
                    raw_heading=f"{number} return",
                    target_page_index=index,
                    target_y=0.0,
                    is_matched=False,
                    is_verified=False,
                ),
                segment_type="chapter",
                display_number=str(number),
            )
            for index, number in enumerate((95, 104))
        ]

        result = check_boundary_consistency(entries, total_pages=2)

        self.assertIn("UNVERIFIED_BOUNDARY", result.flags)
        self.assertNotIn("NUMBERING_GAP", result.flags)
        self.assertEqual(result.gap_windows, [])

    def test_non_adjacent_verified_duplicate_chapter_numbers_are_still_flagged(self) -> None:
        entries = [
            ResolvedEntry(
                entry=AlignedEntry(
                    toc_entry_index=index,
                    candidate_id=f"verified_{index}",
                    title=title,
                    raw_heading=title,
                    target_page_index=index,
                    target_y=0.0,
                    matched_line_id=f"p{index}_l0",
                    is_matched=True,
                    is_verified=True,
                ),
                segment_type="chapter",
                display_number=number,
            )
            for index, (title, number) in enumerate(
                (("Chapter 1: Start", "1"), ("Chapter 2: Middle", "2"), ("Chapter 1: Restart", "1"))
            )
        ]

        result = check_boundary_consistency(entries, total_pages=3)

        self.assertIn("NUMBERING_DUPLICATE", result.flags)

    def test_corrupt_pdf_returns_failed_status(self) -> None:
        res = extract_chapters(b"%PDF-corrupt-garbage-bytes")
        ExtractionResult.model_validate(res.model_dump())
        self.assertEqual(res.status, "failed")
        self.assertEqual(res.segments, [])
        self.assertTrue(res.error)

    def test_all_176_synthetic_variants_schema_and_invariants(self) -> None:
        from tools.synth.generator import generate_synthetic_variant

        manifest_path = REPO_ROOT / "gold" / "synth" / "manifest.json"
        if not manifest_path.exists():
            self.skipTest("gold/synth/manifest.json not present")
        with open(manifest_path, "r", encoding="utf-8") as f:
            manifest = json.load(f)
        self.assertGreaterEqual(len(manifest), 150)

        statuses = {}
        for item in manifest:
            pdf_path = REPO_ROOT / item["pdf_path"]
            if pdf_path.exists():
                pdf_input = pdf_path
            else:
                pdf_input, _, _ = generate_synthetic_variant(
                    item["pattern"], int(item["variant_index"]), int(item["seed"])
                )
            res = extract_chapters(pdf_input)
            # Validate every SPEC invariant via Pydantic ExtractionResult
            ExtractionResult.model_validate(res.model_dump())
            self.assertNotEqual(res.status, "failed", f"Synthetic variant failed: {item['variant_id']} -> {res.error}")
            statuses[res.status] = statuses.get(res.status, 0) + 1

        self.assertEqual(sum(statuses.values()), len(manifest))

    def test_compound_part_chapter_heading_classified_as_chapter(self) -> None:
        entries = [
            AlignedEntry(
                toc_entry_index=0,
                candidate_id="c1",
                title="Part 1, Chapter 1: Algorithmic Foundations",
                raw_heading="Part 1, Chapter 1: Algorithmic Foundations",
                target_page_index=1,
                target_y=0.07,
                matched_line_id="p1_l0",
                is_matched=True,
                is_verified=True,
            ),
            AlignedEntry(
                toc_entry_index=1,
                candidate_id="c2",
                title="Part 1, Chapter 2: Distributed State Machines",
                raw_heading="Part 1, Chapter 2: Distributed State Machines",
                target_page_index=2,
                target_y=0.07,
                matched_line_id="p2_l0",
                is_matched=True,
                is_verified=True,
            ),
        ]
        res = resolve_structural_levels(entries, total_pages=10)
        self.assertEqual([r.segment_type for r in res.resolved], ["chapter", "chapter"])
        self.assertEqual([r.display_number for r in res.resolved], ["1", "2"])


    def test_front_matter_keyword_and_same_page_micro_entries_merged(self) -> None:
        entries = [
            AlignedEntry(
                toc_entry_index=0,
                candidate_id="fm0",
                title="Front Matter",
                raw_heading="Front Matter",
                target_page_index=0,
                target_y=0.0,
                matched_line_id="p0_l0",
                is_matched=True,
                is_verified=True,
                source_signal="typography_heading",
            ),
            AlignedEntry(
                toc_entry_index=1,
                candidate_id="ch1",
                title="Chapter 1: Foundations",
                raw_heading="Chapter 1: Foundations",
                target_page_index=2,
                target_y=0.08,
                matched_line_id="p2_l0",
                is_matched=True,
                is_verified=True,
                source_signal="typography_heading",
            ),
            AlignedEntry(
                toc_entry_index=2,
                candidate_id="sub1",
                title="Execution Loop Overview",
                raw_heading="Execution Loop Overview",
                target_page_index=2,
                target_y=0.35,
                matched_line_id="p2_l4",
                is_matched=True,
                is_verified=True,
                source_signal="typography_heading",
            ),
            AlignedEntry(
                toc_entry_index=3,
                candidate_id="sub2",
                title="Retry Policies",
                raw_heading="Retry Policies",
                target_page_index=2,
                target_y=0.62,
                matched_line_id="p2_l8",
                is_matched=True,
                is_verified=True,
                source_signal="typography_heading",
            ),
            AlignedEntry(
                toc_entry_index=4,
                candidate_id="ch2",
                title="Chapter 2: Evaluation",
                raw_heading="Chapter 2: Evaluation",
                target_page_index=5,
                target_y=0.08,
                matched_line_id="p5_l0",
                is_matched=True,
                is_verified=True,
                source_signal="typography_heading",
            ),
        ]
        res = resolve_structural_levels(entries, total_pages=10)
        self.assertEqual(
            [(r.entry.title, r.segment_type) for r in res.resolved],
            [
                ("Front Matter", "front_matter"),
                ("Chapter 1: Foundations", "chapter"),
                ("Chapter 2: Evaluation", "chapter"),
            ],
        )
        self.assertEqual([d.title for d in res.dropped_sections], ["Execution Loop Overview", "Retry Policies"])

    def test_authoritative_bookmarks_suppress_extra_typography_entries(self) -> None:
        entries = [
            AlignedEntry(
                toc_entry_index=0,
                candidate_id="bm1",
                title="Chapter 1: Architecture",
                raw_heading="Chapter 1: Architecture",
                target_page_index=1,
                target_y=0.1,
                matched_line_id="p1_l0",
                is_matched=True,
                is_verified=True,
                source_signal="outline_bookmark",
            ),
            AlignedEntry(
                toc_entry_index=1,
                candidate_id="ty1",
                title="Tool Dispatch Internals",
                raw_heading="Tool Dispatch Internals",
                target_page_index=2,
                target_y=0.25,
                matched_line_id="p2_l2",
                is_matched=True,
                is_verified=True,
                source_signal="typography_heading",
            ),
            AlignedEntry(
                toc_entry_index=2,
                candidate_id="bm2",
                title="Chapter 2: Deployment",
                raw_heading="Chapter 2: Deployment",
                target_page_index=4,
                target_y=0.1,
                matched_line_id="p4_l0",
                is_matched=True,
                is_verified=True,
                source_signal="outline_bookmark",
            ),
        ]
        res = resolve_structural_levels(entries, total_pages=8)
        self.assertEqual([r.entry.title for r in res.resolved], ["Chapter 1: Architecture", "Chapter 2: Deployment"])
        self.assertEqual([d.title for d in res.dropped_sections], ["Tool Dispatch Internals"])


if __name__ == "__main__":
    unittest.main()
