# BYOK (Bring Your Own Key) — Comprehensive Audit & OpenCode Comparison Report

**Repository:** `Sara-V4-BYOK`  
**Date:** 2026-12-13  
**Scope:** End-to-end audit of BYOK across Backend, Frontend, Specs, Docs, and Tests, strictly compared against **OpenCode**'s provider/key/model-catalog architecture.

---

> **Update 2026-12-17 ([specs/byok-hardening/README.md](specs/byok-hardening/README.md)):** BYOK
> now requires an account. Keys are stored only in the encrypted vault and sent only to the
> endpoint saved with them. Changing that endpoint requires entering the key again. Signed-out
> keys, `memoryKeys` and `/api/public/credentials` have been removed, so T20 and its notes below
> are superseded. Sara also has no server-owned provider key of any kind: the host
> `OPENROUTER_FREE_API_KEY` fallback, the `GEMINI_API_KEY`/`API_KEY` reader and the host
> Tavily/Serper search keys have been removed. Notes below that describe the free-tier host key
> are historical. Web search and MCP tools are now connectors each user adds with their own
> credentials (Customize → Connectors, `/api/connectors`), stored in the same vault; the
> operator-wide `SUBAGENT_MCP_SERVERS_JSON` and `SUBAGENT_WEB_SEARCH_ENDPOINT` are gone, which also
> supersedes the T19 "Connectors not available yet" note.

## 1. Executive Summary

`Sara-V4-BYOK` has a solid cryptographic foundation for signed-in users (AES-256-GCM vault with Supabase RLS, zero-buffer deletion, SSRF/DNS-pinned `fetchProvider`, and no persistent browser storage of API keys). However, there are **critical security/multi-tenancy bugs**, **widespread OpenCode UX & routing parity gaps**, **spec-to-code drift**, and **unfinished work** that must be completed before BYOK is production-complete.

### Top Blockers at a Glance

1. **[HIGH - Security] Host Free-Tier Key Exfiltration (`requestCredential.ts:61–69`)**: When using a `$0/M` free model without a user key, `OPENROUTER_FREE_API_KEY` is injected while `x-provider-base-url` (or saved `baseUrl`) is still accepted from the caller—allowing an attacker to point `baseUrl` at an external HTTPS server and exfiltrate the host's OpenRouter key.
2. **[HIGH - Multi-Tenancy] Global Provider Circuit Breaker Bleed (`providerCircuitBreaker.ts:117`, `subagentExecutor.ts:1392–1396`)**: A single process-wide `Map<ProviderId, ...>` trips on `authentication` (401/403) and rate-limit errors, allowing one user's bad key to break subagent calls for all users on that provider.
3. **[MEDIUM - Correctness] `CredentialDecryptionError` Blocks Header-Key Requests (`requestCredential.ts:48–61`)**: Vault decryption runs even when `x-provider-key` is supplied in headers, so a corrupted DB row breaks fresh header-key requests.
4. **[MEDIUM - UX / OpenCode Parity] Custom Models Unreachable in Chat (`ModelCatalogModal.tsx:120`, `ChatInput.tsx:364, 1415`)**: `custom-model` is filtered out of both the model catalog modal and the composer dropdown, making manual custom-model configuration in `CustomizePage` unreachable in Chat.
5. **[MEDIUM - Feature Gaps] Missing BYOK Wiring**: `compactActiveConversation` (`ChatWindow.tsx:1818–1848`), `QuickScheduleModal.tsx:61–76`, `ScheduledTasksView.tsx:694–697`, and `generateImageWithGemini` (`subagentBuiltinTypes.ts:439, 777`) omit BYOK headers/keys or fall back to host keys.

---

## 2. Strict Comparison: Sara-V4-BYOK vs. OpenCode

| Dimension                                    | OpenCode Standard                                                                                                                         | Sara-V4-BYOK Current State                                                                                                            | Gap / Inconsistency                                                                                                                                                                                                                       |
| :------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Provider & Key Management**                | Unified provider list with per-provider key, optional base URL, and instant model discovery/validation for all users.                     | Signed-in users use encrypted DB vault (`PUT /api/credentials`); signed-out users use ephemeral JS `memoryKeys` (lost on reload).     | Signed-out users cannot verify keys, discover models, or save endpoints (`keyStore.ts:782`, `ChatInput.tsx:371, 408`). `DocsByok.tsx` still claims only 4 providers instead of 8.                                                         |
| **Base URL Overrides**                       | Stored per provider alongside the key; synced across sessions; clearable back to default.                                                 | Stored in `localStorage` (`openedup_byok_urls_v2`) AND DB vault, but `GET /api/credentials` does not return `baseUrl`.                | **Cross-device mismatch**: Device B shows `defaultBaseUrl` even though backend uses Device A's saved `baseUrl`. Also, clearing `baseUrl` to `""` fails `normalizeBaseUrl` (400) or silently no-ops in `CustomizePage.tsx:249–251`.        |
| **Model Catalog & Picker**                   | All configured/discovered/custom models selectable in one place; unconnected models prompt to connect a key; search matches upstream IDs. | `ModelCatalogModal.tsx` groups by provider with `All` / `Connected` / `Free` tabs, but excludes `custom-model`.                       | `custom-model` is unreachable in Chat; `matchesQuery` omits `upstreamModelId` (causing duplicate "Live" items); unconnected models are clickable with no key-setup CTA.                                                                   |
| **Custom Model / Provider**                  | First-class custom model ID + provider/endpoint selection usable across chat, subagents, PDFs, and tasks.                                 | Configured in `CustomizePage.tsx` via `localStorage` (`openedup_byok_custom_model_v1`), **not** account-scoped.                       | Leaks across signed-in accounts; blocked by `pdf.controller.ts:45–54`; ignored by `scheduledTaskService.ts` and `QuickScheduleModal.tsx:61`; `llm.service.ts:501–505` ignores non-OpenAI `customProvider` reasoning effort.               |
| **Cross-Provider & Same-Provider Fallbacks** | Clean, tenant-isolated failover when a provider fails or rate-limits.                                                                     | `crossProviderFallbacks` only wired to `createSubagentToolCoordinator`; `defaultProviderCircuitBreaker` is global across all tenants. | Direct chat, lead tool loops, dynamic lead, fixed swarm, and workflow `llm()` ignore `crossProviderFallbacks`. `swarmToolSession.ts:218` ignores `request.params.modelId`, making dynamic-lead fast-tier & same-provider fallback no-ops. |
| **Live Provider Verification**               | Automated live probes verifying text + vision/image capabilities per provider.                                                            | `backend/scripts/runByokLiveMatrix.ts` exists but has **0 recorded live runs**.                                                       | Image probes & provider-aware image cost limits are explicitly `[ ]` (not yet done) in `specs/byok-catalog-adapters/README.md`.                                                                                                           |

---

## 3. All Inconsistencies & Bugs Found

### 3.1 Security & Multi-Tenancy

1. **Host `OPENROUTER_FREE_API_KEY` Exfiltration (`backend/src/domains/credentials/application/requestCredential.ts:61–69`)**:
   - On `isFree: true` models without a user key, `apiKey` falls back to `getConfiguredFreeTierKey()`, while `baseUrl` still accepts `headerBaseUrl` (`x-provider-base-url`) or `savedCredential?.baseUrl`.
   - **Fix**: When `apiKey` comes from `getConfiguredFreeTierKey()`, force `baseUrl` to `PROVIDER_CATALOG.openrouter.defaultBaseUrl` (ignore caller/saved `baseUrl`).
2. **Global Circuit Breaker Tenant Bleed (`backend/src/domains/chat/application/providerCircuitBreaker.ts:36–117`, `subagentExecutor.ts:454, 1392–1396`)**:
   - `defaultProviderCircuitBreaker` is keyed only by `ProviderId` and trips on `authentication` (401/403) and rate-limit errors.
   - **Fix**: Key the circuit breaker by `(userId, providerId)` (or exclude `authentication` errors from tripping the shared breaker).
3. **Unauthenticated `"default"` User Scope in Scheduled Tasks (`backend/src/domains/scheduled/http/scheduledTask.controller.ts:17–21`)**:
   - `getUserId` falls back to `DEFAULT_USER_ID = "default"` when `req.principal?.uid` is missing in non-production, sharing credentials across unauthenticated callers.
4. **Host `GEMINI_API_KEY` Fallback & SSRF Bypass in Image Generation (`backend/src/domains/chat/application/subagentBuiltinTypes.ts:439, 777`)**:
   - `generateImageWithGemini` falls back to `process.env["GEMINI_API_KEY"]` and uses `new GoogleGenAI` directly without `fetchProvider` SSRF/DNS-pinning.

### 3.2 Backend Correctness & Validation

5. **`CredentialDecryptionError` Breaks Header-Key Requests (`requestCredential.ts:48–61`, `credential.controller.ts:164`)**:
   - `resolveRequestProviderCredential` decrypts DB credentials even when `headerApiKey` is provided; `checkGoogleModelAccess` does not catch `CredentialDecryptionError`.
6. **Placeholder Keys Accepted & Unclearable `baseUrl` (`credential.controller.ts:461–489`, `schemas/index.ts:780–797`, `scheduledTaskService.ts:55–61`)**:
   - `putCredential` and `scheduledTaskService` do not call `isValidApiKey`, allowing `YOUR_API_KEY` / `TODO` to be stored.
   - `ProviderCredentialRequestSchema` caps `apiKey` at 1000 chars vs. 4096 in `isValidApiKey`.
   - Passing `baseUrl: ""` fails `normalizeBaseUrl` (400), leaving no way to clear a saved `baseUrl` without deleting the credential.
7. **`checkGoogleModelAccess` Bugs (`credential.controller.ts:159–294`)**:
   - Does not `.trim()` draft `body!.apiKey` before sending `x-goog-api-key` (L163–164, 185, 244).
   - Hardcodes `https://generativelanguage.googleapis.com/v1beta/...` and ignores `body.baseUrl` / `savedCredential?.baseUrl`.
8. **Swarm & Model Routing Bugs**:
   - `swarmToolSession.ts:218` ignores `request.params.modelId`, breaking `dynamicLeadOrchestrator.ts:1474–1478` (fast-tier routing) and `1506–1517` (same-provider fallback).
   - `resolveSameProviderFallbackModel` (`swarmModelTier.ts:115`) returns `upstreamModelId` instead of catalog `id`, causing `UNKNOWN_MODEL` in `resolveProviderCredentials`.
   - `swarmManager` (`subagentExecutor.ts:2554`) hardcodes `PROVIDER_CATALOG.anthropic.defaultBaseUrl` regardless of `providerId`.
   - `resolveSubagentModel` (`subagentPrimitives.ts:346–421`) applies global `SUBAGENT_MODEL_*` env overrides across provider boundaries.
   - `llm.service.ts:501–505, 1759–1763` ignores non-OpenAI `customProvider` reasoning effort; `L790–791` recovery sets `16384` tokens without clamping to `modelMeta.maxOutputTokens`.
