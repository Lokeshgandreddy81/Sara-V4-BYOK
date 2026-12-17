# Drawing Pad Pipeline (`/draw`)

**Status:** Ready for Execution (Parallel-Safe with `/notes`)  
**Inspiration / Reference:** [`learnharness/plugins/drawing-pad`](../../../learnharness/plugins/drawing-pad) (`src/geometry.ts`, `src/strokes.ts`, `src/state.ts`, `src/poses.ts`, `src/backend.ts`, `src/capture.ts`, `src/submission.ts`, `src/sheet.ts`)  
**Target:** `Sara-V4-BYOK`

---

## 1. Architecture Overview

When a user invokes `/draw [prompt]` in Sara's chat composer:

1. **Drawing Pad Contracts & Stroke Geometry** defines `DrawingStroke`, `DrawingCanvasState`, `DrawingPose`, `DrawingSubmission`, and `/draw` slash command schemas.
2. **Backend Pose & Submission Tools** implements `pose_drawing_exercise` and `submit_drawing` so Sara can pose visual/diagramming exercises and receive SVG/PNG submissions for feedback.
3. **Interactive Drawing Canvas UI** provides a vector/canvas drawing pad (`DrawingPadCard.tsx`) with pen, eraser, color swatches, undo/redo, clear, and Submit to Sara.

---

## 2. Parallel Task Decomposition (Atomic, Disjoint Scopes)

### Wave 1 — Contracts & Geometry Core (Run in Parallel)

- **`T1` — Drawing Pad Contracts & Schemas**
  - **Scope:** `packages/contracts/src/types/drawingPad.ts`, `packages/contracts/src/schemas/drawingPad.ts`, `packages/contracts/src/schemas/drawingPad.test.ts` (Note: `browser.ts` & `schemas/index.ts` exports can be merged cleanly in Wave 3 if `/notes` is running in parallel)
  - **Work:** Define `DrawingPoint`, `DrawingStroke`, `DrawingTool` (`"pen" | "eraser"`), `DrawingPose`, `DrawingSubmission`, `DrawingSlashCommandPayload`, `DrawingPadMetadata`.
  - **DoD:** Types & Zod schemas pass unit tests; `npm run typecheck` passes.

- **`T2` — Stroke Geometry & Canvas State Engine**
  - **Scope:** `frontend/src/features/chat/components/drawing-pad/drawingState.ts` (+ unit tests)
  - **Work:** Port stroke smoothing, bounding-box/hit-testing geometry, and immutable undo/redo stack from `../learnharness/plugins/drawing-pad/src/geometry.ts`, `strokes.ts`, and `state.ts`.
  - **DoD:** Unit tests verify stroke addition, undo/redo, clear, and SVG export.

### Wave 2 — Backend Tools & Frontend Canvas UI (Run in Parallel after `T1`)

- **`T3` — Drawing Pad Store & Tools**
  - **Scope:** `backend/src/domains/chat/application/drawingPadTools.ts` (+ unit tests)
  - **Work:** Implement `pose_drawing_exercise` and `submit_drawing` tool handlers with pose storage and submission validation.
  - **DoD:** Unit tests verify pose creation and drawing submission handling.

- **`T4` — Interactive Drawing Pad Card**
  - **Scope:** `frontend/src/features/chat/components/drawing-pad/DrawingPadCard.tsx`, `frontend/src/features/chat/components/drawing-pad/index.ts`, `frontend/src/features/chat/components/drawing-pad/drawingPadCard.test.ts`
  - **Work:** Build `DrawingPadCard.tsx` with HTML5 Canvas / SVG rendering, pen/eraser toggle, color palette, undo/redo, clear, and Submit button.
  - **DoD:** Component tests verify tool switching, undo/redo, and submission callback.

### Wave 3 — Slash Command Wiring & Full-Stack Verification (Sequential)

- **`T5` — Wire `/draw` into `slashCommands.ts`, `chat.service.ts`, `ChatInput.tsx`, `TeachingPracticeModePill.tsx` & Run Gates**
  - **Scope:** Shared integration files + `npm run typecheck`, `npm test`, `npm run build`, `npm run lint`, `npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`.
  - **DoD:** 0 typecheck errors, 100% tests passing, clean build.
