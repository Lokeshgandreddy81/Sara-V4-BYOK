# Audit: Sara V4 Intelligent UI Architecture (RFC-042)

**Date:** 2026-12-21  
**Scope:** Hybrid 2-Tier Generative UI upgrade across `@charan-interiors/contracts`, `backend/src/domains/chat`, and `frontend/src/features/chat/components/intelligent-ui`

## 1. Current State & Production Bottlenecks

1. **Progressive `load_ui_schema` Tool Gating Bottleneck:**
   - Every visual turn requires an extra LLM round-trip to call `load_ui_schema` before emitting a visual fence.
   - Smaller/open-weight BYOK models frequently skip `load_ui_schema`, hallucinate unloaded props, or fall back to plain text.
2. **Dark/Light Theme Color Collapse:**
   - `frontend/src/index.css` lacked polarity-tuned OKLCH chart & semantic tokens (`--sara-chart-1..6`, `--sara-teal/blue/purple/amber/coral/emerald/rose` ramps).
   - `ChartVisualRenderer.tsx` hardcoded light-mode hex values (`#f8fafc`, `#111827`, `#475569`) and white card fills that clashed harshly in dark mode.
   - `CompositePresentationRenderer.tsx` rendered flat monochrome cards/nodes without tinted semantic borders or dark-mode diagram chrome.
3. **Closed Fixed Catalog With No Safe Interactive Escape Hatch:**
   - Bespoke simulations, interactive calculators, spatial diagrams, and live SVG/Canvas explainers had no sandboxed Tier 2 runtime (`sara-ui:widget`).
4. **Harsh Error Surfacing & Brittle Parsing:**
   - Schema or numeric-string drift (e.g., `"$1,250"` in chart series) triggered harsh red `VisualError` boxes instead of deterministic auto-fixing or calm fallback rendering.

## 2. Empirical Constraints (RFC-042)

- **Flat declarative schemas + auto-fixers:** Smaller BYOK models lose up to 44.4 pp renderability on deep recursive catalogs; deterministic auto-fixers recover structural/type drift in `<5 ms`.
- **Iframe security boundary:** `sandbox="allow-scripts"` + `connect-src 'none'` alone does **not** block WebRTC (`RTCPeerConnection`) data exfiltration; WebRTC, WebSocket, EventSource, Worker, and `navigator.sendBeacon` must be deleted/frozen synchronously before guest code executes.
- **Immutable per-turn snapshots:** Multi-turn in-place UI mutation degrades steeply (EvoGenUI-Bench: 37.3% 5-turn completion vs 74.9% single-turn); treat each generated widget/UI block as an immutable per-turn snapshot.
- **Zero-white-flash & zero-oscillation sizing:** Parent, `<iframe>`, and `<meta name="color-scheme">` must match polarity; keep `opacity: 0` until `ui/ready`; observe `#sara-root` with `ResizeObserver` (`borderBoxSize`, `Math.ceil()`, 2px hysteresis, clamped `[120, 1600]`px).

## 3. Verification Gates

- `npm run typecheck`
- Targeted Vitest/Node unit tests across `packages/contracts`, `backend`, and `frontend`
- `npm run build`
- `npm run check:feature-boundaries`
- `npm run check:backend-domain-boundaries`
- `npm run audit:secrets`
