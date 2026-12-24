# Architecture & Triage Decisions — P1 OpenTelemetry `gen_ai.*` Tracing (`specs/p1-otel-genai-tracing`)

**Governing Audit (Rule 12):** [docs/audits/2026-12-20-sara-v4-brutal-audit.md](../../docs/audits/2026-12-20-sara-v4-brutal-audit.md)  
**Date:** 2026-12-20  
**Status:** Active — Verified against codebase before implementation.

---

## Codebase Verification vs. Audit Claims

| Audit Finding                                                   | Verified Codebase Reality                                                                                                                                                                                                                                                                                                    | Triage Verdict                                                                                                                                                                     |
| :-------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **F-LEARN-01: Missing FSRS-6 Spaced Repetition**                | **FALSE POSITIVE (ALREADY SHIPPED):** `backend/src/domains/chat/application/flashcardsScheduler.ts` already implements full FSRS-6 (21 weights `W[0..20]`, power-law decay `-W[20]`, same-day short-term stability `W[17..19]`, `ts-fsrs 5.2.3` + `5.3.1` PR #315 fix) with bit-for-bit parity tests against `learnharness`. | **`REJECT / NO-OP`** — Already shipped and verified.                                                                                                                               |
| **F-OBS-01: No OpenTelemetry `gen_ai.*` Tracing / OTLP Export** | **CONFIRMED:** `backend/src/platform/observability/` contains only `logger.ts` (pino). Zero W3C trace spans, zero `gen_ai.*` semantic-convention attributes, and zero OTLP export to Langfuse/Tempo/Honeycomb/Datadog.                                                                                                       | **`ACT NOW (P1)`** — Implement a zero-dependency W3C Trace Context + OTLP/HTTP JSON (`v1/traces`) `gen_ai.*` tracer and wire it into `llm.service.ts` (streaming + non-streaming). |

---

## Key Design Decisions

1. **Zero-dependency OTLP/HTTP JSON exporter:** Uses `node:crypto` + native `fetch` emitting standard OTLP/HTTP JSON (`resourceSpans[].scopeSpans[].spans[]`) with `gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `gen_ai.usage.cache_read.input_tokens`, and `gen_ai.response.finish_reasons`. Compatible out-of-the-box with Langfuse, Honeycomb, Grafana Tempo, Jaeger, and Datadog via `OTEL_EXPORTER_OTLP_ENDPOINT` + `OTEL_EXPORTER_OTLP_HEADERS`.
2. **Privacy-by-default (zero prompt/key capture):** Never records prompt text, assistant completions, or BYOK keys on spans—only safe operational/token/cost metadata and redacted error names.
3. **Zero-overhead no-op when unconfigured:** When `OTEL_EXPORTER_OTLP_ENDPOINT` is unset, spans are still structured in memory for tests/callbacks without issuing network calls.
