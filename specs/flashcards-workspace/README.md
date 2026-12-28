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

## Iteration 4 — clean up deck summary and review card

### Task Assignment: T10 — Compact the deck summary

- **Owner:** `flashcards_summary_compact` (subagent)
- **Branch / Worktree:** `agent/flashcards-v4-summary-compact` (isolated worktree)
- **Status:** `done`
- **Objective:** Make the deck overview shorter and easier to scan by tightening its hierarchy and consolidating the stats and status counts.
- **Depends on:** T9 integrated and verified.
- **Allowed write scope:** `frontend/src/features/chat/components/flashcards/FlashcardDeckSummary.tsx`, `frontend/src/features/chat/components/flashcards/flashcardsCards.test.ts`
- **Inputs:** This spec, [`choices.md`](choices.md), and the user's 2026-12-28 8:21 PM screenshot.
- **Constraints:** Preserve all displayed values, open-workspace and progress actions, and the optional mastery panel. Use existing design tokens and responsive behavior. No data, scheduling, or dependency changes.
- **Definition of done:**
  - [x] Reduce the summary's vertical footprint by removing redundant stat containers and making the status breakdown a quiet, compact row.
  - [x] Keep title, topic, description, due count, retention, card states, and both actions readable at narrow and wide widths.
  - [x] Update/retain focused assertions for displayed summary data and actions.
  - [x] Targeted tests, `git diff --check`, and root `npm run typecheck` pass.
- **Escalate if:** A needed change crosses the allowed write scope or current summary data is insufficient.

### Task Assignment: T11 — Simplify the review card surface

- **Owner:** `flashcards_review_surface` (subagent)
- **Branch / Worktree:** `agent/flashcards-v4-review-surface` (isolated worktree)
- **Status:** `done`
- **Objective:** Refine the review card so the question, source context, and reveal/rating actions read as one clear surface with less nested framing and padding.
- **Depends on:** T9 integrated and verified.
- **Allowed write scope:** `frontend/src/features/chat/components/flashcards/FlashcardReviewCard.tsx`, `frontend/e2e/study-cards.spec.ts`
- **Inputs:** This spec, [`choices.md`](choices.md), and the user's 2026-12-28 8:21 PM screenshot.
- **Constraints:** Preserve edit/archive controls, source page and excerpt data, hint, tags, answer reveal, keyboard shortcuts, FSRS rating, practice mode, and completion behavior. Use existing design tokens. No data, scheduling, or dependency changes.
- **Definition of done:**
  - [x] Remove redundant nested card framing and excess vertical padding while retaining an obvious question/answer hierarchy.
  - [x] Keep card identity/progress, question, tags, source context, and reveal/rating controls legible and responsive.
  - [x] Keep existing review interactions covered by focused tests.
  - [x] Targeted tests, `git diff --check`, and root `npm run typecheck` pass.
- **Escalate if:** A needed change crosses the allowed write scope or current review data is insufficient.

### Iteration 4 visual baseline

- The supplied screenshot shows a tall summary with two separate stat tiles, a row of colored state pills, and a second tall review panel whose question is inside another bordered panel. The repeated surfaces weaken hierarchy and create avoidable vertical height.
- Keep the existing flashcards workspace audit as the approval basis; this is a scoped layout cleanup of the same reviewed study surface, based on direct user feedback. No new capability, data path, scheduling behavior, dependency, or surface is added.
- **Independent review:** `PASS_WITH_KNOWN_ISSUES`; no blocking code defects in T10/T11.
- **Coordinator verification:** `npm run typecheck` PASS; frontend unit tests PASS (1,189/1,189); flashcards workspace E2E PASS (2/2 Chromium, 2/2 WebKit). The chat-view screenshots were captured in dark/light at 1520×920.
- **Fresh visual critique:** No clipping or alignment defect. [N1] `1 / 3 · 3 remaining` repeats and confuses queue progress. [N2] Generic labels and low-emphasis microcopy add clutter. [N3] Full-app framing leaves a large gap between the card and composer; the supplied screenshots crop to the card area.

