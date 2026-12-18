"""
chapter_engine.signals.page_shape

Chapter-opener page-shape signal.
Evaluates per-page layout geometry to detect physical chapter opener characteristics:
- Low text density in the upper third of the page
- Absence of running headers (suppressed header band)
- Substantial top whitespace (sunken headings)
- Prominent first-line font size
- Folio suppression (traditional chapter opener footer omission)
- Standalone part-divider leaf identification

NOTE: In accordance with the Phase 4B-2 specification, page-shape features are
NOT Candidates. They are emitted as a separate JSON-serializable PageShapeModel
keyed by page_index.
"""

from __future__ import annotations

import re
from typing import Dict, List, Optional
from pydantic import BaseModel, Field

from chapter_engine.doc_model import DocModel, EngineLine, EnginePage
from chapter_engine.headers_footers import HeaderFooterModel, HeaderFooterResult


class PageShapeFeatures(BaseModel):
    """
    Geometric layout characteristics of a single physical page.
    """
    page_index: int = Field(..., ge=0)
    low_text_density_top: float = Field(..., ge=0.0, le=1.0, description="Char ratio in top 35% of page area")
    no_running_head: bool = Field(..., description="True if no header line exists in header band")
    large_top_whitespace: float = Field(..., ge=0.0, le=1.0, description="Vertical distance from page top to first line")
    large_first_line_font: float = Field(..., ge=0.0, description="Ratio of first line font size to body font size")
    no_folio: bool = Field(..., description="True if page suppresses running folio in footer band")
    is_part_divider: bool = Field(False, description="True if page is a low-density standalone Part leaf")
    is_blank: bool = Field(False, description="True if page contains zero textual lines")
    is_cover_page: bool = Field(
        False,
        description="True if early page (1-2) is a styled cover/title page before body or TOC",
    )
    opener_shape_score: float = Field(..., ge=0.0, le=1.0, description="Combined chapter opener probability score")


class PageShapeModel(BaseModel):
    """
    Complete document page-shape analysis indexed by physical page index.
    """
    pages: Dict[int, PageShapeFeatures] = Field(default_factory=dict)


def analyze_page_shape(
    doc_model: DocModel,
    header_footer_result: Optional[HeaderFooterResult] = None,
) -> PageShapeModel:
    """
    Analyzes layout shape across all pages of a DocModel.
    """
    if header_footer_result is None:
        header_footer_result = HeaderFooterModel.analyze(doc_model)

    header_band_y = header_footer_result.header_band_y
    footer_band_y = header_footer_result.footer_band_y
    body_font = max(1.0, doc_model.body_font_size)

    pages_res: Dict[int, PageShapeFeatures] = {}

    for page in doc_model.pages:
        p_idx = page.page_index
        lines = page.lines

        if not lines:
            # Blank page
            pages_res[p_idx] = PageShapeFeatures(
                page_index=p_idx,
                low_text_density_top=0.0,
                no_running_head=True,
                large_top_whitespace=1.0,
                large_first_line_font=0.0,
                no_folio=True,
                is_part_divider=False,
                is_blank=True,
                opener_shape_score=0.0,
            )
            continue

        # Header check: are there lines in y < header_band_y?
        header_lines = [l for l in lines if l.bbox.y0 < header_band_y or l.is_header]
        no_running_head = (len(header_lines) == 0)

        # Folio check: are there folios on this page?
        folio_present = (p_idx in header_footer_result.folios)
        no_folio = not folio_present

        # Content lines outside header and footer bands
        content_lines = [l for l in lines if l.bbox.y0 >= header_band_y and l.bbox.y1 <= footer_band_y and not l.is_header and not l.is_footer]

        if not content_lines:
            # Only header/footer lines exist
            pages_res[p_idx] = PageShapeFeatures(
                page_index=p_idx,
                low_text_density_top=0.0,
                no_running_head=no_running_head,
                large_top_whitespace=1.0,
                large_first_line_font=0.0,
                no_folio=no_folio,
                is_part_divider=False,
                is_blank=False,
                opener_shape_score=0.0,
            )
            continue

        # Sort content lines geometrically
        sorted_content = sorted(content_lines, key=lambda l: (l.bbox.y0, l.bbox.x0))
        first_line = sorted_content[0]

        # Top whitespace: distance to first content line
        top_whitespace = first_line.bbox.y0

        # First line font ratio
        first_line_font_ratio = first_line.font_size / body_font

        # Upper 35% density
        total_chars = sum(len(l.text) for l in sorted_content)
        top_35_chars = sum(len(l.text) for l in sorted_content if l.bbox.y0 < 0.35)
        top_35_density = (top_35_chars / max(1, total_chars))

        # Part divider detection: <= 40 words on page with large title font or explicit Part/Book title
        total_words = sum(len(l.text.split()) for l in sorted_content)
        has_part_title = bool(re.match(r"^(?:part|book|teil|livre|libro)\b", first_line.text.strip(), re.IGNORECASE))
        has_body_opener = any(
            re.match(
                r"^(?:chapter|part|book|appendix|preface|foreword|prologue|table\s+of\s+contents|contents)\b",
                l.text.strip(),
                re.IGNORECASE,
            )
            for l in sorted_content
        )
        styled_lines = sum(
            1 for l in sorted_content if (l.font_size / body_font) >= 1.15 or l.is_bold
        )
        body_prose_lines = sum(
            1
            for l in sorted_content
            if (l.font_size / body_font) < 1.12 and not l.is_bold and len(l.text.split()) >= 6
        )
        is_cover = (
            doc_model.total_pages > 2
            and p_idx in (0, 1)
            and no_running_head
            and not has_body_opener
            and body_prose_lines <= 2
            and (
                (styled_lines >= 2 and total_words <= 120)
                or (styled_lines >= 1 and total_words <= 45 and first_line_font_ratio >= 1.35)
            )
        )
        is_part_div = (
            not is_cover
            and total_words <= 40
            and no_running_head
            and (first_line_font_ratio >= 1.25 or first_line.font_size >= 16.0 or has_part_title)
        )

        # Compute opener shape score:
        # High score if:
        # - Top whitespace >= 0.15 (+0.30)
        # - First line font ratio >= 1.25 (+0.30)
        # - No running head (+0.25)
        # - No folio (+0.15)
        shape_score = 0.0
        if top_whitespace >= 0.20:
            shape_score += 0.35
        elif top_whitespace >= 0.10:
            shape_score += 0.20

        if first_line_font_ratio >= 1.25:
            shape_score += 0.35
        elif first_line_font_ratio >= 1.10:
            shape_score += 0.15

        if no_running_head:
            shape_score += 0.20

        if no_folio:
            shape_score += 0.10

        # Penalties: if page is packed with text starting right at y=0.06 with normal font
        if top_whitespace < 0.08 and first_line_font_ratio < 1.10:
            shape_score -= 0.40

        # If ordinary body page with running head and folio
        if not no_running_head and not no_folio and top_whitespace < 0.10:
            shape_score = min(0.10, shape_score)

        final_shape_score = max(0.0, min(1.0, shape_score))

        pages_res[p_idx] = PageShapeFeatures(
            page_index=p_idx,
            low_text_density_top=round(top_35_density, 4),
            no_running_head=no_running_head,
            large_top_whitespace=round(top_whitespace, 4),
            large_first_line_font=round(first_line_font_ratio, 3),
            no_folio=no_folio,
            is_part_divider=is_part_div,
            is_blank=False,
            is_cover_page=is_cover,
            opener_shape_score=round(final_shape_score, 4),
        )

    return PageShapeModel(pages=pages_res)
