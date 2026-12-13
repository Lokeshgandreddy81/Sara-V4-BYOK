"""
chapter_engine.cli

Thin, standalone CLI entry point for the Phase 8 hardened chapter extraction engine.
Invoked by backend/src/domains/documents/application/pdf.service.ts when
CHAPTER_ENGINE_V2_ENABLED=true.

Leaves python/src/pdf_chapter_extractor.py 100% intact.
"""

from __future__ import annotations

import json
import os
import re
import sys
import tempfile
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, Optional

# Ensure repository root is on sys.path
_REPO_ROOT = Path(__file__).resolve().parent.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from chapter_engine.hardening import VersionedResultCache, extract_chapters_hardened
from chapter_engine.witness.adapter import ReplayWitnessClient, load_witness_config

_STOPWORDS = frozenset(
    {
        "the", "and", "for", "with", "that", "this", "from", "into", "your", "have", "will",
        "they", "their", "them", "been", "were", "when", "what", "where", "which", "while",
        "about", "after", "before", "above", "below", "between", "through", "during", "under",
        "such", "more", "most", "other", "some", "only", "also", "than", "then", "there", "these",
        "those", "each", "both", "very", "just", "over", "into", "page", "section", "chapter",
    }
)


# Mirrors python/src/pdf_chapter_extractor.py looks_like_scanned_pdf so both engines agree.
_SCANNED_MAX_WORDS = 25
_SCANNED_IMAGE_SCAN_PAGES = 20


def _has_embedded_images(pdf_path: str) -> bool:
    from pypdf import PdfReader
    from pypdf.errors import PyPdfError

    try:
        reader = PdfReader(pdf_path)
        return any(
            len(reader.pages[p].images) > 0
            for p in range(min(len(reader.pages), _SCANNED_IMAGE_SCAN_PAGES))
        )
    except (OSError, ValueError, NotImplementedError, PyPdfError):
        return False


def _looks_scanned(pdf_path: str, total_words: int, flags: list[str]) -> bool:
    if "SCANNED_PDF" in flags:
        return True
    return total_words < _SCANNED_MAX_WORDS and _has_embedded_images(pdf_path)


def _derive_summary(title: str, content: str, start_page: int, end_page: int) -> str:
    cleaned = re.sub(r"\s+", " ", content).strip()
    if not cleaned:
        return f"Section covering {title} from page {start_page} to {end_page}."
    if cleaned.lower().startswith(title.lower()):
        remainder = cleaned[len(title) :].lstrip(" :.-—")
        if remainder:
            cleaned = remainder
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", cleaned) if len(s.strip()) > 12]
    if sentences:
        summary = " ".join(sentences[:2])
        if len(summary) > 320:
            summary = summary[:317].rsplit(" ", 1)[0] + "..."
        return summary
    return cleaned[:277].rsplit(" ", 1)[0] + "..." if len(cleaned) > 280 else cleaned


def _derive_key_topics(title: str, content: str, existing: List[str] | None) -> List[str]:
    if existing:
        cleaned = [t.strip() for t in existing if t and t.strip()]
        if cleaned:
            return cleaned[:5]
    topics: List[str] = [title]
    seen = {title.lower()}
    tokens = re.findall(r"\b[A-Za-z][A-Za-z0-9\-]{3,}\b", content[:6000])
    counts = Counter(
        tok.lower() for tok in tokens if tok.lower() not in _STOPWORDS and tok.lower() not in seen
    )
    for word, _freq in counts.most_common(4):
        topics.append(word.capitalize())
    return topics[:5]


def _clean_for_zod(obj: Any) -> Any:
    """Recursively omits None for optional non-nullable fields so TypeScript Zod parses cleanly."""
    if isinstance(obj, dict):
        cleaned: Dict[str, Any] = {}
        for k, v in obj.items():
            if v is None:
                # Keep null only for explicitly nullable SPEC fields
                if k in ("display_number", "parent_part_id", "secondary_model"):
                    cleaned[k] = None
                continue
            cleaned[k] = _clean_for_zod(v)
        return cleaned
    elif isinstance(obj, list):
        return [_clean_for_zod(item) for item in obj]
    return obj


def _resolve_cli_witness(
    flags: List[str], replay_path: Optional[str]
) -> tuple[Any, Optional[Dict[str, Any]]]:
    effective_replay = replay_path or os.environ.get("CHAPTER_ENGINE_WITNESS_REPLAY", "").strip()
    witness_flag = (
        "--witness" in flags
        or bool(effective_replay)
        or os.environ.get("CHAPTER_ENGINE_WITNESS_ENABLED", "").lower() in ("true", "1", "yes")
    )
    if not witness_flag or not effective_replay or not os.path.exists(effective_replay):
        return None, None
    cfg = load_witness_config()
    cfg["enabled"] = True
    return ReplayWitnessClient(effective_replay), cfg


