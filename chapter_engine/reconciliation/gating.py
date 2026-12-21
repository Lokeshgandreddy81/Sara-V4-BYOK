"""
chapter_engine.reconciliation.gating

Step 6 of Phase 5: Assembles SPEC v1.0.0 compliant ExtractionResult objects,
computes content-based end_page and sliced word_count/content (excluding
detected header/footer bands), enforces leading/contiguity/trailing and
parent-part invariants, and gates status into auto_accepted | needs_review |
no_structure | failed.
"""

from __future__ import annotations

import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple, Union


from chapter_engine.doc_model import DocModel
from chapter_engine.errors import ChapterEngineError
from chapter_engine.headers_footers import HeaderFooterResult
from chapter_engine.page_map import PageMapResult
from chapter_engine.reconciliation.alignment import AlignedEntry, align_toc_to_pages
from chapter_engine.reconciliation.cascade import (
    CascadeOutput,
    get_body_lines,
    load_reconciliation_config,
    load_toc_heading_phrases,
    normalize_heading_text,
    run_verification_cascade,
    title_similarity,
)
from chapter_engine.reconciliation.confidence import (
    compute_boundary_confidence,
    compute_document_confidence,
)
from chapter_engine.reconciliation.consistency import (
    check_boundary_consistency,
    targeted_gap_search,
)
from chapter_engine.reconciliation.level_resolution import (
    ResolvedEntry,
    resolve_structural_levels,
)
from chapter_engine.signals.page_shape import PageShapeModel, analyze_page_shape
from chapter_engine.signals.sequence import SequenceAnalysisResult

try:
    from python.src.chapter_schemas import (
        Boundary,
        Candidate,
        ConfidenceThresholds,
        Evidence,
        ExtractionResult,
        ExtractionStatus,
        ExtractionTimings,
        Segment,
        SegmentType,
        SignalSource,
        UncertainBoundary,
        Y_TOLERANCE,
    )
except ImportError:
    from chapter_schemas import (
        Boundary,
        Candidate,
        ConfidenceThresholds,
        Evidence,
        ExtractionResult,
        ExtractionStatus,
        ExtractionTimings,
        Segment,
        SegmentType,
        SignalSource,
        UncertainBoundary,
        Y_TOLERANCE,
    )


def _is_toc_header_text(text: str, toc_phrases: Set[str]) -> bool:
    norm = normalize_heading_text(text, strip_prefix=False)
    return norm in toc_phrases


def _build_aligned_from_bookmarks(cascade: CascadeOutput) -> List[AlignedEntry]:
    out: List[AlignedEntry] = []
    for idx, c in enumerate(cascade.bookmarks):
        vm = cascade.verifications.get(c.candidate_id)
        if vm is not None:
            is_ver = bool(vm.is_verified and vm.matched_line_id is not None)
            if is_ver:
                p = max(0, min(cascade.doc_model.total_pages - 1, vm.verified_page_index))
                y = vm.matched_y
                lid = vm.matched_line_id
            else:
                p = max(0, min(cascade.doc_model.total_pages - 1, c.candidate_page_index))
                y = 0.0
                lid = None
            sim = vm.title_sim
            h_str = vm.heading_strength
        else:
            p = max(0, min(cascade.doc_model.total_pages - 1, c.candidate_page_index))
            y = 0.0
            lid = None
            is_ver = False
            sim = 0.0
            h_str = 0.0
        out.append(
            AlignedEntry(
                toc_entry_index=idx,
                candidate_id=c.candidate_id,
                title=c.title,
                raw_heading=c.raw_heading,
                detected_level=c.detected_level,
                target_page_index=p,
                target_y=y,
                matched_line_id=lid,
                title_similarity=sim,
                heading_strength=h_str,
                alignment_score=c.confidence,
                is_matched=is_ver,
                is_verified=is_ver,
                source_signal="outline_bookmark",
                signals=list(c.signals),
            )
        )
    return out