9. **Scanned PDF & Scheduled Task Gaps**:
   - `pdf.controller.ts:45–54` blocks `"custom-model"`, while `pdf.service.ts:526` silently skips Engine V2 vision OCR if `!params.apiKey` instead of throwing `MISSING_API_KEY`.
   - `scheduledTaskService.ts:51, 95, 113, 187` lacks `customProvider` support for `"custom-model"`.
10. **Startup Check vs. Vault Key Regex Mismatch (`startupCheck.ts` vs. `credentialVault.ts:43, 52`)**:
    - `startupCheck.ts` checks decoded byte length `=== 32`, while `getEncryptionKey` requires `/^[A-Za-z0-9+/]{43}=$/` and only disables local file fallback when `NODE_ENV === "production"` (ignoring `VERCEL === "1"` / `OPENEDUP_CONTAINER_RUNTIME === "1"`).

### 3.3 Frontend Bugs & Missing Wiring

11. **`clearMemoryKeys()` Is Dead Code on Sign-Out (`keyStore.ts:390–396`, `ChatAuthContext.tsx:49–54`)**:
    - `memoryKeys` and `activeAccountUserId` are not cleared on `signOut` if `useProviderKeys()` is unmounted.
12. **Custom Model/Provider Not Account-Scoped (`keyStore.ts:442–465`)**:
    - `openedup_byok_custom_model_v1` and `openedup_byok_custom_provider_v1` in `localStorage` leak across signed-in accounts.
13. **Stale Model Discovery Cache (`keyStore.ts:748–778, 804–834`, `ChatInput.tsx:411`)**:
    - `setProviderKey` and `deleteProviderKey` do not invalidate `discoveredModelsByUser` or `availabilityByUser`.
14. **Missing BYOK Headers / Hardcoded Models in Callers**:
    - `ChatWindow.tsx:1818–1848` (`compactActiveConversation`): omits `getProviderChatRequestConfig` (`x-provider-key`, `x-provider-base-url`).
    - `QuickScheduleModal.tsx:61–76`: hardcodes `custom-model` -> `"gpt-6-astra"` and omits `getProviderChatRequestConfig` headers.
    - `ScheduledTasksView.tsx:694–697` (`handleToggleTaskActive`): omits `providerConfig.headers` / `apiKey`.
    - `RoadmapTopicTutorPanel.tsx:97–106` & `roadmapTutorService.ts:9, 194`: hardcodes `openrouter-nemotron-3.5-lightning-free`.
    - `ChapterChatPanel.tsx:815`: `MISSING_API_KEY` error ignores `getCustomModelProvider()` for `custom-model`.
    - `ChatWindow.tsx:157` defaults to `openrouter-nemotron-3.5-lightning-free` vs. `DEFAULT_MODEL_ID` (`gemini-3.8-flash`) in `CustomizePage.tsx:17` and `AppContext.tsx:80`.
15. **`CustomizePage.tsx` UI Bugs**:
    - Clearing endpoint input enables Save, then silently no-ops (`CustomizePage.tsx:249–251, 1165–1167`).
    - Google `"Model"` dropdown (`selectedModelMap`, `CustomizePage.tsx:1568–1673`) is non-functional because Google skips the `"Test response"` block.
    - Provider counts hardcode `8` instead of `PROVIDER_ORDER.length` (`CustomizePage.tsx:655, 691, 1113`).
    - `"Add connector"` / `"Add plugin"` are unfinished placeholder views (`CustomizePage.tsx:1860–1867`).

### 3.4 Spec, Docs & Dead Code Drift

16. **`DocsByok.tsx` & `docsContent.ts` Outdated**:
    - Lists only 4 of 8 providers; falsely claims no server fallback for any model (ignoring `OPENROUTER_FREE_API_KEY` on `$0/M` models); omits anonymous in-memory vs. signed-in vault distinction; documents `POST /api/chat` instead of `/api/chat/stream`.
17. **Spec-to-Code Drift (`specs/byok-catalog-adapters/`)**:
    - `README.md` Slice 3 claims 5xx responses are never retried, but `llm.service.ts:1082–1093` retries `500/502/503/504/529` once.
    - `slices/02-scanned-pdf-byok-dispatch.md` planned local recovery on missing BYOK key / malformed JSON, but `pdf.service.test.ts:148–207` now asserts rejection/failure.
18. **Dead Vault Code (`credentialVault.ts`)**:
    - `getVaultAttestationFingerprint` advertises `AES-256-GCM+HKDF`, while `deriveTenantDek`, `CryptographicMaterialsCache.get/set`, `generateBlindIndex`, `withDecryptedCredential`, `reencryptAllCredentialsWithPrimaryKey`, and `purgeOrQuarantineCredential` are unused in production.

---

## 4. Not Yet Done Work (Completion Checklist)

### Phase A — Critical Security & Multi-Tenancy Fixes

- [x] **Lock down free-tier `baseUrl`** in `requestCredential.ts:61–69` when `OPENROUTER_FREE_API_KEY` is used.
- [x] **Scope `providerCircuitBreaker.ts`** per `(userId, providerId)` and exclude `authentication` errors from tripping shared breakers.
- [x] **Handle `CredentialDecryptionError`** gracefully in `requestCredential.ts:48–61` (when `headerApiKey` is present) and `credential.controller.ts:164` (`checkGoogleModelAccess`).
- [x] **Enforce `isValidApiKey`** in `putCredential` and `scheduledTaskService`, align schema max length (4096), and allow clearing `baseUrl` (e.g. `baseUrl: null` or `""` -> `undefined`).

### Phase B — Backend Routing, PDFs & Scheduled Tasks

- [x] **Fix `swarmToolSession.ts:218`** to respect `request.params.modelId` and fix `resolveSameProviderFallbackModel` (`swarmModelTier.ts:115`) to return catalog `id`.
- [x] **Fix `swarmManager` (`subagentExecutor.ts:2554`)** hardcoded Anthropic `baseUrl` and `resolveSubagentModel` cross-provider env overrides.
- [x] **Fix `llm.service.ts`** `customProvider` reasoning effort and recovery `maxOutputTokens` clamping.
- [x] **Fix `pdf.controller.ts` & `pdf.service.ts:526`** to support `custom-model` and fail with `MISSING_API_KEY` when Engine V2 scanned-PDF OCR has no key.
- [x] **Fix `scheduledTaskService.ts`** `customProvider` support and `generateImageWithGemini` BYOK + `fetchProvider` SSRF protection.
- [x] **Align `startupCheck.ts`** base64 regex and production env flags with `credentialVault.ts`.

### Phase C — Frontend UX, State & OpenCode Parity

- [x] **Make `custom-model` reachable** in `ModelCatalogModal.tsx` and `ChatInput.tsx`, and include `upstreamModelId` in `matchesQuery`.
- [x] **Wire `clearMemoryKeys()`** into `ChatAuthContext.tsx` sign-out; account-scope `openedup_byok_custom_model_v1` / `openedup_byok_custom_provider_v1`.
- [x] **Return `baseUrl` (or `hasCustomBaseUrl` / masked URL)** from `GET /api/credentials` to fix cross-device `CustomizePage` sync, and invalidate `discoveredModelsByUser` / `availabilityByUser` on key update/delete.
- [x] **Wire `getProviderChatRequestConfig`** into `compactActiveConversation` (`ChatWindow.tsx`), `QuickScheduleModal.tsx`, and `ScheduledTasksView.tsx:694–697`.
- [x] **Fix `CustomizePage.tsx`** endpoint-clear no-op, Google unused model dropdown, and hardcoded `8` provider count.
- [x] **Update `DocsByok.tsx` & `docsContent.ts`** to match all 8 providers, free-tier fallback, and streaming endpoints.

### Phase D — Live Validation & Test Coverage

- [ ] **Run `npm run test:byok-live`** (`backend/scripts/runByokLiveMatrix.ts`) with provider test accounts for text & image probes (currently `[ ]` in `specs/byok-catalog-adapters/README.md`).
- [ ] **Implement provider-aware image cost limits** (currently `[ ]` in `specs/byok-catalog-adapters/README.md`).
- [x] **Add missing unit/integration tests**: `requestCredential.test.ts`, `pdf.controller.test.ts`, `checkGoogleModelAccess` HTTP tests, `useProviderKeys()` hook tests, and `ModelCatalogModal` interactive DOM tests.

---

## 5. Atomic Task Execution Plan (Opus 5.5 — 100% Accuracy Decomposition)

> **Operating Rules for Executor (Opus 5.5):**
>
> 1. **One atomic task at a time**: Execute `T01` → `T24` sequentially within a phase, or run explicitly marked `Parallelizable With` tasks in isolated workers/worktrees.
> 2. **Strict Write Scope**: Edit **only** the files listed in **Allowed Write Scope** for that task. Never touch unrelated files.
> 3. **Read Before Edit**: Read every file in **Read Context** around the cited lines before making any change.
> 4. **Verify Before Advancing**: Run the task's **Verification Command** and confirm 100% pass before marking the task `[x]` and moving to the next task.
> 5. **Final Gate**: After all tasks complete, run `npm run typecheck`, `npm test`, `npm run build`, and `npm run check:feature-boundaries` from the repo root.

### Execution Order & Dependency Map

- **Phase A (Security & Validation — Backend)**: `T01`, `T02`, `T03` (parallel) → `T04` → `T05`
- **Phase B (Backend Routing, PDFs, Scheduled Tasks, Startup)**: `T06`, `T07`, `T08`, `T09`, `T10`, `T11`, `T12` (independent scopes; `T06`–`T12` can run sequentially or in disjoint-scope parallel pairs)
- **Phase C (Frontend State, Routing & OpenCode Parity)**: `T13` → `T14` → `T15` → `T16`, `T17`, `T18`, `T19` (parallel) → `T20`
- **Phase D (Docs, Specs, Cleanup & Live/Test Verification)**: `T21`, `T22`, `T23` (parallel) → `T24`

---

### Phase A — Critical Security & Multi-Tenancy Fixes

#### `T01` — Lock down free-tier `baseUrl` to prevent `OPENROUTER_FREE_API_KEY` exfiltration — [x] Done

- **Priority**: P0 (Security) | **Dependencies**: None | **Parallelizable With**: `T02`, `T03`
- **Allowed Write Scope**:
  - `backend/src/domains/credentials/application/requestCredential.ts`
  - `backend/src/domains/credentials/application/requestCredential.test.ts` (new)
- **Read Context**:
  - `backend/src/domains/credentials/application/requestCredential.ts` (lines 1–120)
  - `backend/src/domains/credentials/application/providerCatalog.ts` (for `PROVIDER_CATALOG.openrouter.defaultBaseUrl`)
