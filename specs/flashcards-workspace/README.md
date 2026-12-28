# Sara Flashcards 3-Pane Workspace

Audit: [2026-12-28-flashcards-workspace.md](../../docs/audits/2026-12-28-flashcards-workspace.md)  
Choices: [choices.md](choices.md)

## Tasks

- [x] T1: Add `"flashcards"` to `WorkspaceLabDockMode` contract.
- [x] T2: Build `FlashcardWorkspaceView.tsx` + fix dark-mode tokens in `FlashcardReviewCard`, `FlashcardDeckSummary`, `FsrsMasteryPanel`, `index.css`.
- [x] T3: Wire into `DockedLabPanel.tsx`, `RightWorkspacePanel.tsx`, `ChatMessages.tsx`, `ChatWindow.tsx` + add inline `flashcards |` composer prefix in `ChatInput.tsx`.
- [x] T4: E2E verification (`flashcards-workspace.spec.ts`) in Chromium & WebKit + full monorepo `typecheck`, `build`, boundary & secret audits.
- [x] T5: Finish the interrupted v2 forecast-panel polish in `FsrsMasteryPanel.tsx`; keep the workspace review surface compact, monochrome, and readable, and verify fresh light/dark screenshots (`complete_with_known_issues`).
- [x] T6: Keep source evidence available without repeating the answer (`complete_with_known_issues`).
- [x] T7: Make mastery mode use the study canvas and distinguish the 14-day recall curve from exam-date readiness (`complete_with_known_issues`).
- [x] T8: Align the retention curve and its date labels to the actual plot, and balance the short report vertically in the canvas (`complete_with_known_issues`).

## Iteration 2 — compact review and forecast

T5–T8 continue the already audited flashcards workspace wave. T5 completed the unfinished retention-chart scale and compacted the panel. T6 closes source excerpts by default while preserving the original source. The first post-change visual review then found that the mastery report reads as compressed beside the largely unused study canvas, and that the “Today” → “+14d” curve can be confused with exam readiness at a different horizon. T7 moves the report into the study canvas; T8 aligns the curve to its date labels and balances the report vertically, using the existing audit finding about surfacing the 14-day forecast and exam readiness.

### T5 — Complete workspace forecast panel

- **Owner:** `flashcards_v2_finish` (subagent)
- **Branch / worktree:** `agent/flashcards-v2-codex` in `/private/tmp/sara-flashcards-v2-codex`
- **Status:** `complete_with_known_issues`
- **Depends on:** T1–T4 (existing audited workspace)
- **Allowed write scope:** `frontend/src/features/chat/components/flashcards/FsrsMasteryPanel.tsx`
- **Inputs:** this spec, [`choices.md`](choices.md), and the current workspace implementation in `FlashcardWorkspaceView.tsx` (read-only).
- **Audit findings:** Existing flashcards audit, P1 — “Hidden Sara differentiators” (surface the 14-day forecast and exam readiness); P0 — “Dark-mode contrast bugs” (keep theme-aware presentation).
- **Definition of done:**
  - [x] Forecast rendering uses a bounded y-domain that includes the 90% target and works for low, high, and flat forecast values.
  - [x] The workspace forecast panel has no unused helper code or redundant explanatory labels and retains the FSRS metrics, exam date input, and concept status text.
  - [x] Workspace E2E remains green in Chromium and WebKit; candidate screenshots show no clipping or overlap.
  - [x] Root `npm run typecheck` reports 0 errors.
- **Known issues:** [N1] If malformed forecast points are filtered, remaining points are spaced evenly across the shorter series, so their plotted x positions no longer represent the original day offsets. Normal API forecasts are finite; this is non-blocking and was not changed in bounded rework.

### T5 worker handoff

