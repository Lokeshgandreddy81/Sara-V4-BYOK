# Phase 1 Verifier Input Pack

This document provides the complete evidence pack for the Phase 1 Verifier session, including commit hashes, git stat outputs, pre-freeze gate results, freeze checksum verification, and untouched working tree status.

---

## 1. Commit Hashes & Tags

| Order | Commit Hash | Git Ref / Tag                | Commit Message                                     | Files Modified / Created                                                                                                                                                                                                                                                                                                                                        |
| :---: | :---------- | :--------------------------- | :------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1   | `57405ab`   |                              | `python: add pydantic for chapter schemas`         | `python/requirements.txt`                                                                                                                                                                                                                                                                                                                                       |
|   2   | `1ebf29d`   | `chapters-spec-v1.0.0`       | `chapters: Phase 1 spec v1.0.0 and data contracts` | `docs/chapters/SPEC.md`, `docs/chapters/ASSUMPTIONS.md`, `docs/chapters/examples/*` (28 fixtures), `packages/contracts/src/schemas/chapterExtraction.ts`, `packages/contracts/src/types/chapterExtraction.ts`, `python/src/chapter_schemas.py`, `scripts/validate-chapter-schemas.ts`, `scripts/validate_chapter_schemas.py`, `reports/phase-1.md`, `AGENTS.md` |
|   3   | `a57828d`   | `HEAD` -> `chapters/phase-1` | `chapters: freeze spec hashes`                     | `docs/chapters/FROZEN.sha256`                                                                                                                                                                                                                                                                                                                                   |

---

## 2. Git Stat Output (`git show --stat HEAD~1 HEAD`)

```
commit 1ebf29d413c46c5763d16092841f699d13198055 (tag: chapters-spec-v1.0.0)
Author: Lokesh Gandreddy <lokeshgandreddy81@gmail.com>
Date:   Sun Nov 22 04:49:02 2026 +0530

    chapters: Phase 1 spec v1.0.0 and data contracts

 AGENTS.md                                          |   6 +
 docs/chapters/ASSUMPTIONS.md                       |  78 ++++
 docs/chapters/SPEC.md                              | 391 ++++++++++++++++
 .../invalid/broken_confidence_out_of_range.json    |  21 +
 .../examples/invalid/broken_coverage_gap.json      |  41 ++
 .../examples/invalid/broken_empty_title.json       |  41 ++
 .../invalid/broken_failed_with_segments.json       |  29 ++
 .../examples/invalid/broken_invalid_status.json    |  21 +
 .../examples/invalid/broken_leading_gap.json       |  37 ++
 .../broken_needs_review_below_threshold.json       |  44 ++
 .../broken_needs_review_without_uncertainty.json   |  39 ++
 .../broken_no_structure_high_confidence.json       |  44 ++
 .../invalid/broken_no_structure_overlap.json       |  63 +++
 .../examples/invalid/broken_one_page_gap.json      |  56 +++
 .../invalid/broken_overlapping_segments.json       |  60 +++
 .../invalid/broken_segments_out_of_order.json      |  60 +++
 .../broken_status_confidence_disagreement.json     |  41 ++
 .../invalid/broken_thresholds_inverted.json        |  42 ++
 .../examples/invalid/broken_trailing_gap.json      |  37 ++
 .../invalid/broken_uncertain_auto_accepted.json    |  54 +++
 .../invalid/broken_unordered_boundaries.json       |  41 ++
 .../invalid/broken_zero_length_segment.json        |  41 ++
 docs/chapters/examples/valid/book_with_parts.json  | 128 ++++++
 docs/chapters/examples/valid/clean_book.json       | 160 +++++++
 docs/chapters/examples/valid/failure.json          |  24 +
 .../examples/valid/needs_review_flagged.json       |  98 ++++
 docs/chapters/examples/valid/scanned_book.json     | 157 +++++++
 docs/chapters/examples/valid/shared_page_book.json | 127 ++++++
 .../valid/synthetic_paper_without_chapters.json    | 125 ++++++
 .../valid/synthetic_presentation_slide_deck.json   | 129 ++++++
 docs/chapters/examples/valid/toc_with_offset.json  | 124 ++++++
 .../contracts/src/schemas/chapterExtraction.ts     | 441 ++++++++++++++++++
 packages/contracts/src/types/chapterExtraction.ts  |  48 ++
 python/src/chapter_schemas.py                      | 338 ++++++++++++++
 reports/phase-1.md                                 | 493 +++++++++++++++++++++
 scripts/validate-chapter-schemas.ts                | 243 ++++++++++
 scripts/validate_chapter_schemas.py                | 133 ++++++
 37 files changed, 4055 insertions(+)

commit a57828d012538ff88218c40e2d944c0a68d08334 (HEAD -> chapters/phase-1)
Author: Lokesh Gandreddy <lokeshgandreddy81@gmail.com>
Date:   Sun Nov 22 04:49:59 2026 +0530

    chapters: freeze spec hashes

 docs/chapters/FROZEN.sha256 | 31 +++++++++++++++++++++++++++++++
 1 file changed, 31 insertions(+)
```