- **Implementation Steps**:
  1. In `resolveRequestProviderCredential`, track a boolean `usedHostFreeTierKey = false` when `apiKey` is populated from `getConfiguredFreeTierKey()` (for `isFree: true` models when no user header/saved key exists).
  2. When `usedHostFreeTierKey` is `true`, **ignore** `headerBaseUrl` (`x-provider-base-url`) and `savedCredential?.baseUrl`, and force `baseUrl = PROVIDER_CATALOG.openrouter.defaultBaseUrl`.
  3. Create `requestCredential.test.ts` testing: (a) free-tier fallback forces `PROVIDER_CATALOG.openrouter.defaultBaseUrl` even when `x-provider-base-url: https://evil.example.com` or saved `baseUrl` is present; (b) user-supplied key still honors custom `baseUrl`.
- **Invariants**: User-provided keys (header or vault) must still respect custom `baseUrl` overrides.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test src/domains/credentials/application/requestCredential.test.ts`

#### `T02` — Scope `providerCircuitBreaker` per `(userId, providerId)` and exclude auth errors — [x] Done

- **Priority**: P0 (Multi-Tenancy) | **Dependencies**: None | **Parallelizable With**: `T01`, `T03`
- **Allowed Write Scope**:
  - `backend/src/domains/chat/application/providerCircuitBreaker.ts`
  - `backend/src/domains/chat/application/subagentExecutor.ts` (only circuit-breaker call sites around lines 454, 1392–1396)
  - `backend/src/domains/chat/application/providerCircuitBreaker.test.ts` (new or existing)
- **Read Context**:
  - `backend/src/domains/chat/application/providerCircuitBreaker.ts` (lines 1–160)
  - `backend/src/domains/chat/application/subagentExecutor.ts` (lines 440–470, 1380–1415)
- **Implementation Steps**:
  1. Change `ProviderCircuitBreaker` key from `ProviderId` to `${userId ?? "anon"}:${providerId}` (accepting an optional `userId?: string` parameter on `canExecute`, `recordSuccess`, `recordFailure`, `getState`).
  2. In `recordFailure` / caller classification, do **not** trip the circuit breaker on `authentication` (401/403) errors—authentication failures belong to a single credential, not provider availability.
  3. Update call sites in `subagentExecutor.ts` to pass `userId` (from execution context/principal) into the breaker methods.
  4. Add unit tests proving User A's 401/429 does not trip User B's circuit on the same `providerId`, and 401/403 never opens the breaker.
- **Invariants**: Existing rate-limit/5xx circuit-breaking still protects each `(userId, providerId)` slice independently.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test src/domains/chat/application/providerCircuitBreaker.test.ts`

#### `T03` — Handle `CredentialDecryptionError` gracefully when header key is present or checking Google access — [x] Done

- **Priority**: P1 (Correctness) | **Dependencies**: None | **Parallelizable With**: `T01`, `T02`
- **Allowed Write Scope**:
  - `backend/src/domains/credentials/application/requestCredential.ts`
  - `backend/src/domains/credentials/http/credential.controller.ts` (only `checkGoogleModelAccess` around lines 159–294)
  - `backend/src/domains/credentials/http/credential.controller.test.ts`
- **Read Context**:
  - `backend/src/domains/credentials/application/requestCredential.ts` (lines 35–85)
  - `backend/src/domains/credentials/http/credential.controller.ts` (lines 159–294)
- **Implementation Steps**:
  1. In `resolveRequestProviderCredential`, if `headerApiKey` is provided and non-empty, skip vault decryption (or catch `CredentialDecryptionError` and fall back to `headerApiKey` + `headerBaseUrl`), logging a structured warning without failing the request.
  2. In `checkGoogleModelAccess` (`credential.controller.ts`), `.trim()` `body!.apiKey` before sending `x-goog-api-key`, honor `body.baseUrl ?? savedCredential?.baseUrl ?? DEFAULT_GOOGLE_BASE_URL` (validated with `normalizeBaseUrl`), and catch `CredentialDecryptionError` cleanly (returning a structured 400/422 or using draft key if provided).
  3. Add tests in `credential.controller.test.ts` covering corrupted vault row + valid header key, untrimmed Google key, and custom Google `baseUrl`.
- **Invariants**: Corrupted vault rows must still fail closed when **no** header key is supplied.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test src/domains/credentials/http/credential.controller.test.ts`

#### `T04` — Enforce `isValidApiKey`, align schema max length (4096), and allow clearing `baseUrl` — [x] Done

- **Priority**: P1 (Validation) | **Dependencies**: `T01`, `T03` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `packages/contracts/src/schemas/index.ts` (around lines 780–797)
  - `backend/src/domains/credentials/http/credential.controller.ts` (around `putCredential`, lines 461–489)
  - `backend/src/domains/scheduled/application/scheduledTaskService.ts` (around lines 55–61)
- **Read Context**:
  - `packages/contracts/src/schemas/index.ts` (lines 775–810)
  - `backend/src/domains/credentials/http/credential.controller.ts` (lines 450–510)
  - `backend/src/domains/scheduled/application/scheduledTaskService.ts` (lines 45–75)
- **Implementation Steps**:
  1. In `ProviderCredentialRequestSchema` (`packages/contracts/src/schemas/index.ts`), update `apiKey` max length from `1000` to `4096` to match `isValidApiKey`, and allow `baseUrl` to be `""` or `null` (meaning "clear saved `baseUrl`").
  2. In `putCredential` (`credential.controller.ts`) and `scheduledTaskService.ts`, call `isValidApiKey(trimmedKey)` and reject placeholder strings (`YOUR_API_KEY`, `TODO`, etc.) with `400`.
  3. In `putCredential`, treat `baseUrl === ""` or `baseUrl === null` as clearing `baseUrl` (`undefined` in vault payload) instead of passing `""` to `normalizeBaseUrl`.
- **Invariants**: Existing valid credentials and non-empty valid `https://` base URLs continue to pass `normalizeBaseUrl`.
- **Verification Command**: `npm run typecheck && npx --workspace=@charan-interiors/backend tsx --test src/domains/credentials/http/credential.controller.test.ts`

#### `T05` — Remove unauthenticated `"default"` user fallback in `scheduledTask.controller.ts` — [x] Done

- **Priority**: P1 (Security) | **Dependencies**: None | **Parallelizable With**: `T04`
- **Allowed Write Scope**:
  - `backend/src/domains/scheduled/http/scheduledTask.controller.ts`
  - `backend/src/domains/scheduled/http/scheduledTask.controller.test.ts` (or existing scheduled route test)
- **Read Context**:
  - `backend/src/domains/scheduled/http/scheduledTask.controller.ts` (lines 1–60)
- **Implementation Steps**:
  1. Remove `DEFAULT_USER_ID = "default"` fallback in `getUserId(req)`.
  2. If `req.principal?.uid` is missing, throw/return `401 Unauthorized` across all environments (matching `credential.controller.ts`).
  3. Update any scheduled-task controller test that relied on missing `req.principal` to supply an explicit test principal, and add a test asserting `401` when unauthenticated.
- **Invariants**: Authenticated `req.principal.uid` behavior is unchanged.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test 'src/domains/scheduled/**/*.test.ts'`

---

### Phase B — Backend Routing, PDFs, Scheduled Tasks & Startup

#### `T06` — Fix `swarmToolSession.ts` model override and `resolveSameProviderFallbackModel` catalog ID — [x] Done

- **Priority**: P1 (Routing) | **Dependencies**: None | **Parallelizable With**: `T07`, `T08`, `T09`, `T10`, `T11`, `T12`
- **Allowed Write Scope**:
  - `backend/src/domains/chat/application/swarmToolSession.ts`
  - `backend/src/domains/chat/application/swarmModelTier.ts`
  - `backend/src/domains/chat/application/swarmModelTier.test.ts` (or existing swarm test)
- **Read Context**:
  - `backend/src/domains/chat/application/swarmToolSession.ts` (lines 200–245)
  - `backend/src/domains/chat/application/swarmModelTier.ts` (lines 95–140)
  - `backend/src/domains/chat/application/dynamicLeadOrchestrator.ts` (lines 1470–1520)
- **Implementation Steps**:
  1. In `swarmToolSession.ts` (around line 218), respect `request.params.modelId` when provided instead of ignoring it, so fast-tier routing and same-provider fallbacks take effect.
  2. In `resolveSameProviderFallbackModel` (`swarmModelTier.ts` line 115), return the catalog model `id` (not `upstreamModelId`) so `resolveProviderCredentials` does not throw `UNKNOWN_MODEL`.
  3. Add unit tests verifying `resolveSameProviderFallbackModel` returns valid catalog IDs and `swarmToolSession` uses `request.params.modelId`.
- **Invariants**: Default lead model selection when `request.params.modelId` is omitted remains unchanged.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test src/domains/chat/application/swarmModelTier.test.ts`

#### `T07` — Fix `swarmManager` hardcoded Anthropic `baseUrl` and `resolveSubagentModel` cross-provider env overrides — [x] Done

- **Priority**: P1 (Routing) | **Dependencies**: None | **Parallelizable With**: `T06`, `T08`, `T09`, `T10`, `T11`, `T12`
- **Allowed Write Scope**:
  - `backend/src/domains/chat/application/subagentExecutor.ts` (around line 2554)
  - `backend/src/domains/chat/application/subagentPrimitives.ts` (lines 346–421)
- **Read Context**:
  - `backend/src/domains/chat/application/subagentExecutor.ts` (lines 2535–2580)
  - `backend/src/domains/chat/application/subagentPrimitives.ts` (lines 340–430)
- **Implementation Steps**:
  1. In `subagentExecutor.ts:2554`, replace the hardcoded `PROVIDER_CATALOG.anthropic.defaultBaseUrl` with `PROVIDER_CATALOG[providerId].defaultBaseUrl` (or resolved credential `baseUrl`).
  2. In `resolveSubagentModel` (`subagentPrimitives.ts:346–421`), only apply `SUBAGENT_MODEL_*` env overrides when the target model belongs to the **same provider** (or when explicitly configured for that provider), preventing silent cross-provider routing when the user only has a key for provider X.
