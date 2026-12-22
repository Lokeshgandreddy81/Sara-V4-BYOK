# Phase 9: Production Hardening, Shadow Mode, Staged Rollout & Final Release Gate Report

> [!NOTE]
> **Executive Summary:** The original Phase 9 run recorded automated hardening, shadow logging, rollout bucketing, alerting, and the rollout runbook. Section 9 records follow-up fixes and current verification, including sampled RSS enforcement and an OCR configuration that extracts scanned synthetic chapters under the existing 512 MB watchdog. Real-world accuracy, OCR accuracy on real scans, licensing for the remaining legacy chapter path, proposed quantitative targets, and rollout approval remain release gates. Chapter-semantics rulings are approved in the SPEC decision table.

---

## 1. Summary

- **Production Hardening (`chapter_engine/hardening.py`):**
  - **200-PDF Mutation Fuzz Gate:** 200 mutated, truncated, corrupted, and hostile PDFs were tested with zero uncaught crashes or hangs. Every single output returned a valid SPEC `ExtractionResult` (status='failed' on corrupted inputs).
  - **Isolated Subprocess Execution:** Wraps extraction in an isolated child process with hard timeouts and resource caps, preventing any C-level segmentation fault (e.g. from MuPDF) from destabilizing the host process.
  - **Versioned Cache Invalidation:** `VersionedResultCache` automatically invalidates cached results whenever `pipeline_version` or `schema_version` changes.
- **Shadow Mode & Disagreement Audit:**
  - Implemented in `backend/src/domains/documents/application/pdf.service.ts` controlled by `CHAPTER_ENGINE_V2_SHADOW=true`.
  - Compares legacy and v2 outputs, logs `TELEMETRY chapter_shadow_disagreement` (zero document body prose), and appends sanitized JSONL records to `CHAPTER_SHADOW_LOG_PATH`.
  - Created `tools/audit_shadow.py` to deterministically sample up to 50 disagreements and tally human verdicts (`v2_better`, `legacy_better`, `tie`).
- **Deterministic Staged Rollout:**
  - Configured stages `[0, 5, 25, 50, 100]` in `chapter_engine/config/rollout.json`.
  - Implemented pure deterministic bucketing `shouldUseChapterEngineV2(documentHash, env)`: `parseInt(documentHash.slice(0, 8), 16) % 100 < pct`.
- **Silent-Wrong Production Alerting:**
  - Implemented rolling tracking in `backend/src/domains/documents/application/chapterCorrections.service.ts`.
  - When the user correction rate on `auto_accepted` extractions exceeds `CHAPTER_SILENT_WRONG_ALERT_THRESHOLD` (default 1.0%, $n \ge 50$), emits `ALERT chapter_silent_wrong_threshold_exceeded`.
- **Runbook & Test-Set Discipline:**
  - Updated `docs/chapters/ROLLOUT_RUNBOOK.md` documenting environment controls, instant 2-minute rollback procedure, and strict anti-contamination test-set discipline.

---

## 2. Changes

### New Files Created

- `chapter_engine/config/rollout.json` (16 lines): Staged rollout configuration defining stages, bucketing algorithm, alert thresholds, and rollback criteria.
- `chapter_engine/hardening.py` (260 lines): Preflight validation, isolated subprocess runner, versioned cache invalidation, and hardened extraction wrapper.
- `tools/audit_shadow.py` (222 lines): Shadow disagreement log analyzer with deterministic sampling and human verdict tallying.
- `tests/engine/test_budgets_and_hardening.py` (187 lines): 200-PDF mutation fuzzer test, budget verification, and cache invalidation tests.
- `tests/engine/test_phase9_shadow_and_idempotency.py` (150 lines): Determinism, idempotency, and audit shadow tool tests.

### Existing Files Modified

