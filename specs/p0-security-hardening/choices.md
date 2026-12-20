# Architecture & Triage Decisions — P0 Security & Correctness Hardening (`specs/p0-security-hardening`)

**Governing Audit (Rule 12):** [docs/audits/2026-12-20-sara-v4-brutal-audit.md](../../docs/audits/2026-12-20-sara-v4-brutal-audit.md)  
**Date:** 2026-12-20  
**Status:** Active — Verified against codebase before implementation.

---

## Codebase Verification vs. Audit Claims

Before decomposing tasks, we audited the actual source files against the Deep Research report to eliminate false positives and target real, live vulnerabilities:

| Audit Finding | Verified Codebase Reality | Triage Verdict |
| :--- | :--- | :--- |
| **F-SEC-01: Same-origin artifact XSS & unenforced CSP** | **CONFIRMED CRITICAL:** `vercel.json` serves `Content-Security-Policy-Report-Only` with `script-src 'self' 'unsafe-inline' 'unsafe-eval'`. `ArtifactContentView.tsx` uses `sandbox=""` + meta CSP, **but `ArtifactPreviewPanel.tsx` renders raw unsanitized `srcDoc={payload.source}` with `sandbox="allow-scripts"` and NO `connect-src 'none'`, NO `form-action 'none'`, and NO `referrerPolicy="no-referrer"`**, allowing immediate JS exfiltration. | **`ACT NOW (P0)`** — Harden `ArtifactPreviewPanel.tsx` immediately with strict CSP meta wrapper (`connect-src 'none'`, `form-action 'none'`, `base-uri 'none'`, `referrerPolicy="no-referrer"`), and harden `vercel.json` CSP toward enforcement (removing `unsafe-eval` and enforcing `Content-Security-Policy`). Dedicated cookie-less sandbox domain (`tosara-sandbox.in`) tracked as follow-up infra task once DNS is provisioned. |
| **F-SEC-02: Static `BYOK_ENCRYPTION_KEY` with no rotation** | **PARTIALLY MITIGATED, GAP REMAINS:** `credentialVault.ts` already implements AES-256-GCM, 12-byte random nonces, `AAD = ${userId}:${provider}`, `secureWipeBuffer`, and lazy rotation via `BYOK_FALLBACK_ENCRYPTION_KEYS`. **Real gap:** no `key_version` / envelope encryption (`wrapped_dek` + KEK provider abstraction for AWS/GCP KMS or Vault Transit), no batch re-encrypt command, and stale `README.md` docs. | **`ACT NOW (P0)`** — Introduce `KmsKeyProvider` envelope-encryption abstraction + `key_version` support with backward-compatible read migration and IDOR credential route audit. |
| **F-SEC-03: Persistent Memory Indirect Prompt Injection (OWASP MCP10:2025)** | **CONFIRMED CRITICAL:** `autoMemoryExtractor.ts` filters secrets (`SENSITIVE_SECRET_RE`) on user messages, **but `memoryTools.ts` (`executeMemorySave`) has ZERO secret filtering, ZERO `trust_tier` provenance, and ZERO guard blocking untrusted `mcp_derived`/`doc_derived` payloads** from being persisted into cross-conversation system prompts. | **`ACT NOW (P0)`** — Add secret redaction/rejection in `executeMemorySave`, add `trust_tier` (`user_explicit \| assistant_inferred \| doc_derived \| mcp_derived`) to `user_memories`, and block auto-injection of untrusted tiers into system prompts without explicit user approval. |
| **F-SEC-04: MCP Tool Poisoning / Rug Pulls & OAuth 2.1 gaps** | **PARTIALLY MITIGATED, GAP REMAINS:** `mcpOAuth.ts` already implements RFC 9728 PRM, RFC 8707 `resource`, PKCE S256, CIMD, and caller-injected SSRF fetch. **Real gaps:** no SHA-256 tool description/schema pinning (rug-pull detection + re-approval), no RFC 9207 `iss` check on OAuth callback, and `MCP-Protocol-Version` is pinned to `2025-06-18`. | **`ACT NOW (P0)`** — Add SHA-256 tool schema pinning + diff detection on MCP tool registration/invocation, add RFC 9207 `iss` validation in `mcpOAuth.ts`, and audit all outbound user-URL `undici`/fetch calls for SSRF guard coverage. |
| **F-INFRA-01: Daily-only Vercel Cron (`0 2 * * *`)** | **CONFIRMED BROKEN IN PROD:** `vercel.json` schedules `/api/cron/scheduled-tasks` once daily at `02:00 UTC` while self-hosted `scheduled-worker.js` runs every minute. | **`ACT NOW (P0)`** — Next wave after P0 Security (`specs/p0-cron-and-caching/`). |
| **F-COST-01: Missing `PromptCachePlanner`** | **CONFIRMED:** No deterministic prefix/tool caching planner or cache-hit telemetry in `usage_events`. | **`ACT NOW (P0)`** — Next wave (`specs/p0-cron-and-caching/`). |
| **F-ARCH-01: Temporal Cloud ($500/mo), E2B dual-routing, standalone Python microservice, A2A/AG-UI, Enterprise SSO/SAML** | Not justified at ~400 active users. | **`SCALE-GATED (DEFER)`** — Triggered at `>2,000 MAU` or multi-replica / OCR OOM telemetry. |
| **F-PROD-01: Kill/Freeze Receipts, Skills Marketplace, Custom Workflows, `abcjs`/`smiles-drawer`, 10 slash commands** | Founder product decision required. | **`PENDING FOUNDER CALL`** — Do not delete or freeze without explicit sign-off. |

---

## Key Design Decisions

1. **Immediate defense-in-depth on HTML artifacts without blocking on DNS provisioning:** Wrap `ArtifactPreviewPanel.tsx` `srcDoc` in a strict CSP document (`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none';`) with `referrerPolicy="no-referrer"` and `sandbox="allow-scripts"` (strictly without `allow-same-origin`). Keep `tosara-sandbox.in` cross-origin isolation as a dedicated infra follow-up (`T5`).
2. **Zero-breaking-change memory trust tiers:** Default existing `user_memories` rows to `trust_tier = 'user_explicit'` (for `manual` source) or `'assistant_inferred'` (for `auto`/tool saves), while flagging any turn that ingested MCP/document tool output so untrusted memories require explicit user approval before system-prompt injection.
3. **Backward-compatible vault envelope encryption:** Keep existing `provider_credentials` ciphertext readable via `BYOK_ENCRYPTION_KEY` + `BYOK_FALLBACK_ENCRYPTION_KEYS`, while adding envelope format (`v2` wrapped DEK + `key_version`) and a pluggable `KekProvider` interface (env KEK default for local/self-host; KMS/Vault Transit ready for prod).
