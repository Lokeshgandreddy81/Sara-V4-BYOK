"""
chapter_engine.reconciliation.consistency

Step 4 of Phase 5: Named consistency checks over ordered resolved boundaries
plus targeted, relaxed gap-window heading search on numbering/count mismatches.

Named flags covered:
- NUMBERING_GAP
- NUMBERING_DUPLICATE
- CHAPTER_LENGTH_OUTLIER
- TOC_COUNT_MISMATCH
- NON_MONOTONIC_PAGES
- ZERO_OR_ONE_PAGE_CHAPTER
- DUPLICATE_TITLES
- IMPLAUSIBLE_FIRST_CHAPTER (too early OR too late)
- FRONT_MATTER_CHAPTER_HEADING
- UNMATCHED_TOC_ENTRY
- UNVERIFIED_BOUNDARY
"""

from __future__ import annotations

import re
from statistics import median
from typing import Any, Dict, List, Optional, Set, Tuple

from pydantic import BaseModel, Field

from chapter_engine.doc_model import DocModel
from chapter_engine.reconciliation.alignment import AlignedEntry
from chapter_engine.reconciliation.cascade import (
    get_body_lines,
    load_reconciliation_config,
    normalize_heading_text,
)
from chapter_engine.reconciliation.level_resolution import ResolvedEntry
from chapter_engine.signals.sequence import extract_number_from_heading

try:
    from python.src.chapter_schemas import Boundary, Candidate, Evidence, UncertainBoundary, Y_TOLERANCE
except ImportError:
    from chapter_schemas import Boundary, Candidate, Evidence, UncertainBoundary, Y_TOLERANCE


class ConsistencyCheckResult(BaseModel):
    flags: List[str] = Field(default_factory=list)
    boundary_flags: Dict[int, List[str]] = Field(default_factory=dict)
    uncertain_boundaries: List[UncertainBoundary] = Field(default_factory=list)
    gap_windows: List[Tuple[int, int]] = Field(default_factory=list)


def _add_flag(
    flags_set: Set[str],
    boundary_flags: Dict[int, List[str]],
    idx: Optional[int],
    flag: str,
) -> None:
    flags_set.add(flag)
    if idx is not None:
        lst = boundary_flags.setdefault(idx, [])
        if flag not in lst:
            lst.append(flag)