- **Invariants**: Subagents running on Anthropic still resolve `PROVIDER_CATALOG.anthropic.defaultBaseUrl`.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test 'src/domains/chat/application/*subagent*.test.ts'`

#### `T08` — Fix `llm.service.ts` `customProvider` reasoning effort and `maxOutputTokens` clamping — [x] Done

- **Priority**: P1 (Correctness) | **Dependencies**: None | **Parallelizable With**: `T06`, `T07`, `T09`, `T10`, `T11`, `T12`
- **Allowed Write Scope**:
  - `backend/src/domains/chat/providers/llm.service.ts` (around lines 501–505, 790–791, 1759–1763)
  - `backend/src/domains/chat/providers/llm.service.test.ts`
- **Read Context**:
  - `backend/src/domains/chat/providers/llm.service.ts` (lines 490–520, 780–805, 1745–1775)
- **Implementation Steps**:
  1. At lines 501–505 and 1759–1763, route reasoning-effort options according to `customProvider` (Anthropic, Google, OpenAI-compatible) instead of assuming OpenAI-only reasoning parameters.
  2. At lines 790–791 (token-limit recovery), clamp the fallback `16384` max tokens to `Math.min(16384, modelMeta.maxOutputTokens ?? 16384)` so models with smaller limits (e.g. `8192`) do not receive invalid `max_tokens` payloads.
  3. Add unit tests covering non-OpenAI `customProvider` reasoning options and `maxOutputTokens` clamping.
- **Invariants**: Standard OpenAI reasoning models keep existing reasoning-effort behavior.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test src/domains/chat/providers/llm.service.test.ts`

#### `T09` — Support `custom-model` in `pdf.controller.ts` and fail with `MISSING_API_KEY` on unkeyed V2 OCR — [x] Done

- **Priority**: P1 (PDF / BYOK) | **Dependencies**: None | **Parallelizable With**: `T06`, `T07`, `T08`, `T10`, `T11`, `T12`
- **Allowed Write Scope**:
  - `backend/src/domains/documents/http/pdf.controller.ts`
  - `backend/src/domains/documents/application/pdf.service.ts`
  - `backend/src/domains/documents/http/pdf.controller.test.ts` (new)
- **Read Context**:
  - `backend/src/domains/documents/http/pdf.controller.ts` (lines 1–90)
  - `backend/src/domains/documents/application/pdf.service.ts` (lines 510–560)
  - `backend/src/domains/documents/application/pdf.service.test.ts` (lines 148–207)
- **Implementation Steps**:
  1. In `pdf.controller.ts` (lines 45–54), allow `"custom-model"` when `customModelId` and `customProvider` are supplied, and resolve credentials using `customProvider`.
  2. In `pdf.service.ts` (line 526), when Engine V2 scanned-PDF OCR is invoked with `!params.apiKey`, throw a `MISSING_API_KEY` error instead of silently skipping OCR.
  3. Create `pdf.controller.test.ts` testing `custom-model` dispatch and missing-key rejection.
- **Invariants**: Searchable (text) PDFs continue to extract locally without requiring an API key.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test 'src/domains/documents/**/*.test.ts'`

#### `T10` — Add `customProvider` support in `scheduledTaskService.ts` — [x] Done

- **Priority**: P1 (Scheduled Tasks) | **Dependencies**: `T04`, `T05` | **Parallelizable With**: `T06`, `T07`, `T08`, `T09`, `T11`, `T12`
- **Allowed Write Scope**:
  - `backend/src/domains/scheduled/application/scheduledTaskService.ts`
- **Read Context**:
  - `backend/src/domains/scheduled/application/scheduledTaskService.ts` (lines 40–210)
- **Implementation Steps**:
  1. Accept and persist `customProvider` alongside `custom-model` in `scheduledTaskService.ts` (around lines 51, 95, 113, 187).
  2. When executing a scheduled task with `model === "custom-model"`, resolve the vault credential for `customProvider` rather than failing or falling back to a hardcoded provider.
- **Invariants**: Scheduled tasks using built-in catalog model IDs remain unchanged.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test 'src/domains/scheduled/**/*.test.ts'`

#### `T11` — Route `generateImageWithGemini` through BYOK credential + `fetchProvider` (remove host key & SSRF bypass) — [x] Done

- **Priority**: P0 (Security) | **Dependencies**: None | **Parallelizable With**: `T06`–`T10`, `T12`
- **Allowed Write Scope**:
  - `backend/src/domains/chat/application/subagentBuiltinTypes.ts` (around lines 439, 777)
- **Read Context**:
  - `backend/src/domains/chat/application/subagentBuiltinTypes.ts` (lines 420–470, 760–810)
  - `backend/src/platform/security/fetchProvider.ts` (for SSRF-safe `fetchProvider` signature)
- **Implementation Steps**:
  1. Remove the `process.env["GEMINI_API_KEY"]` fallback in `generateImageWithGemini`. Require the caller's resolved Google BYOK credential (fail clearly if missing).
  2. Replace direct `new GoogleGenAI` network calls with `fetchProvider` against the validated Google `baseUrl` (`normalizeBaseUrl`), preserving SSRF/DNS-pinning protections.
- **Invariants**: Image generation still works with a valid user-supplied Google BYOK key.
- **Verification Command**: `npm run typecheck && npx --workspace=@charan-interiors/backend tsx --test 'src/domains/chat/application/*subagent*.test.ts'`

#### `T12` — Align `startupCheck.ts` encryption-key regex and production env flags with `credentialVault.ts` — [x] Done

- **Priority**: P2 (Config Consistency) | **Dependencies**: None | **Parallelizable With**: `T06`–`T11`
- **Allowed Write Scope**:
  - `backend/src/platform/config/startupCheck.ts`
  - `backend/src/domains/credentials/application/credentialVault.ts` (only lines 40–60 for env flags)
- **Read Context**:
  - `backend/src/platform/config/startupCheck.ts`
  - `backend/src/domains/credentials/application/credentialVault.ts` (lines 35–65)
- **Implementation Steps**:
  1. Share or align the exact base64 regex `/^[A-Za-z0-9+/]{43}=$/` between `startupCheck.ts` and `credentialVault.ts`.
  2. Disable local key-file fallback whenever `NODE_ENV === "production" || VERCEL === "1" || OPENEDUP_CONTAINER_RUNTIME === "1"`.
- **Invariants**: Local dev without those production flags still works as before.
- **Verification Command**: `npm run typecheck && npx --workspace=@charan-interiors/backend tsx --test src/domains/credentials/application/credentialVault.test.ts`

---

### Phase C — Frontend UX, State & OpenCode Parity

#### `T13` — Return `baseUrl` (and/or masked/custom indicator) from `GET /api/credentials` and clear stale discovery caches — [x] Done

- **Priority**: P1 (Cross-Device Sync) | **Dependencies**: `T04` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `backend/src/domains/credentials/http/credential.controller.ts` (`getCredentials` only)
  - `packages/contracts/src/schemas/index.ts` (credential list response type, if typed there)
  - `frontend/src/features/customize/services/keyStore.ts`
- **Read Context**:
  - `backend/src/domains/credentials/http/credential.controller.ts` (`getCredentials`)
  - `frontend/src/features/customize/services/keyStore.ts` (lines 740–840)
- **Implementation Steps**:
  1. Include `baseUrl: cred.baseUrl ?? null` in `GET /api/credentials` responses (never return `apiKey`!).
  2. In `keyStore.ts`, hydrate `providerBaseUrls` from `GET /api/credentials` on sign-in/sync so Device B reflects Device A's saved endpoint.
  3. In `setProviderKey` and `deleteProviderKey` (`keyStore.ts:748–778, 804–834`), invalidate `discoveredModelsByUser` and `availabilityByUser` for that `(userId, providerId)` so `ChatInput.tsx:411` never serves stale discovered models.
- **Invariants**: `GET /api/credentials` must **never** return plaintext or encrypted `apiKey`.
- **Verification Command**: `npm run typecheck && npx --workspace=@charan-interiors/frontend tsx --test 'src/features/customize/**/*.test.ts'`

#### `T14` — Wire `clearMemoryKeys()` on sign-out and account-scope custom model/provider storage — [x] Done

- **Priority**: P1 (Multi-Account Isolation) | **Dependencies**: `T13` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `frontend/src/app/auth/ChatAuthContext.tsx` (around lines 49–54)
  - `frontend/src/features/customize/services/keyStore.ts` (around lines 390–396, 442–465)
- **Read Context**:
  - `frontend/src/app/auth/ChatAuthContext.tsx` (lines 35–70)
  - `frontend/src/features/customize/services/keyStore.ts` (lines 385–475)
- **Implementation Steps**:
  1. Call `clearMemoryKeys()` inside `ChatAuthContext.tsx` `signOut` handler directly (not only inside `useProviderKeys()` unmount effects).
  2. Scope `openedup_byok_custom_model_v1` and `openedup_byok_custom_provider_v1` by `activeAccountUserId` (e.g. `${key}_${userId}`) so custom model settings do not leak across signed-in accounts.
- **Invariants**: Signing out leaves zero in-memory API keys and zero cross-account custom-model leakage.
- **Verification Command**: `npm run typecheck && npx --workspace=@charan-interiors/frontend tsx --test 'src/features/customize/**/*.test.ts'`

#### `T15` — Make `custom-model` reachable in `ModelCatalogModal.tsx` and `ChatInput.tsx`, and fix `matchesQuery` — [x] Done

- **Priority**: P1 (OpenCode Parity) | **Dependencies**: `T14` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/ModelCatalogModal.tsx`
  - `frontend/src/features/chat/components/ChatInput.tsx` (around lines 364, 371, 408, 1415)
- **Read Context**:
  - `frontend/src/features/chat/components/ModelCatalogModal.tsx` (lines 1–220)
  - `frontend/src/features/chat/components/ChatInput.tsx` (lines 350–430, 1400–1440)
- **Implementation Steps**:
  1. Remove the filter excluding `custom-model` in `ModelCatalogModal.tsx:120` and `ChatInput.tsx:364, 1415` when a custom model ID is configured.
  2. Include `upstreamModelId` in `matchesQuery` in `ModelCatalogModal.tsx` and deduplicate matching live-discovered vs. static catalog entries.
  3. For unconnected models in `ModelCatalogModal.tsx`, display a clear "Connect key" CTA (linking to `CustomizePage` / key modal) instead of silently failing on send.
- **Invariants**: Existing `All` / `Connected` / `Free` tabs and keyboard navigation remain intact.
- **Verification Command**: `npm run typecheck && npm run build --workspace=@charan-interiors/frontend`

#### `T16` — Wire `getProviderChatRequestConfig` into `compactActiveConversation` (`ChatWindow.tsx`) — [x] Done (step 2 intentionally not applied; see Known Issues)

- **Priority**: P1 (Missing BYOK Wiring) | **Dependencies**: None | **Parallelizable With**: `T17`, `T18`, `T19`
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/ChatWindow.tsx` (around lines 157, 1818–1848)
- **Read Context**:
  - `frontend/src/features/chat/components/ChatWindow.tsx` (lines 145–175, 1810–1860)
- **Implementation Steps**:
  1. In `compactActiveConversation` (`ChatWindow.tsx:1818–1848`), build `getProviderChatRequestConfig(activeModelId)` and pass its `headers` (`x-provider-key`, `x-provider-base-url`) to the compaction request.
  2. Align the default model fallback at `ChatWindow.tsx:157` with `DEFAULT_MODEL_ID` (`gemini-3.8-flash`) used in `CustomizePage.tsx:17` and `AppContext.tsx:80`.