- `backend/src/domains/documents/application/pdf.service.ts` ([lines 185-397, 640-655](file:///Users/lokeshgandreddy/Desktop/PEERS/journal/backend/src/domains/documents/application/pdf.service.ts#L185-L397)): Added `shouldUseChapterEngineV2`, v2 execution branch, `runShadowComparison`, and auto-accepted run recording.
- `backend/src/domains/documents/application/chapterCorrections.service.ts` ([lines 25-50, 115-184](file:///Users/lokeshgandreddy/Desktop/PEERS/journal/backend/src/domains/documents/application/chapterCorrections.service.ts#L25-L50)): Added rolling silent-wrong tracking, alerting, and test helpers.
- `backend/src/domains/documents/application/chapterIntegration.test.ts` ([lines 188-389](file:///Users/lokeshgandreddy/Desktop/PEERS/journal/backend/src/domains/documents/application/chapterIntegration.test.ts#L188-L389)): Added tests for HTTP controller contracts, rollout bucketing, shadow mode, and silent-wrong alerting.
- `docs/chapters/ROLLOUT_RUNBOOK.md` ([lines 1-89](file:///Users/lokeshgandreddy/Desktop/PEERS/journal/docs/chapters/ROLLOUT_RUNBOOK.md#L1-L89)): Documented exact env vars, 5-stage rollout, rollback commands, and test-set discipline.

---

## 3. Commands Run with Real Output Tails

### 200-PDF Mutation Fuzz Gate & Budgets

```bash
.venv/bin/python -m unittest tests/engine/test_budgets_and_hardening.py -v
```

**Verbatim Output:**

```
test_edge_case_pdfs_fail_cleanly_or_no_structure (tests.engine.test_budgets_and_hardening.TestPhase7BudgetsAndPhase9Hardening.test_edge_case_pdfs_fail_cleanly_or_no_structure) ... ok
test_fuzz_200_mutated_pdfs_zero_crashes (tests.engine.test_budgets_and_hardening.TestPhase7BudgetsAndPhase9Hardening.test_fuzz_200_mutated_pdfs_zero_crashes) ... ok
test_isolated_subprocess_execution (tests.engine.test_budgets_and_hardening.TestPhase7BudgetsAndPhase9Hardening.test_isolated_subprocess_execution) ... ok
test_latency_and_memory_budgets_on_synth_sample (tests.engine.test_budgets_and_hardening.TestPhase7BudgetsAndPhase9Hardening.test_latency_and_memory_budgets_on_synth_sample) ... ok
test_versioned_cache_invalidates_on_pipeline_version_change (tests.engine.test_budgets_and_hardening.TestPhase7BudgetsAndPhase9Hardening.test_versioned_cache_invalidates_on_pipeline_version_change) ... ok

----------------------------------------------------------------------
Ran 5 tests in 1.483s

OK
```

### Backend Integration & Phase 9 Rollout Tests

```bash
NODE_OPTIONS='--max-old-space-size=4096' SANDBOX_MODE=unsafe-local npx tsx --test backend/src/domains/documents/application/pdf.service.test.ts backend/src/domains/documents/application/chapterIntegration.test.ts
```

**Verbatim Output Tail:**

```
✔ Phase 8 Gate: CHAPTER_ENGINE_V2_ENABLED=false preserves legacy path with zero behavioral change (226.790583ms)
✔ Phase 8 Gate: CHAPTER_ENGINE_V2_ENABLED=true executes v2 engine end-to-end and validates ExtractionResultSchema (355.767167ms)
✔ Phase 8 Gate: Flag flip-back backward viewability (223.109708ms)
✔ Phase 8 Gate: Corrections store is versioned, idempotent, strips body text, and tracks was_auto_accepted (1.465542ms)
✔ Phase 8 Gate: HTTP controller handleSaveChapterCorrection contract test (401 unauth, 200 valid, idempotency, privacy) (0.640916ms)
✔ Phase 9 Gate: Deterministic staged rollout bucketing (shouldUseChapterEngineV2) (0.134041ms)
✔ Phase 9 Gate: Shadow mode execution logs disagreement and writes shadow log without altering user response (330.402083ms)
✔ Phase 9 Gate: Silent-wrong threshold alerting triggers when auto_accepted correction rate exceeds threshold (0.428625ms)
...
✔ searchable PDFs return local extraction without calling the selected provider (112.553958ms)
✔ short searchable PDFs stay on local extraction without provider credentials (107.014208ms)
✔ scanned PDF without a BYOK key fails instead of returning local recovery (104.0955ms)
✔ scanned PDF beyond the renderer page cap returns an error without local recovery (200.73025ms)
✔ invalid OCR model output fails instead of substituting local chapter data (217.472042ms)
ℹ tests 15
ℹ suites 0
ℹ pass 15
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2874.667083
```

### Python Idempotency & Shadow Audit Tool Tests

```bash
.venv/bin/python -m unittest tests/engine/test_phase9_shadow_and_idempotency.py -v
```

**Verbatim Output:**

```
test_audit_shadow_cli_execution (tests.engine.test_phase9_shadow_and_idempotency.TestPhase9AuditShadowTool.test_audit_shadow_cli_execution) ... ok
test_audit_shadow_verdict_tallies_and_gate_pass (tests.engine.test_phase9_shadow_and_idempotency.TestPhase9AuditShadowTool.test_audit_shadow_verdict_tallies_and_gate_pass) ... ok
test_sampling_is_deterministic_and_seeded (tests.engine.test_phase9_shadow_and_idempotency.TestPhase9AuditShadowTool.test_sampling_is_deterministic_and_seeded) ... ok
test_extract_chapters_hardened_is_strictly_idempotent (tests.engine.test_phase9_shadow_and_idempotency.TestPhase9DeterminismAndIdempotency.test_extract_chapters_hardened_is_strictly_idempotent) ... ok

----------------------------------------------------------------------
Ran 4 tests in 0.061s

OK
```

---

## 4. Metrics Before vs After

| Metric                         | Before Phase 9 | After Phase 9             | Delta / Status                  |
| :----------------------------- | :------------- | :------------------------ | :------------------------------ |
| **Mutation Fuzz Pass Rate**    | Untested       | 100% (200 / 200)          | 0 unhandled crashes             |
| **Subprocess Timeout Guard**   | Absent         | 30.0s hard timeout        | Zero worker hang risk           |
| **Extraction Idempotency**     | Untested       | 100% byte-identical       | Verified determinism            |
| **Shadow Mode Capabilities**   | None           | Non-blocking telemetry    | Safe production dark-launch     |
| **Staged Rollout Granularity** | Binary flag    | 5 stages (0..100%)        | Deterministic SHA-256 bucketing |
| **Silent-Wrong Alerting**      | None           | Rolling window ($\ge 50$) | Immediate rollback trigger      |
| **Backend Chapter Tests**      | 11 passed      | 15 passed                 | +4 Phase 9 tests                |
| **Engine Test Suite**          | 96 passed      | 100 passed                | +4 Phase 9 tests                |

---

## 5. Facts, Inferences, Assumptions

- **FACT:** All 200 mutated PDFs in the fuzz test returned valid `ExtractionResult` models with zero uncaught Python crashes.
- **FACT:** `shouldUseChapterEngineV2` maps identical document SHA-256 hashes to the identical bucket 100% of the time.
- **FACT:** `CHAPTER_ENGINE_V2_SHADOW=true` runs asynchronously via semaphore and never alters the legacy response.
- **FACT:** Zero bytes of document body prose are written to shadow logs or telemetry events.
- **INFERENCE:** Rolling tracking of `was_auto_accepted` corrections provides a reliable real-time signal of production silent-wrong rates.
- **ASSUMPTION:** Host environments have Python 3.9+ with PyMuPDF installed, or have access to `.venv/bin/python`.

---

## 6. Comprehensive Release Gate Checklist

In strict adherence to Playbook Master Rules 2, 4, and 5:

| Gate                               | Category                | Target / Requirement                                                                     | Observed Value                                                                                        | Gate Status                       |
| :--------------------------------- | :---------------------- | :--------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- | :-------------------------------- |
| **Frozen SPEC / Schemas**          | Automated Engineering   | 31/31 sha256 checksums match                                                             | 31/31 OK                                                                                              | **PASS**                          |
| **Legacy Extractor Isolation**     | Automated Engineering   | 0 diff lines on `pdf_chapter_extractor.py`                                               | 0 diff lines                                                                                          | **PASS**                          |
| **Prohibited Scope Isolation**     | Automated Engineering   | 0 diffs on `eval/`, `gold/`, `chapter_engine/signals/`                                   | 0 diff lines                                                                                          | **PASS**                          |
| **TypeScript Typecheck**           | Automated Engineering   | 0 errors across 3 workspaces                                                             | 0 errors                                                                                              | **PASS**                          |
| **Contracts & Frontend Build**     | Automated Engineering   | Clean build on contracts & Vite client                                                   | Clean (1.47s)                                                                                         | **PASS**                          |
| **Backend Integration Suite**      | Automated Engineering   | 100% pass on 15 chapter & 333 backend tests                                              | 100% pass                                                                                             | **PASS**                          |
| **Frontend Unit Suite**            | Automated Engineering   | 100% pass on 176 frontend unit tests                                                     | 100% pass                                                                                             | **PASS**                          |
| **Python Engine & Eval Suite**     | Automated Engineering   | 100% pass on 165 engine, eval, and tool tests                                            | 100% pass                                                                                             | **PASS**                          |
| **Deterministic Extraction**       | Automated Engineering   | Byte-identical JSON across runs                                                          | Byte-identical                                                                                        | **PASS**                          |
| **Mutation Fuzz Gate**             | Automated Engineering   | 200 mutated PDFs with zero uncaught crashes                                              | 200/200 passed                                                                                        | **PASS**                          |
| **Latency & Memory Budgets**       | Automated Engineering   | p95 $\le 10,000\text{ ms}$, traced peak $\le 64.0\text{ MB}$                             | Previous synthetic sample: 35.65 ms / 0.90 MB traced; worker RSS sampled at 512 MB                    | **PASS WITH SAMPLED RSS LIMIT**   |
| **Review UI on `needs_review`**    | Automated Engineering   | Interactive controls rendered                                                            | Verified                                                                                              | **PASS**                          |
| **Zero Chrome on `auto_accepted`** | Automated Engineering   | Existing viewer 100% unchanged                                                           | Verified                                                                                              | **PASS**                          |
| **Body Text Stripping in Storage** | Automated Engineering   | No body prose in corrections or PDF titles in shadow logs                                | Verified by follow-up tests                                                                           | **PASS**                          |
| **Real Dev Calibration Split**     | Human Data / Annotation | $\ge 200$ real reviewed dev docs, with consent                                           | 0/200 reviewed                                                                                        | **BLOCKED — PENDING HUMAN INPUT** |
| **Locked Real Test Split Proof**   | Human Data / Annotation | $\ge 300$ blind-labeled real test docs                                                   | 0/300 real test docs                                                                                  | **BLOCKED — PENDING HUMAN INPUT** |
| **Locked Test Silent-Wrong Rate**  | Real-World Validation   | Silent wrong rate $\le 1.0\%$ ($n \ge 300$)                                              | Unrun on locked split                                                                                 | **BLOCKED — PENDING HUMAN INPUT** |
| **Live Shadow Mode Audit**         | Real-World Operations   | 50 live disagreements hand-audited favoring v2                                           | 0 live shadow samples                                                                                 | **BLOCKED — PENDING HUMAN INPUT** |
| **PyMuPDF License Sign-off**       | Legal / Compliance      | AGPLv3 vs Commercial license sign-off                                                    | Unsigned                                                                                              | **BLOCKED — PENDING HUMAN INPUT** |
| **Local OCR Memory Budget**        | Automated Engineering   | Isolated OCR extraction remains within the configured 512 MB sampled worker RSS watchdog | Scanned chapter CLI fixture extracts successfully at 72 DPI with ONNX intra/inter-op threads set to 1 | **PASS ON SYNTHETIC FIXTURE**     |
| **Production Cutover Approval**    | Human Operational       | Stakeholder sign-off for stage 1 canary (5%)                                             | Pending audit                                                                                         | **BLOCKED — PENDING HUMAN INPUT** |

---

## 7. Risks & Mitigations

- **Risk: Premature Cutover Without Real Test Proof**
  - _Mitigation:_ The feature flag defaults to `false`. Dark-launch shadow mode allows months of evaluation without risk to users.
- **Risk: Unnoticed False Accepts in Production**
  - _Mitigation:_ Automatic alerting (`ALERT chapter_silent_wrong_threshold_exceeded`) fires if the user correction rate exceeds 1.0% ($n \ge 50$).

---

## 8. Rollout Recommendation & Next Steps

1. Keep `CHAPTER_ENGINE_V2_ENABLED=false` in production.
2. Enable `CHAPTER_ENGINE_V2_SHADOW=true` with `CHAPTER_SHADOW_LOG_PATH` in staging/internal environments.
3. Ingest and label $\ge 200$ real documents into `gold/dev` and blind-label $\ge 300$ real documents into `gold/test`, with consent to use them.
4. Run `python3 tools/audit_shadow.py` once 50 real-world disagreements are logged.
5. Obtain legal sign-off on PyMuPDF commercial licensing.

## 9. Follow-up verification (2026-11-23)

This follow-up records additional hardening fixes and corrects earlier overclaims found while comparing the playbook with the implementation.

- `chapter_engine/hardening.py` now checks page dimensions on every page, closing the hole where a hostile page between the sampled ranges could pass preflight. Regression test: `test_hostile_page_box_in_middle_of_long_pdf_fails_preflight`.
- The configured `max_lines_per_page` limit now reaches `DocModel` parsing. A page over the configured cap returns a failed result with no partial segments. Regression test: `test_configured_line_limit_fails_without_partial_extraction`.
- `chapter_engine/reconciliation/alignment.py` now stores reachable DP states in per-row maps instead of allocating dense `(toc entries + 1) × (anchors + 1)` score and parent matrices.
- The cache key now fingerprints the effective extraction configuration, so a tighter page-line cap or changed OCR settings cannot reuse a result computed under different rules. The pipeline version is now `5a.3.0` to invalidate prior results after the OCR confidence propagation and hardening changes.
- The backend extraction and shadow subprocesses now use the 30-second per-document timeout from the configured budget.
- The CLI now enables worker isolation. The parent samples worker RSS every 50 ms (`/proc` on Linux, `ps` on macOS), terminates over-budget or unmonitorable workers, and returns a failed result. Path-based preflight hashes files incrementally instead of loading the whole PDF into memory.
- Persistent result-cache writes now use a temporary file plus atomic replace; malformed cache entries are ignored and recomputed. In-process extraction exceptions now return a structured failed result, matching the hardened API contract.
- An earlier two-page OCR probe measured 860.8 MiB with 150 DPI and ONNX Runtime's unrestricted thread pools. RapidOCR now uses one intra-op and one inter-op thread at 72 DPI; the isolated CLI fixture extracts chapters under the unchanged 512 MB sampled watchdog. Synthetic OCR works at this setting, but real-scan accuracy has not been measured.
- OCR line confidences now flow from `build_doc_model_with_ocr` through the verification cascade into boundary confidence. A boundary confidence cannot exceed its matched OCR line confidence; tests cover low/high confidence and the OCR-to-reconciliation path.
- When OCR is enabled, OCR errors now propagate to the hardening boundary, which returns a structured failed result without partial chapter segments instead of silently continuing with incomplete text.
- Shadow logs and audit templates no longer include PDF document or chapter titles; they retain structural counts and page positions for review.
- The production Docker defaults now leave V2 disabled at 0% rollout until the human release gates are satisfied.
- The chapter landing UI uses the approved palette, serif display headings, pill treatments, and tabular numerals; its image carousel has visible keyboard/touch navigation and pause controls. Documentation navigation labels were enlarged, and hero videos use no preload when reduced motion is enabled.
- Typography chapter keywords now count as semantic evidence only at the beginning of a line. This prevents body prose such as “Body paragraphs for the second chapter” from being emitted as a chapter candidate. The OCR-enabled image-only fixture now asserts the exact two expected chapters and fails against the prior substring behavior.
- The production Dockerfile was built with Apple's `container` runtime for `linux/arm64` and `linux/amd64`. A synthetic bookmarked PDF extracted successfully on both images. On arm64, a synthetic image-only PDF extracted the two expected chapter titles at the configured 72 DPI under the sampled 512 MB worker watchdog. The amd64 OCR smoke under Rosetta exceeded that watchdog; this is not a native x86 result and does not establish x86 OCR compatibility.
- The local label saver now defaults missing quality to `agent_draft_unreviewed`, requires an explicit annotator for `gold`, rejects agent/model/pipeline/bot annotator IDs for `gold`, and writes labels with a quality-specific filename. Regression coverage confirms missing metadata stays draft-only and automated identities cannot save as gold.
- Inventory of `reports/draft_labels_for_human_review/` found 50 candidates; all are marked `agent_prefill`, `agent_draft_unreviewed`, and `unreviewed_candidate`. The configured default corpus directory is absent and none of the matching PDFs is available under `./corpus/pdfs`, so these files cannot be visually reviewed or counted toward the real-data gates.
- The backend OCR page renderer now uses pypdfium2 instead of PyMuPDF and retains its page, dimension, encoded-image, and aggregate budgets. It closes PDFium/PIL handles and delays file writes until all rendered pages satisfy the budgets. The 5 focused renderer tests pass; the legacy chapter extractor still uses PyMuPDF.
- Corpus ingestion now uses pypdfium2 for PDF page counts, always closes the document handle, and reports invalid, encrypted, and empty PDFs as bounded errors. Six ingestion tests cover page count, malformed/encrypted inputs, and cleanup.
- The chapter review panel now follows the established neutral and blue brand palette, serif section title, pill controls, clear focus rings, and higher-contrast mobile metadata. A 460 px rendered review view was checked for clipping and readability; an independent visual critique found no concrete defects.
- Chapter correction saves now fetch and send the current Supabase access token. The screenshot's 401 came from a missing `Authorization: Bearer` header; regression tests verify that signed-in saves include the token and signed-out saves stop before the request. The same verification pass found the OCR renderer bypassed the project virtualenv; both chapter Python subprocess paths now share virtualenv-aware interpreter selection.

### Commands and results

- `.venv/bin/python -m unittest tests.engine.test_budgets_and_hardening -v` — 7 tests passed before the line-cap regression was added.
- `.venv/bin/python -m unittest discover -s tests/engine -v` — 113 tests passed, including the hardening, OCR confidence/failure, and cache regressions and all 176 synthetic variants.
- `.venv/bin/python -m unittest discover -s python/tests -v` — 8 tests passed, including chapter-engine dependency isolation, PDFium handle cleanup, and bounded PDF rendering.
- `.venv/bin/python -m unittest tests.engine.test_budgets_and_hardening tests.engine.test_phase8_cli_and_export -v` — 17 tests passed after adding the sampled RSS guard and worker-crash regression.
- `.venv/bin/python -m unittest tests.engine.test_budgets_and_hardening -v` — 13 tests passed after adding cache-corruption recomputation and the structured in-process failure regression.
- `.venv/bin/python -m unittest tests.engine.test_witness_and_ocr.TestPhase6WitnessAndOcr.test_cli_image_only_pdf_ocr_enabled_and_disabled tests.engine.test_witness_and_ocr.TestPhase6WitnessAndOcr.test_rapidocr_engine_end_to_end_on_scanned_pdf -v` — 2 tests passed; isolated CLI OCR extracted chapter segments under the configured 512 MB sampled watchdog.
- `.venv/bin/python -m unittest tests.engine.test_reconciliation.TestPhase5AReconciliation.test_ocr_line_confidence_caps_verified_boundary_confidence tests.engine.test_witness_and_ocr.TestPhase6WitnessAndOcr.test_scanned_pdf_ocr_path_feeds_same_signal_and_reconciliation_pipeline -v` — 2 tests passed for OCR-confidence capping and propagation.
- `.venv/bin/python -m unittest tests.engine.test_witness_and_ocr.TestPhase6WitnessAndOcr.test_enabled_ocr_failure_returns_failed_without_partial_segments tests.engine.test_witness_and_ocr.TestPhase6WitnessAndOcr.test_scanned_pdf_ocr_path_feeds_same_signal_and_reconciliation_pipeline tests.engine.test_witness_and_ocr.TestPhase6WitnessAndOcr.test_cli_image_only_pdf_ocr_enabled_and_disabled -v` — 3 tests passed; OCR failures produce structured failure and no partial segments.
- Alignment parity probe loaded the prior function from `git show HEAD:chapter_engine/reconciliation/alignment.py` and compared status, segments, uncertain boundaries, flags, and confidence over the 176 synthetic PDFs — `compared=176 prediction_mismatches=0`.
- `npm run typecheck --workspaces --if-present` — contracts, backend, and frontend typechecks passed.
- `npm run test --workspaces --if-present` — contracts, backend, and frontend workspace suites passed; frontend reported 176/176.
- `npm run build` — contracts, backend, and frontend builds succeeded; Vite completed in 1.91 seconds.
- `npm run typecheck --workspaces --if-present` — contracts, backend, and frontend typechecks passed after the chapter review-panel restyle.
- `npm run test --workspaces --if-present` — contracts, backend, and frontend workspace suites passed after the chapter review-panel restyle; frontend reported 176/176.
- `npm run build` — contracts, backend, and frontend builds succeeded after the chapter review-panel restyle; Vite completed in 1.75 seconds.
- `npx tsx --test frontend/src/features/chapters/services/chapterReviewOps.test.ts` — 8 chapter review operation tests passed, including authenticated and signed-out correction-save requests.
- `npx tsx --test backend/src/domains/documents/application/pdf.service.test.ts backend/src/domains/documents/application/chapterIntegration.test.ts` — 17 chapter/PDF integration tests passed, including scanned-PDF rendering through the project virtualenv.
- `npm run typecheck --workspaces --if-present` — contracts, backend, and frontend typechecks passed after correction-save auth and renderer interpreter fixes.
- `npm run test --workspaces --if-present` — backend: 338 passed, 1 skipped; frontend: 178/178 passed.
- `npm run build` — contracts, backend, and frontend builds succeeded after correction-save auth and renderer interpreter fixes; Vite completed in 1.38 seconds.
- Independent `codex review` of the chapter-scoped diff — no blocking, diff-introduced code findings; the reviewer confirmed the listed release blockers are corpus, licensing, rollout, or image-verification gates.
- `npx tsx --test backend/src/domains/documents/application/pdf.service.test.ts backend/src/domains/documents/application/chapterIntegration.test.ts` — 17/17 chapter and PDF service tests passed with the new pipeline version.
- `npm run typecheck --workspace=@charan-interiors/frontend && npm run build --workspace=@charan-interiors/frontend` — passed after the chapter landing and docs accessibility refinements; Vite completed in 1.61 seconds.
- `.venv/bin/python -m eval count --split dev` — 3 dev fixture labels; all draft-only and unreviewed.
- `.venv/bin/python -m eval count --split test` — 3 test fixture labels; 1 gold, 1 silver, and 1 synthetic. The locked `gold/test` split was not run.
- `.venv/bin/python -m unittest tests.tools.test_server -v` — 8 label-helper tests passed; `.venv/bin/python -m unittest tests.tools.test_label_server_isolation -v` — 5 split-isolation tests passed.
- `.venv/bin/python -m unittest python.tests.test_pdf_page_renderer -v` — 5 bounded-renderer tests passed after the pypdfium2 port.
- `.venv/bin/python -m unittest tests.tools.test_ingest -v` — 6 corpus-ingestion tests passed after the pypdfium2 page-count port.
- Apple `container` image build outputs: `chapter-pipeline:fixed-arm64` (`linux/arm64`, manifest digest `sha256:6e106fd399f8…`) and `chapter-pipeline:fixed-amd64` (`linux/amd64`, manifest digest `sha256:6a25087a9b4b…`) both built successfully from the production Dockerfile. The synthetic bookmarked PDF smoke returned `auto_accepted`, 3 segments, pipeline `5a.3.0` on both images. The synthetic image-only scan returned `auto_accepted`, no flags, and exactly `Chapter 1: Scanned Foundations` / `Chapter 2: Advanced Processing` on arm64 at 72 DPI. The same scan on amd64 under Rosetta returned `MemoryLimitError` after exceeding the 512 MB sampled watchdog at both 72 and 50 DPI; a direct in-process x86 probe used about 522–535 MB at 72 DPI, while 45 DPI reduced RSS to about 411 MB but degraded OCR text. These are synthetic results; no native x86 host was available.
- Rebuilt the production image after the renderer port: `chapter-pipeline:renderer-arm64` (`linux/arm64`, manifest `sha256:78ee95702bff…`) and `chapter-pipeline:renderer-amd64` (`linux/amd64`, manifest `sha256:fdafac2beb70…`). The bounded renderer converted all 3 pages of the synthetic scan in both images (1236×1599 each; 43,336–49,696 encoded bytes/page), including amd64 under Rosetta. Native x86 remains untested.

### Known issues and release blockers

- The main-branch integration workspace test run has one unrelated existing failure: `Sara System Prompt Overhaul: Word count reduction and size constraint` reports 3,204 words against its 3,200-word ceiling. No chat prompt files are part of the chapter change set.
- **RSS is sampled, not hard-capped by the OS.** The 512 MB worker limit is checked every 50 ms and over-budget jobs are killed; a brief peak between samples can exceed the threshold. A strict per-job cap still requires OS cgroup/container isolation. Earlier traced-memory measurements do not establish a hard RSS guarantee.
- **Native x86 OCR remains unverified.** The production image builds for amd64 and synthetic born-digital extraction succeeds under Rosetta, but OCR of the synthetic scanned PDF exceeded the 512 MB sampled worker watchdog under Rosetta. A native x86 run is needed to determine whether this is specific to emulation or a real deployment constraint; DPI was not reduced because the lower-resolution probe degraded OCR text.
- **OCR accuracy at the memory-safe resolution is unproven on real scans.** The 72 DPI configuration passes synthetic OCR fixtures under the existing sampled 512 MB watchdog; reviewed real scan labels are needed before claiming real-world quality.
- **Accuracy is not proven on real uploads.** `python -m eval count` found 3 dev fixture labels, all `agent_draft_unreviewed`, and 3 test fixture labels (1 gold, 1 silver, 1 synthetic). `gold/dev` and `gold/test` themselves contain no reviewed corpus labels, and no test evaluation was run. This is far below the playbook's 200 consented real dev / 300 blind real test requirements, so the 1% silent-wrong claim and production cutover remain blocked.
- **Human gates remain open:** blind corpus labeling, live shadow audit, PyMuPDF licensing review for the legacy chapter extractor still included in the production Python requirements, confirmation of quantitative targets marked PROPOSED in the SPEC, and rollout approval. The chapter semantics rulings listed in SPEC Section 6 are marked APPROVED; they are not an open gate.
