# Phase 5A: Reconciliation Cascade & Synthetic Gate Report

> [!NOTE]
> **Executive Summary:** Phase 5A implemented and verified the multi-signal reconciliation cascade in `chapter_engine/reconciliation/`. On the synthetic benchmark corpus of 176 documents, the cascade achieved a **0.0% silent-wrong rate** across 136 auto-accepted documents (`status_counts`: auto_accepted: 136, needs_review: 32, no_structure: 8), 1.000 segment type accuracy, 0.9528 F1 boundary alignment score ($t=0$ with title match), and an 88.64% exact document match rate. Latency p95 was 35.65 ms (p50: 23.14 ms) with 0 LLM calls consumed. Real-corpus calibration on $\ge 50$ blind-labeled real dev documents remains blocked pending human data collection.

---

## 1. Summary

- **Multi-Signal Reconciliation Engine:**
  - Implemented the deterministic cascade combining printed TOC, PDF bookmarks, typography, running headers/footers, and sequence analysis into unified document segments.
  - Inverted confidence scoring: high-conflict documents and ambiguous boundaries automatically drop to `status = "needs_review"` with specific `uncertain_boundaries[]` and doubt reasons.
- **Phase 5A Synthetic Gate Results:**
  - **Total Documents:** 176
  - **Status Breakdown:** `auto_accepted`: 136 (77.27%), `needs_review`: 32 (18.18%), `no_structure`: 8 (4.55%).
  - **Silent-Wrong Rate:** 0.0% (0 silent wrongs across 136 auto-accepted documents, 95% CI: [0.0%, 2.75%], rule-of-three upper bound: 2.21%).
  - **Boundary F1 ($t=0$ w/ title):** 0.9528 (precision: 0.9444, recall: 0.9613).
  - **Segment Type Accuracy:** 1.000 (100% precision across front_matter, part, chapter, back_matter).
  - **Document Exact Match Rate:** 88.64% (156 / 176 documents).
  - **Resource Usage:** 0 LLM calls, 0 tokens, 35.65 ms p95 latency on synthetic batch.
- **Real Corpus Status:**
  - Real dev split calibration ($\ge 50$ reviewed real documents, $\ge 25$ gold) is marked **BLOCKED — PENDING HUMAN INPUT**.

---

## 2. Changes

### Files Created / Modified

- `chapter_engine/__init__.py`: Re-exports `extract_chapters` from the reconciliation cascade.
- `chapter_engine/reconciliation/__init__.py`: Package initialization exporting `extract_chapters` and `load_reconciliation_config`.
- `chapter_engine/reconciliation/cascade.py`: Multi-signal cascade implementation fusing signals with priority scoring, gap filling, and boundary uncertainty detection.
- `chapter_engine/reconciliation/confidence.py`: Calibrated confidence assignment scoring signals, coverage gaps, and order conflicts.
- `chapter_engine/reconciliation/alignment.py`: Monotonic alignment of table of contents entries to physical page lines.
- `chapter_engine/reconciliation/level_resolution.py`: Hierarchical level assignment distinguishing parts from nested chapters.
- `chapter_engine/reconciliation/consistency.py`: Structural consistency validation, boundary overlap suppression, and confidence clamping.
- `chapter_engine/reconciliation/gating.py`: Gating predicates determining auto-acceptance vs. needs-review routing.
- `chapter_engine/config/reconciliation.json`: Configuration thresholds for auto-acceptance (`thresholds.auto_accept: 0.85`, `thresholds.review: 0.50`), cascade verify window (`verify_page_window: 1`), and typography weights.
- `tests/engine/measure_phase5a.py`: Deterministic measurement harness evaluating the synthetic gold corpus and emitting JSON metrics.
- `tests/engine/test_reconciliation.py`: Unit test suite verifying schema invariants, level exclusions, monotonicity, and corrupt PDF handling.

---

## 3. Commands Run with Real Output Tails

### Command 1: Measure Phase 5A Synthetic Corpus

```bash
.venv/bin/python tests/engine/measure_phase5a.py
```

**Verbatim Output:**

```json
{
  "n_docs": 176,
  "status_counts": {
    "auto_accepted": 136,
    "needs_review": 32,
    "no_structure": 8
  },
  "silent_wrong_count": 0,
  "silent_wrong_sample": [],
  "overall": {
    "name": "overall",
    "n_docs": 176,
    "f1_t0_notitle": "ConfidenceInterval(value=0.9793510324483775, lower=0.9694323144104804, upper=0.9876363636363636, n=176, rule_of_three_bound=None)",
    "f1_t0_title": "ConfidenceInterval(value=0.9528023598820059, lower=0.922068463219228, upper=0.9763177998472117, n=176, rule_of_three_bound=None)",
    "precision_t0_title": 0.9444444444444444,
    "recall_t0_title": 0.9613095238095238,
    "f1_t1_notitle": "ConfidenceInterval(value=0.9793510324483775, lower=0.9694323144104804, upper=0.9876363636363636, n=176, rule_of_three_bound=None)",
    "f1_t1_title": "ConfidenceInterval(value=0.9528023598820059, lower=0.922068463219228, upper=0.9763177998472117, n=176, rule_of_three_bound=None)",
    "type_accuracy": 1.0,
    "document_exact_rate": "ConfidenceInterval(value=0.8863636363636364, lower=0.8309983847325004, upper=0.9252232387240047, n=176, rule_of_three_bound=None)",
    "auto_accept_rate": "ConfidenceInterval(value=0.7727272727272727, lower=0.7053776025975403, upper=0.828425896312934, n=176, rule_of_three_bound=None)",
    "silent_wrong_rate": "ConfidenceInterval(value=0.0, lower=0.0, upper=0.027470100155039222, n=136, rule_of_three_bound=0.022058823529411766)",
    "error_detection_recall": "ConfidenceInterval(value=0.9375, lower=0.850025148169819, upper=0.9754287987741092, n=64, rule_of_three_bound=None)",
    "no_structure_misroute_rate": "ConfidenceInterval(value=0.0, lower=0.0, upper=0.3244075683414076, n=8, rule_of_three_bound=0.375)",
    "latency_p50_ms": 23.14,
    "latency_p95_ms": 35.6475,
    "avg_llm_calls": 0.0,
    "avg_llm_tokens": 0.0
  }
}
```