- **Invariants**: Compaction still works for free-tier models when no user key is needed.
- **Verification Command**: `npm run typecheck && npx --workspace=@charan-interiors/frontend tsx --test 'src/features/chat/**/*.test.ts'`

#### `T17` — Fix `QuickScheduleModal.tsx` and `ScheduledTasksView.tsx` missing BYOK headers & hardcoded model — [x] Done

- **Priority**: P1 (Missing BYOK Wiring) | **Dependencies**: `T10` | **Parallelizable With**: `T16`, `T18`, `T19`
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/QuickScheduleModal.tsx` (around lines 61–76)
  - `frontend/src/features/scheduled/components/ScheduledTasksView.tsx` (around lines 694–697)
- **Read Context**:
  - `frontend/src/features/chat/components/QuickScheduleModal.tsx` (lines 45–95)
  - `frontend/src/features/scheduled/components/ScheduledTasksView.tsx` (lines 680–720)
- **Implementation Steps**:
  1. In `QuickScheduleModal.tsx:61–76`, stop hardcoding `custom-model` → `"gpt-6-astra"`; pass `customModelId` + `customProvider` and include `getProviderChatRequestConfig(...)` headers.
  2. In `ScheduledTasksView.tsx:694–697` (`handleToggleTaskActive`), include `providerConfig.headers` / `apiKey` when reactivating or updating scheduled tasks.
- **Invariants**: Standard non-custom scheduled tasks continue to submit without regression.
- **Verification Command**: `npm run typecheck && npx --workspace=@charan-interiors/frontend tsx --test 'src/features/scheduled/**/*.test.ts'`

#### `T18` — Fix `RoadmapTopicTutorPanel.tsx` & `ChapterChatPanel.tsx` model/key wiring — [x] Done

- **Priority**: P2 (UX / Consistency) | **Dependencies**: None | **Parallelizable With**: `T16`, `T17`, `T19`
- **Allowed Write Scope**:
  - `frontend/src/features/roadmaps/components/RoadmapTopicTutorPanel.tsx` (around lines 97–106)
  - `frontend/src/features/roadmaps/services/roadmapTutorService.ts` (around lines 9, 194)
  - `frontend/src/features/chapters/components/ChapterChatPanel.tsx` (around line 815)
- **Read Context**:
  - `frontend/src/features/roadmaps/components/RoadmapTopicTutorPanel.tsx` (lines 85–120)
  - `frontend/src/features/chapters/components/ChapterChatPanel.tsx` (lines 800–835)
- **Implementation Steps**:
  1. In `RoadmapTopicTutorPanel.tsx` & `roadmapTutorService.ts`, allow using the user's selected/connected model (falling back to the free-tier model only when no connected model is selected).
  2. In `ChapterChatPanel.tsx:815`, resolve `getCustomModelProvider()` when `selectedModel === "custom-model"` before raising `MISSING_API_KEY`.
- **Invariants**: Roadmap tutor still works out-of-the-box on the free tier when no key is connected.
- **Verification Command**: `npm run typecheck && npx --workspace=@charan-interiors/frontend tsx --test 'src/features/roadmaps/**/*.test.ts'`

#### `T19` — Fix `CustomizePage.tsx` endpoint-clear no-op, Google dropdown, hardcoded `8`, and placeholders — [x] Done

- **Priority**: P1 (UI Bugs) | **Dependencies**: `T04`, `T13` | **Parallelizable With**: `T16`, `T17`, `T18`
- **Allowed Write Scope**:
  - `frontend/src/features/customize/pages/CustomizePage.tsx`
- **Read Context**:
  - `frontend/src/features/customize/pages/CustomizePage.tsx` (lines 240–270, 645–705, 1105–1180, 1565–1680, 1855–1875)
- **Implementation Steps**:
  1. Fix endpoint clearing at lines 249–251 and 1165–1167 so clearing the `baseUrl` input and clicking Save sends `baseUrl: ""` (or `null`) to clear the saved override instead of silently no-oping.
  2. Wire the Google `"Model"` dropdown (`selectedModelMap`, lines 1568–1673) so Google key testing uses the selected Google model (or remove the dead selector if a fixed test probe is intended).
  3. Replace hardcoded `8` provider counts at lines 655, 691, 1113 with `PROVIDER_ORDER.length`.
  4. Replace or clearly mark/disable unfinished `"Add connector"` / `"Add plugin"` placeholder views (lines 1860–1867) so users don't hit dead-end UI.
- **Invariants**: Saving a valid custom `baseUrl` and testing keys for all 8 providers continues to work.
- **Verification Command**: `npm run typecheck && npm run build --workspace=@charan-interiors/frontend`

#### `T20` — Support signed-out user key verification & model discovery in-memory — Superseded 2026-12-17 (signed-out BYOK removed)

- **Priority**: P2 (OpenCode Parity) | **Dependencies**: `T14`, `T15` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `frontend/src/features/customize/services/keyStore.ts` (around line 782)
  - `frontend/src/features/chat/components/ChatInput.tsx` (around lines 371, 408)
- **Read Context**:
  - `frontend/src/features/customize/services/keyStore.ts` (lines 760–810)
  - `frontend/src/features/chat/components/ChatInput.tsx` (lines 365–420)
- **Implementation Steps**:
  1. Allow signed-out users with an in-memory key (`memoryKeys`) to trigger key verification and model discovery using header-key requests (`x-provider-key`, `x-provider-base-url`) without requiring a DB vault write.
  2. Keep keys strictly in JS memory (`memoryKeys`) when signed out—never write API keys to `localStorage`/`sessionStorage`.
- **Invariants**: Zero browser-storage persistence of API keys for signed-out users.
- **Verification Command**: `npm run typecheck && npx --workspace=@charan-interiors/frontend tsx --test 'src/features/customize/**/*.test.ts'`

---

### Phase D — Docs, Specs, Dead-Code Cleanup & Live/Test Verification

#### `T21` — Update `DocsByok.tsx` & `docsContent.ts` to match current 8-provider architecture — [x] Done

- **Priority**: P2 (Docs Accuracy) | **Dependencies**: None | **Parallelizable With**: `T22`, `T23`
- **Allowed Write Scope**:
  - `frontend/src/features/chapters/components/docs/DocsByok.tsx`
  - `frontend/src/features/chapters/data/docsContent.ts`
- **Read Context**:
  - `frontend/src/features/chapters/components/docs/DocsByok.tsx`
  - `frontend/src/features/chapters/data/docsContent.ts` (BYOK sections)
- **Implementation Steps**:
  1. Update provider list from 4 to all 8 providers (`Anthropic`, `OpenAI`, `Google`, `xAI`, `DeepSeek`, `Mistral`, `OpenRouter`, `Groq` — matching `PROVIDER_ORDER`).
  2. Document `OPENROUTER_FREE_API_KEY` behavior on `$0/M` free models, anonymous in-memory vs. signed-in encrypted DB vault storage, and `/api/chat/stream` (replacing stale `POST /api/chat`).
- **Invariants**: No broken links or inaccurate security claims.
- **Verification Command**: `npm run typecheck && npm run build --workspace=@charan-interiors/frontend`

#### `T22` — Reconcile `specs/byok-catalog-adapters/` drift & remove dead `credentialVault.ts` helpers — [x] Done

- **Priority**: P2 (Hygiene) | **Dependencies**: None | **Parallelizable With**: `T21`, `T23`
- **Allowed Write Scope**:
  - `specs/byok-catalog-adapters/README.md`
  - `specs/byok-catalog-adapters/slices/02-scanned-pdf-byok-dispatch.md`
  - `backend/src/domains/credentials/application/credentialVault.ts`
  - `backend/src/domains/credentials/application/credentialVault.test.ts`
- **Read Context**:
  - `specs/byok-catalog-adapters/README.md`
  - `specs/byok-catalog-adapters/slices/02-scanned-pdf-byok-dispatch.md`
  - `backend/src/domains/credentials/application/credentialVault.ts`
- **Implementation Steps**:
  1. Update `specs/byok-catalog-adapters/README.md` Slice 3 to reflect `llm.service.ts` single retry on `500/502/503/504/529`, and update `slices/02-scanned-pdf-byok-dispatch.md` to match `pdf.service.test.ts` (`MISSING_API_KEY` / strict failure).
  2. Either remove unused vault helpers (`deriveTenantDek`, `CryptographicMaterialsCache`, `generateBlindIndex`, `withDecryptedCredential`, `reencryptAllCredentialsWithPrimaryKey`, `purgeOrQuarantineCredential`) or align `getVaultAttestationFingerprint` so it does not advertise unused `+HKDF`.
- **Invariants**: Existing `credentialVault.test.ts` encryption/decryption round-trips pass 100%.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test src/domains/credentials/application/credentialVault.test.ts`

#### `T23` — Add missing frontend tests (`useProviderKeys` hook & `ModelCatalogModal` DOM tests) — [x] Done

- **Priority**: P2 (Test Coverage) | **Dependencies**: `T14`, `T15`, `T20` | **Parallelizable With**: `T21`, `T22`
- **Allowed Write Scope**:
  - `frontend/src/features/customize/services/keyStore.test.ts` (new or existing)
  - `frontend/src/features/chat/components/ModelCatalogModal.test.ts` (new or existing)
- **Read Context**:
  - `frontend/src/features/customize/services/keyStore.ts`
  - `frontend/src/features/chat/components/ModelCatalogModal.tsx`
- **Implementation Steps**:
  1. Add tests for `useProviderKeys()` / `keyStore` covering `clearMemoryKeys()`, account-scoped custom model keys, and discovery-cache invalidation.
  2. Add tests for `ModelCatalogModal` verifying `custom-model` visibility, `upstreamModelId` search matching, and unconnected-model key CTA.
- **Invariants**: All tests run deterministically offline without live API keys.
- **Verification Command**: `npx --workspace=@charan-interiors/frontend tsx --test 'src/features/customize/**/*.test.ts' 'src/features/chat/**/*.test.ts'`

#### `T24` — Implement provider-aware image cost limits & run `npm run test:byok-live` — [ ] BLOCKED on live test keys only (measurement tooling done; step 3 gates pass — see Known Issues)

- **Priority**: P2 (Live Validation) | **Dependencies**: `T01`–`T23` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `backend/scripts/runByokLiveMatrix.ts`
  - `specs/byok-catalog-adapters/README.md` (check off `[x]` items once verified)
- **Read Context**:
  - `backend/scripts/runByokLiveMatrix.ts`
  - `specs/byok-catalog-adapters/README.md`
- **Implementation Steps**:
  1. Implement provider-aware image cost limits as specified in `specs/byok-catalog-adapters/README.md`.
  2. Run `npm run test:byok-live` with configured provider test keys for text + image probes and record the passing run in `specs/byok-catalog-adapters/README.md`.
  3. Run final repo-wide gates: `npm run typecheck`, `npm test`, `npm run build`, `npm run check:feature-boundaries`.