- **Status:** `complete_with_known_issues`
- **Branch / worktree:** `agent/flashcards-v2-codex` at `/private/tmp/sara-flashcards-v2-codex` (no commit)
- **Files changed:** `frontend/src/features/chat/components/flashcards/FsrsMasteryPanel.tsx`
- **Worker result:** Defined a finite bounded chart domain that includes the 90% target and handles flat/invalid values; removed the unused tone helper; reduced forecast-panel spacing.
- **Worker checks:** `npm run typecheck` passed with 0 errors; targeted Prettier check passed.
- **Independent review:** `PASS_WITH_KNOWN_ISSUES`; no blocking defects. N1 is recorded above.
- **Primary-worktree verification:** `npm run typecheck` passed with 0 errors; flashcards workspace E2E passed 2/2 in Chromium and 2/2 in WebKit. Fresh v3 front/flipped/mastery shots were captured for dark and light themes under `/Users/lokeshgandreddy/.gemini/antigravity/brain/f9acc38a-7166-4f6f-9eb4-3a49246b543b/flashcards-v2-verify/`.
- **Screenshot comparison:** Against the preserved v2 screenshots, the updated v3 captures differ by 4.86%–8.00% of pixels after size normalization, confirming the density/monochrome changes reached the rendered workspace.
- **Next:** T6 is queued to collapse repeated source text by default while keeping the source excerpt accessible on demand.

### T6 — Keep source evidence available without repeating the answer

- **Owner:** `flashcards_excerpt_compact` (subagent)
- **Branch / worktree:** `agent/flashcards-v2-excerpt` in `/private/tmp/sara-flashcards-v2-excerpt`
- **Status:** `complete_with_known_issues`
- **Depends on:** T5
- **Allowed write scope:** `frontend/src/features/chat/components/flashcards/FlashcardWorkspaceView.tsx`, `frontend/e2e/flashcards-workspace.spec.ts`
- **Audit finding:** Existing audit P1 — “Hidden Sara differentiators” (keep the source excerpt available in the review flow).
- **Definition of done:**
  - [x] The source excerpt starts collapsed after revealing an answer, so the answer and its source do not compete for space.
  - [x] The source excerpt control exposes its expanded state accessibly and opens/closes the original excerpt on request.
  - [x] E2E asserts collapsed-by-default and successful expansion in both theme flows; existing rating and source-page behavior remain intact.
- **Known issues:** [N1] E2E does not explicitly assert the source disclosure resets after selecting another card.

### T6 worker handoff

- **Status:** `ready_for_review`
- **Branch / worktree:** `agent/flashcards-v2-excerpt` at `/private/tmp/sara-flashcards-v2-excerpt` (no commit)
- **Files changed:** `frontend/src/features/chat/components/flashcards/FlashcardWorkspaceView.tsx`, `frontend/e2e/flashcards-workspace.spec.ts`
- **Worker result:** The excerpt starts closed, resets closed on card changes, and the disclosure exposes `aria-expanded`; E2E covers opening, excerpt content, and closing in both theme flows.
- **Worker checks:** `npm run typecheck`, targeted Prettier, `git diff --check`, and flashcards workspace E2E passed (2/2 Chromium, 2/2 WebKit).
- **Independent review:** `PASS_WITH_KNOWN_ISSUES`; no blocking defects. [N1] Selecting another card resets the disclosure in implementation but is not explicitly covered by E2E.
- **Coordinator verification:** E2E passed 2/2 in Chromium and 2/2 in WebKit. The new candidate screenshots show the source excerpt collapsed and available on demand. A fresh visual critique found the disclosure affordance too faint, the mastery report too compressed in its narrow pane, and the 14-day curve horizon easy to confuse with exam-date readiness; no clipping or overlap was found. These findings are recorded for T7.

### T7 — Use the study canvas for mastery and clarify the forecast horizon