def check_boundary_consistency(
    resolved: List[ResolvedEntry],
    total_pages: int,
    doc_model: Optional[DocModel] = None,
    expected_toc_count: Optional[int] = None,
    toc_page_indices: Optional[Set[int]] = None,
    config: Optional[Dict[str, Any]] = None,
) -> ConsistencyCheckResult:
    """
    Runs all named Playbook Phase 5 Step 4 consistency checks over resolved entries.
    """
    cfg = (config or load_reconciliation_config()).get("consistency", {})
    min_pages_outlier = int(cfg.get("min_pages_for_length_outlier", 6))
    max_len_mult = float(cfg.get("max_length_median_multiplier", 4.0))
    min_len_mult = float(cfg.get("min_length_median_multiplier", 0.20))
    max_first_ratio = float(cfg.get("max_first_chapter_page_ratio", 0.35))
    min_pages_late_first = int(cfg.get("min_pages_for_late_first_chapter", 15))
    min_pages_short_flag = int(cfg.get("min_pages_for_short_chapter_flag", 10))
    fm_min_scale = float(cfg.get("front_matter_heading_min_scale", 1.35))

    flags_set: Set[str] = set()
    boundary_flags: Dict[int, List[str]] = {}
    uncertain: List[UncertainBoundary] = []
    gap_windows: List[Tuple[int, int]] = []
    toc_pages = set(toc_page_indices or set())

    if not resolved:
        return ConsistencyCheckResult()

    # 1. Unmatched TOC entry & unverified boundary checks
    for idx, r in enumerate(resolved):
        e = r.entry
        if e.source_signal == "printed_toc" and not e.is_matched:
            _add_flag(flags_set, boundary_flags, idx, "UNMATCHED_TOC_ENTRY")
            uncertain.append(
                UncertainBoundary(
                    boundary=Boundary(page_index=e.target_page_index, y=e.target_y, line_id=e.matched_line_id),
                    reason=f"TOC entry '{e.title}' could not be matched to a body heading",
                )
            )
        if not e.is_verified or e.matched_line_id is None:
            _add_flag(flags_set, boundary_flags, idx, "UNVERIFIED_BOUNDARY")
            uncertain.append(
                UncertainBoundary(
                    boundary=Boundary(page_index=e.target_page_index, y=e.target_y, line_id=e.matched_line_id),
                    reason=f"Boundary '{e.title}' has no verified heading line on target page {e.target_page_index}",
                )
            )

    # 2. Non-monotonic pages / (page, y) order
    for idx in range(len(resolved) - 1):
        cur = resolved[idx].entry
        nxt = resolved[idx + 1].entry
        bad_page = nxt.target_page_index < cur.target_page_index
        bad_y = (
            nxt.target_page_index == cur.target_page_index
            and (nxt.target_y - cur.target_y) <= Y_TOLERANCE
        )
        if bad_page or bad_y:
            _add_flag(flags_set, boundary_flags, idx + 1, "NON_MONOTONIC_PAGES")
            uncertain.append(
                UncertainBoundary(
                    boundary=Boundary(page_index=nxt.target_page_index, y=nxt.target_y, line_id=nxt.matched_line_id),
                    reason=f"Non-monotonic boundary order between '{cur.title}' (p{cur.target_page_index}) and '{nxt.title}' (p{nxt.target_page_index})",
                )
            )

    # 3. Chapter numbering gaps and duplicates (respecting per-part restarts per SPEC Ruling 12)
    chapters: List[Tuple[int, ResolvedEntry]] = [
        (idx, r) for idx, r in enumerate(resolved) if r.segment_type == "chapter"
    ]
    by_part: Dict[Optional[int], List[Tuple[int, int, ResolvedEntry]]] = {}
    for idx, r in chapters:
        parsed = extract_number_from_heading(r.entry.title)
        if parsed is not None and isinstance(parsed[0], int):
            by_part.setdefault(r.parent_part_index, []).append((idx, parsed[0], r))

    for part_key, seq in by_part.items():
        seen_verified_nums: Set[int] = set()
        for pos, (idx, num, r) in enumerate(seq):
            current_is_verified = r.entry.is_verified and r.entry.matched_line_id is not None
            if current_is_verified:
                if num in seen_verified_nums:
                    _add_flag(flags_set, boundary_flags, idx, "NUMBERING_DUPLICATE")
                    uncertain.append(
                        UncertainBoundary(
                            boundary=Boundary(
                                page_index=r.entry.target_page_index,
                                y=r.entry.target_y,
                                line_id=r.entry.matched_line_id,
                            ),
                            reason=f"Duplicate chapter number {num} within same part scope",
                        )
                    )
                seen_verified_nums.add(num)

            if pos > 0:
                prev_idx, prev_num, prev_r = seq[pos - 1]
                pair_is_verified = all(
                    entry.entry.is_verified and entry.entry.matched_line_id is not None
                    for entry in (prev_r, r)
                )
                if not pair_is_verified:
                    continue

                if num > prev_num + 1:
                    _add_flag(flags_set, boundary_flags, idx, "NUMBERING_GAP")
                    gap_windows.append((prev_r.entry.target_page_index, r.entry.target_page_index))
                    uncertain.append(
                        UncertainBoundary(
                            boundary=Boundary(
                                page_index=r.entry.target_page_index,
                                y=r.entry.target_y,
                                line_id=r.entry.matched_line_id,
                            ),
                            reason=f"Chapter numbering gap between {prev_num} and {num}",
                        )
                    )

    # 4. TOC count mismatch
    if expected_toc_count is not None and expected_toc_count > 0:
        detected_non_part = len(resolved)
        tol = int(cfg.get("toc_count_mismatch_tolerance", 0))
        if abs(detected_non_part - expected_toc_count) > tol:
            _add_flag(flags_set, boundary_flags, None, "TOC_COUNT_MISMATCH")
            uncertain.append(
                UncertainBoundary(
                    boundary=Boundary(
                        page_index=resolved[0].entry.target_page_index,
                        y=resolved[0].entry.target_y,
                        line_id=resolved[0].entry.matched_line_id,
                    ),
                    reason=f"Detected {detected_non_part} boundaries vs {expected_toc_count} TOC entries",
                )
            )

    # 5. Chapter length outliers & zero/one-page chapters
    chap_lengths: List[Tuple[int, int, ResolvedEntry]] = []
    for i, (idx, r) in enumerate(chapters):
        start_p = r.entry.target_page_index
        # End at next resolved entry (or end of doc)
        next_p = resolved[idx + 1].entry.target_page_index if idx + 1 < len(resolved) else total_pages
        span = max(0, next_p - start_p)
        chap_lengths.append((idx, span, r))

        if total_pages >= min_pages_short_flag and span <= 1:
            # Allow genuine mid-page short chapters only when flagged for review
            _add_flag(flags_set, boundary_flags, idx, "ZERO_OR_ONE_PAGE_CHAPTER")
            uncertain.append(
                UncertainBoundary(
                    boundary=Boundary(
                        page_index=r.entry.target_page_index,
                        y=r.entry.target_y,
                        line_id=r.entry.matched_line_id,
                    ),
                    reason=f"Chapter '{r.entry.title}' spans only {span} page(s) in a {total_pages}-page document",
                )
            )

    if len(chap_lengths) >= 3 and total_pages >= min_pages_outlier:
        med_len = median([span for _, span, _ in chap_lengths])
        if med_len >= 2:
            for idx, span, r in chap_lengths:
                if span > med_len * max_len_mult or (span < med_len * min_len_mult and span < 2):
                    _add_flag(flags_set, boundary_flags, idx, "CHAPTER_LENGTH_OUTLIER")
                    uncertain.append(
                        UncertainBoundary(
                            boundary=Boundary(
                                page_index=r.entry.target_page_index,
                                y=r.entry.target_y,
                                line_id=r.entry.matched_line_id,
                            ),
                            reason=f"Chapter '{r.entry.title}' length ({span} pages) is an outlier vs median {med_len:.1f}",
                        )
                    )

    # 6. Duplicate titles
    seen_titles: Dict[str, int] = {}
    for idx, r in enumerate(resolved):
        nt = normalize_heading_text(r.entry.title, strip_prefix=False)
        if not nt:
            continue
        if nt in seen_titles:
            _add_flag(flags_set, boundary_flags, idx, "DUPLICATE_TITLES")
            uncertain.append(
                UncertainBoundary(
                    boundary=Boundary(
                        page_index=r.entry.target_page_index,
                        y=r.entry.target_y,
                        line_id=r.entry.matched_line_id,
                    ),
                    reason=f"Duplicate boundary title '{r.entry.title}'",
                )
            )
        else:
            seen_titles[nt] = idx

    # 7. Implausibly early OR implausibly late first chapter
    if chapters and total_pages >= min_pages_late_first:
        first_idx, first_chap = chapters[0]
        fp = first_chap.entry.target_page_index
        if fp / max(1, total_pages) > max_first_ratio:
            _add_flag(flags_set, boundary_flags, first_idx, "IMPLAUSIBLE_FIRST_CHAPTER")
            uncertain.append(
                UncertainBoundary(
                    boundary=Boundary(
                        page_index=fp,
                        y=first_chap.entry.target_y,
                        line_id=first_chap.entry.matched_line_id,
                    ),
                    reason=f"First chapter starts implausibly late at page {fp} of {total_pages}",
                )
            )
        # Implausibly early: chapter on page 0 when TOC pages exist after page 0
        if fp == 0 and any(tp > 0 for tp in toc_pages):
            _add_flag(flags_set, boundary_flags, first_idx, "IMPLAUSIBLE_FIRST_CHAPTER")
            uncertain.append(
                UncertainBoundary(
                    boundary=Boundary(
                        page_index=fp,
                        y=first_chap.entry.target_y,
                        line_id=first_chap.entry.matched_line_id,
                    ),
                    reason=f"First chapter starts at page 0 before detected TOC page(s) {sorted(toc_pages)}",
                )
            )

    # 8. Front matter containing chapter-like headings
    if doc_model is not None and chapters:
        first_chap_page = chapters[0][1].entry.target_page_index
        body_fs = max(doc_model.body_font_size, 1.0)
        for p in range(0, min(first_chap_page, doc_model.total_pages)):
            if p in toc_pages:
                continue
            for ln in get_body_lines(doc_model.pages[p])[:6]:
                if ln.font_size / body_fs < fm_min_scale:
                    continue
                parsed = extract_number_from_heading(ln.text)
                if parsed is not None and isinstance(parsed[0], int) and parsed[0] == 1:
                    _add_flag(flags_set, boundary_flags, chapters[0][0], "FRONT_MATTER_CHAPTER_HEADING")
                    uncertain.append(
                        UncertainBoundary(
                            boundary=Boundary(
                                page_index=p,
                                y=max(0.0, min(1.0, ln.bbox.y0)),
                                line_id=ln.line_id,
                            ),
                            reason=f"Chapter-like heading '{ln.text.strip()[:60]}' found in front matter on page {p}",
                        )
                    )
                    break

    return ConsistencyCheckResult(
        flags=sorted(flags_set),
        boundary_flags=boundary_flags,
        uncertain_boundaries=uncertain,
        gap_windows=gap_windows,
    )



