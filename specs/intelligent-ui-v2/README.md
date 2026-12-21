# Intelligent UI v2 — Atomic Execution Plan

- [x] **T1:** Audit (`docs/audits/2026-12-21-intelligent-ui-rfc042.md`) and Triage Spec (`specs/intelligent-ui-v2/choices.md`)
- [x] **T2:** Shared Contracts (`@charan-interiors/contracts`) — `WidgetSandboxPayloadSchema`, `sara-ui:widget` fence classification, chart numeric-string auto-fixer, and unit tests
- [x] **T3:** Unified OKLCH Color System (`frontend/src/index.css`) + Tier 1 Dark/Light Visual Upgrade (`ChartVisualRenderer.tsx`, `CompositePresentationRenderer.tsx`)
- [x] **T4:** Tier 2 Hardened `WidgetSandboxRenderer.tsx` + `widgetSandboxProtocol.ts` + unit tests + calm fallback in `IntelligentUiDispatcher.tsx` & `AssistantResponse.tsx`
- [x] **T5:** Backend Pre-Turn Presentation Router (`intelligentUiRouter.ts` + tests), `widget` schema key in `adaptiveUiCatalogTool.ts`, and `chat.service.ts` integration
- [x] **T6:** Full Verification Gates (`typecheck`, targeted tests, `build`, `check:feature-boundaries`, `check:backend-domain-boundaries`, `audit:secrets`)