- **Owner:** `flashcards_mastery_stage` (subagent)
- **Branch / worktree:** `agent/flashcards-v2-mastery-stage` in `/private/tmp/sara-flashcards-v2-mastery-stage`
- **Status:** `complete_with_known_issues`
- **Depends on:** T5–T6
- **Allowed write scope:** `frontend/src/features/chat/components/flashcards/FlashcardWorkspaceView.tsx`, `frontend/src/features/chat/components/flashcards/FsrsMasteryPanel.tsx`, `frontend/e2e/flashcards-workspace.spec.ts`
- **Audit findings:** Existing flashcards audit P1 — “Hidden Sara differentiators” (surface the 14-day forgetting curve and exam date together). Internal screenshot evidence: the mastery report is confined to the narrow queue column while the main study canvas has little content.
- **Triage:** `ACT NOW (P1)` — explicit visual critique of the current screenshots; uses the existing audited mastery surface and adds no backend, dependency, or FSRS scheduling changes.
- **Definition of done:**
  - [x] When Mastery is selected, the mastery report uses the main study canvas at readable width while the card queue remains available.
  - [x] The curve explicitly says it is the 14-day retention forecast; exam readiness remains tied to the selected exam date and cannot be mistaken for the curve endpoint.
  - [x] E2E checks the mastery panel and queue visibility/interaction in dark and light flows; existing reveal, rate, and source-page behavior remain.
  - [x] Root typecheck and flashcards workspace E2E pass in Chromium and WebKit; fresh screenshots show no clipping or overlap.
- **Known issues:** [N1] T6 E2E does not explicitly assert that the source disclosure resets after selecting another card. [N2] The disclosure contrast concern remains a non-blocking visual follow-up. The density and horizon findings from the earlier screenshot were resolved in T8.

### T7 worker handoff

- **Status:** `ready_for_review`
- **Branch / worktree:** `agent/flashcards-v2-mastery-stage` at `/private/tmp/sara-flashcards-v2-mastery-stage` (no commit)
- **Files changed:** `frontend/src/features/chat/components/flashcards/FlashcardWorkspaceView.tsx`, `frontend/src/features/chat/components/flashcards/FsrsMasteryPanel.tsx`, `frontend/e2e/flashcards-workspace.spec.ts`
- **Worker result:** Mastery uses the main study canvas; the side pane shows a card list that returns to review; the report says “14-day retention” and “At exam · Nd”; the source excerpt disclosure was also made easier to see.
- **Worker checks:** Typecheck, Prettier, and `git diff --check` passed. E2E passed 2/2 Chromium and 2/2 WebKit after temporarily adding the primary root's chat wiring as test context.
- **Independent review:** `PASS_WITH_KNOWN_ISSUES`; no blocking defects. The reviewer retained the disclosure reset test gap and contrast concern as non-blocking.
- **Coordinator verification:** Root `npm run typecheck` passed with 0 errors. Flashcards E2E passed 2/2 Chromium and 2/2 WebKit against the integrated workspace. Fresh light/dark screenshots show the mastery view using the canvas and no clipping or overlap.
- **Visual critique:** No clipping or strong readability issue; two remaining layout findings (plot and label span mismatch, short report sits high in the canvas) are tracked in T8.

### T8 — Align chart endpoints and balance the mastery canvas

- **Owner:** `flashcards_mastery_chart_layout` (subagent)
- **Branch / worktree:** `agent/flashcards-v2-chart-layout` in `/private/tmp/sara-flashcards-v2-chart-layout`
- **Status:** `complete_with_known_issues`
- **Depends on:** T7 review and integration
- **Allowed write scope:** `frontend/src/features/chat/components/flashcards/FsrsMasteryPanel.tsx`, `frontend/src/features/chat/components/flashcards/FlashcardWorkspaceView.tsx`, `frontend/e2e/flashcards-workspace.spec.ts`
- **Audit finding:** Existing flashcards audit P1 — “Hidden Sara differentiators” (the 14-day forgetting curve and exam readiness should be readable together). Internal screenshot evidence: curve marks span ~200px while “Today” and “+14d” appear at opposite edges of a ~650px content pane; the short mastery report is top-heavy.
- **Triage:** `ACT NOW (P1)` — concrete findings from the fresh T7 screenshot critique; CSS/layout and E2E only, with no data or scheduling changes.
- **Definition of done:**
  - [x] Plot endpoints and “Today” / “+14d” labels occupy the same visible horizontal span at wide and medium workspace widths.
  - [x] Short mastery content is vertically balanced when it fits; long content remains scrollable without clipping.
  - [x] E2E asserts the plot is not narrower than its label row and preserves curve, exam, queue, and review behavior.
  - [x] Root typecheck and flashcards workspace E2E pass in Chromium and WebKit; updated light/dark screenshots show no clipping or overlap.
