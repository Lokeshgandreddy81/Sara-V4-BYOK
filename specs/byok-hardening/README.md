# BYOK hardening (audit of 2026-12-17)

An independent audit of the BYOK path after `byok.md` marked Phases A–C done. It checks
those claims and looks for anything new. Each task below has one owner and one write scope,
and every task must pass its gate before the next one starts.

## Tasks

| ID  | Severity | Owner       | Write scope                                                                                                                                      | Definition of Done                                                                                                                                                             |
| --- | -------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T1  | HIGH     | coordinator | `backend/src/domains/credentials/application/requestCredential.ts`, `backend/src/domains/credentials/http/credential.controller.ts`, their tests | A saved vault key is sent only to its saved endpoint, or to the catalog default if none is saved. Neither `x-provider-base-url` nor a probe's draft `baseUrl` can redirect it. |
| T2  | HIGH     | coordinator | `backend/src/domains/chat/application/chat.service.ts`, `backend/src/domains/chat/providers/swarmToolAdapters.ts` + test                         | The Anthropic `/messages` tool loop only ever gets an Anthropic credential. Models with no tool adapter skip the primary tool loop.                                            |
| T3  | MEDIUM   | coordinator | `backend/src/platform/observability/logger.ts` + test                                                                                            | Redaction covers every supported provider's key format that has a recognisable prefix, and the Azure `api-key` header.                                                         |

Gate for each task: run the task's tests, then root `npm run typecheck`. Final gate: the backend
BYOK suites, then `npm test`.

## Decisions (2026-12-17)

- **D1-A: An endpoint change needs the key again.** `PATCH /api/credentials` with a new,
  non-default `baseUrl` now requires `apiKey`. A missing key returns 400, and a key that does
  not match the saved one returns 403 (compared in constant time). Resetting to the
  provider's default stays key-free. Customize blocks an endpoint-only move until the key is
  typed again, and a hint under the endpoint field says so.
- **D2-B: Signed-out BYOK is removed.** `publicCredentialRouter` and
  `/api/public/credentials` are deleted, and `resolveProbeCredential` is now signed-in only.
  The frontend no longer has `memoryKeys`, `legacyKeysToImport`, `getStoredKeys`,
  `saveStoredKey`, `clearMemoryKeys` or `fetchPublic`, and never sends `x-provider-key`.
  Signed-out probes and saves throw "Sign in to connect your own API key." Customize shows a
  sign-in banner, and the model picker shows "Sign in to connect". Sign-out now clears every
  per-account provider cache (`clearProviderSessionState`). `DocsByok.tsx`, `docsContent.ts`
  and `byok.md` are updated.
- **Dev auth is unchanged.** Dev still uses optional auth, because several backend test suites (for example `authGuardsAudit`, `security.idor` and `scheduledTaskAuth`) exercise dev header or optional auth. Making it required is a separate change. Production behaviour is the same either way, because no
  route accepts a signed-out key.

## Strictly BYOK: server-owned keys removed (2026-12-17)

Sara holds no AI or search provider key of its own. Every capability uses the user's key.

- **`OPENROUTER_FREE_API_KEY` removed.** Free catalog models now need the user's own
  OpenRouter key, the same as any model. This applies to request credentials and
  team-preset routes. `GET /api/credentials/capabilities` and the frontend's
  `fetchFreeModelsCapability` and `freeModelsAvailable` are gone too.
- **`resolveApiKey()` removed.** It read `GEMINI_API_KEY`/`API_KEY`. The `geminiConfigured`
  (readyz) and `apiKeyConfigured` (benchmarks) flags are gone, and so is `GEMINI_API_KEY`
  from `docker-compose.yml`, `.env.example` and DEPLOY.md.
- **Host `TAVILY_API_KEY`/`SERPER_API_KEY` web search removed.** `web_search` now uses only
  an optional keyless `SUBAGENT_WEB_SEARCH_ENDPOINT`. Without one, it reports itself
  unavailable.
