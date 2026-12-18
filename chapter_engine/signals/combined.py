"""
chapter_engine.signals.combined

Unified candidate signal extraction pipeline for chapter_engine.
Executes all candidate discovery signals (bookmarks, printed TOC, typography heading,
chapter-opener page shape, and numbering sequences) in a single deterministic pass.

Guarantees:
- Single PDF open pass.
- Zero decision making (no chapter selection, no boundary pruning).
- 100% deterministic output.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional, Union

import pypdfium2 as pdfium

from chapter_engine.doc_model import DocModel
from chapter_engine.headers_footers import HeaderFooterModel, HeaderFooterResult
from chapter_engine.page_map import PageMapModel, PageMapResult
from chapter_engine.signals.bookmarks import extract_bookmarks
from chapter_engine.signals.printed_toc import extract_printed_toc
from chapter_engine.signals.typography import extract_typography_candidates
from chapter_engine.signals.page_shape import analyze_page_shape, PageShapeModel
from chapter_engine.signals.sequence import (
    analyze_sequences,
    augment_candidates_with_sequence_evidence,
    SequenceAnalysisResult,
)

try:
    from python.src.chapter_schemas import Candidate
except ImportError:
    from chapter_schemas import Candidate


def extract_all_signals_v2(
    pdf_source: Union[str, Path, bytes, Any],
    doc_model: Optional[DocModel] = None,
    page_map: Optional[PageMapResult] = None,
    header_footer_result: Optional[HeaderFooterResult] = None,
    typography_config_path: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Unified signal extractor parsing a PDF in a single pass to emit candidates
    and structural features for all Phase 4B-1 and Phase 4B-2 signals.
    """
    if doc_model is None:
        doc_model = DocModel.from_pdf(pdf_source)

    bookmark_candidates = extract_bookmarks(doc_model.raw_toc, total_pages=doc_model.total_pages)

    # 1. Header/Footer Analysis (DocModel only, 0 open calls)
    if header_footer_result is None:
        header_footer_result = HeaderFooterModel.analyze(doc_model)

    # 2. Page Map Model (DocModel only, 0 open calls)
    if page_map is None:
        page_map = PageMapModel.build(doc_model, header_footer_result)

    # 3. Printed TOC (DocModel only, 0 open calls)
    toc_candidates = extract_printed_toc(doc_model, page_map)

    # 4. Chapter-Opener Page-Shape Signal (DocModel only, 0 open calls)
    page_shape_model = analyze_page_shape(doc_model, header_footer_result)

    # 5. Typography Heading Signal (DocModel only, 0 open calls)
    typo_candidates = extract_typography_candidates(
        doc_model,
        header_footer_result,
        config_path=typography_config_path,
        page_shape=page_shape_model,
    )

    # 6. Numbering Sequence Signal (Candidates only, 0 open calls)
    all_raw_cands = typo_candidates + toc_candidates + bookmark_candidates
    seq_analysis = analyze_sequences(all_raw_cands)
    augmented_typo = augment_candidates_with_sequence_evidence(typo_candidates, seq_analysis)

    return {
        "bookmarks": bookmark_candidates,
        "printed_toc": toc_candidates,
        "typography": augmented_typo,
        "page_shape": page_shape_model,
        "sequence_analysis": seq_analysis,
    }