- **Independent review:** `PASS_WITH_KNOWN_ISSUES`; no blocking defects. [N1] E2E does not exercise a long mastery report, though the scroll container and intrinsic content height are preserved.
- **Coordinator verification:** Root `npm run typecheck` passed with 0 errors. Flashcards E2E passed 2/2 in Chromium and 2/2 in WebKit, including geometry assertions at wide and medium widths. Fresh light/dark screenshots show the plot and date labels aligned, the short report centered, and no clipping or overlap.
- **Visual critique:** High-confidence pass for endpoint alignment, vertical balance, and clipping/overlap. [N2] Small secondary text and chart tick labels are muted in light mode but remain legible.
- **Known issues:** [N1] E2E does not exercise a long mastery report, though the scroll container and intrinsic content height are preserved. [N2] Small secondary labels remain muted in light mode but legible. [N3] The broader `npm test` gate reports a failure outside T8 scope in `backend/src/domains/chat/application/chat.service.test.ts`: “chat prompt only loads skills from a conversation owned by the requesting user” expects keys without `files`, while the actual object includes `files`.

### T8 worker handoff

- **Status:** `complete_with_known_issues`
- **Branch / worktree:** `agent/flashcards-v2-chart-layout` at `/private/tmp/sara-flashcards-v2-chart-layout` (no commit)
- **Files changed:** `frontend/src/features/chat/components/flashcards/FsrsMasteryPanel.tsx`, `frontend/src/features/chat/components/flashcards/FlashcardWorkspaceView.tsx`, `frontend/e2e/flashcards-workspace.spec.ts`
- **Worker result:** The plot now fills its available span without stretching labels or endpoint markers; the date-label row aligns with that span. Short mastery reports are centered in the canvas. E2E checks alignment and centering at the default wide viewport and a 1100px viewport, while retaining exam, queue, and review coverage.
- **Worker checks:** Worktree typecheck, Prettier, and `git diff --check` passed. E2E was not run in the isolated worker worktree because it lacks the primary worktree's uncommitted flashcards route wiring; the coordinator passed the combined-worktree run.
- **Independent review:** `PASS_WITH_KNOWN_ISSUES`; no blocking defects. The only finding is the non-blocking long-report coverage gap noted above.
- **Coordinator verification:** Integrated the three files; root typecheck and Chromium/WebKit flashcards E2E passed, and fresh light/dark screenshots were reviewed.

## Iteration 2 closeout

- **Final status:** `complete_with_known_issues`
- **Summary:** The flashcards workspace now keeps source evidence collapsed until requested, surfaces mastery in the study canvas, distinguishes the 14-day retention forecast from exam readiness, aligns date labels to the plot, and balances short reports vertically.
- **Completed tasks:** T1–T8; T5–T8 have worker and coordinator verification records above.
- **Verification:** `npm run typecheck` PASS; `npm run build` PASS; flashcards E2E PASS (2/2 Chromium, 2/2 WebKit); `npm run check:feature-boundaries` PASS; `npm run check:backend-domain-boundaries` PASS; `npm run audit:secrets` PASS. `npm test` FAILS on the out-of-scope chat skill payload shape assertion recorded under T8. `npm run format:check` and full `npm run lint` report unrelated repo-wide issues; task-owned files pass targeted Prettier and ESLint (0 errors, 1 existing hook-dependency warning).
- **Known issues:** T6 source-reset behavior is implemented but lacks an explicit E2E assertion. Some secondary labels are muted but legible in light mode. The full test/lint/format gates have the unrelated failures noted above.
- **Cleanup:** No branch or worktree cleanup performed; repository cleanup authorization is not established.
- **Commit / PR:** No commit or PR created; the combined workspace remains in the existing dirty primary worktree.
- **Sara update:** Final result is being reported in this conversation; no external message was sent.

## Iteration 3 — reduce review-stage whitespace

### Task Assignment: T9 — Tighten the review card layout