- **Invariants**: Live probe script must never commit or log raw API keys.
- **Verification Command**: `npm run typecheck && npm test && npm run build && npm run check:feature-boundaries`

---

## Known Issues (execution log, 2026-12-13)

### Blocked tasks

- **`T24` steps 1–2 (image cost limits and live matrix): blocked on live test keys only.** No provider keys exist on this machine (no `BYOK_LIVE_*` variables, none in any `.env`). The spec requires measured usage before a ceiling is chosen, so no limit was invented. Done on 2026-12-13: the runner's only image probe was 2×2 pixels, which cannot measure OCR cost. `BYOK_LIVE_IMAGE_SIZE=ocr-page` now sends a renderer-sized 1236×1600 page and records image dimensions. `npm run byok-live:summary` turns the results into per-model image tokens per page and per 8-page OCR request. Both are tested offline in `backend/scripts/byokLiveMatrixSupport.test.ts`, which now runs under the backend `npm test` glob. Remaining: run the [runbook](specs/byok-catalog-adapters/README.md#image-cost-measurement-runbook) with test keys, then enforce the chosen ceiling.

### `T20` resolution (2026-12-13)

- `POST /api/public/credentials/:provider/models/check` (`publicCredentialRouter`, mounted without auth) serves signed-out key verification, model discovery, and model tests. The same handlers serve signed-in requests through `resolveProbeCredential(req, res, uid, provider)`.
- Signed-out probes never read or write the vault and require a draft key. Their endpoint is locked to `PROVIDER_CATALOG[provider].defaultBaseUrl`; any other `baseUrl` gets `403` before any outbound call, so the route cannot relay to arbitrary hosts. Requests still go through `fetchProvider` (HTTPS, DNS pinning, private-address block). A dedicated limiter allows 10 probes per minute per client IP.
- `keyStore.ts` sends signed-out checks to the public route with the in-memory key only. It refuses custom endpoints client-side, caches discovery in memory under a signed-out scope, and clears that cache on `clearMemoryKeys()` and on key change or removal. `ChatInput.tsx` and `CustomizePage.tsx` no longer block signed-out users.
- Tests: `credential.controller.test.ts` (signed-out probes), `keyStore.test.ts` (signed-out discovery, custom-endpoint refusal, `useProviderKeys()` render tests), `chatSignOut.test.ts`.

### Intentional deviations

- **`T16` step 2 not applied.** Changing the default chat model to `gemini-3.8-flash` would break free-tier chat out of the box for users without a Google key. The default stays `openrouter-nemotron-3.5-lightning-free`.
- **Provider list.** In Milestone 1 the plan named Groq and Mistral, which the repo did not have yet. Milestone 2 added them along with 14 other providers. The docs (`T21`) derive their list from `PROVIDER_IDS`/`PROVIDER_CATALOG`, so they stay current.
- **`T19` Google model dropdown removed for Google.** Google already lists and tests each model in its own section, so its separate picker was dead UI.
- **`T19` placeholders.** The "Add connector" and "Add plugin" menu items led to an empty "not available yet" view and were removed. The category tabs still show that honest empty state.

### Scope extensions (outside a task's listed write scope)

- `T03`/`T04`/`T12`/`T13`/`T19`: tests added to `credential.controller.test.ts`, `scheduledTaskService.test.ts`, `scheduledTaskApi.test.ts`, `credentialVault.test.ts`, and `startupCheck.test.ts`.
- `T06`: `chat.service.ts` passes `adapterForModel` to swarm tool sessions.
- `T07`: a second hard-coded Anthropic `baseUrl` (legacy Subagent path) fixed in `subagentExecutor.ts`. New test `subagentProviderRouting.test.ts`.
- `T10` (approved full fix): contracts schema, `chatDatabase.ts` migration, new `supabase/migrations/20261213000000_scheduled_task_custom_model.sql`, repository, and service.
- `T11`: `subagentExecutor.ts` passes the Google credential to the image tool.
- `T17`: `scheduledTypes.ts` and `scheduledTasksApi.ts` round-trip `customModel`/`customProvider`. `keyStore.ts` `getProviderChatRequestConfig`/`getKeyForModel` now read custom-model settings for the request's account rather than the active one.
- `T18`: `customize/publicApi.ts` exports `getCustomModelId`.
- `T19`: endpoint clearing needed the backend too. `ProviderEndpointRequestSchema` accepts `""`, and `updateCredentialEndpoint`/`updateProviderEndpoint` treat it as "clear".
- `T22`: removing `CryptographicMaterialsCache` also removed its two no-op `invalidate` calls (the cache was never populated). The attestation now reports `AES-256-GCM`, and `credential.controller.test.ts` was updated to match. `scheduledTaskService.ts` inlines the custom-model provider rule instead of importing `credentials/application/requestCredential`, so the backend domain-boundary ratchet gains no new edge.

### Non-blocking follow-ups

- Resolved 2026-12-13: `useProviderKeys()` render tests (React server renderer under a real `ChatAuthContext.Provider`; the repo has no DOM test library, so effects are covered through the `keyStore` functions they call). Sign-out ordering is tested through `endChatSession` (`app/auth/chatSignOut.ts`), which `ChatAuthProvider.signOut` now calls. `constantTimeEqual` and `sanitizeCredentialForAudit` were removed (no production callers, no documented invariant). `pdf.service.test.ts` now covers out-of-range OCR pages and provider errors.
- Resolved 2026-12-13: the five `documents` failures. A repo `.venv` (gitignored) built from `python/requirements.txt` fixes rendering. With rendering working, Chapter Engine V2 turned out never to flag scanned PDFs: no code set `SCANNED_PDF`/`NEEDS_OCR`, so scanned PDFs returned 200 with no chapters. `chapter_engine/cli.py` now applies the legacy rule (fewer than 25 words and embedded images).
- Pre-existing, outside CI scope: `tests/engine/test_reconciliation.py::test_all_176_synthetic_variants_schema_and_invariants` fails with zero processed variants. It fails identically with HEAD's `chapter_engine/cli.py` (synthetic corpus PDFs absent on this machine). CI runs `python/tests`, which passes (8/8).

---

## Milestone 2 — OpenCode Full Catalog Parity (`models.dev` + 20+ Providers & 150+ Models)

> [!IMPORTANT]
> **North Star (Main Goal):** Match OpenCode's **20+ built-in providers** and **150+ models** in Sara by syncing from `models.dev` (`https://models.dev/api.json`) and wiring first-class provider presets + cloud adapters—**without** breaking Milestone 1's security, multi-tenancy, or existing curated models.
>
> **Prerequisite Gate:** Do **not** start Milestone 2 until Milestone 1 (`T20`, `T24`, and the Python `.venv` fix) is complete and `npm test` passes 100%.
>
> **Rules for Every Agent:**
>
> 1. Read your task's **North Star Link** first so you know _why_ your change exists and never drift off track.
> 2. Edit **only** your task's **Allowed Write Scope**.
> 3. Keep every change tiny, uniform, and verified by its exact **Verification Command** before handing off.

### Execution Order & Dependency Map (Milestone 2)

- **Phase M2-A (Contracts & `models.dev` Sync Foundation):** `M2-T01` → `M2-T02` → `M2-T03` → `M2-T04`
- **Phase M2-B (Backend Routing & Verification):** `M2-T05`, `M2-T06` (parallel after `M2-T04`)
- **Phase M2-C (Frontend Catalog UX & Docs):** `M2-T07`, `M2-T08` (parallel after `M2-T04`)
- **Phase M2-D (Enterprise Cloud Adapters — Optional/Ordered):** `M2-T09` → `M2-T10` → `M2-T11` (after `M2-B`)
- **Phase M2-E (Final Gate):** `M2-T12` (after all M2 tasks)

---

### Phase M2-A — Contracts & `models.dev` Sync Foundation

#### `M2-T01` — Create offline-safe `models.dev` sync script & generated snapshot — [x] Done (2026-12-13)

- **North Star Link:** OpenCode gets its 150+ models from `models.dev` instead of hand-maintaining them; this script creates Sara's deterministic local snapshot so builds and tests stay fast and offline-safe.
- **Priority**: P1 | **Dependencies**: Milestone 1 complete | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `scripts/sync-models-dev.mjs` (new)
  - `packages/contracts/src/types/modelsDevCatalog.generated.json` (new)
  - `package.json` (add `"sync:models-dev"` script only)
- **Read Context**:
  - `packages/contracts/src/types/models.ts` (lines 1–66 for `ModelMetadata`, `ProviderId`, `InputModality`, `ModelApiProtocol`)
- **Implementation Steps**:
  1. Write `scripts/sync-models-dev.mjs` to fetch `https://models.dev/api.json` (or read from `--input <file>` for deterministic offline runs).
  2. Filter and normalize entries into a compact JSON array/map matching `ModelMetadata` fields (`id`, `name`, `provider`, `upstreamModelId`, `apiProtocol`, `contextWindowTokens`, `maxOutputTokens`, `inputModalities`, `supportsReasoning`, `supportsVision`, `supportsTools`, `pricing`, `sourceUrl: "https://models.dev"`, `reviewedAt`, `catalogStatus: "verified"`).
  3. Generate the initial `packages/contracts/src/types/modelsDevCatalog.generated.json` (150+ models across supported providers) and add `"sync:models-dev": "node scripts/sync-models-dev.mjs"` to root `package.json`.
- **Invariants**: Never put API keys or secrets in the script or generated JSON; runtime never depends on live network access to `models.dev`.
- **Verification Command**: `node scripts/sync-models-dev.mjs --help || test -f packages/contracts/src/types/modelsDevCatalog.generated.json`

#### `M2-T02` — Expand `PROVIDER_IDS` & `PROVIDER_CATALOG` with OpenCode's OpenAI-compatible providers — [x] Done (2026-12-13)

- **North Star Link:** Promotes OpenCode's built-in OpenAI-compatible providers (`openrouter`, `groq`, `mistral`, `together`, `fireworks`, `perplexity`, `cohere`, `nebius`, `novita`, `nvidia`, `cloudflare`, `ollama`, `github-models`) from hidden `custom` workarounds into first-class Sara providers.
- **Priority**: P1 | **Dependencies**: `M2-T01` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `packages/contracts/src/types/models.ts` (only `PROVIDER_IDS` and `PROVIDER_CATALOG`)
  - `packages/contracts/src/types/models.test.ts`
- **Read Context**:
  - `packages/contracts/src/types/models.ts` (lines 1–150)
  - `packages/contracts/src/types/models.test.ts` (lines 1–75)
