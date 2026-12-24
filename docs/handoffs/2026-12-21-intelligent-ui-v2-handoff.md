# Intelligent UI v2 — Senior Software Engineer Handoff

**Date:** 2026-12-21  
**Branch:** `main` (uncommitted; pre-existing working-tree changes preserved)  
**Spec & Audit:** `docs/audits/2026-12-21-intelligent-ui-rfc042.md`, `specs/intelligent-ui-v2/choices.md`, `specs/intelligent-ui-v2/README.md`

## 1. Executive Summary

Sara V4's Intelligent UI has been upgraded from a static, tool-gated visual catalog (`load_ui_schema` + 9 fragmented renderers) to a **Hybrid 2-Tier Generative UI** architecture based on RFC-042:

- **Tier 0 (Prose Lane):** Pure Markdown and code with zero UI prompt overhead on greetings, plain Q&A, code diffs, and factual lookups.
- **Tier 1 (Native Structured UI):** React + Tailwind CSS v4 renderers upgraded with a unified, polarity-tuned OKLCH color system, deterministic numeric auto-coercion, and calm theme-aware error degradation.
- **Tier 2 (Hardened Micro-Widget Sandbox):** New `sara-ui:widget` lane rendering bespoke interactive simulations, calculators, and spatial diagrams inside a strict `sandbox="allow-scripts allow-forms"` iframe over a nonce-authenticated `MessageChannel` JSON-RPC 2.0 bridge.

All legacy renderers and `load_ui_schema` remain 100% backward-compatible so existing chats, tests, and persisted blocks continue working with zero breaking changes.

## 2. Key Architectural Decisions & Rationale

| Decision                                         | Implementation                                                                                                                                                                                                                                                               | Rationale                                                                                                                                                                                                                                      |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pre-Turn Router over Tool Gating**             | `<1 ms` deterministic router in `intelligentUiRouter.ts` injecting a single ~450–750 token micro-schema on turn 1.                                                                                                                                                           | Eliminates the extra LLM round-trip of `load_ui_schema`, removes UI prompt tax on prose turns, and prevents weaker BYOK models from skipping or looping on schema tool calls.                                                                  |
| **BYOK Capability Tiering**                      | Classifies models into `frontier` / `mid` / `small` and auto-downgrades Tier 2 → Tier 1 on `small` open models.                                                                                                                                                              | Small models suffer sharp reliability cliffs on open-ended HTML/JS and complex nested specs; routing them to compact Tier 1 schemas preserves renderability.                                                                                   |
| **Iframe `srcDoc` + Private `MessageChannel`**   | Opaque null-origin iframe (`sandbox="allow-scripts allow-forms"`, never `allow-same-origin`), immutable first-element CSP (`default-src 'none'`), and synchronous deletion of WebRTC, WebSocket, EventSource, Worker, and `sendBeacon` at boot.                              | Standard CSP `connect-src 'none'` does not stop WebRTC (`RTCPeerConnection`) data exfiltration. Boot-time API stripping + nonce-authenticated `MessageChannel` closes exfiltration and spoofing vectors without needing a separate origin yet. |
| **Polarity-Tuned OKLCH Tokens**                  | CVD-safe Okabe-Ito OKLCH series tokens (`--sara-chart-1..8`) and `color-mix(in oklch, ...)` semantic ramps tuned separately for light and dark schemes in `frontend/src/index.css`.                                                                                          | Eliminates dark-mode contrast collapse, hardcoded light-only hex/Tailwind clashes (`0` remaining in Tier 1 chart/composite renderers), and iframe white flashes via matched `color-scheme` + `opacity: 0` until `ui/ready`.                    |
| **Deterministic Auto-Fixers + Calm Degradation** | Pre-Zod coercion of formatted numeric strings (`"$1,250"`, `"+12.5%"`, `"-4.5%"`), HTML/SVG post-processing (`on*=` / external `src` stripping), loop-guard instrumentation, 3s visible heartbeat watchdog, and 1-shot `sara-ui:widget` repair in `presentationDelivery.ts`. | Prevents brittle schema failures on common LLM formatting quirks and replaces harsh red error boxes with a calm neutral fallback card + collapsible raw view.                                                                                  |
| **Additive Contracts**                           | Extended `@charan-interiors/contracts` additively with `WidgetSandboxPayloadSchema` and `sara-ui:widget` / `widget` / `sara-ui:sandbox` fences.                                                                                                                              | Ships full autonomous Tier 1 + Tier 2 execution now without breaking existing persisted conversations or cross-package imports.                                                                                                                |

### Explicitly Rejected / Killed

- **WebContainers (StackBlitz):** Requires `COOP: same-origin` + `COEP: require-corp`, which breaks cross-origin OAuth popups and third-party embeds.
- **QuickJS-WASM for UI Rendering:** Headless JS runtime with no DOM, SVG, or Canvas support.
- **`expr-eval` Formula Evaluator:** Known RCE vulnerability (`CVE-2025-12735`); kept execution strictly zero-eval.

## 3. File-by-File Implementation Map

### Architecture & Tracking

- `docs/audits/2026-12-21-intelligent-ui-rfc042.md`
- `specs/intelligent-ui-v2/choices.md`
- `specs/intelligent-ui-v2/README.md`