- **Still env-configured, and not provider keys:** infrastructure secrets
  (`BYOK_ENCRYPTION_KEY`, Supabase, `CRON_SECRET`, `RESEND_API_KEY` for feedback email)
  and operator MCP servers (`parseMcpServersFromEnv`).
- **Dev-only scripts:** `runLiveSkillsE2E`, `evalComparisonGeneration` and
  `runByokLiveMatrix` read a developer's own keys locally. They are not part of Sara's
  runtime.

## Product principle: Sara never pays for a user's work

Sara itself never pays for a user's work. Users bring their own credentials to unlock each
capability, and Sara stores them encrypted and runs on them. The server keeps only the
infrastructure secrets it needs to operate.

Applied 2026-12-17:

- **Operator MCP servers (`SUBAGENT_MCP_SERVERS_JSON`) are no longer wired into chats.** They
  gave every user's chat tools backed by the operator's tokens, which costs us money and is a
  shared-credential risk. `parseMcpServersFromEnv` is deleted. The MCP client
  (`discoverMcpToolBindings`) is kept as the base for connectors users add with their own
  credentials.
- **Operator web search endpoint (`SUBAGENT_WEB_SEARCH_ENDPOINT`) is removed.** `web_search`
  reports itself unavailable until users can connect their own search provider key.

## User connectors: web search and MCP (T5–T7, 2026-12-17)

| ID  | Owner       | Write scope                                                                                                                                | Definition of Done                                                                                                                                     |
| --- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T5  | coordinator | contracts `types/connectors.ts` + schemas; credentials `credentialVault.ts`, `connectorVault.ts`, `webSearchClient.ts`, `connector.*`, app | Connector secrets live in the vault under per-user slots, never appear in provider lists or responses; a search key is saved only after a real search. |
| T6  | coordinator | chat `subagentExternalAdapters.ts`, `chat.service.ts`, `chat.controller.ts`, `requestCredential.ts`, `llm.service.ts`                      | A chat turn gets `web_search` and MCP tools only from the signed-in user's own connectors; MCP goes over SSRF-pinned HTTPS with the user's token.      |
| T7  | coordinator | frontend customize `ConnectorsPanel.tsx`, `connectorStore.ts`, `CustomizePage.tsx`; docs                                                   | Customize → Connectors lets a signed-in user add, see and remove a search key and MCP servers; secrets are write-only.                                 |

Decisions:

- **Vault reuse.** Connector records sit in `provider_credentials` under slots
  `connector:web-search` and `connector:mcp`, with the same AES-256-GCM, `${userId}:${slot}` AAD
  and key rotation as provider keys. `listProviderCredentials` skips them. No migration needed.
- **Search services: Tavily, Brave Search, Serper.** Each has a plain API-key REST API. Saving
  runs one test search with the user's key (one query billed to them) so a bad key fails at save
  time, not mid-chat.
- **MCP: Streamable HTTP only, public HTTPS only.** The client now does the real handshake
  (`initialize`, `notifications/initialized`, `Mcp-Session-Id`, JSON or SSE replies, `DELETE`
  on close). Requests go through `fetchPublicHttpsOnce` (DNS-pinned, private addresses blocked,
  no redirects, no retry so a tool call is never replayed). Stdio MCP is deleted: a user must
  never start a process on Sara's server. Up to 5 servers; each is checked by listing its tools
  before it is saved. MCP tools still need the user's approval per call (`isExternalTool`).
- **Domain boundary.** One new tracked edge: `connector.controller.ts` uses chat's MCP client to
  check a server before saving. Chat turns get connectors through `requestCredential.ts`, an
  existing edge.

## Known Issues

Fixed in the low-risk pass (T4, 2026-12-17):

- `readDevEnvJson()` no longer reads `/tmp/.dev.env.json`, and reads no dev file at all in a
  production runtime.
