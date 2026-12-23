# Spec: PII Provider Boundary (`pii-provider-boundary`)

**Path:** Rule 12 Fast Path — confirmed bug fix inside the existing reversible-vault pattern (the "Redact PII before provider" toggle did not keep its promise, and placeholders were persisted).
**Origin:** Re-verification of red flag P0-3 ("one-way PII redaction") from the 2026-12-23 red-flag sweep.
**Decisions:** [choices.md](./choices.md)

## Finding

The P0-3 claim was partly stale: reversible redaction was wired through `createEphemeralPiiVault()` and
restored in the answer stream. The real defects, all with the toggle on:

| ID  | Defect                                                                                                                   | Effect                                                              |
| :-- | :----------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------ |
| B1  | Saved memories, profile, custom instructions and checkpoint summaries were added after the client payload was tokenized. | Raw PII sent to the provider.                                       |
| B2  | Hybrid RAG enrichment replaced tokenized attachments with raw chunks from storage.                                       | Raw PII sent to the provider.                                       |
| B3  | Tools received the model's placeholders, and tool results went back to the model raw.                                    | `memory_save` persisted dead placeholders; raw PII leaked back.     |
| B4  | Auto-memory capture read the tokenized user message.                                                                     | Saved memories held placeholders no later request can resolve.      |
| B5  | Only answer tokens were restored; tool cards, swarm messages and the `done` payload were not.                            | Placeholders shown to users and persisted in swarm state.           |
| B6  | MCP connectors, `web_search` and Teamwork specialists had no boundary at all.                                            | Placeholders in connector calls; raw results sent to the provider.  |
| B7  | Retrieval ran on the tokenized question.                                                                                 | Worse lexical retrieval and reranking for questions containing PII. |
| B8  | Placeholders were numbered per request.                                                                                  | A system prompt holding PII changed every turn: prompt-cache miss.  |
| B9  | Only chat turns were redacted; document indexing, PDF parsing and receipts called providers outside any turn.            | Raw PII embedded and sent at upload time.                           |
| B10 | Images were sent unchanged while the toggle claimed to cover attachments.                                                | Users believed photographed IDs were redacted.                      |
| B11 | The setting lived in browser storage and travelled only as a request header.                                             | Scheduled tasks and other devices were not redacted.                |
| B12 | Declining the image question cleared the composer.                                                                       | Users lost their text and attachments.                              |

## Design

One invariant: **inside Sara everything holds real values; only provider request bodies carry placeholders.**

- **Account setting** — the choice is saved on the account as a privacy-ledger record (purpose `pii_redaction_before_provider`) and read fresh for every request (one indexed lookup, shared by concurrent requests), so a change applies everywhere on the next request. If it can't be read, the device's copy decides (the browser always sends `X-Sara-Redact-Pii: 1` or `0`); with no copy, text is redacted anyway and requests with images are held back (503 `PII_SETTING_UNAVAILABLE`). The browser loads it on sign-in and whenever the tab comes back into view; an account with nothing saved takes the device's choice if it was on.
- **Scope** — the `providerPiiScope` middleware runs every `/api` request in `runWithProviderPiiVault` when the account has redaction on or the request carries `X-Sara-Redact-Pii: 1` (which takes effect at once on the device that changed it) (AsyncLocalStorage), so every provider call the request makes, however nested (chat turn, indexing, PDF parsing, receipts), sees the vault. Scheduled task runs, which have no request, run in `runInAccountPiiScope`.
- **Stable placeholders** — `⟦SARA_PII:KIND_<letters>⟧`, an HMAC of the value under a per-user key derived from the server encryption key. The same value gets the same placeholder on every request, so prompts stay cacheable and indexed chunks match later questions. Letters only, so a placeholder can never match a PII rule itself.
- **Images** — they can't be redacted. With redaction on, the server refuses any request carrying images (409 `PII_IMAGES_NEED_CONSENT`, `resendable: true`) unless it also carries `X-Sara-Allow-Unredacted-Images: 1`. The composer asks before it clears and does not ask again for images already approved; when this device's copy says off, it checks the account first, so a setting changed on another device is asked about before anything is cleared. If this device's copy of the setting is out of date, `authenticatedChatFetch` asks on the server's 409 and sends the same request again. The egress guard also catches images Sara makes itself (scanned PDF pages), which the PDF flow answers by asking and uploading again.
- **Egress** — `fetchProvider` tokenizes every request body (`tokenizeProviderRequest`). It is the only way Sara calls a model provider; connectors use `fetchPublicHttpsOnce` and get real values.
- **Ingress** — JSON responses are restored in `fetchProvider`; streamed output is restored where it is parsed: `withProviderPiiRestore` on every tool-turn adapter and `generateMultiProviderChatStream`.
- **Backstop** — the SSE writer still restores token deltas and events bound for the browser.
- Signed reasoning blocks, base64/`bytes` payloads, data URLs, ids and tool schemas are never rewritten in either direction.