### Task Assignment: T12 — Remove redundant labels and decorative sparkle

- **Owner:** `flashcards_copy_cleanup` (subagent)
- **Branch / Worktree:** `agent/flashcards-v4-copy-cleanup` (isolated worktree, based on current `main`)
- **Status:** `done`
- **Objective:** Remove decorative and repeated labels from the summary/review cards so the existing study data and primary actions scan cleanly.
- **Depends on:** T10/T11 integrated and verified.
- **Allowed write scope:** `frontend/src/features/chat/components/flashcards/FlashcardDeckSummary.tsx`, `frontend/src/features/chat/components/flashcards/FlashcardReviewCard.tsx`, `frontend/src/features/chat/components/flashcards/flashcardsCards.test.ts`
- **Inputs:** This spec, [`choices.md`](choices.md), the user's screenshots from 2026-12-28 at 8:39–8:40 PM, and the current component implementations.
- **Constraints:** Remove the sparkle icon and colored progress-button treatment; remove only generic/repeated labels. Preserve meaningful state counts, topic/proposition and source page, hints/tags, answer/reveal controls, keyboard shortcuts, progress data, FSRS behavior, and accessibility. No data, scheduling, or dependency changes.
- **Definition of done:**
  - [x] Keep `Progress` as a plainly labeled, neutral action without the sparkle icon.
  - [x] Remove the generic deck badge and duplicate total count, the generic `Review` and `QUESTION` labels, and the redundant `remaining` suffix after the progress fraction.
  - [x] Preserve all meaningful deck-state counts, source context, hint/tags, and review actions in responsive layouts.
  - [x] Update focused assertions; targeted tests, `git diff --check`, and root `npm run typecheck` pass.
- **Escalate if:** A needed change would remove meaningful study data or change a review interaction.

### T12 handoff and verification

- **Branch / commit:** `agent/flashcards-v4-copy-cleanup` @ `0b8586d6`; clean worktree.
- **Files changed:** `FlashcardDeckSummary.tsx`, `FlashcardReviewCard.tsx`, `flashcardsCards.test.ts`.
- **Worker checks:** Targeted Prettier and `git diff --check` passed. The worker worktree lacked `simple-icons` and `react-router-dom`, so its test/typecheck attempts could not run.
- **Independent review:** `PASS_WITH_KNOWN_ISSUES`; no blocking defects. The dependency gap is resolved by coordinator checks below.
- **Coordinator checks:** Root typecheck PASS; focused component tests PASS (5/5); workspace E2E PASS (4/4 across Chromium/WebKit); due-review E2E PASS (4/4 across Chromium/WebKit).

### Task Assignment: T13 — Improve count scan and card separation

- **Owner:** `flashcards_legibility_polish` (subagent)
- **Branch / Worktree:** `agent/flashcards-v4-legibility` (isolated worktree, based on current `main`)
- **Status:** `done`
- **Objective:** Improve the scan hierarchy and separation of the existing summary and review cards while keeping the neutral, compact layout.
- **Depends on:** T12 integrated and verified.
- **Allowed write scope:** `frontend/src/features/chat/components/flashcards/FlashcardDeckSummary.tsx`, `frontend/src/features/chat/components/flashcards/FlashcardReviewCard.tsx`
- **Inputs:** This spec, [`choices.md`](choices.md), and the fresh T12 screenshot critique.
- **Constraints:** Keep all text/data meaning, controls, responsive behavior, and FSRS behavior unchanged. Do not restore decorative colored chips or redundant labels. Use existing text/border/elevation tokens. No dependency changes.
- **Definition of done:**
  - [x] Make the four state counts easier to scan by clearly distinguishing their numeric values from their labels.
  - [x] Improve secondary topic/source/tag/hint text legibility while retaining a quiet visual weight.
  - [x] Give the two outer card surfaces clearer separation from the canvas without reintroducing nested frames.
  - [x] Targeted Prettier, `git diff --check`, root typecheck, and flashcards E2E pass.
