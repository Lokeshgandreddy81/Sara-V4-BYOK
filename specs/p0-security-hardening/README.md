# Spec: P0 Security Hardening (`p0-security-hardening`)

**Governing Audit (Rule 12):** [docs/audits/2026-12-20-sara-v4-brutal-audit.md](../../docs/audits/2026-12-20-sara-v4-brutal-audit.md)  
**Triage & Decisions:** [choices.md](./choices.md)  
**Findings Resolved:** `F-SEC-01` (Artifact Isolation & CSP), `F-SEC-02` (BYOK Envelope Encryption & IDOR Audit), `F-SEC-03` (Memory Tool Trust Tiers & Secret Filtering), `F-SEC-04` (MCP Rug-Pull Pinning, RFC 9207 `iss`, SSRF Audit).

---

## Atomic Task Breakdown (Moat 1 — One Small Atomic Piece at a Time)

| Task   | Scope & Objective                                                                                                                                                                                                                                                                                                                                                                | Allowed Write Scope                                                                                                                                                                                                                                          | Dependencies | Definition of Done                                                                                                                                                                  |
| :----- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T1** | **Harden `ArtifactPreviewPanel.tsx` HTML Sandbox & CSP Wrapper** — Wrap `payload.format === "html"` `srcDoc` with an enforced `<meta http-equiv="Content-Security-Policy">` blocking `connect-src`, `form-action`, `base-uri`, and external origins; add `referrerPolicy="no-referrer"`; ensure `sandbox="allow-scripts"` never includes `allow-same-origin`.                    | `frontend/src/features/chat/components/workspace-panels/ArtifactPreviewPanel.tsx`, `frontend/src/features/chat/components/workspace-panels/ArtifactPreviewPanel.test.ts`                                                                                     | None         | Unit tests verify CSP meta tag, `connect-src 'none'`, `form-action 'none'`, `referrerPolicy="no-referrer"`, and no `allow-same-origin`; `npm run typecheck && npm test` green.      |
| **T2** | **Harden `memoryTools.ts` Against Secret Leaks & Indirect Prompt Injection** — Add shared secret-pattern rejection (`SENSITIVE_SECRET_RE`) to `executeMemorySave`; add `trustTier` (`user_explicit \| assistant_inferred \| doc_derived \| mcp_derived`) support and block automatic system-prompt injection of `doc_derived`/`mcp_derived` memories unless explicitly approved. | `backend/src/domains/chat/application/memoryTools.ts`, `backend/src/domains/chat/application/autoMemoryExtractor.ts`, `backend/src/domains/chat/repositories/userMemoryRepository.ts`, corresponding `*.test.ts`                                             | None         | Tests verify secrets are rejected by `executeMemorySave`, untrusted `mcp_derived`/`doc_derived` memories are excluded from system-prompt injection, and existing memory tests pass. |
| **T3** | **MCP Rug-Pull SHA-256 Schema Pinning & RFC 9207 `iss` Validation** — Compute and pin SHA-256 hashes of `{name, description, inputSchema}` per MCP server; detect silent schema/description mutations and flag for re-approval; add RFC 9207 `iss` verification in `mcpOAuth.ts`; audit all user-supplied URL fetches for SSRF guard coverage.                                   | `backend/src/domains/credentials/application/mcpOAuth.ts`, `backend/src/domains/credentials/application/mcpOAuth.test.ts`, `backend/src/domains/chat/application/swarmConnectorTools.ts`, `backend/src/domains/chat/application/swarmConnectorTools.test.ts` | None         | Tests cover schema hash pinning, rug-pull mutation detection, RFC 9207 `iss` mismatch rejection, and private/metadata IP SSRF blocking.                                             |
| **T4** | **BYOK Envelope Encryption (`KekProvider` + `key_version`) & IDOR Route Audit** — Add envelope encryption (`v2` wrapped DEK + `key_version`) with backward-compatible decryption of existing `v1` rows, batch re-encryption helper, IDOR cross-tenant overwrite tests on `credential.controller.ts` / `connector.controller.ts`, and update stale `README.md` key-rotation note. | `backend/src/domains/credentials/application/credentialVault.ts`, `backend/src/domains/credentials/application/credentialVault.test.ts`, `backend/src/domains/credentials/http/credential.controller.test.ts`, `README.md`                                   | None         | Existing `v1` credentials decrypt seamlessly; new writes use `v2` envelope format; cross-tenant overwrite attempts fail; all backend tests pass.                                    |
| **T5** | **Enforce Production CSP in `vercel.json`** — Audit inline scripts/evals in `frontend/`, remove `'unsafe-eval'`, switch `Content-Security-Policy-Report-Only` to enforced `Content-Security-Policy`, and document cookie-less `tosara-sandbox.in` DNS setup in `DEPLOY.md`.                                                                                                      | `vercel.json`, `DEPLOY.md`                                                                                                                                                                                                                                   | T1           | Playwright E2E passes with zero CSP violations in browser console; `unsafe-eval` removed.                                                                                           |

---

## Verification Gates (Mandatory before Completion)

From repository root:

- `npm run typecheck` (0 errors)
- `npm test` (100% passing across backend, frontend, Python)
- `npm run lint`
- `npm run build`
- `npm run audit:secrets`

---

## Known Issues

- Dedicated cookie-less sandbox domain (`tosara-sandbox.in`) requires external DNS/Vercel domain provisioning before switching `ArtifactPreviewPanel.tsx` from `srcDoc` opaque-origin iframe to cross-origin iframe URL.
