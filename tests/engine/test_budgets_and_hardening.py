"""
tests/engine/test_budgets_and_hardening.py

Phase 7 budget enforcement tests & Phase 9 hardening gates:
- Latency p95 & peak memory budget assertions against chapter_engine/config/budgets.json.
- Corrupted, truncated, encrypted, 0-byte, 1-page, zero-text, huge page box, and >max_pages PDFs.
- 200 mutated PDF fuzz test -> zero uncaught crashes or hangs; every output validates ExtractionResult.
- Isolated subprocess execution & versioned cache invalidation on pipeline_version change.
"""

from __future__ import annotations

import json
import os
import random
import sys
import tempfile
import time
import tracemalloc
import unittest
from pathlib import Path

import fitz

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(REPO_ROOT))
sys.path.insert(0, str(REPO_ROOT / "python" / "src"))

from chapter_engine.hardening import (
    VersionedResultCache,
    extract_chapters_hardened,
    load_budgets_config,
)
import chapter_engine.hardening as hardening_module
from chapter_engine.reconciliation import extract_chapters, load_reconciliation_config
from python.src.chapter_schemas import ExtractionResult


def _build_valid_pdf(num_pages: int = 4, width: float = 612.0, height: float = 792.0, encrypt: bool = False) -> bytes:
    doc = fitz.open()
    for i in range(num_pages):
        page = doc.new_page(width=width, height=height)
        if i == 0:
            page.insert_text((72, 100), "Sample Book", fontsize=22)
        else:
            page.insert_text((72, 100), f"Chapter {i}: Title {i}", fontsize=18)
            page.insert_text((72, 160), f"Body prose on page {i + 1}.", fontsize=11)
    if encrypt:
        data = doc.tobytes(encryption=fitz.PDF_ENCRYPT_AES_256, user_pw="secret", owner_pw="owner")
    else:
        data = doc.tobytes()
    doc.close()
    return data


def _crash_isolated_worker(pdf_source, config, out_queue) -> None:
    os._exit(7)


