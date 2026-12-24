# Post-Wave Deep Research & Brutal Market Audit: Sara V4 (BYOK)

- **Date:** 2026-12-20
- **Branch / HEAD:** `main` @ `22a1c784` (11 local commits ahead of `origin/main`, 71 files changed, +5,834 / -245 lines)
- **Baseline Compared Against:** `docs/audits/2026-12-20-sara-v4-brutal-audit.md` (`67b463cc`) and late-2026 market leaders (LibreChat, Open WebUI, TypingMind, AnythingLLM, Claude.ai, ChatGPT, Gemini Notebook) plus India DPDP Act 2023 / Rules 2025 (G.S.R. 846(E)) and OWASP MCP Top 10 (2025/2026).

---

## 1. Executive Scorecard: Before vs. After (Waves 1–8)

| Pillar                            | Pre-Wave Baseline                                                        | Post-Wave Reality (`22a1c784`)                                                                                                                  | Market Leader Bar (Late 2026)                                                                                                           | Honest Grade        |
| :-------------------------------- | :----------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- | :------------------ |
| **Security & Key Custody**        | Static key, `CSP-Report-Only`, unpinned MCP tools, same-origin artifacts | Enforced CSP (`theme-init.js`), v2 AES-256-GCM envelope + rotation, MCP SHA-256 pinning + RFC 9207 `iss`, artifact sandbox CSP                  | Dedicated artifact origin (`*.frame.claudeusercontent.com`), full OWASP MCP Top 10 gateway, DNS-pinned SSRF guard                       | **B+** (up from D)  |
| **India DPDP Act 2023 & Privacy** | No consent ledger, no PII redaction, no immutable audit log              | SQL migration (`user_consent_records`, 1-yr immutable `privacy_audit_logs`), `PrivacyDpdpPanel`, `X-Sara-Redact-Pii` live in `handleChatStream` | Server-persisted consent ledger + audit writes, Data Principal export/erasure API, reversible stream restoration + attachment redaction | **C+** (up from F)  |
| **RAG & Memory**                  | SQL `user_memories` only, no vector or lexical hybrid search             | Supabase `pgvector` HNSW + `tsvector` GIN RRF hybrid RAG + live BYOK query/doc embeddings + real Postgres 16 CI lane                            | Hybrid RAG + cross-encoder reranking + visual/diagram PDF retrieval (VLM pages)                                                         | **B+** (up from D+) |
| **LLM Cost & Local Models**       | No prompt caching, no pre-send cost, cloud-only                          | Anthropic `PromptCachePlanner` (live), `PreSendCostPill` (USD/INR + 90K Haiku cliff), `LocalModelPopover` (Ollama/LM Studio direct SSE)         | Persistent local chat history, unified model picker, local attachment/system-prompt support, local STT/TTS                              | **B** (up from D)   |
| **Observability & Ops**           | `pino` logs only, daily-only cron                                        | Zero-dep OTel `gen_ai.*` tracer (live in `llm.service.ts`), zero-dep Sentry Envelope (live in `errorHandler.ts`), 10-min GitHub Actions cron    | Full trace propagation across subagents/tools, online evals, multi-node durable stream replay                                           | **B** (up from D)   |
| **Verification & Build**          | Mocked tests only                                                        | Contracts `222/222`, Frontend `979/979`, Scripts `14/14`, targeted backend `164/164` unit tests, full `npm run build`, 0 secrets leaked         | Full CI Postgres + Playwright E2E + sandbox-safe `node --import tsx --test` scripts                                                     | **A-** (up from C-) |

---

## 2. Brutal Code-Verified Gaps (What Still Fails a Production Market Bar)

Every item below was verified directly against the current repository (`22a1c784`), not assumed:

### P0 — Must Fix Before Calling DPDP / Security "Production-Ready"

1. **DPDP Consent Ledger & Immutable Audit Log Are DB-Only (Zero Backend Writes):**
   - `supabase/migrations/20261220010000_dpdp_consent_and_pii.sql` defines `user_consent_records` and the 1-year immutable `privacy_audit_logs` table, **but zero files in `backend/src/` read or write to either table**.
   - `PrivacyDpdpPanel.tsx` currently persists consent toggles only to browser `window.localStorage`. Under India's DPDP Rules 2025 (G.S.R. 846(E), Phase III enforceable May 13, 2027; up to ₹250 crore security-safeguard penalty and ₹50 crore notice/erasure penalty), client-side `localStorage` is not a legally auditable consent ledger or 1-year security log, and there is no server-side Data Principal export/erasure endpoint.

