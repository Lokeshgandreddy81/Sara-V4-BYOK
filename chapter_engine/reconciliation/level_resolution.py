"""
chapter_engine.reconciliation.level_resolution

Step 3 of Phase 5: Resolves which hierarchy level corresponds to part, chapter,
front_matter, back_matter, and other per docs/chapters/SPEC.md v1.0.0.
Flags hierarchy ambiguity rather than guessing.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Tuple

from pydantic import BaseModel, Field

from chapter_engine.doc_model import DocModel
from chapter_engine.page_map import PageMapResult
from chapter_engine.reconciliation.alignment import AlignedEntry
from chapter_engine.reconciliation.cascade import load_reconciliation_config, normalize_heading_text
from chapter_engine.signals.sequence import extract_number_from_heading

try:
    from python.src.chapter_schemas import Boundary, SegmentType, UncertainBoundary
except ImportError:
    from chapter_schemas import Boundary, SegmentType, UncertainBoundary


_SUBSECTION_NUM_RE = re.compile(r"^\s*\d+\.\d+(?:\.\d+)*[\.\:\s\-]+")
_CHAPTER_NUM_RE = re.compile(
    r"(?:^|[\s,\-\—\–:;])(?:chapter|kapitel|chapitre|capitulo|capítulo|capitolo|glava|rozdział|глава)\s+"
    r"([0-9]+|[ivxlcdm]+)\b",
    re.IGNORECASE,
)
_APPENDIX_NUM_RE = re.compile(
    r"^\s*(?:appendix|anhang|annexe|apéndice|apendice|приложение)\s+([a-z0-9]+)\b",
    re.IGNORECASE,
)
_CJK_CHAPTER_RE = re.compile(r"第\s*([0-9一二三四五六七八九十百千]+)\s*[章]")
_CJK_PART_RE = re.compile(r"^\s*第\s*([0-9一二三四五六七八九十百千]+)\s*[部篇卷]")


class ResolvedEntry(BaseModel):
    entry: AlignedEntry
    segment_type: SegmentType
    display_number: Optional[str] = None
    parent_part_index: Optional[int] = None
    is_dropped_section: bool = False


class LevelResolutionResult(BaseModel):
    resolved: List[ResolvedEntry] = Field(default_factory=list)
    dropped_sections: List[AlignedEntry] = Field(default_factory=list)
    flags: List[str] = Field(default_factory=list)
    uncertain_boundaries: List[UncertainBoundary] = Field(default_factory=list)
    chapter_level: int = 1


def _matches_any_keyword(norm_text: str, keywords: List[str]) -> bool:
    if not norm_text:
        return False
    tokens = norm_text.split()
    first_tok = tokens[0] if tokens else ""
    for kw in keywords:
        k = normalize_heading_text(kw, strip_prefix=False)
        if not k:
            continue
        if norm_text == k or norm_text.startswith(k + " ") or first_tok == k:
            return True
    return False


def _contains_keyword(norm_text: str, keywords: List[str]) -> bool:
    if not norm_text:
        return False
    padded = f" {norm_text} "
    for kw in keywords:
        k = normalize_heading_text(kw, strip_prefix=False)
        if not k:
            continue
        if f" {k} " in padded:
            return True
    return False


def _extract_display_number(title: str, seg_type: SegmentType) -> Optional[str]:
    if seg_type in ("front_matter", "other"):
        return None
    if seg_type == "back_matter":
        m = _APPENDIX_NUM_RE.match(title)
        return m.group(1).upper() if m else None

    m = _CHAPTER_NUM_RE.search(title)
    if m:
        return m.group(1)
    m = _CJK_CHAPTER_RE.search(title)
    if m:
        return m.group(1)
    parsed = extract_number_from_heading(title)
    if parsed is not None:
        num_val, num_type, part_prefix = parsed
        if part_prefix:
            return f"{part_prefix}.{num_val}"
        return str(num_val)
    return None



def _estimate_span_word_count(
    doc_model: DocModel,
    start_page: int,
    start_y: float,
    end_page: int,
    end_y: Optional[float],
) -> int:
    """Counts non-header/footer body words between two normalized vertical boundaries."""
    total_words = 0
    clamped_start = max(0, min(doc_model.total_pages - 1, start_page))
    clamped_end = max(clamped_start, min(doc_model.total_pages - 1, end_page))
    for p_idx in range(clamped_start, clamped_end + 1):
        page = doc_model.pages[p_idx]
        for ln in page.lines:
            if ln.is_header or ln.is_footer:
                continue
            y0 = ln.bbox.y0
            if p_idx == clamped_start and y0 < start_y - 0.005:
                continue
            if p_idx == clamped_end and end_y is not None and y0 >= end_y - 0.005:
                continue
            total_words += len(ln.text.split())
    return total_words


def resolve_structural_levels(
    entries: List[AlignedEntry],
    page_map: Optional[PageMapResult] = None,
    total_pages: int = 1,
    config: Optional[Dict[str, Any]] = None,
    doc_model: Optional[DocModel] = None,
) -> LevelResolutionResult:
    """
    Classifies aligned entries into SPEC SegmentTypes ('front_matter', 'part',
    'chapter', 'back_matter', 'other'), drops sub-chapter sections (SPEC Ruling 3),
    links child chapters to enclosing 'part' segments, and raises LEVEL_AMBIGUITY
    flags + UncertainBoundary records when hierarchy levels are ambiguous.
    """
    cfg = (config or load_reconciliation_config()).get("level_resolution", {})
    part_kws: List[str] = cfg.get("part_keywords", ["part", "volume", "book"])
    front_kws: List[str] = cfg.get("front_matter_keywords", ["preface", "foreword", "contents"])
    back_kws: List[str] = cfg.get("back_matter_keywords", ["appendix", "bibliography", "index", "glossary"])
    intro_kws: List[str] = cfg.get("introduction_keywords", ["introduction"])
    chapter_kws: List[str] = cfg.get("chapter_keywords", ["chapter"])
    min_chapter_word_count = int(cfg.get("min_chapter_word_count", 200))
    merge_same_page_micro = bool(cfg.get("merge_same_page_micro_entries", True))

    # Drop any residual level-99 (list of figures / tables) entries
    usable = [e for e in entries if e.detected_level != 99]
    if not usable:
        return LevelResolutionResult()

    # Determine whether distinct Part level exists above Chapter level
    # Compound headings like "Part 1, Chapter 2: ..." name a chapter, not a standalone part.
    has_explicit_part = False
    for e in usable:
        norm = normalize_heading_text(e.title, strip_prefix=False)
        is_chap_kw = _contains_keyword(norm, chapter_kws) or bool(_CJK_CHAPTER_RE.search(e.title))
        is_part_kw = (not is_chap_kw) and (
            _matches_any_keyword(norm, part_kws) or bool(_CJK_PART_RE.match(e.title))
        )
        if is_part_kw:
            has_explicit_part = True
            break

    distinct_levels = sorted({e.detected_level for e in usable})
    flags: List[str] = []
    uncertain: List[UncertainBoundary] = []

    # Determine primary chapter level
    chapter_level = distinct_levels[0]
    if has_explicit_part and len(distinct_levels) >= 2:
        # Check if level 1 entries are parts and level 2 entries are chapters
        lvl1 = [e for e in usable if e.detected_level == distinct_levels[0]]
        lvl2 = [e for e in usable if e.detected_level == distinct_levels[1]]
        lvl1_part_count = sum(
            1 for e in lvl1 if _matches_any_keyword(normalize_heading_text(e.title, strip_prefix=False), part_kws)
            or bool(_CJK_PART_RE.match(e.title))
        )
        lvl1_chap_count = sum(
            1 for e in lvl1 if _contains_keyword(normalize_heading_text(e.title, strip_prefix=False), chapter_kws)
            or bool(_CJK_CHAPTER_RE.search(e.title))
        )
        if lvl1_part_count >= 1 and lvl1_chap_count == 0 and len(lvl2) >= 2:
            chapter_level = distinct_levels[1]
        elif len(distinct_levels) >= 3 and lvl1_part_count == 0:
            flags.append("LEVEL_AMBIGUITY")
            uncertain.append(
                UncertainBoundary(
                    boundary=Boundary(
                        page_index=usable[0].target_page_index,
                        y=usable[0].target_y,
                        line_id=usable[0].matched_line_id,
                    ),
                    reason=f"Ambiguous multi-level hierarchy without clear Part markers: levels={distinct_levels}",
                )
            )
    elif len(distinct_levels) >= 3 and not has_explicit_part:
        # Check if deeper levels are simply numbered subsections (1.1, 1.2)
        deep_entries = [e for e in usable if e.detected_level > distinct_levels[0]]
        non_sub = [e for e in deep_entries if not _SUBSECTION_NUM_RE.match(e.title)]
        if len(non_sub) >= 3:
            flags.append("LEVEL_AMBIGUITY")
            uncertain.append(
                UncertainBoundary(
                    boundary=Boundary(
                        page_index=non_sub[0].target_page_index,
                        y=non_sub[0].target_y,
                        line_id=non_sub[0].matched_line_id,
                    ),
                    reason=f"Unresolved hierarchy depth across {len(distinct_levels)} levels without Part keywords",
                )
            )

    # First pass: locate first clear chapter index to contextualize front/back matter
    first_chapter_pos: Optional[int] = None
    last_chapter_pos: Optional[int] = None
    for idx, e in enumerate(usable):
        norm = normalize_heading_text(e.title, strip_prefix=False)
        if _contains_keyword(norm, chapter_kws) or _CJK_CHAPTER_RE.search(e.title):
            if first_chapter_pos is None:
                first_chapter_pos = idx
            last_chapter_pos = idx
        elif (
            not _matches_any_keyword(norm, front_kws)
            and not _matches_any_keyword(norm, back_kws)
            and not _matches_any_keyword(norm, part_kws)
            and not _SUBSECTION_NUM_RE.match(e.title)
            and e.detected_level <= chapter_level
        ):
            if first_chapter_pos is None:
                first_chapter_pos = idx
            last_chapter_pos = idx

    # Embedded bookmarks and printed TOC entries take precedence as authoritative
    # top-level boundaries when mixed with typography-only candidates.
    has_authoritative_outline = any(
        e.source_signal in ("outline_bookmark", "printed_toc") for e in usable
    )
    authoritative_pages = {
        e.target_page_index
        for e in usable
        if e.source_signal in ("outline_bookmark", "printed_toc")
    }

    resolved: List[ResolvedEntry] = []
    dropped_sections: List[AlignedEntry] = []
    current_part_resolved_idx: Optional[int] = None

    for idx, e in enumerate(usable):
        norm = normalize_heading_text(e.title, strip_prefix=False)
        is_sub_num = bool(_SUBSECTION_NUM_RE.match(e.title))
        is_front_kw = _matches_any_keyword(norm, front_kws)
        is_back_kw = _matches_any_keyword(norm, back_kws)
        is_chap_kw = _contains_keyword(norm, chapter_kws) or bool(_CJK_CHAPTER_RE.search(e.title))
        is_part_kw = (not is_chap_kw) and (
            _matches_any_keyword(norm, part_kws) or bool(_CJK_PART_RE.match(e.title))
        )
        is_intro_kw = _matches_any_keyword(norm, intro_kws)
        is_explicit_structural = is_chap_kw or is_part_kw or is_front_kw or is_back_kw
        # Sub-chapter sections dropped per SPEC Ruling 3
        if is_sub_num or (e.detected_level > chapter_level and not is_chap_kw and not is_back_kw):
            dropped_sections.append(e)
            continue

        # Prioritize authoritative bookmarks/TOC over supplemental typography-only entries
        if (
            has_authoritative_outline
            and e.source_signal == "typography_heading"
            and (e.target_page_index in authoritative_pages or not is_explicit_structural)
        ):
            dropped_sections.append(e)
            continue

        # Collapse dense same-page typography subheadings / micro-entries into parent chapter
        if (
            merge_same_page_micro
            and e.source_signal == "typography_heading"
            and not is_explicit_structural
            and resolved
        ):
            prev_entry = resolved[-1].entry
            if prev_entry.target_page_index == e.target_page_index:
                dropped_sections.append(e)
                continue
            if doc_model is not None and min_chapter_word_count > 0:
                next_entry = usable[idx + 1] if idx + 1 < len(usable) else None
                end_page = (
                    next_entry.target_page_index
                    if next_entry is not None
                    else max(0, doc_model.total_pages - 1)
                )
                end_y = next_entry.target_y if next_entry is not None else None
                if end_page == e.target_page_index:
                    span_words = _estimate_span_word_count(
                        doc_model, e.target_page_index, e.target_y, end_page, end_y
                    )
                    if span_words < min_chapter_word_count:
                        dropped_sections.append(e)
                        continue

        # Classify SegmentType per SPEC Section 2 & Rulings 1-6, 11
        in_roman_front = False
        if page_map is not None and e.target_page_index in page_map.mapping:
            in_roman_front = page_map.mapping[e.target_page_index].style == "roman"

        seg_type: SegmentType
        if is_part_kw:
            seg_type = "part"
        elif is_back_kw and (last_chapter_pos is None or idx >= first_chapter_pos if first_chapter_pos is not None else True):
            seg_type = "back_matter"
        elif is_front_kw and (first_chapter_pos is None or idx < first_chapter_pos):
            seg_type = "front_matter"
        elif is_intro_kw and not is_chap_kw and extract_number_from_heading(e.title) is None and (
            in_roman_front or (first_chapter_pos is not None and idx < first_chapter_pos)
        ):
            seg_type = "front_matter"
        elif in_roman_front and not is_chap_kw and (first_chapter_pos is not None and idx < first_chapter_pos):
            seg_type = "front_matter"
        else:
            seg_type = "chapter"

        parent_part_idx: Optional[int] = None
        if seg_type == "part":
            current_part_resolved_idx = len(resolved)
        elif seg_type == "chapter":
            parent_part_idx = current_part_resolved_idx
        elif seg_type == "back_matter":
            current_part_resolved_idx = None

        disp_num = _extract_display_number(e.title, seg_type)
        resolved.append(
            ResolvedEntry(
                entry=e,
                segment_type=seg_type,
                display_number=disp_num,
                parent_part_index=parent_part_idx,
            )
        )

    return LevelResolutionResult(
        resolved=resolved,
        dropped_sections=dropped_sections,
        flags=sorted(set(flags)),
        uncertain_boundaries=uncertain,
        chapter_level=chapter_level,
    )