- **Escalate if:** A change would add decorative status colors, add repeated copy, or alter study behavior.

- **T12 fresh critique known issues:** [N1] The summary's status counts have similar low emphasis; [N2] some secondary labels/tags and the card boundary could be clearer. [N3] The full-app screenshot includes large space before the composer, while the user's screenshots crop to the cards; this task stays scoped to the two card surfaces.

### T13 handoff and verification

- **Branch / commit:** `agent/flashcards-v4-legibility` @ `32811387`; clean worktree.
- **Files changed:** `FlashcardDeckSummary.tsx`, `FlashcardReviewCard.tsx`.
- **Worker checks:** Targeted Prettier and `git diff --check` passed.
- **Independent review:** `PASS_WITH_KNOWN_ISSUES`; no blocking findings. The review confirmed styling-only changes and preserved controls/FSRS behavior.
- **Coordinator checks:** Root typecheck PASS; focused component tests PASS (9/9); flashcards workspace plus due-review E2E PASS (8/8 across Chromium/WebKit); production build PASS.
- **Fresh visual critique:** No clipping or broken alignment. The cards read cleanly; [N4] the test app's full chat view remains a narrow center column with open space before the composer. The user-provided references are card crops, so this pass remains scoped to the deck and review surfaces.

### Task Assignment: T14 — Remove placeholder copy from the visual fixture

- **Owner:** `flashcards_copy_cleanup` (subagent)
- **Branch / Worktree:** `agent/flashcards-v4-fixture-copy` (isolated worktree, based on current `main`)
- **Status:** `done`
- **Objective:** Keep the flashcards screenshot fixture focused on the deck summary and review card by suppressing the generic mock answer above them.
- **Depends on:** T13 integrated.
- **Allowed write scope:** `frontend/e2e/flashcards-workspace.spec.ts`
- **Inputs:** This spec and the fresh T13 screenshot critique.
- **Constraints:** Change only mock response content for this E2E flow. Preserve the streamed flashcards payload and all assertions/interactions. No production behavior or other fixture changes.
- **Definition of done:**
  - [x] Remove the generic `Answer 1.` text from dark/light inline capture without affecting flashcards rendering.
  - [x] Prettier, `git diff --check`, and the focused workspace E2E pass.
- **Escalate if:** Suppressing the text prevents the assistant message or flashcards payload from rendering.

### Task Assignment: T15 — Align flashcard assertions with the cleaned UI

- **Owner:** `flashcards_ui_test_alignment` (subagent)
- **Branch / Worktree:** `agent/flashcards-v4-test-alignment` (isolated worktree, based on current `main`)
- **Status:** `done`
- **Objective:** Update only assertions that still require UI copy or markup intentionally removed or reshaped by T12/T13.
- **Depends on:** T13 integrated.
- **Allowed write scope:** `frontend/src/features/chat/components/flashcards/flashcardReviewSession.test.ts`, `frontend/src/features/chat/components/flashcards/flashcardsCards.test.ts`
- **Inputs:** This spec, [`choices.md`](choices.md), and the full-suite failures at these two flashcards assertions.
- **Constraints:** Preserve existing UI behavior checks. Do not restore the `remaining` suffix or change production component markup. No new coverage beyond correcting expectations for the current visible count text.
- **Definition of done:**
  - [x] Review progress test verifies the compact current/total label without requiring `remaining`.
  - [x] Summary test verifies the `New` label and emphasized count using current markup.
  - [x] Both focused test files pass, with targeted Prettier and `git diff --check` passing.
- **Escalate if:** Either current UI behavior is absent or a production code change appears necessary.

### T14/T15 handoff and integrated verification

