"""
chapter_engine.hardening

Phase 9 hardening wrapper around extract_chapters():
- Enforces file size, page count, page dimensions, page line count, wall-time, and
  sampled worker RSS limits from
  chapter_engine/config/budgets.json.
- Runs extraction in an isolated subprocess so a pathological PDF cannot crash
  or hang the backend worker.
- Fails cleanly with ExtractionResult(status="failed", segments=[], error=...) —
  never partial output or uncaught exceptions.
- Provides a deterministic cache keyed by document, pipeline/schema versions,
  and effective extraction configuration.
"""

from __future__ import annotations

import hashlib
import json
import multiprocessing
import os
import resource
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, Optional, Tuple, Union

import pypdfium2 as pdfium
from pydantic import ValidationError

from chapter_engine.doc_model import DocModel
from chapter_engine.reconciliation import extract_chapters, load_reconciliation_config
from chapter_engine.witness.adapter import (
    WitnessCache,
    WitnessClient,
    load_witness_config,
    run_witness_resolution,
)

try:
    from python.src.chapter_schemas import (
        ConfidenceThresholds,
        ExtractionResult,
        ExtractionTimings,
    )
except ImportError:
    from chapter_schemas import (
        ConfidenceThresholds,
        ExtractionResult,
        ExtractionTimings,
    )


_DEFAULT_BUDGETS_PATH = Path(__file__).resolve().parent / "config" / "budgets.json"
_DEFAULT_OCR_PATH = Path(__file__).resolve().parent / "config" / "ocr.json"