def _build_aligned_from_typography(cascade: CascadeOutput) -> List[AlignedEntry]:
    toc_pages = set(cascade.toc_page_indices)
    toc_phrases = load_toc_heading_phrases()
    out: List[AlignedEntry] = []
    for idx, c in enumerate(cascade.typography):
        if c.detected_level == 99:
            continue
        p = max(0, min(cascade.doc_model.total_pages - 1, c.candidate_page_index))
        # Issue 4: exclude typography candidates inside TOC region or matching multilingual TOC headings
        if p in toc_pages or _is_toc_header_text(c.title, toc_phrases):
            continue
        lid: Optional[str] = None
        for ev in c.signals:
            if ev.details and ev.details.get("line_id"):
                lid = str(ev.details["line_id"])
                break
        is_ver = lid is not None
        out.append(
            AlignedEntry(
                toc_entry_index=idx,
                candidate_id=c.candidate_id,
                title=c.title,
                raw_heading=c.raw_heading,
                detected_level=c.detected_level,
                target_page_index=p,
                target_y=max(0.0, min(1.0, c.y)),
                matched_line_id=lid,
                title_similarity=1.0 if is_ver else 0.0,
                heading_strength=min(1.0, c.confidence),
                alignment_score=c.confidence,
                is_matched=is_ver,
                is_verified=is_ver,
                source_signal="typography_heading",
                signals=list(c.signals),
            )
        )
    out.sort(key=lambda e: (e.target_page_index, e.target_y, e.candidate_id))
    return out


def _count_signal_agreement(
    entry: AlignedEntry,
    cascade: CascadeOutput,
) -> Tuple[int, List[Evidence]]:
    sources: Set[str] = {entry.source_signal}
    merged_ev: List[Evidence] = list(entry.signals)

    def _matches(other: Candidate) -> bool:
        if abs(other.candidate_page_index - entry.target_page_index) > 1:
            return False
        return title_similarity(entry.title, other.title) >= 0.55

    if entry.source_signal != "outline_bookmark":
        for bm in cascade.bookmarks:
            if _matches(bm):
                sources.add("outline_bookmark")
                merged_ev.extend(bm.signals)
                break
    if entry.source_signal != "printed_toc":
        for tc in cascade.printed_toc:
            if tc.detected_level != 99 and _matches(tc):
                sources.add("printed_toc")
                merged_ev.extend(tc.signals)
                break
    if entry.source_signal != "typography_heading":
        for ty in cascade.typography:
            if ty.detected_level != 99 and _matches(ty):
                sources.add("typography_heading")
                merged_ev.extend(ty.signals)
                break
    return len(sources), merged_ev


def _slice_segment_content(
    doc_model: DocModel,
    start_b: Boundary,
    end_b: Boundary,
    header_band_y: float,
    footer_band_y: float,
) -> Tuple[str, int, int]:
    """
    Slices primary text per SPEC Section 4.2 & 4.3, excluding detected header/footer bands
    (heading line at start_b.line_id is always privileged as primary content).
    Returns (content_text, word_count, content_based_end_page_1_based).
    """
    p_s = start_b.page_index
    p_e = end_b.page_index
    lines_out: List[str] = []
    last_content_page_0 = p_s

    for p in range(p_s, min(p_e + 1, doc_model.total_pages)):
        page = doc_model.pages[p]
        page_has_content = False
        for ln in page.lines:
            txt = ln.text.strip()
            if not txt:
                continue
            is_heading_line = start_b.line_id is not None and ln.line_id == start_b.line_id
            y_mid = (ln.bbox.y0 + ln.bbox.y1) * 0.5

            if not is_heading_line:
                if ln.is_header or ln.is_footer:
                    continue
                if header_band_y > 0.0 and ln.bbox.y1 <= header_band_y:
                    continue
                if footer_band_y < 1.0 and ln.bbox.y0 >= footer_band_y:
                    continue

            if p_s == p_e:
                if not is_heading_line:
                    if ln.bbox.y0 < start_b.y - Y_TOLERANCE:
                        continue
                    if ln.bbox.y0 >= end_b.y - Y_TOLERANCE:
                        continue
            elif p == p_s:
                if not is_heading_line and ln.bbox.y0 < start_b.y - Y_TOLERANCE:
                    continue
            elif p == p_e:
                if y_mid >= end_b.y - Y_TOLERANCE or ln.bbox.y0 >= end_b.y - Y_TOLERANCE:
                    continue

            lines_out.append(txt)
            page_has_content = True

        if page_has_content:
            last_content_page_0 = p

    content = "\n".join(lines_out)
    word_count = len(content.split()) if content else 0
    end_page_1 = max(p_s + 1, min(p_e + 1, last_content_page_0 + 1))
    return content, word_count, end_page_1


