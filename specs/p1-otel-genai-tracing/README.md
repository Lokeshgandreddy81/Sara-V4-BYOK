# Spec: P1 OpenTelemetry `gen_ai.*` Tracing (`p1-otel-genai-tracing`)

**Governing Audit (Rule 12):** [docs/audits/2026-12-20-sara-v4-brutal-audit.md](../../docs/audits/2026-12-20-sara-v4-brutal-audit.md)  
**Triage & Decisions:** [choices.md](./choices.md)  
**Findings Resolved:** `F-OBS-01` (OpenTelemetry `gen_ai.*` spans & OTLP/HTTP export).

---

## Atomic Task Breakdown (Moat 1)

| Task   | Scope & Objective                                                                                                                                                                                                                                                                                          | Allowed Write Scope                                                                                                             | Definition of Done                                                                                                                                                          |
| :----- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T1** | **Build `genAiTracer.ts` & Wire into `llm.service.ts`** — Implement W3C Trace Context + OTel `gen_ai.*` span builder and non-blocking OTLP/HTTP JSON exporter (`OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`); instrument `generateMultiProviderChat` and `generateMultiProviderChatStream`. | `backend/src/platform/observability/genAiTracer.ts`, `genAiTracer.test.ts`, `backend/src/domains/chat/providers/llm.service.ts` | Unit tests verify W3C IDs, `gen_ai.*` attributes, error status capture, OTLP JSON payload structure, header parsing, and no-op when unset; backend `tsc --noEmit` 0 errors. |