- **Owner:** `flashcards_review_density` (subagent)
- **Branch / worktree:** `agent/flashcards-v3-review-density` in `/private/tmp/sara-flashcards-v3-review-density`
- **Status:** `complete_with_known_issues`
- **Objective:** Reduce the large empty bands around the active flashcard and its review actions in the tall-stage screenshot, while keeping the prompt, answer, and rating controls easy to scan.
- **Depends on:** T8 integrated and verified.
- **Allowed write scope:** `frontend/src/features/chat/components/flashcards/FlashcardWorkspaceView.tsx`, `frontend/e2e/flashcards-workspace.spec.ts`.
- **Inputs:** This spec, [`choices.md`](choices.md), the user’s latest screenshot (large vertical space around the card), and the current primary-worktree components.
- **Audit / triage:** Continue the existing audited flashcards workspace. `ACT NOW (P1)` based on direct user feedback and a concrete screenshot; this is a layout polish pass inside the existing review flow, with no new capability or dependency.
- **Constraints:** Keep FSRS data/scheduling, card content, queue navigation, reveal/rating, source-page, and excerpt behavior unchanged. Keep stage content scrollable when it exceeds available height. Use the existing design tokens.
- **Definition of done:**
  - [x] Tall review places the card and actions close below the stage header instead of centering them amid equal oversized margins.
  - [x] Standard-height placement remains vertically balanced; tall content remains scrollable.
  - [x] E2E checks review-group geometry at standard and tall heights while preserving reveal, rating, source excerpt, queue, and mastery flows.
  - [x] Root `npm run typecheck` and Chromium/WebKit flashcards E2E pass; refreshed screenshots show no clipping or overlap.
- **Known issues:** [N1] E2E does not click the `p.14` source-page control. [N2] E2E uses short card content and does not exercise an over-height card; the review body retains `overflow-y-auto`. [N3] In the tall-stage screenshot, the compact review group still leaves substantial open space below it.

### T9 worker handoff

- **Status:** `complete_with_known_issues`
- **Branch / worktree:** `agent/flashcards-v3-review-density` in `/private/tmp/sara-flashcards-v3-review-density` (no commit)
- **Files changed:** `frontend/src/features/chat/components/flashcards/FlashcardWorkspaceView.tsx`, `frontend/e2e/flashcards-workspace.spec.ts`
- **Worker result:** The review body uses a responsive 24–56px inset beneath the stage header, with reduced horizontal padding and a scrollable body. Tests check placement at 1520×920 and 1310×1665 and capture tall front/flipped screenshots.
- **Worker checks:** Targeted Prettier and `git diff --check` passed. Isolated-worktree typecheck and E2E were not run because it lacks the primary worktree's dependencies and flashcards route wiring.
- **Independent review Round 0:** `FAIL`; blocking [B1] standard-height view lost its prior vertical balance because the compact upper placement applied at every viewport height. Non-blocking N1/N2 are recorded above.
- **Round 1 result:** B1 is resolved; standard-height placement remains centered and tall-height placement uses the measured inset. The geometry assertions distinguish the two viewport cases.
- **Coordinator verification:** Integrated the two files; root typecheck passed and flashcards E2E passed 2/2 in Chromium and 2/2 in WebKit. Fresh standard/tall, front/flipped screenshots were reviewed.
- **Independent review Round 1:** `PASS_WITH_KNOWN_ISSUES`; B1 resolved. N1/N2 remain non-blocking.
- **Visual critique:** No clipping or overlap. Standard-height placement remains balanced; the tall placement reduces the top gap. [N3] A large blank area remains below the short review group in tall stages.

## Iteration 3 closeout

- **Final status:** `complete_with_known_issues`
- **Result:** Standard-height review stays centered. Tall review sits 24–56px below the stage header, with a scrollable stage body.
- **Verification:** Root typecheck PASS; flashcards E2E PASS (2/2 Chromium, 2/2 WebKit); targeted Prettier PASS. Independent review passed Round 1. Fresh screenshots show no clipping or overlap.
- **Known issues:** E2E does not click the source-page control or use an over-height card. The screenshot review still notes empty space below the compact group on tall stages.