def _deduplicate_monotonic_entries(entries: List[ResolvedEntry]) -> List[ResolvedEntry]:
    """
    Ensures strictly increasing (page_index, y) positions before segment framing
    so no zero-length or overlapping peer boundaries are constructed.
    """
    ordered = sorted(entries, key=lambda r: (r.entry.target_page_index, r.entry.target_y, r.entry.toc_entry_index))
    deduped: List[ResolvedEntry] = []
    for r in ordered:
        if not deduped:
            deduped.append(r)
            continue
        prev = deduped[-1]
        same_p = r.entry.target_page_index == prev.entry.target_page_index
        close_y = abs(r.entry.target_y - prev.entry.target_y) <= Y_TOLERANCE
        if same_p and close_y:
            # Keep the higher-verified/higher-score entry
            if (r.entry.is_verified and not prev.entry.is_verified) or (
                r.entry.alignment_score > prev.entry.alignment_score
            ):
                deduped[-1] = r
            continue
        deduped.append(r)
    return deduped


def _compute_total_words(doc_model: DocModel) -> int:
    total = 0
    for page in doc_model.pages:
        for ln in get_body_lines(page):
            total += len(ln.text.split())
    return total


def build_extraction_result(
    cascade: CascadeOutput,
    resolved: List[ResolvedEntry],
    boundary_confidences: List[float],
    flags: List[str],
    uncertain_boundaries: List[UncertainBoundary],
    config: Optional[Dict[str, Any]] = None,
    timings: Optional[ExtractionTimings] = None,
    enforce_unverified_gate: bool = True,
) -> ExtractionResult:
    """
    Constructs and Pydantic-validates ExtractionResult per SPEC v1.0.0 invariants.
    """
    cfg = config if config is not None else load_reconciliation_config()
    th_cfg = cfg.get("thresholds", {})
    auto_t = float(th_cfg.get("auto_accept", 0.85))
    review_t = float(th_cfg.get("review", 0.50))
    thresholds = ConfidenceThresholds(auto_accept=auto_t, review=review_t)

    ns_cfg = cfg.get("no_structure", {})
    min_structured = int(ns_cfg.get("min_structured_boundaries", 2))
    short_document_max_pages = int(ns_cfg.get("short_document_max_pages", 25))
    ns_default_conf = float(ns_cfg.get("default_confidence", 0.35))
    blocking_flags = set(cfg.get("confidence", {}).get("blocking_flags", []))
    sequence_has_gaps = bool(
        cascade.sequence_analysis
        and any(group.has_gaps for group in cascade.sequence_analysis.sequences)
    )

    doc_model = cascade.doc_model
    total_pages = doc_model.total_pages
    total_words = _compute_total_words(doc_model)
    header_y = cascade.header_footer_result.header_band_y
    footer_y = cascade.header_footer_result.footer_band_y
    conf_by_cid = {
        r.entry.candidate_id: boundary_confidences[idx]
        for idx, r in enumerate(resolved)
        if idx < len(boundary_confidences)
    }

    verified_indices = [
        idx
        for idx, r in enumerate(resolved)
        if r.entry.is_verified and r.entry.matched_line_id is not None
    ]
    verified_index_map = {old_idx: new_idx for new_idx, old_idx in enumerate(verified_indices)}
    verified_resolved = [
        resolved[old_idx].model_copy(
            update={
                "parent_part_index": verified_index_map.get(resolved[old_idx].parent_part_index)
                if resolved[old_idx].parent_part_index is not None
                else None
            }
        )
        for old_idx in verified_indices
    ]

    if timings is None:
        timings = ExtractionTimings(total_ms=0.0, stages={})

    # Only line-backed entries count as macro-structure. Numbered bookmark labels
    # with gaps on short documents remain weak evidence unless the configured
    # minimum of verified headings explicitly identifies chapters.
    credible_count = sum(1 for r in verified_resolved if r.segment_type in ("chapter", "part"))
    chapter_keywords = [
        normalize_heading_text(str(keyword), strip_prefix=False)
        for keyword in cfg.get("level_resolution", {}).get("chapter_keywords", [])
    ]
    explicit_chapter_count = 0
    for r in verified_resolved:
        if r.segment_type != "chapter":
            continue
        normalized_title = normalize_heading_text(r.entry.title, strip_prefix=False)
        if set(normalized_title.split()).intersection(chapter_keywords) or "章" in normalized_title:
            explicit_chapter_count += 1
    short_unstructured_numbering = (
        0 < total_pages < short_document_max_pages
        and ("NUMBERING_GAP" in flags or sequence_has_gaps)
        and explicit_chapter_count < min_structured
    )
    has_unresolved_trusted_candidates = (
        len(resolved) > 0
        and len(verified_resolved) == 0
        and cascade.primary_source in ("bookmarks", "printed_toc")
    )
    if has_unresolved_trusted_candidates and not short_unstructured_numbering:
        review_flags = sorted(set(flags + ["UNVERIFIED_SOURCE_CANDIDATES"]))
        doc_conf = compute_document_confidence(boundary_confidences, review_flags, cfg)
        doc_conf = max(review_t, min(auto_t - 0.01, doc_conf))
        return ExtractionResult(
            schema_version=str(cfg.get("schema_version", "1.0.0")),
            pipeline_version=str(cfg.get("pipeline_version", "5a.3.0")),
            document_title=cascade.document_title,
            total_pages=total_pages,
            total_words=total_words,
            status="needs_review",
            thresholds=thresholds,
            flags=review_flags,
            segments=[],
            uncertain_boundaries=list(uncertain_boundaries),
            signals_used=list(cascade.signals_used),
            confidence=round(doc_conf, 4),
            timings=timings,
        )

    is_no_structure = len(verified_resolved) == 0 or credible_count < min_structured or short_unstructured_numbering

    if is_no_structure:
        # Build non-overlapping 'other' segments (SPEC Ruling 8: relaxed leading/contiguity/trailing)
        deduped = _deduplicate_monotonic_entries(verified_resolved)
        segments: List[Segment] = []
        # Contradictory numbering is not enough evidence to publish section spans.
        reviewable_entries = [] if short_unstructured_numbering else deduped
        for idx, r in enumerate(reviewable_entries):
            p_s = max(0, min(total_pages - 1, r.entry.target_page_index))
            y_s = max(0.0, min(1.0 - 2 * Y_TOLERANCE, r.entry.target_y))
            if idx + 1 < len(reviewable_entries):
                p_e = max(p_s, min(total_pages - 1, reviewable_entries[idx + 1].entry.target_page_index))
                y_e = reviewable_entries[idx + 1].entry.target_y
                if p_e == p_s and y_e - y_s <= Y_TOLERANCE:
                    y_e = 1.0
            else:
                p_e = total_pages - 1
                y_e = 1.0
            start_b = Boundary(page_index=p_s, y=y_s, line_id=r.entry.matched_line_id)
            end_b = Boundary(page_index=p_e, y=y_e, line_id=None)
            content, wc, ep = _slice_segment_content(doc_model, start_b, end_b, header_y, footer_y)
            seg_conf = conf_by_cid.get(r.entry.candidate_id, ns_default_conf)
            segments.append(
                Segment(
                    id=f"sec_{idx + 1}",
                    title=r.entry.title.lstrip(")]},;: \t").strip() or f"Section {idx + 1}",
                    segment_type="other",
                    display_number=None,
                    sort_order=float(idx + 1),
                    parent_part_id=None,
                    start_boundary=start_b,
                    end_boundary=end_b,
                    start_page=p_s + 1,
                    end_page=ep,
                    word_count=wc,
                    content=content,
                    evidence=list(r.entry.signals),
                    confidence=max(0.0, min(1.0, seg_conf)),
                )
            )
        ns_flags = sorted(set(flags + ["NO_CHAPTER_HEADINGS_DETECTED"]))
        doc_conf = min(auto_t - 0.01, max(0.0, min(ns_default_conf, compute_document_confidence(boundary_confidences, ns_flags, cfg) if boundary_confidences else ns_default_conf)))
        return ExtractionResult(
            schema_version=str(cfg.get("schema_version", "1.0.0")),
            pipeline_version=str(cfg.get("pipeline_version", "5a.3.0")),
            document_title=cascade.document_title,
            total_pages=total_pages,
            total_words=total_words,
            status="no_structure",
            thresholds=thresholds,
            flags=ns_flags,
            segments=segments,
            uncertain_boundaries=list(uncertain_boundaries),
            signals_used=list(cascade.signals_used),
            confidence=round(doc_conf, 4),
            timings=timings,
        )

    # Structured document: frame contiguous segments with Leading (0, 0.0) and Trailing (total_pages-1, 1.0)
    deduped = _deduplicate_monotonic_entries(verified_resolved)
    page_shape = cascade.page_shape
    if page_shape is None and any(r.segment_type == "part" for r in deduped):
        page_shape = analyze_page_shape(doc_model, cascade.header_footer_result)

    # Check if we need an implicit leading front_matter segment before the first boundary
    first_entry = deduped[0].entry
    need_leading_fm = (
        first_entry.target_page_index > 0 or first_entry.target_y > Y_TOLERANCE
    )

    framed: List[Tuple[ResolvedEntry, float, str, Optional[str]]] = []
    # Keep track of part ids by resolved index
    part_id_map: Dict[int, str] = {}
    part_counter = 0
    chap_counter = 0
    other_counter = 0

    if need_leading_fm:
        fm_entry = AlignedEntry(
            toc_entry_index=-1,
            candidate_id="implicit_front_matter",
            title="Front Matter",
            raw_heading="Front Matter",
            detected_level=1,
            target_page_index=0,
            target_y=0.0,
            matched_line_id=None,
            is_matched=True,
            is_verified=True,
            source_signal=cascade.primary_source,
            signals=[],
        )
        framed.append(
            (
                ResolvedEntry(entry=fm_entry, segment_type="front_matter", display_number=None),
                0.90,
                "front_matter_0",
                None,
            )
        )

    # Map original resolved objects to assigned part ids
    orig_id_to_part_id: Dict[int, str] = {}
    for orig_idx, r in enumerate(verified_resolved):
        if r.segment_type == "part":
            part_counter += 1
            orig_id_to_part_id[orig_idx] = f"part_{part_counter}"

    part_counter = 0
    for r in deduped:
        seg_conf = conf_by_cid.get(r.entry.candidate_id, 0.50)
        parent_pid: Optional[str] = None
        if r.segment_type == "part":
            part_counter += 1
            seg_id = f"part_{part_counter}"
            part_id_map[r.entry.toc_entry_index] = seg_id
        elif r.segment_type == "chapter":
            chap_counter += 1
            if r.parent_part_index is not None and r.parent_part_index in orig_id_to_part_id:
                parent_pid = orig_id_to_part_id[r.parent_part_index]
                seg_id = f"{parent_pid}_ch_{chap_counter}"
            else:
                seg_id = f"ch_{chap_counter}"
        else:
            other_counter += 1
            seg_id = f"{r.segment_type}_{other_counter}"
        framed.append((r, seg_conf, seg_id, parent_pid))

    # Build contiguous Segment list
    segments_out: List[Segment] = []
    n_framed = len(framed)

    def _entry_start(entry: ResolvedEntry) -> Tuple[int, float]:
        page_index = max(0, min(total_pages - 1, entry.entry.target_page_index))
        if entry.segment_type == "part" and page_shape is not None:
            features = page_shape.pages.get(page_index)
            if features is not None and features.is_part_divider:
                return page_index, 0.0
        return page_index, max(0.0, min(1.0, entry.entry.target_y))

    for i, (r, seg_conf, seg_id, parent_pid) in enumerate(framed):
        entry_page, entry_y = _entry_start(r)
        p_s = 0 if i == 0 else entry_page
        y_s = 0.0 if i == 0 else min(1.0 - 2 * Y_TOLERANCE, entry_y)
        lid_s = r.entry.matched_line_id

        page_features = page_shape.pages.get(p_s) if r.segment_type == "part" and page_shape is not None else None
        is_part_divider = bool(page_features and page_features.is_part_divider)

        is_part_container = (
            r.segment_type == "part"
            and i + 1 < n_framed
            and framed[i + 1][3] == seg_id
            and not is_part_divider
        )

        if is_part_divider:
            # Ruling 11 isolates a single-leaf part divider to its physical page.
            p_e = p_s
            y_e = 1.0
        elif is_part_container:
            # A part container encloses every child chapter up to the next peer
            # segment (or the document edge when the part is last).
            child_indices = [
                child_index
                for child_index in range(i + 1, n_framed)
                if framed[child_index][3] == seg_id
            ]
            last_child_index = child_indices[-1]
            if last_child_index + 1 < n_framed:
                next_peer = framed[last_child_index + 1][0]
                p_e, y_e = _entry_start(next_peer)
                p_e = max(p_s, p_e)
            else:
                p_e = total_pages - 1
                y_e = 1.0
            if p_e == p_s and (y_e - y_s) <= Y_TOLERANCE:
                y_e = min(1.0, y_s + 0.01)
        elif i + 1 < n_framed:
            next_r = framed[i + 1][0]
            p_e, y_e = _entry_start(next_r)
            p_e = max(p_s, p_e)
            if p_e == p_s and (y_e - y_s) <= Y_TOLERANCE:
                # Guarantee strict within-page monotonicity
                y_e = min(1.0, y_s + 0.01)
        else:
            p_e = total_pages - 1
            y_e = 1.0

        # Ensure contiguous link with previous peer (unless previous was parent part)
        if segments_out:
            prev_seg = segments_out[-1]
            is_child_of_prev = prev_seg.segment_type == "part" and parent_pid == prev_seg.id
            if not is_child_of_prev:
                p_s = prev_seg.end_boundary.page_index
                y_s = prev_seg.end_boundary.y
                # Re-ensure end_b strictly after start_b
                if p_e < p_s or (p_e == p_s and (y_e - y_s) <= Y_TOLERANCE):
                    if i == n_framed - 1:
                        p_e = total_pages - 1
                        y_e = 1.0
                    else:
                        y_e = min(1.0, y_s + 0.01)

        start_b = Boundary(page_index=p_s, y=round(y_s, 6), line_id=lid_s)
        end_b = Boundary(page_index=p_e, y=round(y_e, 6), line_id=None)
        content, wc, ep = _slice_segment_content(doc_model, start_b, end_b, header_y, footer_y)

        segments_out.append(
            Segment(
                id=seg_id,
                title=r.entry.title.lstrip(")]},;: \t").strip() or f"Segment {i + 1}",
                segment_type=r.segment_type,
                display_number=r.display_number,
                sort_order=float(i + 1),
                parent_part_id=parent_pid,
                start_boundary=start_b,
                end_boundary=end_b,
                start_page=p_s + 1,
                end_page=ep,
                word_count=wc,
                content=content,
                evidence=list(r.entry.signals),
                confidence=max(0.0, min(1.0, seg_conf)),
            )
        )

    # Guarantee trailing edge on final segment
    if segments_out:
        last_seg = segments_out[-1]
        if last_seg.end_boundary.page_index != total_pages - 1 or abs(last_seg.end_boundary.y - 1.0) > Y_TOLERANCE:
            new_end = Boundary(page_index=total_pages - 1, y=1.0, line_id=None)
            content, wc, ep = _slice_segment_content(doc_model, last_seg.start_boundary, new_end, header_y, footer_y)
            segments_out[-1] = last_seg.model_copy(
                update={"end_boundary": new_end, "end_page": ep, "content": content, "word_count": wc}
            )

    # Compute document confidence and status gating strictly honoring SPEC Invariants 7 & 8
    real_confs = [conf_by_cid.get(r.entry.candidate_id, 0.50) for r in deduped]
    doc_conf = compute_document_confidence(real_confs, flags, cfg)

    has_unverified = any((not r.entry.is_verified or r.entry.matched_line_id is None) for r in deduped)
    has_blocking = any(f in blocking_flags for f in flags)
    has_uncertain = len(uncertain_boundaries) > 0

    status: ExtractionStatus
    final_flags = sorted(set(flags))
    final_uncertain = list(uncertain_boundaries)

    can_auto_accept = (
        doc_conf >= auto_t
        and not has_uncertain
        and not has_blocking
        and (not has_unverified if enforce_unverified_gate else True)
    )

    if can_auto_accept:
        status = "auto_accepted"
    else:
        # Must route to needs_review (never silently auto_accepted, and never violate review_t floor)
        status = "needs_review"
        if not final_uncertain and not final_flags:
            final_flags.append("LOW_CONFIDENCE_REVIEW")
        # Clamp doc_conf into [review_t, auto_t - 0.0001] per schema lines 237-245
        if doc_conf >= auto_t:
            doc_conf = round(auto_t - 0.01, 4)
        elif doc_conf < review_t:
            # Structured document with low confidence still needs review rather than silently dropping structure;
            # raise a flag and clamp confidence to review_t so schema invariant 7 holds cleanly.
            if "BELOW_REVIEW_FLOOR_ESCALATED" not in final_flags:
                final_flags.append("BELOW_REVIEW_FLOOR_ESCALATED")
            doc_conf = review_t

    return ExtractionResult(
        schema_version=str(cfg.get("schema_version", "1.0.0")),
        pipeline_version=str(cfg.get("pipeline_version", "5a.3.0")),
        document_title=cascade.document_title,
        total_pages=total_pages,
        total_words=total_words,
        status=status,
        thresholds=thresholds,
        flags=sorted(set(final_flags)),
        segments=segments_out,
        uncertain_boundaries=final_uncertain if status == "needs_review" else [],
        signals_used=list(cascade.signals_used),
        confidence=round(doc_conf, 4),
        timings=timings,
    )


