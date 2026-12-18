# LearnHarness E2E Wiring & Parity Verification

**Owner:** Neon (Track 1: LearnHarness Parity Polish & E2E Wiring)  
**Target:** `Sara-V4-BYOK`  
**Status:** Completed & Verified

---

## 1. Completed Parity Polish (T1–T4)

### T1 — `/practice` UX Parity

- **Multi-attempt Problem Card (`frontend/src/features/chat/components/teaching-practice/PracticeProblemCard.tsx`):**
  - Replaced local one-shot `submitted` lock with `isLocked = initialSubmitted` so active problem cards remain open for follow-up attempts after hints or interrupted turns, while historical cards stay locked to `"Attempt submitted."`.
  - Added `isSubmitting` prop (wired from `ChatMessages.tsx`) to disable input/buttons and show `"Sending…"` while a turn is in flight, clearing the textarea on submit and surfacing follow-up readiness (`data-testid="practice-attempt-followup-hint"`).
- **Composer `"Next problem"` Morph (`frontend/src/features/chat/state/teachingPracticeMessage.ts`, `frontend/src/features/chat/components/ChatInput.tsx`):**
  - Added `shouldShowNextPracticeProblemMorph(...)` predicate and morphed the empty idle Send button into a `rounded-full` `"Next problem"` button (`data-testid="composer-next-problem-button"`) when `/practice` is `concludePaused` with an empty composer (also wired Enter on empty composer).

### T2 — `/draw` & `/side` Persistence + Parity

- **Account-Scoped Persistence (`frontend/src/features/chat/state/learningPersistence.ts`, `ChatWindow.tsx`):**
  - Persists unsent `/draw` sheets (filtered via `isDrawingPending`, capped to 20 sheets, quota-safe), `/side` lesson links (`sideParentId`, `sideParentMessageCount`), and `deliveredSideMessages` counts in `localStorage` under `sara.chat.learningState.v1:<userId|guest>`.
  - Re-hydrates cleanly on page reload and account switching, restoring `/side` links so reloaded side threads continue sending `sideParentConversationId` and delivering unseen side exchanges to the teacher.
- **Queued Sends Carry `/draw` Ink (`ChatWindow.tsx`):**
  - Updated `handleQueueMessage` to rasterize and attach pending `/draw` ink to queued follow-up messages (updating the sheet via `afterDrawingSent`) and to restore composer text + surface `drawStatus` if rasterization or enqueue fails—preventing silent ink drops.
- **Dark/Light Canvas Readability (`DrawingPadCard.tsx`, `drawingState.ts`):**
  - Added `setCanvasSurface`, dark/light canvas surface toggle (`data-testid="drawing-canvas-theme-toggle"`), theme-matched high-contrast ink swatches (`DARK_DRAWING_COLOR_SWATCHES` on `#12161f` dark board, `DRAWING_COLOR_SWATCHES` on `#ffffff` light paper), dark/light SVG export background fidelity, and fixed active toolbar/submit button contrast (`text-[var(--surface-base,#ffffff)]`).

### T3 — TikZ Rich Code Block Evaluation

- Evaluated `isomorphic-tikzjax` (~8–12 MB WASM TeX engine + TeX Live format dump) against Sara's Vite 8/Rolldown bundle budget (`chunkSizeWarningLimit: 1600`), CSP (`wasm-unsafe-eval` + `worker-src blob:`), and offline asset requirements.
- Recorded the exact technical rationale in `specs/learnharness-parity/choices.md`: `RichCodeBlockCard.tsx`, `svgSanitizer.ts` (`language: "tikz"`, `em` width scaling, `--rich-code-blocks-tikz-blue`), and `texDiagnostics.ts` remain pre-wired and tested, while `tikz` fences stay plain code blocks until a dedicated static WASM asset pipeline or sandboxed renderer is provisioned.

### T4 — Dead Backend Mode Cleanup

- Verified via repo-wide search that legacy model-tool `/notes` (`sessionNotesTools.ts`), `pose_drawing_exercise`/`submit_drawing` (`drawingPadTools.ts`), and inline `/side` slash-command parsing (`parseSideSlashCommand`) had zero live routes or frontend callers.
- Removed `drawingPadTools.ts`, `drawingPadTools.test.ts`, `sessionNotesTools.ts`, and all dead `notesTurn`/`drawTurn` wiring from `chat.service.ts` and `slashCommands.ts`.
- Preserved live `chatMode === "side"` (`resolveSideTurn` activated strictly on `requestedMode === "side"`) and live REST-backed `sessionNotesStore.ts`.

---

## 2. End-to-End Integration Test Coverage (T5)

| Mode / Surface                             | Backend E2E (`backend/src/domains/chat/application/learnharnessE2E.test.ts`)                                                                                                | Frontend E2E (`frontend/src/features/chat/state/learnharnessE2E.test.ts`)                                                                          |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/teaching`                                | `prober` → `probe` → structured `questionAnswer` grading → `probe_done` → `teacher` → `plan_init` → `explain`                                                               | `lessonMessagesForSideThread` strips live mode metadata cleanly                                                                                    |
| `/practice`                                | `problem` (hidden `modelSolution`) → structured `practiceAttempt` → `conclude` (reveals `modelSolution`, pauses) → non-advance stays paused → `"Next problem"` clears pause | `PracticeProblemCard` unlocked for follow-up attempts; `shouldShowNextPracticeProblemMorph` morphs empty idle composer on `concludePaused`         |
| `/flashcards`                              | `/flashcards` resolution → `generate_flashcards` → `review_flashcard` (FSRS-5)                                                                                              | Existing `flashcards` card/session suites                                                                                                          |
| `/coding`                                  | `/coding` resolution → `pose_coding_challenge` (hidden `referenceSolution`) → `grade_coding_submission` (passing test execution)                                            | Existing `coding-challenges` card/session suites                                                                                                   |
| `/notes`                                   | Direct `SessionNotesStore` REST-backed upsert, highlight append, deduplication, SHA-256 revision conflict                                                                   | Existing `session-notes` card/panel suites                                                                                                         |
| `/draw`                                    | Dead `pose_drawing_exercise` / `submit_drawing` tools removed                                                                                                               | `/draw` command → dark-theme canvas + `exportToSvg` → account-scoped reload persistence → `afterDrawingSent` (`practice` vs `teaching`)            |
| `/side`                                    | `resolveSideTurn` activates only on `requestedMode === "side"`, redacts hidden solutions, never mutates `/practice` store, formats `<side_questions>` handover              | `/side` command → lesson copy → reload-persisted `sideLinks` + `deliveredSideMessages` → single-delivery `collectSideExchanges`                    |
| Rich Code Blocks (`smiles`, `abc`, `tikz`) | Prompts advertise `smiles` and `abc` only (`promptSegments.test.ts`)                                                                                                        | `renderableRichLanguage` (`smiles`/`abc` vs `tikz`), `richSourceProblem`, `sanitizeSvgMarkup` XSS stripping, `RichCodeBlockCard` preview rendering |

---

## 3. Verification Commands

Run from repo root (`/Users/lokeshgandreddy/Desktop/Sara-V4-BYOK`):

```bash
node --import tsx --test \
  backend/src/domains/chat/application/learnharnessE2E.test.ts \
  frontend/src/features/chat/state/learnharnessE2E.test.ts

npm run typecheck
npm test
npm run build
npm run lint
npm run check:feature-boundaries
npm run check:backend-domain-boundaries
```