- **Implementation Steps**:
  1. Add the new OpenAI-compatible `ProviderId` entries to `PROVIDER_IDS` (keep `"custom"` as the last entry for arbitrary user endpoints).
  2. Add matching `ProviderMetadata` entries in `PROVIDER_CATALOG` with accurate `name`, `envKeyName`, `keySample`, `keyPlaceholder`, `docsUrl`, and `defaultBaseUrl`.
  3. Run `models.test.ts` to verify `PROVIDER_CATALOG` completeness.
- **Invariants**: Existing 8 provider IDs (`anthropic`, `openai`, `google`, `deepseek`, `kimi`, `qwen`, `xai`, `custom`) keep identical IDs and `defaultBaseUrl`s.
- **Verification Command**: `npx --workspace=@charan-interiors/contracts tsx --test src/types/models.test.ts`

#### `M2-T03` — Update exhaustive `Record<ProviderId, ...>` frontend maps & `PROVIDER_ORDER` — [x] Done (2026-12-13)

- **North Star Link:** Keeps TypeScript compiling cleanly after `M2-T02` adds new `ProviderId`s, without hardcoding provider lists in UI components.
- **Priority**: P1 | **Dependencies**: `M2-T02` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `frontend/src/features/benchmarks/components/data/benchmarkProviders.ts`
  - `frontend/src/features/customize/pages/CustomizePage.tsx` (only `PROVIDER_ORDER` and `PROVIDER_LOGO_CREATOR`)
- **Read Context**:
  - `frontend/src/features/benchmarks/components/data/benchmarkProviders.ts` (lines 1–90)
  - `frontend/src/features/customize/pages/CustomizePage.tsx` (lines 55–90)
- **Implementation Steps**:
  1. Add entries for all new `ProviderId`s in `PROVIDER_METADATA` (`benchmarkProviders.ts:26`) and `PROVIDER_LOGO_CREATOR` (`CustomizePage.tsx:71`).
  2. Derive `PROVIDER_ORDER` in `CustomizePage.tsx` directly from `PROVIDER_IDS` (or include all new providers in display order) so no provider is hidden.
- **Invariants**: `npm run typecheck` passes with 0 errors across all workspaces.
- **Verification Command**: `npm run typecheck`

#### `M2-T04` — Merge `modelsDevCatalog.generated.json` into `MODEL_REGISTRY` (curated overrides first) — [x] Done (2026-12-13)

- **North Star Link:** Connects the `models.dev` snapshot (`M2-T01`) into Sara's single source of truth (`MODEL_REGISTRY`) so 150+ OpenCode models immediately appear across backend, frontend, and contracts.
- **Priority**: P1 | **Dependencies**: `M2-T03` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `packages/contracts/src/types/models.ts` (import & merge into `MODEL_REGISTRY`)
  - `packages/contracts/src/types/models.test.ts`
- **Read Context**:
  - `packages/contracts/src/types/models.ts` (lines 150–802)
  - `packages/contracts/src/types/modelsDevCatalog.generated.json`
- **Implementation Steps**:
  1. Import `modelsDevCatalog.generated.json` in `models.ts` and merge entries for providers present in `PROVIDER_IDS` into `MODEL_REGISTRY`, ensuring Sara's curated entries override generated entries on ID collision.
  2. Update `models.test.ts` to assert: (a) `getChatModels().length >= 150`, (b) every `MODEL_REGISTRY` entry references a valid `ProviderId`, and (c) `DEFAULT_MODEL_ID` and existing curated model IDs remain intact.
- **Invariants**: Curated Sara model IDs, pricing, and modality flags are never downgraded by generated data.
- **Verification Command**: `npm run typecheck && npm test --workspace=@charan-interiors/contracts`

---

### Phase M2-B — Backend Routing & Verification for All OpenAI-Compatible Providers

#### `M2-T05` — Verify `llm.service.ts` uniform routing & local-URL handling for all new providers — [x] Done (2026-12-13)

- **North Star Link:** Ensures every single one of the 150+ models across the new providers routes cleanly through Sara's BYOK adapter (`callOpenAICompatible` / `callOpenAICompatibleStream`) with zero provider-specific surprises.
- **Priority**: P1 | **Dependencies**: `M2-T04` | **Parallelizable With**: `M2-T06`
- **Allowed Write Scope**:
  - `backend/src/domains/chat/providers/llm.service.ts`
  - `backend/src/domains/chat/providers/llm.service.test.ts`
- **Read Context**:
  - `backend/src/domains/chat/providers/llm.service.ts` (around `resolveProviderCredentials`, `normalizeBaseUrl`, `callOpenAICompatible`)
  - `backend/src/domains/chat/providers/llm.service.test.ts` (catalog routing tests)
- **Implementation Steps**:
  1. Check `resolveProviderCredentials` and `normalizeBaseUrl` for `ollama` (local `http://localhost:11434/v1` vs HTTPS in production) and `openrouter` optional headers if applicable; keep rules uniform and table-driven.
  2. Add a table-driven test in `llm.service.test.ts` asserting every `ProviderId` in `PROVIDER_IDS` routes its chat models to the expected protocol and `defaultBaseUrl`.
- **Invariants**: Production SSRF rules (`isPrivateAddress`, HTTPS enforcement) remain strict and unchanged.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test src/domains/chat/providers/llm.service.test.ts`

#### `M2-T06` — Verify `credential.controller.ts`, `providerCircuitBreaker.ts` & `swarmModelTier.ts` for all new providers — [x] Done (2026-12-13)

- **North Star Link:** Ensures key verification (`POST /api/credentials/:provider/models/check`), circuit breaking, and swarm fast-tier routing work uniformly for all 20+ providers.
- **Priority**: P1 | **Dependencies**: `M2-T04` | **Parallelizable With**: `M2-T05`
- **Allowed Write Scope**:
  - `backend/src/domains/credentials/http/credential.controller.ts`
  - `backend/src/domains/chat/application/swarmModelTier.ts`
  - `backend/src/domains/credentials/http/credential.controller.test.ts`
- **Read Context**:
  - `backend/src/domains/credentials/http/credential.controller.ts` (`checkProviderModels`)
  - `backend/src/domains/chat/application/swarmModelTier.ts` (lines 1–75)
- **Implementation Steps**:
  1. Verify `checkProviderModels` handles `/models` discovery cleanly for all new OpenAI-compatible providers (e.g., `groq`, `mistral`, `openrouter`, `together`, `fireworks`).
  2. Ensure `swarmModelTier.ts` (`getFastTierModel`) falls back cleanly when a new provider has no dedicated `FAST_MODEL_ENV` override.
  3. Add controller test coverage for at least one newly added OpenAI-compatible provider (`groq` or `openrouter`) in `credential.controller.test.ts`.
- **Invariants**: No cross-domain boundary violations (`npm run check:backend-domain-boundaries`).
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test src/domains/credentials/http/credential.controller.test.ts src/domains/chat/application/swarmModelTier.test.ts`

---

### Phase M2-C — Frontend Catalog UX & Docs Parity

#### `M2-T07` — Scale `ModelCatalogModal.tsx` & `ChatInput.tsx` UX for 20+ providers and 150+ models — [x] Done (2026-12-13)