---

## 3. Working Tree Status (`git status --short`)

Proves only allowed files were committed, and all 48 unrelated pre-existing modified files remain completely untouched and unstaged (` M` prefix):

```
 M backend/src/domains/chat/application/chat.service.ts
 M backend/src/domains/chat/application/presentationDelivery.test.ts
 M backend/src/domains/chat/application/presentationDelivery.ts
 M backend/src/domains/chat/application/tools.service.ts
 M backend/src/domains/chat/providers/llm.service.ts
 M frontend/e2e/visual-pipeline.spec.ts
 M frontend/playwright.config.ts
 M frontend/src/App.tsx
 M frontend/src/app/integrations/supabaseAuth.ts
 M frontend/src/features/artifacts/components/ArtifactContentView.tsx
 M frontend/src/features/artifacts/pages/ArtifactsPage.tsx
 M frontend/src/features/auth/pages/AuthPage.tsx
 M frontend/src/features/benchmarks/benchmarks.test.ts
 M frontend/src/features/benchmarks/components/BenchmarksView.tsx
 M frontend/src/features/benchmarks/components/coding/ArtificialAnalysisCodingAgentLeaderboard.tsx
 M frontend/src/features/benchmarks/components/coding/CodingAgentsView.tsx
 M frontend/src/features/benchmarks/components/coding/CostChartCard.tsx
 M frontend/src/features/benchmarks/components/coding/ExecutionTimeChartCard.tsx
 M frontend/src/features/benchmarks/components/coding/SafetyRefusalChartCard.tsx
 M frontend/src/features/benchmarks/components/coding/TokenUsageChartCard.tsx
 M frontend/src/features/benchmarks/components/comparator/ComparisonTradeoffChart.tsx
 M frontend/src/features/benchmarks/components/comparator/EvaluationComparisonSection.tsx
 M frontend/src/features/benchmarks/components/comparator/ModelComparator.tsx
 M frontend/src/features/benchmarks/components/comparator/WorkloadCostEstimator.tsx
 M frontend/src/features/benchmarks/components/data/aaCodingAgentLeaderboard.ts
 M frontend/src/features/benchmarks/components/data/benchmarkEvaluations.ts
 M frontend/src/features/benchmarks/components/data/benchmarkModels.ts
 M frontend/src/features/benchmarks/components/data/capabilityIndexes.ts
 M frontend/src/features/benchmarks/components/data/codingAgentBenchmarks.ts
 M frontend/src/features/benchmarks/components/data/codingAgentTokenUsage.ts
 M frontend/src/features/benchmarks/components/overview/CodingAgentIndexesFullChart.tsx
 M frontend/src/features/benchmarks/components/overview/ModelsOverviewView.tsx
 M frontend/src/features/benchmarks/components/ui/ChartCardControls.tsx
 M frontend/src/features/benchmarks/components/ui/chartModelLabelLayout.ts
 M frontend/src/features/benchmarks/components/ui/creatorBranding.ts
 M frontend/src/features/chat/components/AssistantResponse.tsx
 M frontend/src/features/chat/components/ChatInput.tsx
 M frontend/src/features/chat/components/ChatSidebar.tsx
 M frontend/src/features/chat/components/ChatWindow.tsx
 M frontend/src/features/chat/components/intelligent-ui/MermaidRenderer.tsx
 M frontend/src/features/chat/components/intelligent-ui/mermaidTheme.ts
 M frontend/src/features/chat/intelligentUiVisualPipeline.test.ts
 M frontend/src/features/projects/components/ProjectWorkspaceView.tsx
 M frontend/src/features/projects/pages/ProjectsPage/ProjectsScreen.tsx
 M frontend/src/features/scheduled/components/ScheduledTasksView.tsx
 M frontend/src/index.css
 M packages/contracts/src/utils/visualValidation.ts
 M tests/mobile-responsive.spec.ts
```

