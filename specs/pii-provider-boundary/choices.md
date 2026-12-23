# Choices: PII Provider Boundary

## C1 — Redact at the provider wire, not at each context source

**Chosen:** tokenize in `fetchProvider`, restore where model output is read; keep real values everywhere inside Sara.
**Rejected:** tokenizing each source (client payload, memories, RAG chunks, tool results) and restoring at each consumer (tools, memory writes, SSE). The first fix took that route and needed changes in four places while still missing connectors, web search and Teamwork; every new context source or tool would reopen the leak.
**Why:** `fetchProvider` is already the single egress for every model call (it carries the SSRF and DNS pinning guard), so one transform there cannot be bypassed by a new feature.

## C2 — Request scope through AsyncLocalStorage

**Chosen:** `runWithProviderPiiVault` around the whole request, opened by the `providerPiiScope` middleware for every `/api` request carrying the redaction header (first round: chat turn only; widened so indexing, PDF parsing and receipts are covered too).
**Rejected:** threading a `piiVault` option through `ProcessChatOptions`, subagent, workflow and adapter parameters. Dozens of call sites, and any one that forgot to forward it would leak.

## C3 — Restore streamed output in the model clients, not on the raw byte stream

Placeholders split across SSE frames inside provider-specific JSON can't be restored reliably at the byte level. The adapter wrapper and `generateMultiProviderChatStream` restore parsed deltas with the vault's streaming detokenizer; complete JSON responses are restored in `fetchProvider`.

## C4 — Never rewrite signed or encoded fields

Anthropic `thinking`/`redacted_thinking` blocks, `signature`/`thoughtSignature`/`encrypted_content`, base64 `data`/`bytes` and data URLs pass through byte-identical in both directions, because rewriting them breaks signature checks or corrupts media. Tool schemas, ids and routing fields are not user text and are skipped too.

## C5 — Connectors and web search act on real values

MCP connectors and the user's search connector are the user's own services, so they receive real values (they go through `fetchPublicHttpsOnce`, not `fetchProvider`). The toggle promises redaction before the **model provider**.

## C6 — Stable placeholders from a keyed hash

**Chosen:** the placeholder is an HMAC-SHA256 of `kind:value` under a per-user key derived from the server encryption key (`BYOK_ENCRYPTION_KEY`), written as 12 letters `a`–`p` (16 on a collision within a request). The same value maps to the same placeholder across turns and across upload and question, so cached prompt prefixes stay byte-identical and indexed chunks still match.
**Rejected:** per-request counters (`EMAIL_1`): they break prompt caching. A plain hash: it would let anyone with a list of candidate emails or phone numbers reverse placeholders. A stored token table: new persistent state holding raw PII, with nothing gained over a keyed hash.
Letters only, because hex digits could form a run the phone or Aadhaar rule would re-match.

## C7 — Images need explicit consent, not silent redaction

**Chosen (user decision, 2026-12-23):** with redaction on, the browser asks before sending images and the server refuses image-bearing requests without the consent header. Two server checks: a cheap body pre-check in the middleware (`images`, `imagePages`, `photos`) answers before any work, and the egress guard in `fetchProvider` catches images Sara builds itself (scanned PDF pages).
**Rejected:** dropping images (breaks vision and scanned PDFs while the toggle is on); OCR-and-blur (new dependency, needs a Rule 12 audit, still misses text OCR can't read); copy fix only (leaves the toggle silently unsafe).

## C8 — The redaction setting lives on the account

**Chosen:** a record in the existing privacy ledger (`user_consent_records`, purpose `pii_redaction_before_provider`), so no schema change. It is audit-logged like other privacy choices, and holds for scheduled tasks and every device. The request header remains as an immediate signal from the device that changed it.
**Rejected:** a new user-settings table (schema change for one flag); the header alone (misses scheduled work and other devices).
The setting is read fresh for every request: a time-based cache let a change made on one device go unnoticed by other server instances for its whole lifetime. Concurrent lookups for the same user share one read.
On a ledger read failure the device's copy (sent as `1` or `0` on every request, kept in step at sign-in and on tab focus) decides. Without one, the server fails closed: text is redacted (harmless if the user had it off: placeholders are restored in replies) and requests with images get 503 `PII_SETTING_UNAVAILABLE`, since images can't be redacted and nobody can tell whether the user agreed. Refusing every request instead would take the whole API down with the ledger.
