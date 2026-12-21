"""
tests/engine/test_typography.py

Unit tests for the Typography Heading Signal (chapter_engine.signals.typography).
Tests all positive cases, negative cases, two-column column-relative indentation,
keyword independence, and self-match guard invariants on dynamically constructed PDFs.
"""

import json
import os
from pathlib import Path
import unittest
import fitz

from chapter_engine.doc_model import DocModel, EngineLine, EnginePage, NormalizedBBox, PageQuality
from chapter_engine.headers_footers import HeaderFooterModel
from chapter_engine.signals.typography import extract_typography_candidates


class TestTypographySignal(unittest.TestCase):

    def _build_base_doc(self) -> fitz.Document:
        doc = fitz.open()
        return doc

    def test_chapter_opener_heading_positive(self):
        """Standard whole-page chapter opener heading must be emitted as level 1 candidate."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        # Running header
        p.insert_text(fitz.Point(72, 36), "Running Header Title", fontsize=9, fontname="helv")
        # Chapter heading at y=80 (pt = 80/792 ~ 0.10)
        p.insert_text(fitz.Point(72, 80), "Chapter 1: Foundations of Architecture", fontsize=18, fontname="hebo")
        # Body text
        p.insert_textbox(fitz.Rect(72, 110, 540, 700), "This is the primary body text of the chapter.\n" * 15, fontsize=10, fontname="times-roman")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        cands = extract_typography_candidates(model)
        self.assertGreaterEqual(len(cands), 1)
        top_cand = cands[0]
        self.assertEqual(top_cand.detected_level, 1)
        self.assertIn("Foundations of Architecture", top_cand.title)
        self.assertAlmostEqual(top_cand.y, 80.0 / 792.0, delta=0.035)
        self.assertGreaterEqual(top_cand.confidence, 0.50)

    def test_sunken_chapter_opener_positive(self):
        """Sunken chapter opener with top whitespace at y ~ 0.32 must be emitted."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        # Heading sunken down at y = 250 pt (250/792 ~ 0.315)
        p.insert_text(fitz.Point(72, 250), "Chapter 2: Concurrency Systems", fontsize=20, fontname="hebo")
        p.insert_textbox(fitz.Rect(72, 280, 540, 700), "Body content starting below sunken heading.\n" * 10, fontsize=10, fontname="times-roman")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        cands = extract_typography_candidates(model)
        self.assertGreaterEqual(len(cands), 1)
        sunken_cand = [c for c in cands if "Concurrency Systems" in c.title][0]
        self.assertAlmostEqual(sunken_cand.y, 250.0 / 792.0, delta=0.035)

    def test_mid_page_heading_positive(self):
        """Mid-page chapter heading starting at y ~ 0.45 with space above must be emitted."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        # Preceding section text in upper half
        p.insert_textbox(fitz.Rect(72, 80, 540, 300), "Conclusion of previous section text ending here.\n" * 6, fontsize=10, fontname="times-roman")
        # Heading at y = 360 (space above = 60 pt ~ 0.075)
        p.insert_text(fitz.Point(72, 360), "Chapter 3: Memory Distribution", fontsize=16, fontname="hebo")
        p.insert_textbox(fitz.Rect(72, 390, 540, 720), "Opening text for mid-page chapter start.\n" * 8, fontsize=10, fontname="times-roman")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        cands = extract_typography_candidates(model)
        self.assertTrue(any("Memory Distribution" in c.title for c in cands))

    def test_cjk_heading_positive(self):
        """Multilingual CJK heading must be detected via CJK pattern and CID font recognition."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        p.insert_text(fitz.Point(72, 80), "第一章 基础概念与架构", fontsize=18, fontname="china-s")
        p.insert_textbox(fitz.Rect(72, 110, 540, 700), "这是正文内容描述分布式系统的核心原则。\n" * 10, fontsize=10, fontname="china-s")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        cands = extract_typography_candidates(model)
        self.assertGreaterEqual(len(cands), 1)
        self.assertTrue(any("第一章" in c.title for c in cands))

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
        # Right column level must equal left column level (both 1), NOT skewed to 3!
        self.assertEqual(left_cands[0].detected_level, 1)
        self.assertEqual(right_cands[0].detected_level, 1)
        self.assertEqual(right_cands[0].detected_level, left_cands[0].detected_level)

    def test_section_subheading_scores_lower_than_chapter(self):
        """Subsection subheadings must score lower than chapter opener headings."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        # Chapter heading: 20pt bold
        p.insert_text(fitz.Point(72, 80), "Chapter 5: Security Protocols", fontsize=20, fontname="hebo")
        p.insert_textbox(fitz.Rect(72, 110, 540, 220), "Chapter introductory paragraph.\n" * 4, fontsize=10, fontname="times-roman")
        # Subsection heading: 12pt bold inside dense content
        p.insert_text(fitz.Point(72, 250), "5.1 Authentication Primitives", fontsize=12, fontname="hebo")
        p.insert_textbox(fitz.Rect(72, 270, 540, 500), "Subsection paragraph detailing tokens.\n" * 8, fontsize=10, fontname="times-roman")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        cands = extract_typography_candidates(model)
        ch_cand = [c for c in cands if "Security Protocols" in c.title][0]
        sub_cands = [c for c in cands if "Authentication Primitives" in c.title]
        if sub_cands:
            self.assertGreater(ch_cand.confidence, sub_cands[0].confidence)

    def test_running_heads_and_captions_not_emitted(self):
        """Running headers, captions, and drop caps must never be emitted as candidates."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        # Running header in top margin
        p.insert_text(fitz.Point(72, 25), "CHAPTER 6. RUNNING MATTER SPECIFICATION", fontsize=9, fontname="hebo")
        # Drop cap: 36pt "T"
        p.insert_text(fitz.Point(72, 120), "T", fontsize=36, fontname="hebo")
        p.insert_textbox(fitz.Rect(100, 95, 540, 250), "his chapter introduces typography filters.\n" * 5, fontsize=10, fontname="times-roman")
        # Figure caption
        p.insert_text(fitz.Point(72, 350), "Figure 6.1 Architecture Topology Schema", fontsize=10, fontname="times-italic")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        cands = extract_typography_candidates(model)
        self.assertFalse(any(c.title == "T" for c in cands), "Drop-cap letter was erroneously emitted!")
        self.assertFalse(any("Figure 6.1" in c.title for c in cands), "Figure caption was erroneously emitted!")
        self.assertFalse(any("RUNNING MATTER" in c.title for c in cands), "Running header was erroneously emitted!")

    # -------------------------------------------------------------------------
    # Negative Tests (Step 2)
    # -------------------------------------------------------------------------

    def test_negative_decimal_numbered_table(self):
        """A page with a decimal-numbered table (1.0, 1.1, 1.1.1) must emit 0 heading candidates."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        p.insert_text(fitz.Point(72, 50), "Table 1.0 Performance Metrics", fontsize=11, fontname="hebo")
        # Decimal numbers in table cells
        for row in range(1, 8):
            y = 80 + row * 25
            p.insert_text(fitz.Point(72, y), f"1.{row}", fontsize=10, fontname="courier")
            p.insert_text(fitz.Point(150, y), f"1.{row}.1", fontsize=10, fontname="courier")
            p.insert_text(fitz.Point(250, y), f"Value {row * 10}", fontsize=10, fontname="times-roman")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        cands = extract_typography_candidates(model)
        # None of the table entries (1.1, 1.2, etc.) may be emitted as heading candidates
        self.assertEqual(len(cands), 0, f"Table decimal entries emitted as headings: {[c.title for c in cands]}")

    def test_negative_body_lines_ending_in_mix_civil_did(self):
        """A body page whose lines end in 'mix', 'civil', 'did' must emit 0 heading candidates."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        p.insert_text(fitz.Point(72, 80), "The chemical reaction produced a volatile mix", fontsize=10, fontname="times-roman")
        p.insert_text(fitz.Point(72, 100), "The engineering code required compliance with civil", fontsize=10, fontname="times-roman")
        p.insert_text(fitz.Point(72, 120), "The benchmark execution verified everything it did", fontsize=10, fontname="times-roman")
        p.insert_textbox(fitz.Rect(72, 140, 540, 500), "Additional standard prose continuing the paragraph text.\n" * 10, fontsize=10, fontname="times-roman")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        cands = extract_typography_candidates(model)
        self.assertEqual(len(cands), 0, f"Body lines ending in roman words were emitted: {[c.title for c in cands]}")

    def test_negative_dot_leader_lines_in_body_text(self):
        """A page of 'Chapter N ... N' lines with dot leaders inside body text must NOT be emitted as chapter openers."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        p.insert_text(fitz.Point(72, 80), "Chapter 1 Introduction ................................. 4", fontsize=11, fontname="times-roman")
        p.insert_text(fitz.Point(72, 105), "Chapter 2 Architecture ................................. 12", fontsize=11, fontname="times-roman")
        p.insert_text(fitz.Point(72, 130), "Chapter 3 Verification ................................. 24", fontsize=11, fontname="times-roman")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        cands = extract_typography_candidates(model)
        # Must emit 0 heading candidates because dot leaders trigger toc_like penalty
        self.assertEqual(len(cands), 0, f"Dot leader lines erroneously emitted as chapter openers: {[c.title for c in cands]}")

    def test_negative_synthetic_toc_page_entry_lines(self):
        """The TOC page of a synthetic PDF must emit exactly one 'Table of Contents' candidate and zero entry lines."""
        from tools.synth.generator import generate_synthetic_variant
        pdf_bytes, _, _ = generate_synthetic_variant("offset_page_numbers", 0, 42)
        model = DocModel.from_pdf(pdf_bytes)
        cands = extract_typography_candidates(model)
        # Page 1 is the TOC page: must emit exactly one 'Table of Contents' candidate and zero other candidates
        toc_page_cands = [c for c in cands if c.candidate_page_index == 1]
        self.assertEqual(
            len(toc_page_cands),
            1,
            f"Expected exactly 1 candidate on TOC page (page 1), found {len(toc_page_cands)}: {[c.title for c in toc_page_cands]}",
        )
        self.assertEqual(toc_page_cands[0].title, "Table of Contents")

    def test_keyword_free_unnumbered_heading_positive(self):
        """Language independence: unnumbered heading with zero keywords must still be detected via typography."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        # Prominent unnumbered heading: 22pt bold, large top whitespace
        p.insert_text(fitz.Point(72, 120), "Algorithmic Invariants and State Space", fontsize=22, fontname="hebo")
        p.insert_textbox(fitz.Rect(72, 160, 540, 700), "Body text discussing the theoretical foundations without chapter keywords.\n" * 12, fontsize=10, fontname="times-roman")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        cands = extract_typography_candidates(model)
        self.assertGreaterEqual(len(cands), 1)
        self.assertEqual(cands[0].title, "Algorithmic Invariants and State Space")
        self.assertGreaterEqual(cands[0].confidence, 0.40)

    def test_self_match_guard_invariant(self):
        """Self-match guard: No candidate's evidence may count a line on its own source page as verification."""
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

        # 1. Guard active: recurrence counts only the other page and self_page_matches_excluded >= 1
        cands_guarded = extract_typography_candidates(model)
        self.assertGreaterEqual(len(cands_guarded), 1)
        for c in cands_guarded:
            details = c.signals[0].details or {}
            self.assertFalse(details["self_matched"])
            self.assertGreaterEqual(details["self_page_matches_excluded"], 1)
            self.assertEqual(details["matched_page_count"], 1)
            self.assertNotIn(c.candidate_page_index, details["matched_pages"])

    def test_self_match_guard_mutation_fails_when_bypassed(self):
        """Mutation test: bypassing _filter_evidence_pages must cause self-match check to fail."""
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
        import chapter_engine.signals.typography as typo_mod
        orig_filter = typo_mod._filter_evidence_pages
        try:
            # Bypass guard filter
            typo_mod._filter_evidence_pages = lambda pages, own_page: (pages, 0)
            cands_mutant = extract_typography_candidates(model)
            details = cands_mutant[0].signals[0].details or {}
            # Under the mutant, self_matched is True, so asserting False raises AssertionError
            with self.assertRaises(AssertionError):
                assert details["self_matched"] is False
        finally:
            typo_mod._filter_evidence_pages = orig_filter

    def test_negative_toc_page_offset_page_numbers(self):
        """Negative test (d): TOC page of an offset_page_numbers synthetic PDF emits exactly one 'Table of Contents' candidate."""
        manifest_path = Path("gold/synth/manifest.json")
        if not manifest_path.exists():
            self.skipTest("Synthetic manifest not found")
        with open(manifest_path, "r", encoding="utf-8") as f:
            manifest = json.load(f)
        item = next((m for m in manifest if m["pattern"] == "offset_page_numbers"), None)
        if not item:
            self.skipTest("offset_page_numbers entry not found in manifest")

        if os.path.exists(item["pdf_path"]):
            pdf_source = item["pdf_path"]
        else:
            from tools.synth.generator import generate_synthetic_variant

            pdf_source, _, _ = generate_synthetic_variant(
                item["pattern"], int(item["variant_index"]), int(item["seed"])
            )

        model = DocModel.from_pdf(pdf_source)
        hf = HeaderFooterModel.analyze(model)
        cands = extract_typography_candidates(model, hf)
        # The printed TOC is on page 1 of offset_page_numbers
        # Must emit exactly one 'Table of Contents' candidate and zero entry lines
        toc_page_cands = [c for c in cands if c.candidate_page_index == 1]
        self.assertEqual(
            len(toc_page_cands),
            1,
            f"Expected exactly 1 candidate on TOC page (page 1), found {len(toc_page_cands)}: {[c.title for c in toc_page_cands]}",
        )
        self.assertEqual(toc_page_cands[0].title, "Table of Contents")

    def test_is_caption_comprehensive_parameterized(self):
        """Parameterized verification of _is_caption across all required positive and negative cases."""
        from chapter_engine.signals.typography import _is_caption

        cases = [
            # Required True cases
            ("Table 3", True),
            ("Table 3.1", True),
            ("Table A-2", True),
            ("Table 3.1 Results", True),
            ("Table II", True),
            ("TABLE IV: Results", True),
            ("Figure IV", True),
            ("Fig. 3a", True),
            ("Figure 12a Layout", True),
            ("Table A1", True),
            ("Table B2 Summary", True),
            ("Figure 1:", True),
            ("Listing 4", True),
            ("Chart 2", True),
            ("Table 1-2", True),
            # Required False cases
            ("Table of Contents", False),
            ("Table of Figures", False),
            ("Tables and Figures", False),
            # Additional Negative Cases (words that look like Roman numerals but are title-case/words)
            ("Table Mix", False),
            ("Table Did", False),
            ("Figure Did", False),
            ("Table Civil", False),
            ("Table Overview", False),
        ]

        for text, expected in cases:
            with self.subTest(text=text, expected=expected):
                self.assertEqual(
                    _is_caption(text),
                    expected,
                    f"Expected _is_caption({text!r}) == {expected}, got {not expected}",
                )

    def test_roman_numeral_caption_property_1_to_399(self):
        """Property test: for every n in 1..399, 'Table <roman(n)>' and 'TABLE <roman(n)>:' are captions."""
        from chapter_engine.signals.typography import _is_caption

        def int_to_roman(num: int) -> str:
            val = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1]
            syb = ["M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"]
            res = ""
            for v, s in zip(val, syb):
                while num >= v:
                    res += s
                    num -= v
            return res

        for n in range(1, 400):
            r = int_to_roman(n)
            t1 = f"Table {r}"
            t2 = f"TABLE {r}:"
            self.assertTrue(_is_caption(t1), f"_is_caption({t1!r}) returned False for n={n}")
            self.assertTrue(_is_caption(t2), f"_is_caption({t2!r}) returned False for n={n}")



    def test_sentence_fragments_and_lowercase_continuations_rejected(self):
        pages = [
            EnginePage(
                page_index=0,
                width=600,
                height=800,
                quality=PageQuality(char_count=100, non_printable_ratio=0.0),
                lines=[
                    EngineLine(line_id="p0_l0", text="Chapter 1: Agent Loops", font_size=18.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.10, x1=0.6, y1=0.13), block_order=0),
                    EngineLine(line_id="p0_l1", text="From prompt architecture and tool routing,", font_size=14.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.20, x1=0.7, y1=0.23), block_order=1),
                    EngineLine(line_id="p0_l2", text="to designing the loops that recover gracefully.", font_size=14.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.26, x1=0.75, y1=0.29), block_order=2),
                    EngineLine(line_id="p0_l3", text="Includes real-world case studies and failure postmortems.", font_size=14.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.32, x1=0.8, y1=0.35), block_order=3),
                    EngineLine(line_id="p0_l4", text="Trailing clause with semicolon;", font_size=14.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.38, x1=0.6, y1=0.41), block_order=4),
                    EngineLine(line_id="p0_l5", text="Normal body paragraph text for baseline font sizing.", font_size=10.5, is_bold=False, font_name="Times-Roman", bbox=NormalizedBBox(x0=0.1, y0=0.50, x1=0.9, y1=0.53), block_order=5),
                ],
            )
        ]
        doc = DocModel(sha256="0" * 64, total_pages=len(pages), body_font_size=10.5, text_density=0.2, top_whitespace_ratio=0.1, pages=pages)
        cands = extract_typography_candidates(doc)
        titles = [c.title for c in cands]
        self.assertEqual(titles, ["Chapter 1: Agent Loops"])

    def test_cover_page_cluster_collapses_and_subheadings_demoted_to_level_2(self):
        pages = [
            EnginePage(
                page_index=0,
                width=600,
                height=800,
                quality=PageQuality(char_count=100, non_printable_ratio=0.0),
                lines=[
                    EngineLine(line_id="p0_l0", text="BUILDING RELIABLE AGENTS", font_size=24.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.18, x1=0.8, y1=0.22), block_order=0),
                    EngineLine(line_id="p0_l1", text="A Practical Field Guide", font_size=18.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.26, x1=0.7, y1=0.29), block_order=1),
                    EngineLine(line_id="p0_l2", text="SECOND EDITION", font_size=15.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.50, x1=0.5, y1=0.53), block_order=2),
                ],
            ),
            EnginePage(
                page_index=1,
                width=600,
                height=800,
                quality=PageQuality(char_count=100, non_printable_ratio=0.0),
                lines=[
                    EngineLine(line_id="p1_l0", text="Chapter 1: Architecture", font_size=20.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.10, x1=0.6, y1=0.13), block_order=0),
                    EngineLine(line_id="p1_l1", text="Body paragraph explaining core agent loop invariants.", font_size=10.5, is_bold=False, font_name="Times-Roman", bbox=NormalizedBBox(x0=0.1, y0=0.18, x1=0.9, y1=0.21), block_order=1),
                    EngineLine(line_id="p1_l2", text="Core State Machine", font_size=13.5, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.35, x1=0.5, y1=0.38), block_order=2),
                    EngineLine(line_id="p1_l3", text="Short note on state transitions.", font_size=10.5, is_bold=False, font_name="Times-Roman", bbox=NormalizedBBox(x0=0.1, y0=0.40, x1=0.8, y1=0.43), block_order=3),
                ],
            ),
            EnginePage(
                page_index=2,
                width=600,
                height=800,
                quality=PageQuality(char_count=100, non_printable_ratio=0.0),
                lines=[
                    EngineLine(line_id="p2_l0", text="Chapter 2: Memory", font_size=20.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.10, x1=0.6, y1=0.13), block_order=0),
                    EngineLine(line_id="p2_l1", text="Body paragraph explaining memory grounding.", font_size=10.5, is_bold=False, font_name="Times-Roman", bbox=NormalizedBBox(x0=0.1, y0=0.18, x1=0.9, y1=0.21), block_order=1),
                ],
            ),
        ]
        doc = DocModel(sha256="0" * 64, total_pages=len(pages), body_font_size=10.5, text_density=0.2, top_whitespace_ratio=0.1, pages=pages)
        cands = extract_typography_candidates(doc)
        page0 = [c for c in cands if c.candidate_page_index == 0]
        self.assertEqual(len(page0), 1)
        self.assertEqual(page0[0].title, "Front Matter")
        self.assertEqual(page0[0].y, 0.0)
        by_title = {c.title: c for c in cands}
        self.assertEqual(by_title["Chapter 1: Architecture"].detected_level, 1)
        self.assertEqual(by_title["Core State Machine"].detected_level, 2)

    def test_negative_wrapped_closing_paren_heading_fragment_rejected(self):
        """Lines starting with stray closing delimiters or clause punctuation must never become chapter headings."""
        pages = [
            EnginePage(
                page_index=0,
                width=600,
                height=800,
                quality=PageQuality(char_count=200, non_printable_ratio=0.0),
                lines=[
                    EngineLine(line_id="p0_l0", text="Chapter 1: Evaluation", font_size=20.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.10, x1=0.6, y1=0.13), block_order=0),
                    EngineLine(line_id="p0_l1", text=") and Adversarial Test Set (Techniques", font_size=18.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.22, x1=0.8, y1=0.25), block_order=1),
                    EngineLine(line_id="p0_l2", text=") Adversarial Continuation", font_size=18.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.30, x1=0.7, y1=0.33), block_order=2),
                    EngineLine(line_id="p0_l3", text=", Continued Clause", font_size=18.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.38, x1=0.6, y1=0.41), block_order=3),
                    EngineLine(line_id="p0_l4", text="Body text paragraph for font baseline calibration.", font_size=10.5, is_bold=False, font_name="Times-Roman", bbox=NormalizedBBox(x0=0.1, y0=0.50, x1=0.9, y1=0.53), block_order=4),
                ],
            ),
        ]
        doc = DocModel(sha256="1" * 64, total_pages=1, body_font_size=10.5, text_density=0.2, top_whitespace_ratio=0.1, pages=pages)
        cands = extract_typography_candidates(doc)
        titles = [c.title for c in cands]
        self.assertNotIn(") and Adversarial Test Set (Techniques", titles)
        self.assertNotIn(") Adversarial Continuation", titles)
        self.assertNotIn(", Continued Clause", titles)


if __name__ == "__main__":
    unittest.main()