def run_cli() -> int:
    raw_args = sys.argv[1:]
    flags: List[str] = []
    args: List[str] = []
    replay_path: Optional[str] = None
    idx = 0
    while idx < len(raw_args):
        arg = raw_args[idx]
        if arg.startswith("--witness-replay="):
            replay_path = arg.split("=", 1)[1].strip()
            flags.append("--witness")
        elif arg == "--witness-replay" and idx + 1 < len(raw_args):
            replay_path = raw_args[idx + 1].strip()
            flags.append("--witness")
            idx += 1
        elif arg.startswith("--"):
            flags.append(arg)
        else:
            args.append(arg)
        idx += 1

    ocr_enabled = "--ocr" in flags or os.environ.get("CHAPTER_ENGINE_OCR_ENABLED", "").lower() in ("true", "1", "yes")
    if ocr_enabled:
        os.environ["CHAPTER_ENGINE_OCR_ENABLED"] = "true"

    if len(args) < 1:
        err_payload = {
            "error": "Usage: python3 -m chapter_engine.cli <pdf_path> [fallback_title] [--ocr] [--witness] [--witness-replay <path>]",
            "status": "failed",
            "chapters": [],
        }
        print(json.dumps(err_payload, ensure_ascii=False))
        return 1

    pdf_path = args[0]
    fallback_title = args[1] if len(args) > 1 else ""

    if not os.path.exists(pdf_path):
        err_payload = {
            "error": f"PDF file not found at: {pdf_path}",
            "status": "failed",
            "chapters": [],
        }
        print(json.dumps(err_payload, ensure_ascii=False))
        return 1

    try:
        cache_env = os.environ.get("CHAPTER_ENGINE_CACHE_DIR")
        if cache_env is not None and cache_env.strip().lower() in ("", "none", "off", "0"):
            cache = None
        else:
            default_cache_dir = _REPO_ROOT / ".cache" / "chapter_engine"
            if not cache_env and not os.access(_REPO_ROOT, os.W_OK):
                default_cache_dir = Path(tempfile.gettempdir()) / "chapter_engine_cache"
            cache = VersionedResultCache(cache_dir=cache_env or default_cache_dir)
        witness_client, witness_cfg = _resolve_cli_witness(flags, replay_path)
        # Run production-hardened extraction with deterministic versioned caching and optional witness verification
        res = extract_chapters_hardened(
            pdf_path,
            isolate_process=True,
            cache=cache,
            witness_client=witness_client,
            witness_config=witness_cfg,
        )
        res_dict = _clean_for_zod(res.model_dump())

        doc_title = res.document_title or fallback_title or Path(pdf_path).stem or "Untitled Document"

        # Synthesize backward-compatible chapters[] preserving extracted segment text and stats
        legacy_chapters = []
        for idx, seg in enumerate(res.segments, start=1):
            title = seg.title.strip() or f"Section {idx}"
            seg_content = (seg.content or "").strip()
            effective_text = seg_content or f"Section {idx}: {title}"
            word_count = seg.word_count if seg.word_count > 0 else (len(seg_content.split()) if seg_content else 0)
            summary = (seg.summary or "").strip() or _derive_summary(
                title, seg_content, seg.start_page, seg.end_page
            )
            key_topics = _derive_key_topics(title, seg_content, seg.key_topics)
            legacy_chapters.append(
                {
                    "chapter_number": idx,
                    "title": title,
                    "chapter_title": title,
                    "start_page": seg.start_page,
                    "end_page": seg.end_page,
                    "content": effective_text,
                    "extracted_text": effective_text,
                    "summary": summary,
                    "key_topics": key_topics,
                    "word_count": word_count,
                    "is_explicit_chapter": seg.segment_type in ("chapter", "part"),
                    "section_type": seg.segment_type,
                    "id": seg.id,
                }
            )

        flags = list(res.flags or [])
        is_scanned = _looks_scanned(pdf_path, res.total_words or 0, flags)
        payload = {
            "document_title": doc_title,
            "total_pages": res.total_pages,
            "total_chapters": len(legacy_chapters),
            "has_explicit_structure": res.status in ("auto_accepted", "needs_review"),
            "is_scanned_pdf": is_scanned,
            "ocr_recommended": is_scanned or "NEEDS_OCR" in flags,
            "total_words": res.total_words,
            "status": res.status,
            "confidence": res.confidence,
            "uncertain_boundaries": [ub.model_dump() for ub in res.uncertain_boundaries],
            "flags": res.flags,
            "pipeline_version": res.pipeline_version,
            "schema_version": res.schema_version,
            "chapters": legacy_chapters,
            "extraction_result": res_dict,
        }

        print(json.dumps(payload, ensure_ascii=False))
        return 0
    except Exception as exc:
        err_payload = {
            "error": f"Unhandled extraction exception: {type(exc).__name__}: {exc}",
            "status": "failed",
            "chapters": [],
        }
        print(json.dumps(err_payload, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(run_cli())
