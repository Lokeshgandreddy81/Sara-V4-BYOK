# Rich Code Blocks Pipeline

**Status:** Ready for Execution (Parallel-Safe)  
**Inspiration / Reference:** [`learnharness/plugins/rich-code-blocks`](../../../learnharness/plugins/rich-code-blocks) (`src/contract.ts`, `src/render.ts`, `src/svg.ts`, `src/appearance.ts`, `src/tex-source.ts`, `src/tex-diagnostics.ts`)  
**Target:** `Sara-V4-BYOK`

---

## 1. Architecture Overview

Extend Sara's markdown code-block rendering pipeline to support **Rich Code Blocks** (interactive SVG diagrams, TeX/TikZ source & diagnostics, theme-aware appearance, and zoom/pan/copy controls) matching `learnharness/plugins/rich-code-blocks`:

1. **Rich Code Block Contracts** defines `RichCodeBlockKind` (`"svg" | "tex" | "tikz"`), `RichCodeBlockPayload`, `RichCodeBlockAppearance`, and `TexDiagnostic`.
2. **SVG Sanitizer & Appearance Engine** ports `svg.ts` & `appearance.ts` (safe SVG sanitization, viewBox normalization, theme-aware stroke/fill adaptation).
3. **TeX/TikZ Source & Diagnostics** ports `tex-source.ts` & `tex-diagnostics.ts` (preamble/wrapper normalization, line-mapped error diagnostics).
4. **Interactive RichCodeBlockCard UI** renders sanitized SVG/diagram output with source toggle, copy, zoom/reset, and diagnostic display.

---

## 2. Parallel Task Decomposition (Atomic, Disjoint Scopes)

### Wave 1 — Contracts, SVG Sanitizer & TeX Diagnostics (Run in Parallel)

- **`T1` — Rich Code Block Contracts & Schemas**
  - **Scope:** `packages/contracts/src/types/richCodeBlocks.ts`, `packages/contracts/src/schemas/richCodeBlocks.ts`, `packages/contracts/src/schemas/richCodeBlocks.test.ts`
  - **Work:** Port `RichCodeBlockKind`, `RichCodeBlockPayload`, `RichCodeBlockAppearance`, and `TexDiagnostic` from `../learnharness/plugins/rich-code-blocks/src/contract.ts`.
  - **DoD:** Types & Zod schemas pass unit tests.

- **`T2` — SVG Sanitizer & Theme Appearance Engine**
  - **Scope:** `frontend/src/features/chat/components/rich-code-blocks/svgSanitizer.ts` (+ unit tests)
  - **Work:** Port safe SVG sanitization (strip `<script>`, `on*` handlers, unsafe `href`), viewBox normalization, and theme appearance adaptation from `../learnharness/plugins/rich-code-blocks/src/svg.ts` and `appearance.ts`.
  - **DoD:** Unit tests verify XSS/script stripping and viewBox/theme normalization.

- **`T3` — TeX/TikZ Source & Diagnostics Engine**
  - **Scope:** `frontend/src/features/chat/components/rich-code-blocks/texDiagnostics.ts` (+ unit tests)
  - **Work:** Port TeX/TikZ source wrapping and line-mapped error diagnostic extraction from `../learnharness/plugins/rich-code-blocks/src/tex-source.ts` and `tex-diagnostics.ts`.
  - **DoD:** Unit tests verify source wrapping and diagnostic line mapping.

### Wave 2 — Interactive UI & Markdown Integration (Run in Parallel after Wave 1)

- **`T4` — RichCodeBlockCard Component**
  - **Scope:** `frontend/src/features/chat/components/rich-code-blocks/RichCodeBlockCard.tsx`, `frontend/src/features/chat/components/rich-code-blocks/index.ts`, `frontend/src/features/chat/components/rich-code-blocks/richCodeBlockCard.test.ts`
  - **Work:** Build `RichCodeBlockCard.tsx` with rendered SVG view, source/preview toggle, copy source, zoom/reset controls, and `TexDiagnostic` error banner.
  - **DoD:** Component tests verify rendering, source toggle, and diagnostic display.

### Wave 3 — Exports & Quality Gates (Sequential)

- **`T5` — Export in `packages/contracts/src/browser.ts` & `schemas/index.ts` and Run Full Quality Gates**
  - **Scope:** `packages/contracts/src/browser.ts`, `packages/contracts/src/schemas/index.ts` + `npm run typecheck`, `npm test`, `npm run build`, `npm run lint`, `npm run check:feature-boundaries`.
  - **DoD:** 0 typecheck errors, 100% tests passing, clean build.