---

## 4. Frozen Checksum Verification (`shasum -a 256 -c docs/chapters/FROZEN.sha256`)

```
docs/chapters/SPEC.md: OK
packages/contracts/src/schemas/chapterExtraction.ts: OK
python/src/chapter_schemas.py: OK
docs/chapters/examples/valid/book_with_parts.json: OK
docs/chapters/examples/valid/clean_book.json: OK
docs/chapters/examples/valid/failure.json: OK
docs/chapters/examples/valid/needs_review_flagged.json: OK
docs/chapters/examples/valid/scanned_book.json: OK
docs/chapters/examples/valid/shared_page_book.json: OK
docs/chapters/examples/valid/synthetic_paper_without_chapters.json: OK
docs/chapters/examples/valid/synthetic_presentation_slide_deck.json: OK
docs/chapters/examples/valid/toc_with_offset.json: OK
docs/chapters/examples/invalid/broken_confidence_out_of_range.json: OK
docs/chapters/examples/invalid/broken_coverage_gap.json: OK
docs/chapters/examples/invalid/broken_empty_title.json: OK
docs/chapters/examples/invalid/broken_failed_with_segments.json: OK
docs/chapters/examples/invalid/broken_invalid_status.json: OK
docs/chapters/examples/invalid/broken_leading_gap.json: OK
docs/chapters/examples/invalid/broken_needs_review_below_threshold.json: OK
docs/chapters/examples/invalid/broken_needs_review_without_uncertainty.json: OK
docs/chapters/examples/invalid/broken_no_structure_high_confidence.json: OK
docs/chapters/examples/invalid/broken_no_structure_overlap.json: OK
docs/chapters/examples/invalid/broken_one_page_gap.json: OK
docs/chapters/examples/invalid/broken_overlapping_segments.json: OK
docs/chapters/examples/invalid/broken_segments_out_of_order.json: OK
docs/chapters/examples/invalid/broken_status_confidence_disagreement.json: OK
docs/chapters/examples/invalid/broken_thresholds_inverted.json: OK
docs/chapters/examples/invalid/broken_trailing_gap.json: OK
docs/chapters/examples/invalid/broken_uncertain_auto_accepted.json: OK
docs/chapters/examples/invalid/broken_unordered_boundaries.json: OK
docs/chapters/examples/invalid/broken_zero_length_segment.json: OK
```

---

## 5. Gate Execution Proofs

### 5.1 TypeScript / Zod Validator (`npx tsx scripts/validate-chapter-schemas.ts`)

- **Result:** Exit 0
- **Tail:**

```
================================================================================
VALIDATION SUMMARY
================================================================================
Total fixtures tested: 28
Passed: 28 / 28
Status: ALL TESTS PASSED (100%)
```

### 5.2 Python / Pydantic v2 Validator (`.venv/bin/python scripts/validate_chapter_schemas.py`)

- **Result:** Exit 0
- **Tail:**

```
================================================================================
VALIDATION SUMMARY
================================================================================
Total fixtures tested: 28
Passed: 28 / 28
Status: ALL TESTS PASSED (100%)
```

### 5.3 Contracts Typecheck (`npm run typecheck --workspace=@charan-interiors/contracts`)

- **Result:** Exit 0
- **Tail:**

```
> @charan-interiors/contracts@0.1.0 typecheck
> tsc --noEmit
```

### 5.4 Workspace Tests (`npm run test --workspace=backend`)

- **Result:** Exit 0
- **Tail:**

```
ℹ tests 329
ℹ suites 9
ℹ pass 328
ℹ fail 0
ℹ cancelled 0
ℹ skipped 1
ℹ todo 0
ℹ duration_ms 38317.116042
```