class TestPhase7BudgetsAndPhase9Hardening(unittest.TestCase):
    def test_latency_and_memory_budgets_on_synth_sample(self) -> None:
        budgets = load_budgets_config()
        manifest_path = REPO_ROOT / "gold" / "synth" / "manifest.json"
        if not manifest_path.exists():
            self.skipTest("gold/synth/manifest.json missing")
        with manifest_path.open(encoding="utf-8") as manifest_file:
            items = sorted(json.load(manifest_file), key=lambda x: x["variant_id"])[:25]

        latencies = []
        tracemalloc.start()
        for it in items:
            res = extract_chapters(it["pdf_path"])
            latencies.append(res.timings.total_ms)
        _, peak_bytes = tracemalloc.get_traced_memory()
        tracemalloc.stop()

        latencies.sort()
        p95 = latencies[min(len(latencies) - 1, int(0.95 * len(latencies)))]
        peak_mb = peak_bytes / (1024 * 1024)

        self.assertLessEqual(
            p95,
            float(budgets["latency"]["p95_synth_corpus_ms"]),
            f"p95 latency {p95:.2f}ms exceeded budget {budgets['latency']['p95_synth_corpus_ms']}ms",
        )
        self.assertLessEqual(
            peak_mb,
            float(budgets["memory"]["peak_traced_mb_synth_batch"]),
            f"Peak memory {peak_mb:.2f}MB exceeded budget",
        )

    def test_edge_case_pdfs_fail_cleanly_or_no_structure(self) -> None:
        # 1. 0-byte PDF
        r0 = extract_chapters_hardened(b"")
        ExtractionResult.model_validate(r0.model_dump())
        self.assertEqual(r0.status, "failed")

        # 2. Encrypted / password-protected PDF
        enc_bytes = _build_valid_pdf(3, encrypt=True)
        r_enc = extract_chapters_hardened(enc_bytes)
        ExtractionResult.model_validate(r_enc.model_dump())
        self.assertEqual(r_enc.status, "failed")
        self.assertIn("EncryptedPdfError", r_enc.error or "")

        # 3. Hostile enormous page box (> 20,000 pt)
        huge_box = _build_valid_pdf(2, width=30000.0, height=30000.0)
        r_huge = extract_chapters_hardened(huge_box)
        ExtractionResult.model_validate(r_huge.model_dump())
        self.assertEqual(r_huge.status, "failed")
        self.assertIn("HostilePageBoxError", r_huge.error or "")

        # 4. Page cap exceeded (override max_pages=3 for fast test)
        budgets = load_budgets_config()
        budgets["limits"]["max_pages"] = 3
        r_cap = extract_chapters_hardened(_build_valid_pdf(5), budgets=budgets)
        ExtractionResult.model_validate(r_cap.model_dump())
        self.assertEqual(r_cap.status, "failed")
        self.assertIn("LimitExceededError", r_cap.error or "")

        # 5. 1-page zero-text PDF -> clean no_structure (never crashes)
        doc = fitz.open()
        doc.new_page(width=612, height=792)
        zero_text = doc.tobytes()
        doc.close()
        r_1p = extract_chapters_hardened(zero_text)
        ExtractionResult.model_validate(r_1p.model_dump())
        self.assertEqual(r_1p.status, "no_structure")

    def test_hostile_page_box_in_middle_of_long_pdf_fails_preflight(self) -> None:
        doc = fitz.open()
        for page_index in range(100):
            width = 30000.0 if page_index == 60 else 612.0
            doc.new_page(width=width, height=792.0)
        pdf_bytes = doc.tobytes()
        doc.close()

        result = extract_chapters_hardened(pdf_bytes)

        self.assertEqual(result.status, "failed")
        self.assertIn("HostilePageBoxError: page 60", result.error or "")

    def test_configured_line_limit_fails_without_partial_extraction(self) -> None:
        budgets = load_budgets_config()
        budgets["limits"]["max_lines_per_page"] = 1
        result = extract_chapters_hardened(_build_valid_pdf(3), budgets=budgets)

        self.assertEqual(result.status, "failed")
        self.assertEqual(result.segments, [])
        self.assertIn("LimitExceededError: page 1", result.error or "")

    def test_cache_does_not_bypass_tighter_extraction_limits(self) -> None:
        pdf_bytes = _build_valid_pdf(3)
        cache = VersionedResultCache()
        accepted = extract_chapters_hardened(pdf_bytes, cache=cache)
        self.assertNotEqual(accepted.status, "failed")

        budgets = load_budgets_config()
        budgets["limits"]["max_lines_per_page"] = 1
        limited = extract_chapters_hardened(pdf_bytes, budgets=budgets, cache=cache)

        self.assertEqual(limited.status, "failed")
        self.assertIn("LimitExceededError: page 1", limited.error or "")

    def test_corrupt_persistent_result_cache_is_recomputed(self) -> None:
        pdf_bytes = _build_valid_pdf(3)
        with tempfile.TemporaryDirectory() as tmpdir:
            cache_dir = Path(tmpdir)
            first = extract_chapters_hardened(pdf_bytes, cache=VersionedResultCache(cache_dir))
            self.assertNotEqual(first.status, "failed")

            cache_path = next(cache_dir.glob("*.json"))
            cache_path.write_text("{corrupt", encoding="utf-8")

            recomputed = extract_chapters_hardened(pdf_bytes, cache=VersionedResultCache(cache_dir))

            self.assertNotEqual(recomputed.status, "failed")
            self.assertEqual(json.loads(cache_path.read_text(encoding="utf-8")), recomputed.model_dump())

    def test_in_process_extraction_exception_returns_structured_failure(self) -> None:
        original_extract = hardening_module.extract_chapters

        def raise_extraction_error(*args, **kwargs):
            raise RuntimeError("injected extraction failure")

        hardening_module.extract_chapters = raise_extraction_error
        try:
            result = extract_chapters_hardened(_build_valid_pdf(1), isolate_process=False)
        finally:
            hardening_module.extract_chapters = original_extract

        self.assertEqual(result.status, "failed")
        self.assertEqual(result.segments, [])
        self.assertIn("injected extraction failure", result.error or "")

    def test_fuzz_200_mutated_pdfs_zero_crashes(self) -> None:
        """
        Phase 9 GATE: Fuzz with 200 mutated PDFs (truncations, random byte flips,
        corrupted xref/EOF, garbage prefixes/suffixes). Zero unhandled exceptions.
        """
        seed_pdf = _build_valid_pdf(4)
        rng = random.Random(20261122)

        for i in range(200):
            mode = i % 5
            buf = bytearray(seed_pdf)
            if mode == 0:
                # Truncation at random point
                cut = rng.randint(0, max(1, len(buf) - 1))
                mutated = bytes(buf[:cut])
            elif mode == 1:
                # Flip 1..20 random bytes
                for _ in range(rng.randint(1, 20)):
                    pos = rng.randint(0, len(buf) - 1)
                    buf[pos] = rng.randint(0, 255)
                mutated = bytes(buf)
            elif mode == 2:
                # Corrupt header or trailer
                mutated = b"%PDF-9.9\n" + bytes(buf[rng.randint(5, 80):])
            elif mode == 3:
                # Pure random bytes
                mutated = bytes(rng.getrandbits(8) for _ in range(rng.randint(1, 512)))
            else:
                # Slice out middle chunk
                a = rng.randint(0, len(buf) // 2)
                b = rng.randint(a, len(buf))
                mutated = bytes(buf[:a] + buf[b:])

            res = extract_chapters_hardened(mutated)
            ExtractionResult.model_validate(res.model_dump())
            if res.status == "failed":
                self.assertEqual(res.segments, [])
                self.assertTrue(res.error)

    def test_versioned_cache_invalidates_on_pipeline_version_change(self) -> None:
        pdf_bytes = _build_valid_pdf(4)
        with tempfile.TemporaryDirectory() as tmpdir:
            cache = VersionedResultCache(tmpdir)
            cfg_v1 = load_reconciliation_config()
            cfg_v1["pipeline_version"] = "5a.1.0"
            r1 = extract_chapters_hardened(pdf_bytes, config=cfg_v1, cache=cache)
            self.assertEqual(r1.pipeline_version, "5a.1.0")

            # Same version hits cache
            r1_cached = extract_chapters_hardened(pdf_bytes, config=cfg_v1, cache=cache)
            self.assertEqual(r1_cached.pipeline_version, "5a.1.0")

            # Bumped pipeline_version must miss cache and return new version
            cfg_v2 = load_reconciliation_config()
            cfg_v2["pipeline_version"] = "5a.3.0"
            r2 = extract_chapters_hardened(pdf_bytes, config=cfg_v2, cache=cache)
            self.assertEqual(r2.pipeline_version, "5a.3.0")

    def test_isolated_subprocess_execution(self) -> None:
        pdf_bytes = _build_valid_pdf(4)
        res = extract_chapters_hardened(pdf_bytes, isolate_process=True, timeout_sec=15.0)
        ExtractionResult.model_validate(res.model_dump())
        self.assertIn(res.status, ("auto_accepted", "needs_review"))

    def test_isolated_worker_over_rss_budget_fails_cleanly(self) -> None:
        budgets = load_budgets_config()
        budgets["memory"]["per_document_max_rss_mb"] = 1.0
        res = extract_chapters_hardened(
            _build_valid_pdf(4), isolate_process=True, budgets=budgets, timeout_sec=15.0
        )
        ExtractionResult.model_validate(res.model_dump())
        self.assertEqual(res.status, "failed")
        self.assertEqual(res.segments, [])
        self.assertIn("MemoryLimitError", res.error or "")

    def test_isolated_worker_crash_returns_structured_failure(self) -> None:
        original_worker = hardening_module._worker_extract
        hardening_module._worker_extract = _crash_isolated_worker
        try:
            result = extract_chapters_hardened(_build_valid_pdf(2), isolate_process=True)
        finally:
            hardening_module._worker_extract = original_worker

        self.assertEqual(result.status, "failed")
        self.assertEqual(result.segments, [])
        self.assertIn("WorkerCrashError", result.error or "")

    def test_300_page_multi_chapter_pdf_budget(self) -> None:
        """
        Regression test: In-memory synthetic 300-page multi-chapter PDF
        asserting wall time << 10.0s (p95_born_digital_300p_no_llm_ms)
        and peak traced memory < 64.0 MB.
        """
        def build_pdf(edition: str) -> bytes:
            doc = fitz.open()
            toc = []
            for p in range(300):
                page = doc.new_page(width=595.0, height=842.0)
                if p % 15 == 0:
                    chap_num = (p // 15) + 1
                    title = f"Chapter {chap_num}: System Architecture and Design Part {chap_num}"
                    page.insert_text((50, 80), title, fontsize=18)
                    toc.append([1, title, p + 1])
                else:
                    page.insert_text((50, 80), f"Body paragraph on page {p+1}, {edition}. " * 10, fontsize=11)
                    page.insert_text((50, 150), f"Further details and technical specifications on page {p+1}. " * 10, fontsize=11)
            doc.set_toc(toc)
            pdf_bytes = doc.tobytes()
            doc.close()
            return pdf_bytes

        # Tracing memory makes the engine about four times slower, so time is measured without it,
        # and with another PDF because results are cached by content.
        timed_pdf = build_pdf("first edition")
        t0 = time.perf_counter()
        extract_chapters_hardened(timed_pdf, isolate_process=False)
        elapsed_sec = time.perf_counter() - t0

        traced_pdf = build_pdf("second edition")
        tracemalloc.start()
        res = extract_chapters_hardened(traced_pdf, isolate_process=False)
        _, peak_bytes = tracemalloc.get_traced_memory()
        tracemalloc.stop()

        peak_mb = peak_bytes / (1024 * 1024)
        ExtractionResult.model_validate(res.model_dump())

        # Assert wall time << 10.0s and memory < 64.0 MB
        self.assertLess(elapsed_sec, 5.0, f"300p wall time {elapsed_sec:.3f}s exceeded 5.0s (budget 10.0s)")
        self.assertLess(peak_mb, 64.0, f"300p peak memory {peak_mb:.2f}MB exceeded 64.0MB budget")
        self.assertIn(res.status, ("auto_accepted", "needs_review"))
        self.assertGreaterEqual(len(res.segments), 20)


if __name__ == "__main__":
    unittest.main()
