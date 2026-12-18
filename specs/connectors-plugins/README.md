# Connectors and plugins at Codex / Lovable / OpenCode / Antigravity level

Goal: Customize → Connectors and Customize → Plugins offer what users expect from current agent
products, under Sara's rule that users bring every credential (see
[../byok-hardening/README.md](../byok-hardening/README.md)).

## What the reference products ship (researched 2026-12-17)

- **Codex:** plugins bundle skills, app connectors and MCP servers into one install. A
  directory launched in March 2026 and grew to 90+ plugins. MCP servers with OAuth sign in
  through `codex mcp login`.
- **Lovable:** about 170 connectors, of two kinds. Personal chat connectors are MCP servers
  signed in with the user's own account (Notion, Linear, Sentry, Atlassian, Canva, Miro and
  others). Shared app connectors use one account for a published app.
- **OpenCode:** remote MCP uses OAuth by default: discovery, dynamic client registration,
  PKCE, then token refresh. Credentials are stored outside project config. Plugins add tools,
  hooks and commands.
- **Antigravity:** an in-app MCP store grouped by category (databases, developer tools,
  design, security, analytics/AI/cloud).

What all four have in common, and Sara lacked before this work:

1. MCP sign-in with OAuth. Most popular hosted MCP servers (Notion, Linear, Sentry, Atlassian,
   Vercel, Neon, Figma) accept only OAuth.
2. A browsable directory with one-click connect.
3. Plugins that actually change behaviour. Sara's old plugin list was a localStorage toggle
   that nothing read, and the tab said "not available yet".

## Tasks

| ID  | Write scope                                                                                                               | Definition of Done                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | `packages/contracts/src/types/connectorCatalog.ts`                                                                        | A reviewed catalog of hosted MCP servers, each with its category, URL and auth kind (`oauth`, `token`, `none`).                                                                           |
| C2  | credentials `mcpOAuth.ts`, `connectorVault.ts`, `connector.controller.ts`/routes, `requestCredential.ts`; chat MCP client | OAuth sign-in to an MCP server works end to end: discovery, registration, PKCE, encrypted state, code exchange, refresh before use. Tokens stay in the vault and never reach the browser. |
| C3  | frontend customize `ConnectorsPanel.tsx`, `connectorStore.ts`                                                             | A directory with search and categories; connect by OAuth, by token or with no auth; reconnect; remove; a custom server form; the OAuth return is handled.                                 |
| P1  | `packages/contracts/src/types/pluginCatalog.ts`                                                                           | Curated plugins: workflow instructions, the connectors each uses, and starter prompts.                                                                                                    |
| P2  | credentials `connectorVault.ts` (installed plugins), `connector.controller.ts`/routes, chat controller/service            | Installed plugins are stored per account. Their instructions reach the system prompt of that user's chat turns.                                                                           |
| P3  | frontend `features/plugins/**`, Customize page                                                                            | The Plugins tab installs and uninstalls for real, shows each plugin's required connectors with their status, and links to connect them. The dead localStorage list is removed.            |

Order: C1 → C2 → C3, then P1 → P2 → P3. Gates: affected suites after each task, then the full
root gates.

## Decisions

- **OAuth state is stateless.** `state` is an AES-256-GCM blob under the vault key (purpose AAD
  `mcp-oauth-state`). It holds the user id, server, PKCE verifier, client registration, token
  endpoint and a 10-minute expiry. Serverless instances need no shared store. Completing the
  flow requires the same signed-in user (`state.uid === principal.uid`).
- **Redirect lands on the app, not the API.** In production `/api` requires a bearer token,
  which a browser redirect cannot carry. The authorization server redirects to
  `/chat?view=customize&category=Connectors`, and the page posts `code` + `state` to
  `POST /api/connectors/mcp/oauth/complete` with the user's session.
- **Every OAuth request is SSRF-guarded:** resource metadata, authorization server metadata,
  registration and token. Each uses the DNS-pinned HTTPS fetch.
- **Plugins never run code.** A plugin is curated instructions plus the connectors it uses.
  Users cannot upload executable plugins: OpenCode-style JS hooks would run on Sara's server.
- **Installed plugins live in the account vault** (slot `settings:plugins`). This needs no
  migration and follows the account across devices.