### Shared Contracts (`packages/contracts`)

- `src/types/intelligentUi.ts` & `src/schemas/intelligentUi.ts`: `WidgetSandboxPayload` and `WidgetSandboxPayloadSchema`.
- `src/utils/intelligentUiResolution.ts`: `sara-ui:widget` / `widget` / `sara-ui:sandbox` fence classification and `coerceChartNumber` pre-validation auto-fixer.
- `src/utils/visualValidation.ts`: `widget` validation path for `validateVisualResponse`.
- `src/utils/widgetAndChartAutofix.test.ts`: End-to-end contract tests for fence classification → resolution → validation, invalid-widget rejection, and chart currency/percentage coercion.

### Frontend Theme, Tier 1 & Tier 2 (`frontend/src`)

- `index.css`: Polarity-tuned CVD-safe OKLCH chart slots (`--sara-chart-1..8`) and semantic color ramps (`blue`, `teal`, `purple`, `amber`, `coral`, `emerald`, `rose`).
- `features/chat/components/intelligent-ui/ChartVisualRenderer.tsx` & `CompositePresentationRenderer.tsx`: Migrated onto OKLCH semantic tokens (`0` hardcoded light-only colors remaining).
- `features/chat/components/intelligent-ui/widgetSandboxProtocol.ts` & `.test.ts`: Sandbox HTML builder, CSP/WebRTC-strip prologue, HTML/SVG sanitizer, loop guard, `window.saraWidget` / `window.SaraWidget` RPC shim, and unit tests.
- `features/chat/components/intelligent-ui/WidgetSandboxRenderer.tsx`: Sandboxed iframe host (`MessageChannel`, `ResizeObserver` with `borderBoxSize` / `Math.ceil()` / 2px hysteresis / `[120, 1600]`px clamp, 3s visible heartbeat watchdog, `host/themeSync`, `ui/persistState` ≤64 KB, `ui/openLink` confirmation, `ui/sendFollowUp` rate-limited gesture gate, provenance badge).
- `features/chat/components/intelligent-ui/IntelligentUiDispatcher.tsx` & `index.ts`: Wired `case "widget"` with per-turn `stateKey`, calm theme-aware `VisualError`, and `WidgetSandboxRenderer` export.
- `features/chat/components/AssistantResponse.tsx` & `app/api/aiSdkUiMessageStream.ts`: `Interactive Widget` streaming skeleton, theme-aware `chart-visual-skeleton`, and `widget: "sara-ui:widget"` stream normalization.

### Backend Autonomous Router & Repair (`backend/src/domains/chat/application`)

- `intelligentUiRouter.ts` & `.test.ts`: Pre-turn `<1 ms` router with prose-trap bypass, BYOK capability classification, Tier 1 single-surface micro-schemas, and Tier 2 widget routing.
- `adaptiveUiCatalogTool.ts`: Registered `"widget"` format key.
- `chat.service.ts`: Pre-turn router integration without modifying `tools.service.ts`.
- `presentationDelivery.ts`: Added `sara-ui:widget` schema guidance to `PRESENTATION_REPAIR_SYSTEM`.

## 4. Round 2 Hardening Pass (Bugs Caught & Fixed)

1. **`handleIframeLoad` dependency churn (`WidgetSandboxRenderer.tsx`):** Removed `height` from `useCallback` dependencies (clamping inside `setHeight((current) => ...)`).
2. **Missing `stateKey` prop (`IntelligentUiDispatcher.tsx`):** Passed per-turn `stateKey` via `createInteractiveUiStateKey(...)` so `ui/persistState` persists per message turn.
3. **Dark-mode white flash on chart skeleton (`AssistantResponse.tsx`):** Replaced hardcoded light Tailwind classes on `chart-visual-skeleton` with `--border-weak`, `--surface-raised`, and `--surface-inset`.
4. **Tier 2 repair gap (`presentationDelivery.ts`):** Added `sara-ui:widget` to `PRESENTATION_REPAIR_SYSTEM`.
5. **Router recall & contract coverage (`intelligentUiRouter.ts`, `widgetAndChartAutofix.test.ts`):** Expanded natural-language regexes and added end-to-end contract tests.

## 5. Verification Gates (All Passed, Exit Code 0)

- `npm run typecheck && npm run build` (`vite build` in `2.37s`)
- `npm test --workspace=@charan-interiors/contracts`
- Targeted backend + frontend tests: **84/84** passed
- `npm run check:feature-boundaries` (`Feature import boundaries are valid.`)
- `npm run check:backend-domain-boundaries` (`37` tracked edges; `0` new)
- `npm run audit:secrets` (`100% Zero Secrets Leaked`)

## 6. Scale-Gated for Phase 2

1. Dedicated cookie-less eTLD+1 sandbox origin (e.g., `sara-widgets.net`) once multi-tenant production DNS/TLS is provisioned.
2. Offline vendored `blob:` importmaps (Three.js / D3 / Chart.js) once telemetry justifies bundle/asset overhead.
3. MCP Apps (`SEP-1865`) adapter once third-party `ui://` MCP servers are enabled.
4. Gradual retirement of legacy 18 Zod blocks after telemetry confirms Tier 1 + Tier 2 convergence.
