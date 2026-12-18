"""
tests/engine/test_page_shape.py

Unit tests for Chapter-Opener Page-Shape Signal (chapter_engine.signals.page_shape).
Verifies:
- Sunken chapter opener page layout (high opener shape score, large top whitespace)
- Ordinary body page layout (low shape score, normal header/folio presence)
- Part divider page (low density standalone leaf, is_part_divider=True)
- Blank page (is_blank=True, 0 density)
"""

import unittest
import fitz

from chapter_engine.doc_model import DocModel, EngineLine, EnginePage, NormalizedBBox, PageQuality
from chapter_engine.headers_footers import HeaderFooterModel
from chapter_engine.signals.page_shape import analyze_page_shape, PageShapeModel


class TestPageShapeSignal(unittest.TestCase):

    def test_sunken_opener_page_shape(self):
        """Sunken opener page with suppressed header and large top whitespace must score high."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        # No running head in top margin
        # Heading sunken down at y = 250 pt (250/792 ~ 0.315)
        p.insert_text(fitz.Point(72, 250), "Chapter 1: Sunken Layout Architecture", fontsize=20, fontname="hebo")
        p.insert_textbox(fitz.Rect(72, 280, 540, 700), "Body paragraphs starting below sunken heading.\n" * 8, fontsize=10, fontname="times-roman")
        # No folio at bottom
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        shape_model = analyze_page_shape(model)
        self.assertIn(0, shape_model.pages)
        p0_shape = shape_model.pages[0]

        self.assertTrue(p0_shape.no_running_head)
        self.assertTrue(p0_shape.no_folio)
        self.assertGreaterEqual(p0_shape.large_top_whitespace, 0.25)
        self.assertGreaterEqual(p0_shape.large_first_line_font, 1.25)
        self.assertGreaterEqual(p0_shape.opener_shape_score, 0.70)

    def test_ordinary_body_page_shape(self):
        """Ordinary body page with running header, footer folio, and text from top must score low."""
        doc = fitz.open()
        # Create 4 identical body pages so HeaderFooterModel detects the running header
        for p_i in range(4):
            p = doc.new_page(width=612, height=792)
            # Running header at y = 30 pt
            p.insert_text(fitz.Point(72, 30), "SYSTEM ARCHITECTURE MANUAL", fontsize=9, fontname="helv")
            # Body text starting immediately at y = 60 pt
            p.insert_textbox(fitz.Rect(72, 60, 540, 720), f"Standard continuous body text for page {p_i+1}.\n" * 25, fontsize=10, fontname="times-roman")
            # Running folio at bottom
            p.insert_text(fitz.Point(297, 750), str(p_i + 1), fontsize=9, fontname="helv")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        shape_model = analyze_page_shape(model)
        p0_shape = shape_model.pages[0]

        self.assertFalse(p0_shape.no_running_head)
        self.assertFalse(p0_shape.no_folio)
        self.assertLess(p0_shape.large_top_whitespace, 0.12)
        self.assertLessEqual(p0_shape.opener_shape_score, 0.20)

    def test_part_divider_page_shape(self):
        """Standalone Part divider leaf with minimal text must be flagged is_part_divider=True."""
        doc = fitz.open()
        p = doc.new_page(width=612, height=792)
        # Standalone Part title centered at y = 350 pt
        p.insert_text(fitz.Point(180, 350), "PART II: ADVANCED CONCEPTS", fontsize=24, fontname="hebo")
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        shape_model = analyze_page_shape(model)
        p0_shape = shape_model.pages[0]

        self.assertTrue(p0_shape.is_part_divider)
        self.assertTrue(p0_shape.no_running_head)
        self.assertTrue(p0_shape.no_folio)
        self.assertGreaterEqual(p0_shape.large_top_whitespace, 0.30)

    def test_blank_page_shape(self):
        """Blank page containing no text must be flagged is_blank=True with 0 opener score."""
        doc = fitz.open()
        doc.new_page(width=612, height=792)
        pdf_bytes = doc.tobytes()
        doc.close()

        model = DocModel.from_pdf(pdf_bytes)
        shape_model = analyze_page_shape(model)
        p0_shape = shape_model.pages[0]

        self.assertTrue(p0_shape.is_blank)
        self.assertEqual(p0_shape.low_text_density_top, 0.0)
        self.assertEqual(p0_shape.opener_shape_score, 0.0)



    def test_cover_page_detected_on_early_styled_page(self):
        pages = [
            EnginePage(
                page_index=0,
                width=600,
                height=800,
                quality=PageQuality(char_count=100, non_printable_ratio=0.0),
                lines=[
                    EngineLine(line_id="c0", text="BUILDING RELIABLE AGENTS", font_size=24.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.18, x1=0.8, y1=0.22), block_order=0),
                    EngineLine(line_id="c1", text="A Practical Field Guide", font_size=16.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.28, x1=0.7, y1=0.31), block_order=1),
                ],
            ),
            EnginePage(
                page_index=1,
                width=600,
                height=800,
                quality=PageQuality(char_count=100, non_printable_ratio=0.0),
                lines=[
                    EngineLine(line_id="p1", text="Chapter 1: Intro", font_size=18.0, is_bold=True, font_name="Helvetica-Bold", bbox=NormalizedBBox(x0=0.1, y0=0.10, x1=0.5, y1=0.13), block_order=0),
                    EngineLine(line_id="p2", text="Body text line one with enough words to count as prose.", font_size=10.5, is_bold=False, font_name="Times-Roman", bbox=NormalizedBBox(x0=0.1, y0=0.20, x1=0.9, y1=0.23), block_order=1),
                ],
            ),
            EnginePage(
                page_index=2,
                width=600,
                height=800,
                quality=PageQuality(char_count=100, non_printable_ratio=0.0),
                lines=[
                    EngineLine(line_id="p3", text="Body continuation page.", font_size=10.5, is_bold=False, font_name="Times-Roman", bbox=NormalizedBBox(x0=0.1, y0=0.15, x1=0.9, y1=0.18), block_order=0),
                ],
            ),
        ]
        doc = DocModel(sha256="0" * 64, total_pages=len(pages), body_font_size=10.5, text_density=0.2, top_whitespace_ratio=0.1, pages=pages)
        model = analyze_page_shape(doc)
        self.assertTrue(model.pages[0].is_cover_page)
        self.assertFalse(model.pages[1].is_cover_page)


if __name__ == "__main__":
    unittest.main()
