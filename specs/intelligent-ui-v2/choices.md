# Intelligent UI v2 — Triage & Architectural Choices (RFC-042)

## ACT NOW (P0 / P1 — Shipped in This Iteration)

1. **Unified Polarity-Tuned OKLCH Color System (`frontend/src/index.css`):**
   - Add CVD-safe Okabe-Ito OKLCH chart slots (`--sara-chart-1..6`) tuned separately for `[data-color-scheme="light"]` and `[data-color-scheme="dark"]`.
   - Add semantic `color-mix(in oklch, ...)` surface/stroke/text ramps (`teal`, `blue`, `purple`, `amber`, `coral`, `emerald`, `rose`).
   - Eliminate hardcoded light-mode hex/white clashes in `ChartVisualRenderer.tsx` and restore rich semantic tinted cards/nodes in `CompositePresentationRenderer.tsx`.
2. **Tier 2 Hardened Sandboxed Micro-Widget (`sara-ui:widget`):**
   - Additive `WidgetSandboxPayloadSchema` in `@charan-interiors/contracts` + fence classification (`sara-ui:widget`, `widget`, `sara-ui:sandbox`).
   - `WidgetSandboxRenderer.tsx` + pure `widgetSandboxProtocol.ts` with `sandbox="allow-scripts allow-forms"` (never `allow-same-origin`), first-element immutable CSP (`default-src 'none'`), synchronous WebRTC/WebSocket/EventSource/Worker/sendBeacon deletion prologue, matched `color-scheme`, `opacity: 0` until `ui/ready`, nonce-authenticated `MessageChannel` JSON-RPC 2.0 bridge (`ui/ready`, `ui/resize`, `ui/sendFollowUp`, `ui/openLink`, `ui/persistState`, `ui/runtimeError`, `ui/heartbeat`, `host/themeSync`), `ResizeObserver` (`borderBoxSize`, `Math.ceil()`, 2px hysteresis, `[120, 1600]`px clamp), HTML/SVG post-processor, loop-guard instrumentation, 3s visible heartbeat watchdog, provenance badge, and calm fallback UI.
3. **Pre-Turn Autonomous Presentation Router + BYOK Capability Profiles (`backend/src/domains/chat/application/intelligentUiRouter.ts`):**
   - `<1 ms` deterministic prose-trap bypass (0 UI prompt tokens on greetings, pure code, git diffs, plain Q&A).
   - Routed compact micro-schema injection (~450–750 tokens) on turn 1 with BYOK `frontier` / `mid` / `small` capability profiles (auto-downgrading Tier 2 → Tier 1 on small open models).
   - Keep `load_ui_schema` 100% backward-compatible (and register `widget` format key in `adaptiveUiCatalogTool.ts`).
4. **Deterministic Self-Healing & Calm Error Degradation:**
   - Coerce formatted numeric strings (`"$1,250"`, `"42.5%"`, `"1,200"`) in chart series payloads before Zod validation.
   - Replace harsh red raw error boxes in `IntelligentUiDispatcher.tsx` with a calm neutral fallback card + collapsible raw view.

## SCALE-GATED (DEFER — Not Built Yet)

1. **Dedicated Cookie-Less eTLD+1 Sandbox Origin (`sara-widgets.net`):** Defer until production multi-tenant deployment adds a separate static domain + DNS/TLS pipeline. Opaque `srcDoc` without `allow-same-origin` already enforces a null origin (`origin: "null"`).
2. **Offline Vendored `blob:` Importmaps (Three.js / D3 / Chart.js):** Defer to avoid multi-MB frontend bundle bloat until telemetry confirms demand beyond native SVG/Canvas/HTML widgets.
3. **MCP Apps (`SEP-1865`) Adapter:** Defer until third-party MCP `ui://` resource servers are enabled in Sara V4.
4. **Full Retirement of Legacy 18 Zod Blocks:** Keep all existing renderers working so zero existing chats or tests break while Tier 1 + Tier 2 converge.

## REJECT / KILL

1. **WebContainers (StackBlitz):** Rejected — requires `COOP: same-origin` + `COEP: require-corp`, which breaks OAuth popups and third-party embeds.
2. **QuickJS-WASM for UI Rendering:** Rejected — headless JS engine with no DOM/SVG/Canvas support.
3. **`expr-eval` Formula Evaluator:** Rejected — CVE-2025-12735 RCE vulnerability; keep zero-eval execution.