## Follow-up pass (2026-12-17): closing the "not done" list

- **C4 Live catalog check.** All 24 catalog URLs were probed live: every one answers, with
  either 401 plus `resource_metadata` or 200. Sara's own `discoverMcpOAuth` was then run against
  all 18 sign-in servers, and discovery succeeded on every one. Corrections from the probe:
  Semgrep, Stripe and PostHog moved from token to OAuth sign-in, and Hugging Face needs no
  sign-in. Asana is the only sign-in server without dynamic client registration, so it is
  marked `ownOAuthClient`.
- **C5 Bring-your-own OAuth app.** When a server has no registration endpoint, `/mcp/oauth/start`
  answers 422 `needs_oauth_client` with the redirect URL. Customize then shows that URL to
  register, plus client ID and optional secret fields. The client goes only into the sealed
  state and the encrypted grant, and is never shown to the browser again. Reconnecting reuses
  the saved app, and that app belongs to one account only.
- **C6 Legacy HTTP+SSE transport.** If a Streamable HTTP POST gets a 4xx other than
  401/403/429, the client retries with the 2024-11-05 transport: a GET opens the stream, the
  `endpoint` event names the POST URL, and replies arrive on the stream. The endpoint must be
  on the server's own origin, so the token is never sent anywhere else. The stream lives for
  the chat turn; the 8-second deadline bounds only the setup.
- **C7 Scheduled runs.** Scheduled runs get the owner's plugin guidance. Swarm mode already
  had it, because plugin guidance is part of the system instruction that every route shares.

Decision: connector tools (MCP, web search) stay out of scheduled runs and swarm specialists.
Every tool call needs someone who can approve it, and an unattended run or a specialist session
has no one. This matches the existing test that leaves web search and MCP tools out of
specialist sessions.

## Known Issues

- Catalog URLs and OAuth discovery were checked live, but no real account has signed in from
  Sara end to end. That needs vendor accounts.
- GitHub and Render stay token connectors: a personal token is simpler than registering an
  OAuth app. Either can still sign in through "Add any MCP server" with the user's own OAuth app.
- Concurrent OAuth refreshes for the same user and server share one token exchange within a
  backend process (`refreshMcpGrantSingleFlight` in `requestCredential.ts`). The refresh re-reads
  the vault before saving, so it never drops another server's edits and never overwrites a grant
  whose access token changed meanwhile (a newer sign-in, or a refresh by another instance). Across
  separate serverless instances two refreshes can still both run; only a failure that lands after
  the other instance read the vault, but before it saved, can still mark the server "Sign-in
  expired". Reconnecting fixes it.
- Every tool-loop turn reconnects to each MCP server (up to 8 seconds each, run in parallel).
- A legacy SSE server that sends nothing for 5 minutes during one chat turn is disconnected by
  the HTTPS client's idle limit. That turn's later calls to it fail, and the next turn reconnects.
- BYO OAuth app connectors (such as Asana) now show a **Change app** action in Your MCP servers so users can supply a different client ID/secret without removing the server first.
- Connector tools are not available to scheduled runs or swarm specialists, by design (see
  the decision above).
- The plugin catalog is curated in code. There is no user-authored plugin format yet, by
  design: plugins must not run code on Sara's server.

### Hostile plugin audit (2026-12-18)