## Tasks

| Task | Scope                                                                                                                                     | Files                                                                                                                      | Status |
| :--- | :---------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :----- |
| T1   | Vault `detokenizeDeep`.                                                                                                                   | `backend/src/platform/privacy/streamingPiiDetokenizer{,.test}.ts`                                                          | Done   |
| T2   | Boundary module: scope, payload transform rules, egress tokenize, JSON ingress restore, header parsing.                                   | `backend/src/platform/privacy/providerPiiBoundary{,.test}.ts`                                                              | Done   |
| T3   | `fetchProvider` egress/ingress; `generateMultiProviderChat{,Stream}` restore.                                                             | `backend/src/domains/chat/providers/llm.service.ts`                                                                        | Done   |
| T4   | Adapter factory wraps every tool-turn adapter with stream-safe restore.                                                                   | `backend/src/domains/chat/providers/swarmToolAdapters.ts`, `providerPiiRestore.test.ts`                                    | Done   |
| T5   | Controller: vault scope around the turn; payload no longer pre-tokenized (B7); audit count logged at turn end.                            | `backend/src/domains/chat/http/chat.controller.ts`                                                                         | Done   |
| T6   | Delete the unused `piiRedactor.ts` and `chatPiiMiddleware.ts` (a second, divergent redactor).                                             | `backend/src/platform/privacy/`                                                                                            | Done   |
| T7   | End-to-end regressions through `processChat` and a Teamwork session; each fails with egress or ingress removed.                           | `backend/src/domains/chat/application/piiProviderBoundary.test.ts`                                                         | Done   |
| T8   | Keyed, per-user stable placeholders (B8); cache regression fails with random keys.                                                        | `streamingPiiDetokenizer.ts`, `piiProviderBoundary.test.ts`                                                                | Done   |
| T9   | Request-wide scope middleware (B9); upload embedding test.                                                                                | `backend/src/composition/providerPiiScope{,.test,.app.test}.ts`, `backend/src/app.ts`                                      | Done   |
| T10  | Image consent: server 409 + egress guard, browser asks in every image flow, toggle copy corrected (B10).                                  | `providerPiiBoundary.ts`, `pdf.controller.ts`, frontend chat/projects/chapters/customize                                   | Done   |
| T11  | Account-level setting: ledger lookup and cache, scope middleware, scheduled runs, sync on sign-in and on toggle (B11).                    | `accountPiiRedaction{,.test}.ts`, `privacy.routes.ts`, `scheduledTaskService.ts`, frontend `privacyAccountSync{,.test}.ts` | Done   |
| T12  | Ask in the composer before it clears; remember approved images by attachment id (B12).                                                    | `ChatInput.tsx`, `privacyPreferences.ts`                                                                                   | Done   |
| T13  | Read the setting fresh for every request; fail closed (redact text, hold images) when unreadable; resend on consent; resync on tab focus. | `accountPiiRedaction.ts`, `privacyLedgerRepository.ts`, `providerPiiScope.ts`, `chatApi.ts`, `ChatAuthContext.tsx`         | Done   |
| T14  | Device copy decides when the account setting is unreadable; composer checks the account before sending images.                            | `providerPiiScope.ts`, `providerPiiBoundary.ts`, `privacyPreferences.ts`, `ChatInput.tsx`                                  | Done   |

## Known Issues (non-blocking follow-ups)

- Every signed-in API request does one indexed ledger lookup (`user_id, purpose, granted_at DESC`, `LIMIT 1`), shared across concurrent requests from the same user and not cached. Not a measured problem. If latency data shows it is one, cache with cross-instance invalidation (needs a shared channel such as Redis, so a Rule 12 audit first), never a time-based cache.