- **North Star Link:** Makes 150+ models effortless to browse and pick in Chat (like OpenCode's `/models`), without scrolling past 20 unconnected provider sections.
- **Priority**: P1 | **Dependencies**: `M2-T04` | **Parallelizable With**: `M2-T08`
- **Allowed Write Scope**:
  - `frontend/src/features/chat/components/ModelCatalogModal.tsx`
  - `frontend/src/features/chat/components/ModelCatalogModal.test.ts`
- **Read Context**:
  - `frontend/src/features/chat/components/ModelCatalogModal.tsx` (lines 1–390)
- **Implementation Steps**:
  1. Group connected providers first, and collapse or compact unconnected providers by default when `query` is empty so 150+ models remain scannable.
  2. Ensure search (`matchesQuery`) filters smoothly across all 150+ models by model name, model ID, `upstreamModelId`, and provider name.
  3. Add unit tests in `ModelCatalogModal.test.ts` verifying 150+ model rendering/filtering and connected-first ordering.
- **Invariants**: Existing `All` / `Connected` / `Free` tabs, `custom-model`, and `Connect key` CTA continue to work.
- **Verification Command**: `npx --workspace=@charan-interiors/frontend tsx --test src/features/chat/components/ModelCatalogModal.test.ts`

#### `M2-T08` — Scale `CustomizePage.tsx` provider list & verify `DocsByok.tsx` auto-lists all 20+ providers — [x] Done (2026-12-13)

- **North Star Link:** Ensures the Providers setup screen and BYOK docs cleanly present all 20+ providers with search/filtering and zero hardcoded counts.
- **Priority**: P2 | **Dependencies**: `M2-T04` | **Parallelizable With**: `M2-T07`
- **Allowed Write Scope**:
  - `frontend/src/features/customize/pages/CustomizePage.tsx`
  - `frontend/src/features/chapters/components/docs/DocsByok.tsx`
- **Read Context**:
  - `frontend/src/features/customize/pages/CustomizePage.tsx` (provider sidebar & search)
  - `frontend/src/features/chapters/components/docs/DocsByok.tsx`
- **Implementation Steps**:
  1. Verify `CustomizePage.tsx` provider search/scroll handles 20+ providers cleanly (add a quick connected/all filter pill if needed).
  2. Verify `DocsByok.tsx` renders all `PROVIDER_IDS` from `PROVIDER_CATALOG` cleanly without layout overflow.
- **Invariants**: Zero hardcoded provider counts or static 4/8 provider arrays.
- **Verification Command**: `npm run typecheck && npm run build --workspace=@charan-interiors/frontend`

---

### Phase M2-D — Enterprise Cloud Adapters (Azure, Vertex AI, Bedrock)

#### `M2-T09` — Add `azure` OpenAI provider & adapter support — [x] Done (2026-12-13)

- **North Star Link:** Closes the Azure OpenAI gap with OpenCode for enterprise BYOK users.
- **Priority**: P2 | **Dependencies**: `M2-T05`, `M2-T06` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `packages/contracts/src/types/models.ts`
  - `backend/src/domains/chat/providers/llm.service.ts`
  - `backend/src/domains/chat/providers/llm.service.test.ts`
- **Read Context**:
  - `backend/src/domains/chat/providers/llm.service.ts` (`callOpenAICompatible`, `resolveProviderCredentials`)
- **Implementation Steps**:
  1. Add `"azure"` to `PROVIDER_IDS` / `PROVIDER_CATALOG` and update `Record<ProviderId, ...>` maps if exhaustive.
  2. Support Azure's `api-key` header and deployment/API-version URL shape in `llm.service.ts` (mocked unit tests in `llm.service.test.ts`).
- **Invariants**: Existing OpenAI Bearer-auth behavior is untouched.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test src/domains/chat/providers/llm.service.test.ts`

#### `M2-T10` — Add `google-vertex` provider & adapter support — [x] Done (2026-12-13)

- **North Star Link:** Closes the Google Vertex AI gap with OpenCode for GCP enterprise BYOK users.
- **Priority**: P2 | **Dependencies**: `M2-T09` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `packages/contracts/src/types/models.ts`
  - `backend/src/domains/chat/providers/llm.service.ts`
  - `backend/src/domains/chat/providers/llm.service.test.ts`
- **Read Context**:
  - `backend/src/domains/chat/providers/llm.service.ts` (`callGoogleGemini`)
- **Implementation Steps**:
  1. Add `"google-vertex"` to `PROVIDER_IDS` / `PROVIDER_CATALOG`.
  2. Wire Vertex AI endpoint + auth header handling in `llm.service.ts` with mocked unit tests in `llm.service.test.ts`.
- **Invariants**: Direct Google AI Studio (`google`) behavior is untouched.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test src/domains/chat/providers/llm.service.test.ts`

#### `M2-T11` — Add `amazon-bedrock` provider & Converse adapter support — [x] Done (2026-12-13)

- **North Star Link:** Closes the Amazon Bedrock gap with OpenCode for AWS enterprise BYOK users.
- **Priority**: P2 | **Dependencies**: `M2-T10` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `packages/contracts/src/types/models.ts`
  - `backend/src/domains/chat/providers/llm.service.ts`
  - `backend/src/domains/chat/providers/llm.service.test.ts`
- **Read Context**:
  - `backend/src/domains/chat/providers/llm.service.ts`
- **Implementation Steps**:
  1. Add `"amazon-bedrock"` to `PROVIDER_IDS` / `PROVIDER_CATALOG`.
  2. Implement Bedrock Converse / SigV4 or Bearer token adapter in `llm.service.ts` routed through `fetchProvider` (preserving SSRF protection) with mocked unit tests.
- **Invariants**: All outbound requests still go through `fetchProvider` SSRF/DNS-pinning.
- **Verification Command**: `npx --workspace=@charan-interiors/backend tsx --test src/domains/chat/providers/llm.service.test.ts`

---

### Phase M2-E — Final Milestone 2 Verification Gate

#### `M2-T12` — Run full repo gates & mark Milestone 2 complete in `byok.md` — [x] Done (2026-12-13)

- **North Star Link:** Confirms 100% accuracy, zero regressions, and full OpenCode catalog parity across the entire monorepo.
- **Priority**: P0 | **Dependencies**: `M2-T01`–`M2-T11` | **Parallelizable With**: None
- **Allowed Write Scope**:
  - `byok.md` (status updates only)
- **Implementation Steps**:
  1. Run from repo root: `npm run typecheck`, `npm test`, `node --test scripts/autonomous-sync.test.mjs`, `npm run build`, `npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`, `npm run audit:secrets`, `npm run lint`.
  2. Verify every gate exits 0 with 0 errors and update `byok.md` checkboxes `[x]`.
- **Invariants**: Nothing is committed or pushed directly to `origin/main`.
- **Verification Command**: `npm run typecheck && npm test && npm run build && npm run check:feature-boundaries && npm run check:backend-domain-boundaries && npm run audit:secrets`

---

### Milestone 2 execution log (2026-12-13)

> Started on the user's explicit instruction while `T24` stays blocked on live keys only; `T24` was not touched.

**Result:** 24 providers (`PROVIDER_IDS`), 962 chat models (`getChatModels()`), 22 providers with catalog models. GitHub Models and Perplexity have no live models in the models.dev snapshot and are reached through the custom model ID.

#### Decisions

- **Snapshot format.** `scripts/sync-models-dev.mjs` writes `{ source, reviewedAt, models[] }`. Generated IDs are `<provider>/<upstreamModelId>` (≤120 chars). Output is deterministic for a given `--input` and `--reviewed-at`. Every string from models.dev is treated as untrusted: control and bidi characters are stripped, and names and descriptions are length-capped.
- **What the snapshot keeps.** Only non-deprecated chat models with text-only output and a context window of at least 8,192 tokens (this drops prompt-guard classifiers). models.dev often reports output = context, which made 113 models unusable under Sara's output-reserving context check. Generated output limits are therefore capped at half the context window.
- **Merge rules (`models.ts`).** Curated entries win on ID collision and on the same `(provider, upstreamModelId)`, so no curated model is duplicated or downgraded. Entries for unknown providers or protocols are skipped. Generated entries are never `isFree` and never `custom`, because `isFree` unlocks the host `OPENROUTER_FREE_API_KEY`. Tests pin all three rules.
- **Effort parameters.** Provider-native effort (Anthropic `output_config`, Gemini `thinkingLevel`, OpenAI-compatible `reasoning_effort`) is sent only for curated models. Snapshot models use provider defaults; older models reject those parameters. The one exception is OpenAI-family reasoning models (`openai`, `azure`), which are recognized from the upstream ID. The composer hides the effort menu for snapshot models to match.
- **`openrouter` vs `custom`.** `custom` keeps its ID, name, endpoint, and free models. The new `openrouter` provider is named "OpenRouter (all models)" and holds the 336 snapshot models.
- **Account-scoped endpoints.** `ProviderMetadata.requiresBaseUrl` marks Cloudflare and Azure, whose catalog URL is only a template. Chat without a saved endpoint fails as `MISSING_API_KEY:<provider>:…account endpoint`, which reuses the existing connect-provider path. Key checks return 422 before any outbound call. Customize opens the endpoint field and marks it Required.
- **Ollama** is Ollama Cloud (`https://ollama.com/v1`). Local `http://localhost:11434` stays blocked by the unchanged production SSRF rules.
- **Azure (`M2-T09`).** `api-key` header. A `.../openai/v1` base gets the v1 shape (deployment in the body). Any other base gets `/deployments/{deployment}/chat/completions?api-version=2024-10-21`. OpenAI Bearer auth is unchanged, and a test covers every non-Azure provider.
- **Vertex (`M2-T10`).** Reuses the Gemini adapter (`usesGeminiApi`). The default is the express-mode endpoint `https://aiplatform.googleapis.com/v1/publishers/google` with an API key. `ya29.` OAuth tokens are sent as Bearer with no API-key header. Project or regional endpoints work as an override. Only `gemini-*` models are imported; partner models on Vertex use other APIs. Direct `google` behaviour is unchanged.
- **Bedrock (`M2-T11`).** Converse API (`/model/{id}/converse`) with a Bedrock API key as Bearer, through `fetchProvider`. A test proves a private endpoint is refused before any request. New protocol `bedrock-converse`. Streaming returns the single Converse reply as one delta, because ConverseStream uses AWS binary event-stream framing.
- **Composer quick picker.** Shows curated models, the current selection, and at most 4 snapshot models per connected provider. "More models" opens the full catalog.
- **Catalog modal.** Connected providers come first, then catalog order. Unconnected providers start folded behind a count toggle while browsing, except the one holding the selection. Any search unfolds everything and matches name, ID, upstream ID, and provider.

#### Scope extensions (outside a task's listed write scope)

- `M2-T04`: `packages/contracts/tsconfig.json` gained `resolveJsonModule` and a `src/**/*.json` include, so `tsc -b` emits the snapshot into `dist` for the backend's runtime import. `CURATED_MODEL_IDS` is exported for the effort rule.
- `M2-T05`: `scripts/sync-models-dev.mjs` was refined (output cap, minimum context) after the routing test exposed unusable entries.
- `M2-T06`: no change was needed in `swarmModelTier.ts`. New providers have no `FAST_MODEL_ENV` entry and fall back to the selected model (`missing_fast_model`), checked for all 24 providers. `resolveProbeCredential` gained the `requiresBaseUrl` guard.
- `M2-T07`: `ChatInput.tsx` (quick-picker cap, effort menu for snapshot models). The task title names it, but its write-scope list does not.
- `M2-T09`–`T11`: `CustomizePage.tsx` `PROVIDER_LOGO_CREATOR` entries for the new exhaustive keys.
- `M2-T03`: `benchmarkProviders.ts` needed no change. Its `ProviderId` is the benchmarks feature's own type, not the contracts one.

#### Historical follow-ups at the end of Milestone 2

- **Key-check discovery for Azure, Vertex, and Bedrock.** `checkProviderModels` lists models with `GET {base}/models` and Bearer auth. Azure needs `api-key`; Vertex express and Bedrock runtime have no such listing. Discovery returns a clear 4xx for these providers. Testing a specific model works, because it goes through the adapters. Cloudflare's `/ai/v1/models` listing is also unverified.
- **Bedrock SigV4** (IAM access key + secret) is not supported; only Bedrock API keys (Bearer) are. ConverseStream (incremental tokens) is also a follow-up.
- **One OpenRouter key, two providers.** A user who wants both Sara's free OpenRouter models (`custom`) and the full catalog (`openrouter`) saves the key under each provider.
- **Bundle size.** The contracts chunk grows to 824 kB raw / 104 kB gzip with the snapshot. Lazy-loading the generated catalog is a follow-up.
- **Swarm tools.** These stay on the original provider allowlists. New providers run single-turn chat without tool use.
- **Snapshot freshness.** Run `npm run sync:models-dev` (or `--input <saved api.json>`) to refresh it. Review the diff before committing, because entries are marked `catalogStatus: "verified"` on the strength of models.dev.

#### Final gates (repo root, 2026-12-13)

| Command                                        | Result                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `npm run typecheck`                            | exit 0, 0 errors                                                                            |
| `npm test`                                     | exit 0: contracts 134/134, backend 813 pass + 1 skipped / 814, frontend 540/540, root 14/14 |
| `node --test scripts/autonomous-sync.test.mjs` | 14/14                                                                                       |
| `npm run build`                                | exit 0                                                                                      |
| `npm run check:feature-boundaries`             | valid                                                                                       |
| `npm run check:backend-domain-boundaries`      | 34 tracked edges, no new edges                                                              |
| `npm run audit:secrets`                        | clean                                                                                       |
| `npm run lint`                                 | 0 errors, 181 warnings (unchanged baseline)                                                 |

## Post-milestone continuation (2026-12-13)

- [ ] R1 / T24 remains pending. This checkout has no `backend/.byok-live.env`, so the live matrix, usage summary and measured image ceiling remain outstanding.
- [x] R2 shares eligible OpenRouter keys on the provider endpoint.
- [x] R3 adds Azure, Vertex, Bedrock and Cloudflare discovery and incremental Bedrock Converse streaming. Vertex checks a single model. Bedrock uses bearer keys and requires list permission for discovery.
- [x] R4 extends tool support to the verified compatible providers.
- [x] R5 loads generated models on demand in the browser and keeps the backend catalog eager. The shared browser chunk now measures 229.23 kB (61.91 kB gzip).
- [x] R6 retained T20’s rate-limited public probe, removed generated caches and passed all seven root gates. See [verification details](specs/byok-continuation/README.md#verification).