_LOWER_ROMAN_PREFIX_RE = re.compile(r"^(?:[ivxlcdm]+)[\.\):\s\-]+", re.IGNORECASE)


def _is_sentence_fragment_heading(text: str) -> bool:
    stripped = text.strip()
    if not stripped:
        return True
    if stripped.endswith((",", ";")):
        return True
    if stripped[0].islower() and not _LOWER_ROMAN_PREFIX_RE.match(stripped):
        return True
    if stripped.endswith("."):
        words = stripped.rstrip(".").split()
        if len(words) >= 4:
            return True
    return False


def targeted_gap_search(
    doc_model: DocModel,
    gap_windows: List[Tuple[int, int]],
    existing_pages: Set[int],
    toc_pages: Set[int],
    typography_candidates: Optional[List[Candidate]] = None,
    config: Optional[Dict[str, Any]] = None,
) -> List[AlignedEntry]:
    """
    Targeted, relaxed heading search restricted to specific gap windows [p_lo, p_hi]
    triggered by NUMBERING_GAP or TOC_COUNT_MISMATCH.
    """
    if not gap_windows:
        return []
    cfg = (config or load_reconciliation_config()).get("consistency", {})
    min_conf = float(cfg.get("gap_search_min_confidence", 0.30))
    max_per_gap = int(cfg.get("max_candidates_per_gap", 5))
    body_fs = max(doc_model.body_font_size, 1.0)

    found: List[AlignedEntry] = []
    seen_lines: Set[str] = set()

    # First check relaxed typography candidates inside the gap window
    for lo, hi in gap_windows:
        gap_count = 0
        for c in typography_candidates or []:
            if gap_count >= max_per_gap:
                break
            p = c.candidate_page_index
            if not (lo < p < hi):
                continue
            if p in existing_pages or p in toc_pages:
                continue
            if c.confidence < min_conf:
                continue
            if c.detected_level > 1 or _is_sentence_fragment_heading(c.title):
                continue
            lid = None
            for ev in c.signals:
                if ev.details and ev.details.get("line_id"):
                    lid = str(ev.details["line_id"])
                    break
            if lid and lid in seen_lines:
                continue
            if lid:
                seen_lines.add(lid)
            gap_count += 1
            found.append(
                AlignedEntry(
                    toc_entry_index=-1,
                    candidate_id=f"gap_{c.candidate_id}",
                    title=c.title,
                    raw_heading=c.raw_heading,
                    detected_level=c.detected_level,
                    target_page_index=p,
                    target_y=c.y,
                    matched_line_id=lid,
                    title_similarity=1.0,
                    heading_strength=min(1.0, c.confidence),
                    alignment_score=min(1.0, c.confidence),
                    is_matched=True,
                    is_verified=(lid is not None),
                    source_signal="typography_heading",
                    signals=list(c.signals),
                )
            )

        # Fallback: direct scan for numbered heading lines in the gap window
        if gap_count < max_per_gap:
            for p in range(max(0, lo + 1), min(doc_model.total_pages, hi)):
                if gap_count >= max_per_gap:
                    break
                if p in existing_pages or p in toc_pages:
                    continue
                for ln in get_body_lines(doc_model.pages[p])[:5]:
                    if ln.line_id in seen_lines:
                        continue
                    if ln.font_size / body_fs < 1.15 and not ln.is_bold:
                        continue
                    if extract_number_from_heading(ln.text) is not None and len(ln.text.strip()) <= 100:
                        seen_lines.add(ln.line_id)
                        ev = Evidence(
                            signal="typography_heading",
                            raw_text=ln.text.strip(),
                            page_index=p,
                            y=max(0.0, min(1.0, ln.bbox.y0)),
                            font_size=ln.font_size if ln.font_size > 0 else None,
                            is_bold=ln.is_bold,
                            confidence=0.60,
                            details={"line_id": ln.line_id, "source": "targeted_gap_search"},
                        )
                        found.append(
                            AlignedEntry(
                                toc_entry_index=-1,
                                candidate_id=f"gap_line_{ln.line_id}",
                                title=ln.text.strip(),
                                raw_heading=ln.text.strip(),
                                detected_level=1,
                                target_page_index=p,
                                target_y=max(0.0, min(1.0, ln.bbox.y0)),
                                matched_line_id=ln.line_id,
                                title_similarity=1.0,
                                heading_strength=0.60,
                                alignment_score=0.60,
                                is_matched=True,
                                is_verified=True,
                                source_signal="typography_heading",
                                signals=[ev],
                            )
                        )
                        gap_count += 1
                        break

    return found
