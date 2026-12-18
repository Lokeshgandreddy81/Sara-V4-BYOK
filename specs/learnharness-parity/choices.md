# LearnHarness parity: choices

## `/notes` and `/draw` are client actions, not model modes

LearnHarness Session Notes and Drawing Pad never call the model: notes are the learner's own document, and drawings ride along with the learner's next submission. Typing `/notes` or `/draw` opens the panel in the browser and sends nothing. The legacy unreachable backend model-tool modes (`sessionNotesTools.ts`, `drawingPadTools.ts` (`pose_drawing_exercise`/`submit_drawing`), and inline `/side` slash parsing in `slashCommands.ts`) have now been removed cleanly; `sessionNotesStore.ts` remains live for the `/notes` REST endpoints, and `resolveSideTurn` activates strictly on explicit `chatMode === "side"` from the `/side` pane.

## Drawing Pad parity & accepted differences

- **Resolved (Track 1 T2):**
  - Unsent `/draw` sheets now persist across page reloads per conversation and scoped to the active account (`frontend/src/features/chat/state/learningPersistence.ts`, `sara.chat.learningState.v1:<userId|guest>`). Only pending (unsent) sheets are persisted so already-sent boards do not falsely re-send after reload.
  - Queued follow-up sends (`handleQueueMessage` in `ChatWindow.tsx`) now rasterize and attach pending `/draw` ink (updating the sheet via `afterDrawingSent`), restoring the composer and surfacing `drawStatus` on error instead of silently dropping ink.
  - Dark/light canvas readability is now supported via a light paper (`#ffffff`) / dark board (`#12161f`) surface toggle, theme-matched high-contrast ink swatches (`DRAWING_COLOR_SWATCHES` vs `DARK_DRAWING_COLOR_SWATCHES`), matching export `backgroundColor`, and theme-aware active toolbar/submit button contrast.
- **Accepted differences:**
  - The exported image contains the ink only, not the rendered question behind it: the model already has the question in the transcript.
  - Image export scale remains fixed at 50% (2000px cap).

## `/side` reuses Sara's `/btw` side pane

LearnHarness anchors one side thread per explanation in a floating companion. Sara already had a side-question pane (`/btw`), so `/side` opens that pane; on a lesson it switches to the LearnHarness side-chat rules.

- **Resolved (Track 1 T2):**
  - The link from a side thread to its lesson (`sideParentId`, `sideParentMessageCount`) and the per-thread `deliveredSideMessages` counts now persist across page reloads per account (`learningPersistence.ts`), so reloaded side threads continue sending `sideParentConversationId` and delivering unseen exchanges to the teacher.
- **Accepted differences:**
  - A thread is opened per question or selection, not anchored to a paragraph block.
  - Earlier exchanges in the same side thread reach the side model inside the `<lesson>` document rather than as separate turns.

## `/practice` UX parity

- **Resolved (Track 1 T1):**
  - `PracticeProblemCard` no longer locks after the first hint/attempt (`isLocked = initialSubmitted`), allowing learners to submit follow-up attempts directly in the card with in-flight `"Sending…"` feedback while historical cards remain locked.
  - `ChatInput` morphs the empty idle Send button into a `"Next problem"` pill (`shouldShowNextPracticeProblemMorph`) when `/practice` is `concludePaused`.

## Rich code blocks: TikZ evaluation (Track 1 T3)

- **Decision:** Keep `tikz` fences as plain code blocks for now (do not install `isomorphic-tikzjax` or advertise `tikz` in teaching/practice prompts).
- **Technical evaluation:**
  - **Bundle & asset impact:** `isomorphic-tikzjax` is not installed in `frontend/package.json`; adding it introduces an ~8–12 MB WebAssembly TeX engine + TeX Live format dump (`tex.wasm` + `core.dump.gz`), which is 5–7× larger than `frontend/vite.config.ts`'s `chunkSizeWarningLimit: 1600` (1.6 MB) and requires static public asset hosting / custom Vite 8 Rolldown worker+WASM bundling.
  - **CSP & runtime safety:** Client-side execution requires `wasm-unsafe-eval` and dynamic `blob:` Web Workers (`worker-src blob:`).
  - **Pre-wired readiness:** `RichCodeBlockCard.tsx`, `svgSanitizer.ts` (`language: "tikz"`, `em` width scaling, `--rich-code-blocks-tikz-blue` dark/light adaptation), and `texDiagnostics.ts` are already ported and covered by unit tests, so wiring a renderer later requires only plugging a static-hosted WASM asset worker or sandboxed backend renderer into `richRenderers.ts`.