def reconcile_signals(
    cascade: CascadeOutput,
    config: Optional[Dict[str, Any]] = None,
    enforce_monotonic: bool = True,
    enforce_unverified_gate: bool = True,
    stage_timings: Optional[Dict[str, float]] = None,
) -> ExtractionResult:
    """
    Runs Steps 2–6 (alignment, level resolution, consistency checks + gap search,
    confidence scoring, status gating) over a CascadeOutput.
    """
    t0 = time.perf_counter()
    cfg = config if config is not None else load_reconciliation_config()
    timings_map = dict(stage_timings or {})

    # Step 2: Obtain aligned entries from primary source
    t_align = time.perf_counter()
    toc_pages = set(cascade.toc_page_indices)
    expected_toc_count: Optional[int] = None

    if cascade.primary_source == "printed_toc":
        chapter_toc = [c for c in cascade.printed_toc if c.detected_level != 99]
        expected_toc_count = len(chapter_toc)
        aligned = align_toc_to_pages(
            chapter_toc,
            cascade.doc_model,
            page_map=cascade.page_map,
            config=cfg,
            toc_page_indices=toc_pages,
            typography_candidates=cascade.typography,
            enforce_monotonic=enforce_monotonic,
        )
    elif cascade.primary_source == "bookmarks":
        aligned = _build_aligned_from_bookmarks(cascade)
    elif cascade.primary_source == "typography":
        aligned = _build_aligned_from_typography(cascade)
    else:
        aligned = []
    timings_map["alignment_ms"] = round((time.perf_counter() - t_align) * 1000.0, 2)

    # Step 3: Level resolution
    t_lvl = time.perf_counter()
    lvl_res = resolve_structural_levels(
        aligned,
        page_map=cascade.page_map,
        total_pages=cascade.doc_model.total_pages,
        config=cfg,
    )
    resolved = list(lvl_res.resolved)
    all_flags: List[str] = list(lvl_res.flags)
    all_uncertain: List[UncertainBoundary] = list(lvl_res.uncertain_boundaries)
    timings_map["level_resolution_ms"] = round((time.perf_counter() - t_lvl) * 1000.0, 2)

    # Step 4: Consistency checks + targeted gap search
    t_cons = time.perf_counter()
    cons_res = check_boundary_consistency(
        resolved,
        total_pages=cascade.doc_model.total_pages,
        doc_model=cascade.doc_model,
        expected_toc_count=expected_toc_count,
        toc_page_indices=toc_pages,
        config=cfg,
    )
    if cons_res.gap_windows:
        existing_pages = {r.entry.target_page_index for r in resolved}
        gap_found = targeted_gap_search(
            cascade.doc_model,
            cons_res.gap_windows,
            existing_pages=existing_pages,
            toc_pages=toc_pages,
            typography_candidates=cascade.typography,
            config=cfg,
        )
        if gap_found:
            combined_aligned = sorted(
                [r.entry for r in resolved] + gap_found,
                key=lambda e: (e.target_page_index, e.target_y),
            )
            lvl_res = resolve_structural_levels(
                combined_aligned,
                page_map=cascade.page_map,
                total_pages=cascade.doc_model.total_pages,
                config=cfg,
            )
            resolved = list(lvl_res.resolved)
            cons_res = check_boundary_consistency(
                resolved,
                total_pages=cascade.doc_model.total_pages,
                doc_model=cascade.doc_model,
                expected_toc_count=expected_toc_count,
                toc_page_indices=toc_pages,
                config=cfg,
            )

    all_flags = sorted(set(all_flags + cons_res.flags))
    all_uncertain.extend(cons_res.uncertain_boundaries)
    timings_map["consistency_ms"] = round((time.perf_counter() - t_cons) * 1000.0, 2)

    # Step 5: Multi-signal boundary confidence
    t_conf = time.perf_counter()
    clean_seq_cids: Set[str] = set()
    if cascade.sequence_analysis is not None:
        for grp in cascade.sequence_analysis.sequences:
            if not grp.has_gaps and len(grp.items) >= 2:
                for it in grp.items:
                    if not it.duplicate:
                        clean_seq_cids.add(it.candidate_id)

    boundary_confidences: List[float] = []
    for idx, r in enumerate(resolved):
        agree_n, merged_ev = _count_signal_agreement(r.entry, cascade)
        r.entry.signals = merged_ev
        b_flags = cons_res.boundary_flags.get(idx, [])
        cres = compute_boundary_confidence(
            r.entry,
            agreeing_signal_count=agree_n,
            page_shape=cascade.page_shape,
            in_clean_sequence=(r.entry.candidate_id in clean_seq_cids),
            boundary_flags=b_flags,
            ocr_confidence=(
                cascade.ocr_line_confidences.get(r.entry.matched_line_id)
                if r.entry.matched_line_id is not None
                else None
            ),
            config=cfg,
        )
        boundary_confidences.append(cres.confidence)
    timings_map["confidence_ms"] = round((time.perf_counter() - t_conf) * 1000.0, 2)

    # Step 6: Status gating & ExtractionResult assembly
    total_ms = round((time.perf_counter() - t0) * 1000.0 + sum(v for k, v in timings_map.items() if k == "cascade_ms"), 2)
    timings_obj = ExtractionTimings(total_ms=total_ms, stages=timings_map)
    return build_extraction_result(
        cascade=cascade,
        resolved=resolved,
        boundary_confidences=boundary_confidences,
        flags=all_flags,
        uncertain_boundaries=all_uncertain,
        config=cfg,
        timings=timings_obj,
        enforce_unverified_gate=enforce_unverified_gate,
    )