- **BLOCKING (FIXED) — Stale `disabledPluginIds` could HTTP-400 chat turns**: `ChatRequestSchema.disabledPluginIds` was capped at `MAX_INSTALLED_PLUGINS` (8), while browser `localStorage` retained disabled IDs across plugin installs/uninstalls and catalog changes. Raised the schema cap to `Math.max(MAX_INSTALLED_PLUGINS, PLUGIN_CATALOG.length)` (`packages/contracts/src/schemas/index.ts`) and sanitized `disabledPluginIds` (catalog-only, deduplicated) and `disabledConnectors` (deduplicated, capped at 40) in `frontend/src/features/chat/state/chatToolSelection.ts`.
- **BLOCKING (FIXED) — Initial load race could wipe installed plugins**: Clicking **Install** before initial `GET /api/plugins` resolved sent `PUT /api/plugins { pluginIds: [id] }`, overwriting previously installed plugins; an in-flight `PUT` could also apply to state after an account switch or sign-out. Added `loading` state and an `activeUserIdRef` guard in `frontend/src/features/plugins/state/pluginStore.ts` and disabled plugin buttons while `loading` in `CustomizePluginsTab.tsx`.
- **BLOCKING (FIXED) — Same-turn OAuth refresh failure stayed in `connectedConnectorIds`**: When an expired MCP grant failed to refresh during a turn, `connectedConnectorIds` still included that connector, suppressing `pluginGapLine` ("Not connected") and reconnect suggestions. Tracked `invalidatedServerKeys` in `backend/src/domains/credentials/application/requestCredential.ts` and excluded them from `connectedConnectorIds`.
- **BLOCKING (FIXED) — Per-chat `@web-search` toggle produced a false "not set up" prompt**: Passing `webSearch: Boolean(webSearch && !webSearchOff)` to `buildPluginInstructions` told the model `"Web search isn't set up: ask the user to add a search key in Customize"` whenever a user intentionally switched web search off for one chat. Changed to `Boolean(webSearch)`.
- **BLOCKING (FIXED) — Unthrottled `PUT /api/plugins`**: Added `pluginMutationRateLimiter` (30 req/min) to `PUT /api/plugins` in `backend/src/domains/credentials/http/connector.routes.ts`.
- **NON-BLOCKING (FIXED) — Vault plugin list sanitization**: `getInstalledPlugins` and `saveInstalledPlugins` in `connectorVault.ts` now deduplicate and filter unknown catalog IDs defensively before slicing to `MAX_INSTALLED_PLUGINS`.
- **NON-BLOCKING (FIXED) — Mobile connector status & limit tooltip**: `CustomizePluginsTab.tsx` now displays connector requirement status on `< sm` viewports (no longer `hidden`) and exposes a `title` tooltip explaining the 8-plugin limit when **Install** is disabled.
- **NON-BLOCKING (OPEN — by design)**: `CustomizePluginsTab` inline **Use** button launches `plugin.starterPrompts[0]`; additional starter prompts remain in `pluginCatalog.ts` for future UI.

## Verification (2026-12-17, after the follow-up pass)

- `npm run typecheck`, `npm run build`, `check:feature-boundaries`,
  `check:backend-domain-boundaries` (36 tracked edges, none new) and `audit:secrets`: all exit 0.
- `npm run lint`: 0 errors, 197 warnings (unchanged).
- `npm test`: contracts 150/150, backend 1051/1052 with 0 failures (1 skipped), frontend
  744/745. The only failure is `RoadmapTopicInspector.test.ts`, from the in-progress roadmap
  work.
- Prettier is clean on every changed and new file outside the roadmap work.
- New tests in this pass:
  - Backend `connector.controller.test.ts` 8/8:
    - A server without registration answers `needs_oauth_client` with the redirect URL.
    - The user's own app signs in, and its secret reaches only the token endpoint.
    - Reconnecting reuses the saved app; another account can't use it.
  - Backend `subagentExecutor.test.ts`, MCP connector cases 4/4:
    - Legacy HTTP+SSE fallback: the stream stays open for tool calls and closes on dispose.
    - An endpoint on another site is refused before the token is sent.
  - Backend `scheduledTaskCredential.test.ts`: scheduled runs get the owner's plugin guidance,
    no connector tools, and no other account's plugins.
  - Frontend `connectorStore.test.ts` 5/5: the `needs_oauth_client` error is surfaced, and an
    empty secret is never sent.
  - Browser (`frontend/e2e/connectors-panel.spec.ts`), Chromium and WebKit 4/4:
    - The directory, status pills and filters render.
    - The own-OAuth-app form scrolls into view with focus, sends the client ID and continues
      to the vendor's sign-in.
- Live checks (2026-12-17, Round 5): **78/78** catalog URLs respond over HTTP (0 probe errors), **67/67** OAuth connectors pass Sara's own `discoverMcpOAuth` (0 failures), **0** DCR mismatches (all 13 OAuth servers without dynamic client registration are marked `ownOAuthClient`), and all **17** plugins have **0** broken connector references.
- Not done: no real vendor account has completed end-to-end OAuth sign-in from Sara.
