"""
chapter_engine.signals.typography

Typography heading signal for chapter extraction.
Analyzes font size ratios, weight, case, centering, margins, and layout geometry
relative to column and body dimensions. Emits Candidate records conforming to
python/src/chapter_schemas.py with signal="typography_heading".
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from chapter_engine.doc_model import DocModel, EngineLine, EnginePage
from chapter_engine.headers_footers import HeaderFooterModel, HeaderFooterResult
from chapter_engine.signals.page_shape import PageShapeModel, analyze_page_shape

try:
    from python.src.chapter_schemas import Candidate, Evidence
except ImportError:
    from chapter_schemas import Candidate, Evidence

CONFIG_PATH = Path(__file__).parent.parent / "config" / "typography.json"

DEFAULT_CONFIG: Dict[str, Any] = {
    "emission_threshold": 0.40,
    "weights": {
        "size_ratio": 0.35,
        "is_bold": 0.20,
        "is_all_caps": 0.10,
        "is_centered": 0.15,
        "space_above": 0.15,
        "space_below": 0.10,
        "is_first_line": 0.15,
        "style_rarity": 0.15,
        "keyword_boost": 0.25,
        "numbering_boost": 0.25,
    },
    "penalties": {
        "toc_like": -0.50,
        "excessive_length": -0.40,
        "high_density_block": -0.30,
        "decimal_table": -0.50,
        "caption": -0.50,
    },
    "max_heading_chars": 120,
    "max_heading_words": 15,
    "min_heading_chars": 2,
    "header_margin_exclusion": 0.005,
    "footer_margin_exclusion": 0.005,
    "keywords": [
        "chapter", "kapitel", "chapitre", "capitulo", "capítulo", "glava",
        "rozdział", "глава", "part", "parte", "book", "buch", "livre", "libro",
        "appendix", "anhang", "annexe", "apéndice", "section", "preface",
        "foreword", "epilogue", "conclusion", "prologue", "introduction",
        "第", "章", "篇", "节"
    ],
    "numbering_patterns": [
        {
            "name": "keyword_number",
            "regex": r"^(?:chapter|kapitel|chapitre|capitulo|capítulo|glava|rozdział|глава|part|parte|book|buch|livre|libro|appendix|anhang|annexe|apéndice)\s+([0-9]+|[ivxlcdm]+|[a-z])\b",
            "flags": "i",
        },
        {
            "name": "numeric_prefix",
            "regex": r"^(?:chapter\s+)?([0-9]+|[ivxlcdm]+)[\.:\s\-]+",
            "flags": "i",
        },
        {
            "name": "cjk_chapter",
            "regex": r"^第\s*([0-9一二三四五六七八九十百千]+)\s*[章篇节]",
            "flags": "",
        },
        {
            "name": "cjk_number",
            "regex": r"^[一二三四五六七八九十百千]+[、\.\s]",
            "flags": "",
        },
    ],
}


def load_typography_config(config_path: Optional[str] = None) -> Dict[str, Any]:
    path = Path(config_path) if config_path else CONFIG_PATH
    if path.exists():
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return DEFAULT_CONFIG


def _is_all_caps(text: str) -> bool:
    alphas = [c for c in text if c.isalpha()]
    return len(alphas) >= 3 and all(c.isupper() for c in alphas)


_ROMAN_UPPER_PAT = r"(?=[MDCLXVI])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})"
_NUMERIC_ID_PAT = r"(?:\d+(?:[.-]\d+)*[a-zA-Z]?|[A-Z][.-]?\d+(?:[.-]\d+)*[a-zA-Z]?)"


def _is_caption(text: str) -> bool:
    s = text.strip()
    m = re.match(r"^(?:figure|fig\.|table|tab\.|listing|diagram|chart)\s+", s, re.IGNORECASE)
    if not m:
        return False
    rest = s[m.end():]
    # 1. Numeric / letter-prefix identifier (case-insensitive)
    if re.match(r"^" + _NUMERIC_ID_PAT + r"(?:[:.\s]|$)", rest, re.IGNORECASE):
        return True
    # 2. Roman numeral identifier (case-sensitive: must be uppercase)
    if re.match(r"^" + _ROMAN_UPPER_PAT + r"(?:[:.\s]|$)", rest):
        return True
    return False


def _is_decimal_table(text: str) -> bool:
    s = text.strip()
    # Matches solitary decimal numbering e.g. "1.0", "1.1", "1.1.1" or sequences of them
    if re.match(r"^\d+\.\d+(?:\.\d+)*$", s):
        return True
    tokens = s.split()
    if len(tokens) >= 2 and all(re.match(r"^\d+\.\d+(?:\.\d+)*$", t) for t in tokens):
        return True
    return False


def _is_toc_like(text: str) -> bool:
    s = text.strip()
    # Dot leaders of 2 or more dots or unicode ellipsis
    has_dots = bool(re.search(r"\.{2,}|\u2026", s))
    # Trailing page numbers (e.g. "Chapter 1 Intro ... 4" or "Intro   12")
    has_trailing_num = bool(re.search(r"\s+\d+$", s))
    return has_dots or (has_trailing_num and len(s) > 20 and not re.match(r"^(?:chapter|part)\s+\d+$", s, re.IGNORECASE))


_EXPLICIT_END_DOT_RE = re.compile(
    r"^(?:chapter|part|book|appendix|section|ch\.?|sec\.?)\s+(?:\d+|[ivxlcdm]+|[a-z])\.?$",
    re.IGNORECASE,
)
_LOWERCASE_ROMAN_PREFIX_RE = re.compile(r"^[ivxlcdm]+[.:)\s]+")
_EXPLICIT_TOP_MARKER_RE = re.compile(
    r"^(?:chapter|kapitel|chapitre|capitulo|capítulo|glava|rozdział|глава|part|parte|book|buch|livre|libro|appendix|anhang|annexe|apéndice|preface|foreword|prologue|epilogue|conclusion|introduction)\b|^第\s*[0-9一二三四五六七八九十百千]+\s*[章篇部]",
    re.IGNORECASE,
)


def _is_sentence_fragment(text: str) -> bool:
    """
    Reject sentence fragments and wrapped lowercase continuations from becoming
    chapter headings:
    - Lines starting with a lowercase continuation (e.g., "to designing the loops...")
    - Lines ending in clause/sentence punctuation (',', ';', or '.' on prose lines)
    """
    s = text.strip()
    if not s:
        return True

    # Leading closing delimiter or clause punctuation is a wrapped fragment,
    # never the start of a chapter heading (e.g. ") and Adversarial Test Set").
    if s[0] in (")", "]", "}", ",", ";", ":", "—", "–", "&", "+"):
        return True

    # Lowercase continuation check: first alphabetic character must not be lowercase
    # unless it is a lowercase roman numeral prefix (e.g. "ii. Overview").
    first_alpha = next((ch for ch in s if ch.isalpha()), None)
    if first_alpha is not None and first_alpha.islower():
        if not _LOWERCASE_ROMAN_PREFIX_RE.match(s):
            return True

    # Trailing comma or semicolon is a wrapped clause, never a chapter heading.
    if s.endswith((",", ";")):
        return True

    # Trailing period on multi-word prose sentences is not a heading, while
    # explicit markers like "Chapter 1." or short abbreviations remain allowed.
    if s.endswith("."):
        if _EXPLICIT_END_DOT_RE.match(s):
            return False
        words = s.split()
        if len(words) >= 3:
            return True
        if len(words) == 2 and not re.match(r"^(?:\d+|[ivxlcdm]+)\.?$", words[0], re.IGNORECASE):
            return True

    return False


def _starts_with_keyword(text: str, keywords: List[str]) -> bool:
    """Return true for heading terms at the start of a line, not body mentions."""
    candidate = text.strip()
    t_low = candidate.lower()
    for kw in keywords:
        if kw in ("第", "章", "篇", "节"):
            if candidate.startswith(kw):
                return True
        else:
            if re.match(r"^\b" + re.escape(kw) + r"\b", t_low):
                return True
    return False


def _has_numbering_pattern(text: str, patterns: List[Dict[str, str]]) -> bool:
    s = text.strip()
    for pat in patterns:
        flags = re.IGNORECASE if pat.get("flags") == "i" else 0
        if re.search(pat["regex"], s, flags):
            return True
    return False


def _filter_evidence_pages(evidence_pages: List[int], own_page: int) -> Tuple[List[int], int]:
    """
    Self-match guard filter: drops any occurrences on candidate's own page.
    Returns (filtered_pages, excluded_own_page_count).
    """
    filtered = [p for p in evidence_pages if p != own_page]
    excluded = len(evidence_pages) - len(filtered)
    return filtered, excluded


def extract_typography_candidates(
    doc_model: DocModel,
    header_footer_result: Optional[HeaderFooterResult] = None,
    config_path: Optional[str] = None,
    page_shape: Optional[PageShapeModel] = None,
) -> List[Candidate]:
    """
    Extracts heading candidates across all pages of a DocModel based on typographic
    and layout geometry features.
    """
    config = load_typography_config(config_path)
    weights = config["weights"]
    penalties = config["penalties"]
    threshold = config["emission_threshold"]
    keywords = config["keywords"]
    patterns = config["numbering_patterns"]

    if header_footer_result is None:
        header_footer_result = HeaderFooterModel.analyze(doc_model)
    if page_shape is None:
        page_shape = analyze_page_shape(doc_model, header_footer_result)
    cover_page_indices = {
        p_idx for p_idx, feat in page_shape.pages.items() if feat.is_cover_page
    }

    detected_header_band = header_footer_result.header_band_y if header_footer_result else 0.0
    # Top header margin floor: lines in the top 4.5% of page with body-sized or smaller font are header running matter
    effective_header_band = max(0.045, detected_header_band) if detected_header_band > 0 else 0.045
    footer_band_y = (header_footer_result.footer_band_y if header_footer_result else 0.95) - config.get("footer_margin_exclusion", 0.005)

    body_font_size = doc_model.body_font_size

    # Document-wide font style frequencies and line-text occurrence index
    style_counts: Dict[Tuple[str, float], int] = {}
    doc_line_text_pages: Dict[str, List[int]] = {}
    total_doc_lines = 0
    for page in doc_model.pages:
        p_num = page.page_index
        for line in page.lines:
            total_doc_lines += 1
            key = (line.font_name, round(line.font_size, 1))
            style_counts[key] = style_counts.get(key, 0) + 1
            s_txt = line.text.strip()
            doc_line_text_pages.setdefault(s_txt, []).append(p_num)

    candidates: List[Candidate] = []

    for page in doc_model.pages:
        p_idx = page.page_index

        # Group lines by column to compute column-relative margins & centers
        col_lines: Dict[int, List[EngineLine]] = {}
        for line in page.lines:
            # Exclude lines explicitly marked as header or footer
            if line.is_header or line.is_footer:
                continue
            # Exclude bottom margin running matter (folios, footer notes)
            if line.bbox.y1 > footer_band_y and line.font_size <= body_font_size * 1.05:
                continue
            # Exclude top margin running headers (body-sized or smaller text in top margin/header band)
            if line.bbox.y0 < effective_header_band and line.font_size <= body_font_size * 1.05 and not line.is_bold:
                continue
            if line.bbox.y0 < 0.045 and line.font_size <= body_font_size * 1.05:
                continue
            col_lines.setdefault(line.column_index, []).append(line)

        # Process each column
        for c_idx, lines in col_lines.items():
            if not lines:
                continue

            # Sort lines geometrically top-to-bottom
            sorted_lines = sorted(lines, key=lambda l: (l.bbox.y0, l.bbox.x0))

            # Column geometry
            col_x0 = min(l.bbox.x0 for l in sorted_lines)
            col_x1 = max(l.bbox.x1 for l in sorted_lines)
            col_width = max(0.01, col_x1 - col_x0)
            col_center = (col_x0 + col_x1) / 2.0

            for line_idx, line in enumerate(sorted_lines):
                text_clean = line.text.strip()
                if len(text_clean) < config.get("min_heading_chars", 2):
                    continue

                # Drop-cap filter: single isolated letter with huge font is a drop-cap, not a heading
                if len(text_clean) == 1 and text_clean.isalpha():
                    continue

                # Compute typographic features
                size_ratio = line.font_size / max(1.0, body_font_size)
                is_bold = line.is_bold
                is_all_caps = _is_all_caps(text_clean)
                line_center = (line.bbox.x0 + line.bbox.x1) / 2.0
                is_centered = abs(line_center - col_center) < (col_width * 0.15)

                # Vertical whitespace
                if line_idx > 0:
                    space_above = max(0.0, line.bbox.y0 - sorted_lines[line_idx - 1].bbox.y1)
                else:
                    # First line in column: distance from header band
                    space_above = max(0.0, line.bbox.y0 - effective_header_band)

                if line_idx + 1 < len(sorted_lines):
                    space_below = max(0.0, sorted_lines[line_idx + 1].bbox.y0 - line.bbox.y1)
                else:
                    space_below = max(0.0, footer_band_y - line.bbox.y1)

                is_first_line = (line_idx == 0)

                # Block density
                block_id = line.block_order
                lines_in_block = sum(1 for l in sorted_lines if l.block_order == block_id)

                # Style rarity
                style_key = (line.font_name, round(line.font_size, 1))
                recurrence = style_counts.get(style_key, 1) / max(1, total_doc_lines)
                is_rare_style = (recurrence < 0.05)

                # Semantic cues
                starts_with_keyword = _starts_with_keyword(text_clean, keywords)
                has_num = _has_numbering_pattern(text_clean, patterns)
                toc_like = _is_toc_like(text_clean)
                decimal_table = _is_decimal_table(text_clean)
                caption = _is_caption(text_clean)

                # Gating condition: line must possess at least one structural heading marker
                # (distinct font size, bold, all-caps, chapter keyword, or numbering prefix)
                has_heading_marker = (
                    size_ratio >= 1.15 or is_bold or is_all_caps or starts_with_keyword or has_num
                )
                if not has_heading_marker:
                    continue

                # Disqualify captions, decimal table rows, and sentence fragments
                if caption or decimal_table or _is_sentence_fragment(text_clean):
                    continue

                # Text length
                char_count = len(text_clean)
                word_count = len(text_clean.split())
                is_excessive_length = (char_count > config.get("max_heading_chars", 120) or word_count > config.get("max_heading_words", 15))

                # Indentation relative to column left margin (two-column invariant!)
                col_indent = max(0.0, line.bbox.x0 - col_x0)

                # Calculate score
                score = 0.0

                # 1. Size ratio
                if size_ratio >= 1.25:
                    score += weights["size_ratio"] * min(2.0, (size_ratio - 1.0))
                elif size_ratio >= 1.10:
                    score += weights["size_ratio"] * 0.5

                # 2. Weight and casing
                if is_bold:
                    score += weights["is_bold"]
                if is_all_caps:
                    score += weights["is_all_caps"]

                # 3. Alignment and positioning
                if is_centered:
                    score += weights["is_centered"]
                if space_above >= 0.03:
                    score += weights["space_above"]
                if space_below >= 0.02:
                    score += weights["space_below"]
                if is_first_line:
                    score += weights["is_first_line"]
                if is_rare_style:
                    score += weights["style_rarity"]

                # 4. Keyword and Numbering boosts
                if starts_with_keyword:
                    score += weights["keyword_boost"]
                if has_num:
                    score += weights["numbering_boost"]

                # 5. Penalties
                if toc_like:
                    # Lines with dot leaders or TOC folios are capped below emission threshold
                    score = min(0.30, score + penalties["toc_like"])
                if is_excessive_length:
                    score += penalties["excessive_length"]
                if lines_in_block >= 4:
                    score += penalties["high_density_block"]

                # Clamp to [0.0, 1.0]
                final_score = max(0.0, min(1.0, score))

                # Determine candidate level:
                # Chapter openers (large font ratio >= 1.25 or first line with keyword) are level 1
                # Subsections or secondary headings are level 2
                detected_level = 1
                if size_ratio < 1.20 and not starts_with_keyword and not is_first_line:
                    detected_level = 2

                if final_score >= threshold:
                    cand_id = f"typo_p{p_idx}_l{line.line_id}"

                    # Self-match guard: record which pages recurrence/matching evidence came from
                    raw_match_pages: List[int] = doc_line_text_pages.get(text_clean, [])

                    # Filter evidence pages through the self-match guard
                    used_match_pages, excluded_own_count = _filter_evidence_pages(raw_match_pages, p_idx)

                    # Compute self_matched over the evidence ACTUALLY USED:
                    self_matched = any(p == p_idx for p in used_match_pages)

                    feature_details = {
                        "size_ratio": round(size_ratio, 3),
                        "is_bold": is_bold,
                        "is_all_caps": is_all_caps,
                        "is_centered": is_centered,
                        "space_above": round(space_above, 4),
                        "space_below": round(space_below, 4),
                        "is_first_line": is_first_line,
                        "lines_in_block": lines_in_block,
                        "style_recurrence": round(recurrence, 4),
                        "column_index": c_idx,
                        "column_indent": round(col_indent, 4),
                        "has_keyword": starts_with_keyword,
                        "has_numbering": has_num,
                        "toc_like": toc_like,
                        "decimal_table": decimal_table,
                        "line_id": line.line_id,
                        # Self-match guard features:
                        "source_line_id": line.line_id,
                        "source_page_index": p_idx,
                        "self_page_matches_excluded": excluded_own_count,
                        "matched_page_count": len(used_match_pages),
                        "matched_pages": used_match_pages,
                        "self_matched": self_matched,
                    }

                    ev = Evidence(
                        signal="typography_heading",
                        raw_text=line.text,
                        page_index=p_idx,
                        y=line.bbox.y0,
                        font_size=line.font_size,
                        is_bold=is_bold,
                        confidence=round(final_score, 4),
                        details=feature_details,
                    )

                    cand = Candidate(
                        candidate_id=cand_id,
                        title=text_clean,
                        raw_heading=line.text,
                        candidate_page_index=p_idx,
                        y=line.bbox.y0,
                        detected_level=detected_level,
                        font_size=line.font_size,
                        relative_font_scale=round(size_ratio, 3),
                        signals=[ev],
                        confidence=round(final_score, 4),
                    )
                    candidates.append(cand)

    # Collapse cover / title-page clusters (pages 0-1) into a single Front Matter candidate
    if cover_page_indices:
        cover_cands = [c for c in candidates if c.candidate_page_index in cover_page_indices]
        non_cover_cands = [c for c in candidates if c.candidate_page_index not in cover_page_indices]
        if cover_cands:
            cover_cands.sort(key=lambda c: (c.candidate_page_index, c.y))
            anchor = cover_cands[0]
            anchor_ev = anchor.signals[0] if anchor.signals else None
            collapsed_ev = (
                anchor_ev.model_copy(
                    update={
                        "details": {
                            **(anchor_ev.details or {}),
                            "collapsed_cover_count": len(cover_cands),
                            "original_cover_title": anchor.title,
                        }
                    }
                )
                if anchor_ev is not None
                else None
            )
            front_matter_cand = anchor.model_copy(
                update={
                    "title": "Front Matter",
                    "raw_heading": anchor.raw_heading,
                    "y": 0.0 if anchor.candidate_page_index == 0 else anchor.y,
                    "detected_level": 1,
                    "signals": [collapsed_ev] if collapsed_ev is not None else list(anchor.signals),
                }
            )
            candidates = [front_matter_cand, *non_cover_cands]
        else:
            candidates = non_cover_cands

    # Separate top-tier chapter font sizes / explicit Chapter/Part markers from smaller subheadings
    non_cover_body_cands = [
        c for c in candidates if c.candidate_page_index not in cover_page_indices
    ]
    explicit_top_sizes = [
        c.font_size
        for c in non_cover_body_cands
        if c.font_size is not None and _EXPLICIT_TOP_MARKER_RE.match(c.title.strip())
    ]
    top_tier_font_size: Optional[float] = None
    if explicit_top_sizes:
        top_tier_font_size = min(explicit_top_sizes)
    else:
        sized = [c.font_size for c in non_cover_body_cands if c.font_size is not None]
        if len(sized) >= 2 and max(sized) > min(sized) * 1.18:
            top_tier_font_size = max(sized)

    if top_tier_font_size is not None and top_tier_font_size > 0:
        adjusted: List[Candidate] = []
        for cand in candidates:
            if (
                cand.candidate_page_index not in cover_page_indices
                and cand.font_size is not None
                and cand.font_size < top_tier_font_size * 0.88
                and not _EXPLICIT_TOP_MARKER_RE.match(cand.title.strip())
            ):
                adjusted.append(cand.model_copy(update={"detected_level": 2}))
            else:
                adjusted.append(cand)
        candidates = adjusted

    return candidates