- `GET /api/credentials/attestation` shows master-key fingerprints only to `role: admin`.
- `fetchProvider` drops a response body after 5 minutes with no data (was `bodyTimeout: 0`).
- The vault comments now describe what buffer wiping and delete-time blanking really protect.

Still open:

- MCP servers that require OAuth sign-in (rather than an access token) are not supported yet.
- Scheduled tasks do not get the user's connectors yet; they run without web search or MCP tools.
- Connector tools load only in turns that run the primary tool loop (a tool-capable model, a
  saved conversation, no images), the same place operator tools used to load. Swarm-mode runs
  and plain replies don't get them yet.
- The live provider matrix (`npm run test:byok-live`) has never been run. It needs real
  provider keys (byok.md Phase D).

## Verification

- T1: requestCredential 9/9 and credential.controller tests pass, including the new redirect tests.
- T2: swarmToolAdapters 10/10, including the new per-model gate test.
- T3: adversarialAudit 6/6, including the new redaction test.
- Root `npm run typecheck`: exit 0. Lint and prettier are clean on the changed files.
- Root `npm test` (2026-12-17): contracts 150/150, backend 1036 passed of 1037 with 0 failures
  (1 skipped), frontend 742/743. The one frontend failure is
  `RoadmapTopicInspector.test.ts:18`, which tests `RoadmapTopicInspector.tsx`. That file
  already had uncommitted roadmap edits before this audit, and these BYOK changes are
  backend-only, so the failure is not caused by them.
- T4: startupCheck, credential, adversarialAudit and llm.service suites 127/127; backend
  `tsc --noEmit` clean.
- D1/D2 final gates (2026-12-17):
  - `npm run typecheck`: exit 0.
  - `npm run check:feature-boundaries`: exit 0.
  - `npm run lint`: exit 0, with 0 errors and 198 warnings.
  - `npm test`: contracts 150/150, backend 1039/1040 with 0 failures (1 skipped), frontend 740/741.
  - The only failure is still `RoadmapTopicInspector.test.ts`. It tests a roadmap file that
    already had uncommitted edits before this work began, so it is not a BYOK regression.
- Strictly-BYOK removal (2026-12-17):
  - backend and frontend `tsc --noEmit`: clean.
  - Backend credentials, scheduled, benchmarks and platform suites: 126/126.
  - `subagentExecutor` (includes `createDefaultWebSearchFn`): 20/20.
  - Frontend keyStore and sign-out: 17/17.
- Operator MCP and search endpoint removal (2026-12-17): full gates passed. That was typecheck,
  lint (0 errors), feature and backend-domain boundaries, the secrets audit, and `npm test`
  with backend 1038/1039, 0 failures. The only failure was the roadmap test.
- User connectors T5–T7 (2026-12-17):
  - `npm run typecheck`, `npm run build`, `check:feature-boundaries`, `audit:secrets`: exit 0.
  - `check:backend-domain-boundaries`: exit 0, with 35 edges (1 new edge, recorded with its reason).
  - `npm run lint`: 0 errors, 197 warnings.
  - `npm test`: contracts 150/150, backend 1044/1045 with 0 failures (1 skipped), frontend
    742/743. The only failure is the same roadmap test.
  - `format:check` flags 152 files, all under the in-progress roadmap work
    (`specs/roadmap-node-guides/work`, `features/roadmaps`). None of them are connector files.
  - New tests:
    - `connector.controller.test.ts` 4/4: sign-in required; key checked before saving and
      never returned; per-user isolation; connector rows kept out of the provider list; MCP
      server checked before saving; duplicate and HTTP URLs refused.
    - `subagentExecutor` MCP tests: handshake, SSE reply on a stream that stays open, token,
      session id, close, unreachable server skipped.
    - Frontend `connectorStore.test.ts` 2/2.
    - Redaction test for Tavily keys, the Brave header and MCP session ids.