def load_ocr_config(path: Optional[Union[str, Path]] = None) -> Dict[str, Any]:
    p = Path(path) if path is not None else _DEFAULT_OCR_PATH
    if p.exists():
        try:
            with open(p, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            pass
    return {"enabled": False, "provider": "rapidocr", "dpi": 72, "max_ocr_pages": 500, "min_needs_ocr_ratio": 0.50}


def load_budgets_config(path: Optional[Union[str, Path]] = None) -> Dict[str, Any]:
    p = Path(path) if path is not None else _DEFAULT_BUDGETS_PATH
    with open(p, "r", encoding="utf-8") as f:
        return json.load(f)


def _failed_result(
    title: str,
    reason: str,
    elapsed_ms: float,
    recon_cfg: Dict[str, Any],
) -> ExtractionResult:
    th_cfg = recon_cfg.get("thresholds", {})
    return ExtractionResult(
        schema_version=str(recon_cfg.get("schema_version", "1.0.0")),
        pipeline_version=str(recon_cfg.get("pipeline_version", "5a.3.0")),
        document_title=title or "Failed Document",
        total_pages=1,
        total_words=0,
        status="failed",
        thresholds=ConfidenceThresholds(
            auto_accept=float(th_cfg.get("auto_accept", 0.85)),
            review=float(th_cfg.get("review", 0.50)),
        ),
        flags=["EXTRACTION_FAILED"],
        segments=[],
        uncertain_boundaries=[],
        signals_used=[],
        confidence=0.0,
        timings=ExtractionTimings(total_ms=round(elapsed_ms, 2), stages={"failed_ms": round(elapsed_ms, 2)}),
        error=reason,
    )


def preflight_validate_pdf(
    pdf_source: Union[str, Path, bytes],
    budgets: Optional[Dict[str, Any]] = None,
) -> Tuple[bool, Optional[str], str]:
    """
    Validates raw PDF bytes/file against hardening limits BEFORE full extraction:
    - Non-empty and within max_pdf_bytes
    - Opens cleanly without a password
    - 1 <= page_count <= max_pages
    - Every sampled page box width/height within max_page_dimension_pt
    Returns (ok, error_reason, sha256).
    """
    cfg = budgets if budgets is not None else load_budgets_config()
    limits = cfg.get("limits", {})
    max_bytes = int(limits.get("max_pdf_bytes", 209715200))
    max_pages = int(limits.get("max_pages", 2500))
    max_dim = float(limits.get("max_page_dimension_pt", 20000.0))

    try:
        if isinstance(pdf_source, (str, Path)):
            p = Path(pdf_source)
            if not p.exists():
                return False, f"FileNotFoundError: {p}", ""
            size = p.stat().st_size
            if size == 0:
                return False, "EmptyPdfError: 0-byte PDF file", ""
            if size > max_bytes:
                return False, f"LimitExceededError: PDF size {size} exceeds max_pdf_bytes {max_bytes}", ""
            hasher = hashlib.sha256()
            with p.open("rb") as stream:
                while chunk := stream.read(65536):
                    hasher.update(chunk)
            pdf_input: Union[str, bytes] = str(p)
            sha = hasher.hexdigest()
        elif isinstance(pdf_source, bytes):
            if len(pdf_source) == 0:
                return False, "EmptyPdfError: 0-byte PDF buffer", ""
            if len(pdf_source) > max_bytes:
                return False, f"LimitExceededError: PDF size {len(pdf_source)} exceeds max_pdf_bytes {max_bytes}", ""
            pdf_input = pdf_source
            sha = hashlib.sha256(pdf_source).hexdigest()
        else:
            return False, f"TypeError: unsupported pdf_source type {type(pdf_source).__name__}", ""

        try:
            doc = pdfium.PdfDocument(pdf_input)
        except Exception as e:
            err_str = str(e).lower()
            if "password" in err_str:
                return False, "EncryptedPdfError: PDF is password-protected", sha
            return False, f"CorruptPdfError: {e}", sha

        try:
            page_count = len(doc)
            if page_count <= 0:
                return False, "EmptyPdfError: PDF has 0 pages", sha
            if page_count > max_pages:
                return False, f"LimitExceededError: page count {page_count} exceeds max_pages {max_pages}", sha

            # Page dimensions are cheap to inspect; check every page so an
            # oversized box cannot hide between sampled ranges.
            for idx in range(page_count):
                page = doc[idx]
                try:
                    pw = float(page.get_width())
                    ph = float(page.get_height())
                finally:
                    page.close()
                if pw <= 0 or ph <= 0:
                    return False, f"InvalidPageBoxError: page {idx} has non-positive dimensions ({pw}x{ph})", sha
                if pw > max_dim or ph > max_dim:
                    return False, f"HostilePageBoxError: page {idx} box ({pw:.1f}x{ph:.1f}pt) exceeds max {max_dim}pt", sha
        finally:
            doc.close()
        return True, None, sha
    except Exception as exc:
        return False, f"{type(exc).__name__}: {exc}", ""


def _worker_extract(pdf_source: Union[str, bytes], config: Dict[str, Any], out_conn: Any) -> None:
    try:
        res = extract_chapters(pdf_source, config=config)
        raw_maxrss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        max_rss_bytes = int(raw_maxrss if sys.platform == "darwin" else raw_maxrss * 1024)
        out_conn.send(("ok", res.model_dump(), max_rss_bytes))
    except Exception as exc:
        out_conn.send(("err", f"{type(exc).__name__}: {exc}", 0))
    finally:
        try:
            out_conn.close()
        except Exception:
            pass


def _process_rss_bytes(pid: int) -> Optional[int]:
    """Read resident memory for one worker without adding a runtime dependency."""
    status_path = Path(f"/proc/{pid}/status")
    if status_path.exists():
        try:
            for line in status_path.read_text(encoding="ascii").splitlines():
                if line.startswith("VmRSS:"):
                    return int(line.split()[1]) * 1024
        except (OSError, ValueError, IndexError):
            return None

    try:
        result = subprocess.run(
            ["ps", "-o", "rss=", "-p", str(pid)],
            check=False,
            capture_output=True,
            text=True,
            timeout=1.0,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if result.returncode != 0 or not result.stdout.strip():
        return None
    try:
        # `ps` reports RSS in KiB on macOS and the supported Linux fallback.
        return int(float(result.stdout.strip()) * 1024)
    except ValueError:
        return None


def _stop_worker(proc: multiprocessing.Process) -> None:
    if not proc.is_alive():
        return
    proc.terminate()
    proc.join(timeout=2.0)
    if proc.is_alive():
        proc.kill()
        proc.join(timeout=2.0)


class VersionedResultCache:
    """
    Caches ExtractionResult keyed by document, pipeline/schema versions, and
    effective extraction configuration so stricter limits or OCR settings cannot
    reuse a result produced under different rules.
    """

    def __init__(self, cache_dir: Optional[Union[str, Path]] = None) -> None:
        self._mem: Dict[str, ExtractionResult] = {}
        self._dir = Path(cache_dir) if cache_dir is not None else None

    @staticmethod
    def make_key(
        sha256: str, pipeline_version: str, schema_version: str, config_fingerprint: str = ""
    ) -> str:
        raw = f"{sha256}|{pipeline_version}|{schema_version}|{config_fingerprint}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()

    def get(
        self,
        sha256: str,
        pipeline_version: str,
        schema_version: str,
        config_fingerprint: str = "",
    ) -> Optional[ExtractionResult]:
        key = self.make_key(sha256, pipeline_version, schema_version, config_fingerprint)
        if key in self._mem:
            return self._mem[key]
        if self._dir is not None:
            fp = self._dir / f"{key}.json"
            if fp.exists():
                try:
                    res = ExtractionResult.model_validate(json.loads(fp.read_text(encoding="utf-8")))
                except (OSError, UnicodeError, json.JSONDecodeError, ValidationError):
                    return None
                self._mem[key] = res
                return res
        return None

    def set(
        self, sha256: str, result: ExtractionResult, config_fingerprint: str = ""
    ) -> None:
        key = self.make_key(
            sha256, result.pipeline_version, result.schema_version, config_fingerprint
        )
        self._mem[key] = result
        if self._dir is not None:
            temp_path: Optional[Path] = None
            try:
                self._dir.mkdir(parents=True, exist_ok=True)
                fp = self._dir / f"{key}.json"
                with tempfile.NamedTemporaryFile(
                    mode="w",
                    encoding="utf-8",
                    dir=self._dir,
                    prefix=f".{key}.",
                    suffix=".tmp",
                    delete=False,
                ) as temp_file:
                    temp_path = Path(temp_file.name)
                    json.dump(result.model_dump(), temp_file, sort_keys=True)
                    temp_file.flush()
                    os.fsync(temp_file.fileno())
                os.replace(temp_path, fp)
            except OSError:
                # The cache is an optimization; a failed write must not fail extraction.
                pass
            finally:
                if temp_path is not None:
                    try:
                        temp_path.unlink(missing_ok=True)
                    except OSError:
                        pass


def _maybe_apply_witness(
    res: ExtractionResult,
    pdf_source: Union[str, Path, bytes],
    witness_client: Optional[WitnessClient],
    witness_cfg: Optional[Dict[str, Any]],
    witness_cache: Optional[WitnessCache],
) -> ExtractionResult:
    """Runs witness resolution on needs_review documents when enabled and configured."""
    if (
        witness_client is None
        or not witness_cfg
        or not witness_cfg.get("enabled", False)
        or res.status != "needs_review"
        or not res.uncertain_boundaries
    ):
        return res
    try:
        dm = DocModel.from_pdf(pdf_source)
        summary = run_witness_resolution(
            extraction_result=res,
            doc_model=dm,
            client=witness_client,
            config=witness_cfg,
            cache=witness_cache,
            pdf_source=pdf_source,
        )
        return summary.result
    except Exception:
        # Witness resolution is strictly an accuracy aid; keep reconciliation output intact on failure.
        return res


def extract_chapters_hardened(
    pdf_source: Union[str, Path, bytes],
    config: Optional[Dict[str, Any]] = None,
    budgets: Optional[Dict[str, Any]] = None,
    isolate_process: bool = False,
    timeout_sec: Optional[float] = None,
    cache: Optional[VersionedResultCache] = None,
    witness_client: Optional[WitnessClient] = None,
    witness_config: Optional[Dict[str, Any]] = None,
    witness_cache: Optional[WitnessCache] = None,
) -> ExtractionResult:
    """
    Production-hardened entry point:
    1. Preflight validates size, encryption, page cap, and hostile page boxes.
    2. Checks VersionedResultCache using the effective pipeline configuration.
    3. Executes extract_chapters() either in-process or in an isolated subprocess with hard timeout.
    4. Optionally runs witness resolution when enabled and configured for needs_review boundaries.
    5. Always returns a valid Pydantic ExtractionResult (status='failed' with error on any failure).
    """
    t0 = time.perf_counter()
    recon_cfg = dict(config) if config is not None else dict(load_reconciliation_config())
    if "ocr" not in recon_cfg:
        ocr_c = load_ocr_config()
        if os.environ.get("CHAPTER_ENGINE_OCR_ENABLED", "").lower() in ("true", "1", "yes"):
            ocr_c["enabled"] = True
        recon_cfg["ocr"] = ocr_c
    elif os.environ.get("CHAPTER_ENGINE_OCR_ENABLED", "").lower() in ("true", "1", "yes"):
        recon_cfg["ocr"]["enabled"] = True

    effective_witness_cfg: Optional[Dict[str, Any]] = None
    if witness_config is not None or witness_client is not None:
        effective_witness_cfg = dict(witness_config) if witness_config is not None else load_witness_config()
        if os.environ.get("CHAPTER_ENGINE_WITNESS_ENABLED", "").lower() in ("true", "1", "yes"):
            effective_witness_cfg["enabled"] = True
        if effective_witness_cfg.get("enabled", False) and witness_client is not None:
            recon_cfg["witness"] = effective_witness_cfg

    bcfg = budgets if budgets is not None else load_budgets_config()
    recon_cfg["hardening_limits"] = dict(bcfg.get("limits", {}))
    title = Path(pdf_source).stem if isinstance(pdf_source, (str, Path)) else "Uploaded Document"

    ok, err_reason, sha = preflight_validate_pdf(pdf_source, budgets=bcfg)
    if not ok:
        return _failed_result(title, err_reason or "Preflight validation failed", (time.perf_counter() - t0) * 1000.0, recon_cfg)

    p_ver = str(recon_cfg.get("pipeline_version", "5a.3.0"))
    s_ver = str(recon_cfg.get("schema_version", "1.0.0"))
    cfg_payload = json.dumps(recon_cfg, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    cfg_fingerprint = hashlib.sha256(cfg_payload.encode("utf-8")).hexdigest()
    if cache is not None and sha:
        cached = cache.get(sha, p_ver, s_ver, cfg_fingerprint)
        if cached is not None:
            return cached

    if not isolate_process:
        try:
            res = extract_chapters(pdf_source, config=recon_cfg)
        except Exception as exc:
            return _failed_result(
                title,
                f"{type(exc).__name__}: {exc}",
                (time.perf_counter() - t0) * 1000.0,
                recon_cfg,
            )
        res = _maybe_apply_witness(res, pdf_source, witness_client, effective_witness_cfg, witness_cache)
        if cache is not None and sha and res.status != "failed":
            cache.set(sha, res, cfg_fingerprint)
        return res

    # Isolated process execution with wall-time and sampled RSS limits.
    t_limit = float(timeout_sec if timeout_sec is not None else bcfg.get("latency", {}).get("per_document_timeout_sec", 30.0))
    memory_limit_mb = float(bcfg.get("memory", {}).get("per_document_max_rss_mb", 512.0))
    if t_limit <= 0 or memory_limit_mb <= 0:
        return _failed_result(title, "InvalidBudgetError: timeout and RSS limits must be positive", (time.perf_counter() - t0) * 1000.0, recon_cfg)

    ctx = multiprocessing.get_context("spawn")
    recv_conn, send_conn = ctx.Pipe(duplex=False)
    arg_src: Union[str, bytes] = str(pdf_source) if isinstance(pdf_source, Path) else pdf_source
    proc = ctx.Process(target=_worker_extract, args=(arg_src, recon_cfg, send_conn))
    proc.start()
    send_conn.close()
    deadline = time.monotonic() + t_limit
    memory_limit_bytes = int(memory_limit_mb * 1024 * 1024)
    worker_message: Optional[Tuple[str, Any, int]] = None
    while proc.is_alive():
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            _stop_worker(proc)
            recv_conn.close()
            proc.close()
            return _failed_result(
                title,
                f"TimeoutError: extraction exceeded {t_limit:.1f}s limit in isolated process",
                (time.perf_counter() - t0) * 1000.0,
                recon_cfg,
            )
        if worker_message is None:
            if recv_conn.poll(min(0.05, remaining)):
                try:
                    worker_message = recv_conn.recv()
                except EOFError:
                    pass
        else:
            proc.join(timeout=min(0.05, remaining))
        if not proc.is_alive():
            break

        rss_bytes = _process_rss_bytes(proc.pid)
        if rss_bytes is not None and rss_bytes > memory_limit_bytes:
            _stop_worker(proc)
            recv_conn.close()
            proc.close()
            return _failed_result(
                title,
                f"MemoryLimitError: worker RSS exceeded {memory_limit_mb:.1f} MB",
                (time.perf_counter() - t0) * 1000.0,
                recon_cfg,
            )

    if proc.is_alive():
        _stop_worker(proc)
        recv_conn.close()
        proc.close()
        return _failed_result(
            title,
            f"TimeoutError: extraction exceeded {t_limit:.1f}s limit in isolated process",
            (time.perf_counter() - t0) * 1000.0,
            recon_cfg,
        )

    worker_exitcode = proc.exitcode
    if worker_exitcode != 0:
        recv_conn.close()
        proc.close()
        return _failed_result(
            title,
            f"WorkerCrashError: isolated extractor exited with code {worker_exitcode}",
            (time.perf_counter() - t0) * 1000.0,
            recon_cfg,
        )

    if worker_message is None:
        if recv_conn.poll(2.0):
            try:
                worker_message = recv_conn.recv()
            except EOFError:
                worker_message = None
        if worker_message is None:
            recv_conn.close()
            proc.close()
            return _failed_result(
                title,
                "WorkerResultError: isolated extractor exited without a result",
                (time.perf_counter() - t0) * 1000.0,
                recon_cfg,
            )
    recv_conn.close()
    proc.close()
    tag, payload, worker_max_rss_bytes = worker_message
    if tag != "ok":
        return _failed_result(title, str(payload), (time.perf_counter() - t0) * 1000.0, recon_cfg)
    if worker_max_rss_bytes > memory_limit_bytes:
        return _failed_result(
            title,
            f"MemoryLimitError: worker RSS exceeded {memory_limit_mb:.1f} MB",
            (time.perf_counter() - t0) * 1000.0,
            recon_cfg,
        )

    res = ExtractionResult.model_validate(payload)
    res = _maybe_apply_witness(res, pdf_source, witness_client, effective_witness_cfg, witness_cache)
    if cache is not None and sha and res.status != "failed":
        cache.set(sha, res, cfg_fingerprint)
    return res