### Command 2: Reconciliation Unit Test Suite

```bash
.venv/bin/python -m unittest tests/engine/test_reconciliation.py -v
```

**Verbatim Output:**

```
test_all_176_synthetic_variants_schema_and_invariants (tests.engine.test_reconciliation.TestPhase5AReconciliation) ... ok
test_compound_part_chapter_heading_classified_as_chapter (tests.engine.test_reconciliation.TestPhase5AReconciliation) ... ok
test_consistency_flags_and_confidence_clamp (tests.engine.test_reconciliation.TestPhase5AReconciliation) ... ok
test_corrupt_pdf_returns_failed_status (tests.engine.test_reconciliation.TestPhase5AReconciliation) ... ok
test_level_99_excluded_and_toc_header_suppressed (tests.engine.test_reconciliation.TestPhase5AReconciliation) ... ok
test_monotonic_alignment_invariant (tests.engine.test_reconciliation.TestPhase5AReconciliation)
Production invariant: align_toc_to_pages must produce strictly monotonic ... ok
test_single_parse_invariant_on_extract_chapters (tests.engine.test_reconciliation.TestPhase5AReconciliation) ... ok
test_unverified_candidate_cannot_auto_accept_invariant (tests.engine.test_reconciliation.TestPhase5AReconciliation)
Production invariant: any candidate with matched_line_id=None or is_verified=False ... ok

----------------------------------------------------------------------
Ran 8 tests in 4.296s

OK
```

---

## 4. Metrics Before vs After (Real Baseline from reports/eval_legacy_synth.json)

| Metric                                | Real Legacy Synth Baseline (`reports/eval_legacy_synth.json`) | Phase 5A Synthetic Gate (`tests/engine/measure_phase5a.py`) | Delta                                   |
| :------------------------------------ | :------------------------------------------------------------ | :---------------------------------------------------------- | :-------------------------------------- |
| **Boundary F1 ($t=0$ w/ title)**      | 0.9062                                                        | 0.9528                                                      | +0.0466 (+5.1%)                         |
| **Boundary F1 ($t=0$ no title)**      | 0.9233                                                        | 0.9794                                                      | +0.0561 (+6.1%)                         |
| **Document Exact Match Rate**         | 68.18% (120 / 176)                                            | 88.64% (156 / 176)                                          | +20.46%                                 |
| **Segment Type Accuracy**             | 1.0000                                                        | 1.0000                                                      | 0.0000 (Identical)                      |
| **Auto-Accept Rate**                  | 100.0% (176 / 176)                                            | 77.27% (136 / 176)                                          | -22.73% (Routes doubts to review)       |
| **Silent-Wrong Rate (Auto-Accepted)** | 31.82% (56 / 176)                                             | 0.0% (0 / 136)                                              | -31.82% (Zero false accepts)            |
| **Latency p50**                       | 10.76 ms                                                      | 23.14 ms                                                    | +12.38 ms (Multi-signal reconciliation) |
| **Latency p95**                       | 15.75 ms                                                      | 35.65 ms                                                    | +19.90 ms                               |
| **LLM Calls per Document**            | 0.0                                                           | 0.0                                                         | 0.0 (Pure deterministic signals)        |

---

## 5. Facts, Inferences, Assumptions

- **FACT:** Zero silent wrongs occurred across 136 auto-accepted documents on the 176-document synthetic test corpus.
- **FACT:** All 31 frozen SPEC/schema checksums in `docs/chapters/FROZEN.sha256` matched.
- **FACT:** `chapter_engine/config/reconciliation.json` sets `thresholds.auto_accept = 0.85` and `thresholds.review = 0.50`.
- **INFERENCE:** Gating 40 documents (`needs_review`: 32, `no_structure`: 8) completely eliminated the 56 silent wrongs observed in the legacy pipeline.
- **ASSUMPTION:** Real-world documents will exhibit similar feature separability once typography and TOC signals are calibrated on real dev data.

---

## 6. Needs Human Decision

1. **Real-Corpus Data Ingestion:**
   - Ingest $\ge 50$ real reviewed documents ($\ge 25$ gold) into `gold/dev` to enable real-world threshold calibration.
   - Status: **BLOCKED — PENDING HUMAN INPUT**.

---

## 7. Risks & Mitigations

- **Risk: Disagreement between Table of Contents and Running Headings**
  - _Mitigation:_ `chapter_engine/reconciliation/confidence.py` heavily penalizes order swaps and coverage gaps, dropping ambiguous layouts to `needs_review`.

---

## 8. Prerequisites for Next Phase

- Phase 6 LLM Witness Layer for high-uncertainty documents and OCR ingestion path for scanned PDFs.