def extract_chapters(
    pdf_source: Union[str, Path, bytes, Any],
    config: Optional[Dict[str, Any]] = None,
    force_global: bool = False,
) -> ExtractionResult:
    """
    Top-level Phase 5A entry point: parses a PDF once, runs the verification-first
    cascade, reconciles signals, computes boundary/document confidence, and returns
    a Pydantic-validated ExtractionResult. Never raises unhandled exceptions on
    corrupt/encrypted/empty PDFs: returns status='failed' with error message.
    """
    cfg = config if config is not None else load_reconciliation_config()
    t0 = time.perf_counter()
    try:
        cascade = run_verification_cascade(pdf_source, config=cfg, force_global=force_global)
        cascade_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return reconcile_signals(cascade, config=cfg, stage_timings={"cascade_ms": cascade_ms})
    except (ChapterEngineError, Exception) as exc:
        th_cfg = cfg.get("thresholds", {})
        thresholds = ConfidenceThresholds(
            auto_accept=float(th_cfg.get("auto_accept", 0.85)),
            review=float(th_cfg.get("review", 0.50)),
        )
        title = Path(pdf_source).stem if isinstance(pdf_source, (str, Path)) else "Failed Document"
        total_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return ExtractionResult(
            schema_version=str(cfg.get("schema_version", "1.0.0")),
            pipeline_version=str(cfg.get("pipeline_version", "5a.3.0")),
            document_title=title or "Failed Document",
            total_pages=1,
            total_words=0,
            status="failed",
            thresholds=thresholds,
            flags=["EXTRACTION_FAILED"],
            segments=[],
            uncertain_boundaries=[],
            signals_used=[],
            confidence=0.0,
            timings=ExtractionTimings(total_ms=total_ms, stages={"failed_ms": total_ms}),
            error=f"{type(exc).__name__}: {exc}",
        )