- **T14 branch / commit:** `agent/flashcards-v4-fixture-copy` @ `915c1d9f`; clean worktree. Only the E2E mock response changed to send an empty generic answer while retaining `flashcardsPayload`.
- **T15 branch / commit:** `codex/t15-flashcard-test-alignment` @ `23d3a3a7`; clean worktree. Only the progress/count assertions changed; no production component changed.
- **Worker checks:** T14 targeted Prettier and `git diff --check` passed. T15 focused tests passed (9/9), targeted Prettier and `git diff --check` passed.
- **Coordinator checks:** Root typecheck PASS; focused flashcard tests PASS (9/9); flashcards workspace plus due-review E2E PASS (8/8 across Chromium/WebKit); production build PASS; changed-file ESLint has zero errors and one existing Fast Refresh warning.
- **Full suite:** Frontend PASS (1,189/1,189). Backend has 2 unrelated failures and 3 skips (1,911/1,916 passed): `chat.service.test.ts` expects skill keys without `files`, while the current result includes it; `credential.controller.test.ts` expects GPT OSS but discovery returns `llama-3.3-70b-versatile`.
- **Independent T15 review:** `PASS`; no blocking or non-blocking findings.

### Known issues

- **N4 — Full chat view density (low):** In the E2E app shell the compact cards use about half the chat width and end well above the composer. The user references crop the cards, so Iteration 4 changes stay within the summary/review surfaces; a wider parent chat layout needs a separate scoped task.
- **Repository tests (outside flashcards):** The two backend test failures above remain unrelated to this UI pass and are not changed here.

### Task Assignment: T16 — Embed the cards into the screen surface

- **Owner:** `flashcards_embedded_surface` (subagent)
- **Branch / Worktree:** `agent/flashcards-v4-embedded-surface` (isolated worktree, based on current `main`)
- **Status:** `done`
- **Objective:** Make the deck summary and review card feel recessed into the chat canvas instead of floating above it.
- **Depends on:** T13–T15 integrated and verified.
- **Allowed write scope:** `frontend/src/features/chat/components/flashcards/FlashcardDeckSummary.tsx`, `frontend/src/features/chat/components/flashcards/FlashcardReviewCard.tsx`
- **Inputs:** This spec, [`choices.md`](choices.md), the user's “into screen, not on the screen” direction, and the current dark/light E2E screenshots.
- **Constraints:** Preserve all copy, data, actions, responsive behavior, focus states, and FSRS behavior. Use existing theme tokens and the established subtle inset-edge pattern. Remove the external raised-card treatment. No new dependencies or app-shell changes.
- **Definition of done:**
  - [x] Deck and review surfaces visually share the screen canvas and no longer cast an outer shadow.
  - [x] A subtle inset boundary maintains legibility and clear grouping in both themes.
  - [x] Controls, tags, and source context retain readable contrast and interaction affordances.
  - [x] Focused tests, targeted Prettier, root typecheck, and flashcards E2E pass.
- **Escalate if:** A change requires modifying the chat shell, adding a new visual subsystem, or changing study behavior.

### T16 handoff and verification

- **Branch / commit:** `agent/flashcards-v4-embedded-surface` @ `58716a7a`; clean worktree.
- **Files changed:** `FlashcardDeckSummary.tsx`, `FlashcardReviewCard.tsx`.
- **Worker checks:** Targeted Prettier and `git diff --check` passed.
- **Independent review:** `PASS`; no blocking or non-blocking findings. The review confirmed the two-file scope, theme-token use, preserved focus/hover handlers, and unchanged FSRS flow.
- **Coordinator checks:** Root typecheck PASS; focused flashcard tests PASS (9/9); workspace plus due-review E2E PASS (8/8 across Chromium/WebKit); production build PASS; changed-file ESLint has zero errors and one existing Fast Refresh warning.
- **Fresh screenshot critique:** No clipping; the cards now sit on the canvas with an inset boundary and no outer shadow. Low-priority notes: light-theme boundaries recede at full-page scale, metadata remains quiet, and the summary and question surfaces have similar weight.