2. **Pre-BYOK PII Redaction Is One-Way in Live Streams & Skips Attachments:**
   - `handleChatStream` in `backend/src/domains/chat/http/chat.controller.ts` masks PII in `payload.messages`, **but `restoreRedactedPii` in `backend/src/platform/privacy/piiRedactor.ts` has zero callers in `backend/src/`**. Users see literal `[REDACTED_EMAIL_1]` tokens in assistant replies instead of locally restored values.
   - `payload.context.projectFiles` (attached documents, resumes, invoices) and injected `user_memories` are **not** passed through `redactPiiForProvider`, leaving a major PII leak vector open when redaction is toggled on.

3. **Artifact Preview Still Shares the Primary Origin:**
   - `ArtifactPreviewPanel.tsx` enforces strict iframe `sandbox` + CSP (`default-src 'none'`), which blocks network exfiltration, but hosting artifacts on the same domain still trails Claude.ai's separate-origin sandbox (`*.frame.claudeusercontent.com`) for defense-in-depth against browser/sandbox misconfigurations.

4. **Custom Provider / MCP SSRF Surface Needs End-to-End DNS-Pinned Guard:**
   - While MCP tool pinning (OWASP MCP03:2025) and RFC 9207 `iss` verification landed in Wave 1, all user-supplied custom base URLs and MCP endpoints should be routed through a single DNS-pinned fetch helper rejecting RFC 1918, loopback, link-local (`169.254.169.254`), IPv6 private ranges, and blind 30x redirects.

### P1 — High-Impact UX & Competitive Gaps vs. TypingMind / Open WebUI / AnythingLLM

5. **Local Model Chats Are Ephemeral (Lost on Page Reload) & Lack Attachment Context:**
   - In `ChatWindow.tsx`, browser-direct local chats live only in in-memory `draft:...` React state and vanish on refresh (TypingMind persists local chats in IndexedDB; Open WebUI/LibreChat persist to DB).
   - Attached text files (`attachments`) and system instructions are not forwarded in `historyForLocal` during local streaming, and the cloud model selector remains visually active next to the `Local` pill even when local mode overrides it.

6. **Workspace `npm test` Scripts Break in Restricted Sandboxes:**
   - `packages/contracts`, `backend`, and `frontend` call `tsx --test`, which attempts to bind a Unix `.pipe` IPC socket (`listen EPERM` in sandboxed runners). Switching workspace scripts to `node --import tsx --test` fixes this cleanly with zero behavior change.

7. **Core Wedge Differentiator Still Pending (FSRS-6 + Hybrid RAG Reranker):**
   - Sara's strongest moat vs. LibreChat/TypingMind/Open WebUI is **LearnHarness + BYOK + India-first pricing/compliance**. Adding an **FSRS-6 spaced-repetition scheduler** to flashcards and a **cross-encoder reranker** on top of the new `pgvector` + `tsvector` RRF pipeline will directly widen that moat.

---

## 3. Recommended Immediate Action Queue (Pre-Push vs. Post-Push)

| Priority             | Action                                                                                                                                                                                                | Effort    | Why Now                                                                                       |
| :------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------- | :-------------------------------------------------------------------------------------------- |
| **Immediate 1 (P0)** | Wire `/api/privacy/consent` (`GET`/`POST`) + `/api/privacy/audit` (`GET`) to `user_consent_records` & `privacy_audit_logs` in Postgres, and sync `PrivacyDpdpPanel.tsx` to it (with offline fallback) | ~45 min   | Turns DPDP compliance from a localStorage UI stub into a real, auditable server-backed ledger |
| **Immediate 2 (P0)** | Redact `payload.context.projectFiles` when `X-Sara-Redact-Pii: 1` is set, and wire streaming placeholder restoration (`restoreRedactedPii`) or an explicit "Restore locally" toggle                   | ~30 min   | Closes the attached-file PII leak and makes PII redaction seamless for users                  |
| **Immediate 3 (P1)** | Persist browser-direct local model chats to `localStorage`/IndexedDB, include text attachments in `historyForLocal`, and visually dim the cloud model picker when `Local` is active                   | ~30 min   | Reaches TypingMind parity for local Ollama/LM Studio workflows                                |
| **Immediate 4 (P1)** | Switch workspace `test` scripts from `tsx --test` to `node --import tsx --test`                                                                                                                       | ~5 min    | Makes `npm test` pass cleanly in both local terminals and restricted sandboxes                |
| **Next Sprint (P2)** | FSRS-6 flashcard scheduler, cross-encoder RAG reranker, separate-origin artifact subdomain (`artifacts.tosara.in`)                                                                                    | Multi-day | Widens Sara's learning wedge and closes the final Claude.ai security gap                      |
