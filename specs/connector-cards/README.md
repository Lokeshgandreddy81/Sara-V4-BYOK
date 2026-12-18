# Connector cards in chat (+ per-connector verification)

Goal: when a question needs a connector the user hasn't connected, Sara shows that connector as a
card in the chat and the user connects it right there (as Claude.ai, Codex and Antigravity do).
Alongside, each catalog connector is verified live, one pair at a time.

## Verification log

| Connector | Auth  | Result (2026-12-18)                                                                                                                                                                                                 |
| --------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DeepWiki  | none  | PASS: 3 tools; `ask_wiki_question`, `read_wiki_structure` and `read_wiki_contents` return real answers.                                                                                                             |
| GitHub    | token | Up to the token step: no token is refused with a clear error. A tool call needs a PAT: `GITHUB_MCP_TOKEN=… npm run test:mcp-live`.                                                                                  |
| Sentry    | oauth | Sign-in metadata, registration (`tosara.in` and localhost) and consent page all PASS. Tools need a real Sentry sign-in.                                                                                             |
| Vercel    | oauth | FAIL in production before T1: Vercel refuses dynamic registration for any redirect except loopback and its reviewed clients (`invalid_redirect_uri`). Vercel accepts Client ID Metadata Documents (CIMD), hence T1. |

2026-12-18, second pair:

- **Netlify** (oauth): PASS through the consent step. Registration works for `tosara.in` and
  localhost, and the authorize step redirects to `app.netlify.com/authorize`. Tools need a real
  Netlify sign-in. Its metadata also lists a `claudeai` scope; Sara requests it and Netlify
  accepts.
- **Render** (token): FIXED. Render lists all 59 tools to any key, even an invalid one, and
  rejects the key only when a tool runs (`list_workspaces` returns `unauthorized`). Sara used to
  save a wrong key as "Connected: 59 tools". Now the catalog's `tokenCheckTool` (`list_workspaces`)
  is called before saving, and a wrong key gets a 422.

2026-12-18, third pair:

- **Context7** (none): PASS. 2 tools. `resolve_library_id` found `/vercel/next.js` in 2.2 s,
  and `query_docs` returned real Next.js docs (matcher config) in 0.9 s. Schemas convert for
  every provider.
- **Semgrep** (oauth): FIXED. Semgrep's sign-in server answers `error=invalid_target` to every
  RFC 8707 `resource` value (`/`, no slash, `/mcp`) and continues only when it is left out. The
  catalog flag `omitResourceIndicator` makes Sara leave `resource` out of sign-in and token
  requests. With the fix, sign-in reaches Semgrep's login (`semgrep.dev/oauth/external/callback`)
  from both `tosara.in` and localhost.

2026-12-18, fourth pair:

- **Cloudflare Docs** (none): PASS. 2 tools. `search_cloudflare_documentation` ("Workers KV
  binding") returned the KV namespace docs in 3.8 s; `migrate_pages_to_workers_guide` returned
  its guide. Both are cut to the 12K-character result cap.
- **Notion** (oauth): PASS through the consent step. Registration works for `tosara.in` and
  localhost, and the authorize step redirects to Notion's own consent
  (`api.notion.com/v1/oauth/authorize`). Tools need a real Notion sign-in. Notion advertises
  CIMD, so production signs in with the metadata document, like Vercel and Semgrep.

2026-12-18, fifth pair:

- **Hugging Face** (none): PASS. Anonymous use now lists 3 tools (`hf_whoami`,
  `hub_repo_details`, `hf_fs`). `hf_fs` covers search, papers, Spaces and docs: `search`
  ("sentiment analysis") and `ls hf://papers/trending` both return real results. Anonymous use is
  rate limited; signing in (it offers OAuth + DCR + CIMD) raises the limit. Kept `auth: "none"`.
- **Linear** (oauth): PASS through the consent step. Registration works for `tosara.in` and
  localhost, and Linear shows its consent page "Sara is requesting access". Advertises CIMD.
- **FIXED, all connectors:** Sara cut every MCP tool description to 500 characters. Measured full
  lengths: `hf_fs` 3,674, Context7 `resolve-library-id` 1,864, Microsoft Learn 716–1,065. The
  cut dropped the usage instructions the model needs. Descriptions are now kept whole up to 4,000
  characters, inside a 48,000-character budget per turn that cuts only the longest ones, and
  never below 500.

2026-12-18, sixth pair:

- **Atlassian (Jira & Confluence)** (oauth): PASS through the login step. Registration works for
  `tosara.in` and localhost, and the authorize step redirects to `id.atlassian.com/login`.
  Advertises CIMD. Its metadata lists about 50 scopes (Jira, Confluence, Bitbucket, Loom, Trello,
  …) and Sara asks for all of them. Its tool count is unknown without a sign-in; if it lists more
  than 64, the per-server cap applies.
- **Asana** (own OAuth app): FIXED. No dynamic registration ("not supported with Asana's V2 MCP
  Server"), so users bring their own app, as the catalog already said. The entry had no setup
  text, and Sara sent `scope=default`, which Asana's guide says to remove ("Invalid scope(s)
  requested"). Now `oauthScopes: []` sends no scope, and `oauthSetup` tells the user to create an
  **MCP app** at app.asana.com/0/my-apps, add the redirect URL, allow their workspace, and use the
  client secret, which is required. The resource `…/v2/mcp` matches Asana's published metadata.

2026-12-18, seventh to ninth pairs:

- **monday.com** (oauth): PASS through the login step for `tosara.in` and localhost
  (`auth.monday.com`). Advertises CIMD.
- **Intercom** (oauth): BLOCKED BY VENDOR in production. Registration refuses any redirect that
  isn't on Intercom's allowlist ("not in the allowlist, reach out to Intercom Customer Support").
  localhost is allowed and reaches the consent page. No CIMD. The bearer-token alternative is
  against Intercom's terms for third-party apps. **Action (owner): ask Intercom Customer Support
  to allowlist `https://www.tosara.in/chat?view=customize&category=Connectors` (and the apex
  domain).** EU workspaces use `mcp.eu.intercom.com`, which isn't in the catalog. Marked
  `needsVendorApproval`.
- **Figma** (oauth): BLOCKED BY VENDOR. "Only clients listed in the Figma MCP catalog … can
  connect"; registration answers 403 to Sara from any address. **Action (owner): join Figma's MCP
  client waitlist (form linked from the remote-server installation docs).** Marked
  `needsVendorApproval`.
- **Canva** (oauth): PARTIAL. Registration works, but the authorize step answers "Invalid
  redirect URI" for `tosara.in` (localhost passes). Canva advertises CIMD, which production uses,
  so recheck with one real sign-in after deploy. Canva's setup docs couldn't be fetched (403).
- **Supabase** (oauth): PASS through the consent step for `tosara.in` and localhost (redirects to
  `supabase.com/dashboard/authorize`).
- **Neon** (oauth): PASS. The consent page "Connect Sara to Neon" shows the right redirect for
  both origins. Advertises CIMD.
- **Added:** a refused registration (`invalid_redirect_uri` or 403) now tells the user the
  service hasn't approved Sara yet, instead of a vague error. `needsVendorApproval` connectors
  are never offered as chat cards.

2026-12-18, tenth pair:

- **Prisma Postgres** (oauth): PASS through the login step for `tosara.in` and localhost
  (`auth.prisma.io/login`). Sara asks for `workspace:admin offline_access`, which is what Prisma
  lists. An invalid token is refused (`Invalid access token`).
- **Stripe** (oauth): PASS through the login step for `tosara.in` and localhost
  (`dashboard.stripe.com/login` → `access.stripe.com/mcp/oauth2/authorize`). An invalid token is
  refused (`invalid_api_key`).

2026-12-18, eleventh pair:

- **PayPal** (oauth): PASS through the consent step for `tosara.in` and localhost
  (`paypal.com/connect`). Advertises CIMD. Like Render, it lists all 46 tools to any token, and it
  reports a rejected token as a normal result (`{"ok":false,"status":401,…"Token signature
verification failed"}`, no `isError`). That doesn't affect connecting, because Sara only saves
  a PayPal token issued by PayPal's own sign-in. A revoked token would surface to the model as that
  text rather than as a tool error.
- **PostHog** (oauth): PASS through the consent step for `tosara.in` and localhost. Its
  "Authenticate with PostHog" page first asks which region (US/EU) the project is in. An invalid
  token is refused (401). Advertises CIMD.

2026-12-18, twelfth pair:

- **GitLab** (oauth): PASS through the login step for `tosara.in` and localhost
  (`gitlab.com/users/sign_in`). Scope `mcp`. A fake token gets 0 tools.
- **Cloudflare Observability** (oauth): PASS through the consent step for `tosara.in` and
  localhost (Cloudflare's "Sara is requesting access", showing the right redirect). A fake token
  gets 0 tools.

2026-12-18, thirteenth pair:

- **Cloudflare Bindings** and **Cloudflare Builds** (oauth): PASS through the consent step for
  `tosara.in` and localhost (Cloudflare's "Sara is requesting access", showing the right
  redirect). A fake token gets 0 tools.

2026-12-18, fourteenth pair:

- **Buildkite** (oauth): PASS through the consent step for `tosara.in` and localhost
  (`buildkite.com/oauth/authorize` with `access_type=offline`). A fake token gets 0 tools.
- **Postman** (oauth): PASS through the consent step for `tosara.in` and localhost ("Sara is
  requesting authorization … via the Postman MCP Server"). A fake token gets 0 tools. Advertises
  CIMD.

2026-12-18, fifteenth pair:

- **Honeycomb** (oauth): PASS through the login step for `tosara.in` (redirects to
  `ui.honeycomb.io/login`). Honeycomb requires `state` to be at least 8 characters. Sara's sealed
  state is far longer; only the probe's one-character placeholder tripped it (`invalid_state`).
  A fake token gets 0 tools. Advertises CIMD.
- **Axiom** (oauth): PASS through the login step for `tosara.in` and localhost
  (`auth.axiom.co/connect/login`). A fake token gets 0 tools. Advertises CIMD.

2026-12-18, sixteenth pair:

- **Rootly** (oauth): PASS through the login step for `tosara.in` and localhost
  (`rootly.com/users/sign_in`). A fake token gets 0 tools.
- **PagerDuty** (own OAuth app): FIXED. No dynamic registration. It advertises CIMD, but its docs
  say CIMD works only for listed clients (ChatGPT, Claude, Claude Code, VS Code, Codex, Copilot
  CLI): "Other clients cannot use CIMD at this time." In production Sara would have tried CIMD and
  failed instead of asking for the user's app. Now catalog connectors marked `ownOAuthClient`
  skip CIMD and go straight to the own-app prompt. Added `oauthSetup`: Integrations → Developer
  Tools → App Registration → New App → OAuth (Scoped OAuth, `pd_advance.write`) → redirect URL →
  client ID and secret.

2026-12-18, seventeenth pair:

- **Railway** (oauth): PASS through the login page for `tosara.in` and localhost (redirects
  followed: interaction → `railway.com/login`, "Welcome to Railway"). A fake token gets 0 tools.
  Advertises CIMD.
- **Heroku** (oauth): PASS through the consent page for `tosara.in` and localhost ("Login for
  Model Context Protocol | Heroku … Sara", showing the right redirect). A fake token gets 0 tools.

2026-12-18, eighteenth pair:

- **LaunchDarkly** (oauth): PASS through the sign-in page for `tosara.in` and localhost
  (`app.launchdarkly.com/trust/oauth/authorize` → "Sign in"). Scopes `reader writer observability
offline_access`. A fake token gets 0 tools. Advertises CIMD.
- **Socket** (oauth): PASS through the login step for `tosara.in` and localhost
  (`socket.dev/auth/login` → `/oauth/consent`). Read-only scopes (`packages:list alerts:list
threat-feed:list`). A fake token gets 0 tools. Advertises CIMD.

2026-12-18, nineteenth pair:

- **Jam** (oauth): PASS through the sign-in page for `tosara.in` and localhost (redirect followed
  to `jam.dev/oauth/authorize`, the Jam app page; no error). A fake token gets 0 tools.
- **Apify** (oauth): PASS through the authorize page for `tosara.in` and localhost (Apify Console
  loads; it renders client-side, so the probe sees no further). Scope includes
  `full_api_access`. Apify also accepts an Apify API token as a Bearer header (its 401 says so),
  but the catalog's sign-in is the better path. A fake token gets 0 tools. Advertises CIMD.

2026-12-18, twentieth pair (every tool run):

- **Microsoft Learn** (none): PASS. All 3 tools return real content: `microsoft_docs_search`
  (0.8 s), `microsoft_docs_fetch` (0.6 s) and `microsoft_code_sample_search` (TypeScript Azure
  Functions sample, 1.2 s). Results hit the 12K cap.
- **AWS Knowledge** (none): PASS. All 5 tools return real content: `search_documentation`,
  `read_documentation` (S3 presigned URLs), `list_regions`, `get_regional_availability` (Lambda in
  us-east-1), and `retrieve_skill` chained from a search result (`aws-cdk`, 8.5K). Its
  descriptions carry required call order ("Call `search_documentation` FIRST and copy `skill_name`
  verbatim"); `read_documentation`'s is 2,118 characters. Before the description fix those
  instructions were cut at 500.

2026-12-18, twenty-first pair (every tool run):

- **OpenAI Docs** (none): PASS. All 5 tools return real content: `search_openai_docs` (structured
  outputs, 0.6 s), `list_openai_docs`, `fetch_openai_doc` (the URL taken from the search hit: the
  Structured Outputs guide, 0.8 s), `list_api_endpoints` (`/agents`, `/chat/completions`, …), and
  `get_openapi_spec` for `/chat/completions` (path or full API URL; a docs-page URL is refused
  with "Use list_api_endpoints"). Long results hit the 12K cap.
- **Astro Docs** (none): PASS. `search_astro_docs` ("content collections schema") returns the
  content-collections guide in 0.7 s.

2026-12-18, twenty-second pair:

- **Exa** (none): PASS. It now lists 2 tools: `web_search_exa` (MCP authorization spec, 0.5 s)
  and `web_fetch_exa` (the spec page, 0.7 s). The code-search tool the catalog mentioned is gone,
  so the description now reads "Search the web and read pages with Exa".
- **ClickUp** (oauth): PASS through the authorize step for `tosara.in` and localhost (ClickUp's
  MCP server brokers the sign-in: `app.clickup.com/api` with its own callback). Scopes `read
write`. A fake token gets 0 tools. Advertises CIMD.

2026-12-18, twenty-third pair:

- **Todoist** (oauth): PASS through the login step for `tosara.in` and localhost
  (`todoist.com/users/showlogin` → `app.todoist.com/oauth/authorize`). Scope `data:read_write`.
  A fake token gets 0 tools. Advertises CIMD.
- **Miro** (oauth): PASS through the consent page for `tosara.in` and localhost ("Sara wants to
  access your Miro boards via Miro MCP", returning to the right redirect). Scopes `boards:read
boards:write openid email`. A fake token gets 0 tools.

2026-12-18, twenty-fourth pair:

- **Lucid** (oauth): PASS through the consent page for `tosara.in` and localhost ("Do you
  authorize the following site to connect to your Lucid account? www.tosara.in"). Its 401 sends
  no `WWW-Authenticate`, but discovery finds the well-known metadata anyway. A fake token gets 0
  tools. Advertises CIMD.
- **Gamma** (oauth): BLOCKED BY VENDOR. Registration answers `invalid_redirect_uri` ("redirect_uri
  not allowed") for `tosara.in` and localhost alike. Gamma's docs: "Registration succeeds only if
  every redirect URI your client sends matches a pattern Gamma has allowlisted." The MCP server
  is OAuth-only (API keys work only on the REST API). **Action (owner): submit Gamma's "Request
  MCP Access" form (linked from developers.gamma.app → Connect your own agent) with
  `https://www.tosara.in/chat?view=customize&category=Connectors`, the apex variant and
  `http://localhost:5173/chat?view=customize&category=Connectors`; it asks for a 256×256 logo.**
  Marked `needsVendorApproval`.

2026-12-18, twenty-fifth pair:

- **Webflow** (oauth): PASS through the consent page for `tosara.in` and localhost ("Webflow MCP
  — Sara is requesting access", listing Designer API and CMS abilities). It advertises no
  scopes, so none is sent. A fake token gets 0 tools.
- **Wix** (oauth): PASS through sign-in for `tosara.in` and localhost (forwards to
  `users.wix.com/signin`, then Wix's consent step). Requests `offline_access` for long-lived
  access. A fake token gets 0 tools.

2026-12-18, twenty-sixth pair:

- **HeyGen** (oauth): PASS through sign-in for `tosara.in` and localhost. DCR succeeds and the
  authorize step forwards to `app.heygen.com/oauth/authorize` with Sara's return address, which
  loads HeyGen's app (it renders client-side, so the probe sees no error and no further text).
  Scopes `openid profile email`. A fake token gets 0 tools. Advertises CIMD.
- **Hex** (oauth): PASS through sign-in for `tosara.in` and localhost (forwards to
  `app.hex.tech/mcp/oauth`, then to the `app.hex.tech/login` page). Requests `offline_access`. A
  fake token gets 0 tools.

2026-12-18, twenty-seventh pair:

- **Airtable** (oauth): PASS through registration and authorize for `tosara.in` and localhost
  (forwards to `airtable.com/login?continue=/oauth2/v1/authorize…` with Sara's return address).
  The login page answers the scripted probe with a "Verify it's you" bot check (403); that is
  Airtable's anti-automation screen for non-browser traffic, not a refusal of Sara. Requests
  record, schema, comment and base read/write scopes. A fake token gets 0 tools. Advertises CIMD.
- **Sanity** (oauth): PASS through sign-in for `tosara.in` and localhost. Sanity's MCP server
  brokers the login itself (its own `mcp.sanity.io/oauth/callback`, then back to Sara), ending
  on `www.sanity.io/login`. Scope `global`. A fake token gets 0 tools.

2026-12-18, final sweep (all remaining connectors at once):

- **PASS through the vendor's sign-in or consent step, for `tosara.in` and localhost; a fake token
  gets 0 tools:**
  - Plaid (Plaid Dashboard consent page, renders client-side).
  - Mercury (forwards to `oauth2.mercury.com`; asks read plus request-only money-movement scopes).
  - Amplitude (forwards to `auth.amplitude.com`; advertises CIMD).
  - Mixpanel (forwards to `mixpanel.com/oauth/authorize/`).
  - Granola (forwards to `mcp-auth.granola.ai`; advertises CIMD).
  - Fireflies (brokers login through its own callback, then back to Sara; advertises CIMD).
  - Attio (forwards to `app.attio.com/auth/sign-in`).
  - Close (forwards to `app.close.com/login`).
  - Zapier ("Zapier MCP" consent page, renders client-side).
- **Square**: BLOCKED BY VENDOR on the live site. Registration answers `invalid_redirect_uri`
  ("domain not in allowlist") for `tosara.in`; localhost registers and reaches Square's approval
  page. No CIMD. Marked `needsVendorApproval`. **Action (owner): submit Square's MCP allowlist
  request form (linked from developer.squareup.com/docs/mcp) for `tosara.in` and `www.tosara.in`.**
- **Dropbox**: FIXED. Registration is refused everywhere except bare loopback addresses
  ("Only pre-registered MCP trusted partners are allowed"), and Dropbox doesn't accept CIMD.
  Dropbox's docs support a user's own Dropbox app instead, so the entry is now `ownOAuthClient`
  with App Console steps, and `oauthScopes` pinned to the 9 scopes the MCP server lists (so the
  app the steps produce grants exactly what Sara asks for).
- **Slack, HubSpot, Box** (own OAuth app): no automatic registration, as the catalog already said,
  but none had setup steps. Added them from each vendor's docs:
  - Slack: only internal (own-workspace) or Marketplace apps can use Slack's MCP server.
  - HubSpot: Development → MCP Connectors → Create MCP connector.
  - Box: Admin Console → Integrations → Box MCP server → Add Integration Credentials.

  New catalog rule: every `ownOAuthClient` connector must carry `oauthSetup`.

- **Google Workspace (8)**: Gmail, Drive, Calendar, Docs, Sheets, Slides, Chat and Tasks all
  answer `initialize` and point to `accounts.google.com` with 2–20 scopes. Each needs the user's
  own Google OAuth client (steps already in the catalog). A real sign-in needs one.

## Tasks

| ID  | Task                                                                                                                                                     | Write scope                                                                                      | Depends | Definition of Done                                                                                                                          |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | CIMD sign-in: serve Sara's client metadata document; use it as `client_id` where the server advertises `client_id_metadata_document_supported`, else DCR | `backend/src/domains/credentials/**`, `backend/src/app.ts`                                       | —       | Unit tests for doc + CIMD/DCR choice; Vercel no longer depends on DCR in production; falls back to DCR when the doc isn't reachable (local) |
| T2  | `suggest_connector` tool: offered to the model with the unconnected catalog connectors; emits a `connector_suggestion` stream event and ends the turn    | `packages/contracts/src/**`, `backend/src/domains/chat/**`                                       | —       | Tool listed only for unconnected catalog ids; event carries catalog id + reason; unit tests                                                 |
| T3  | Connector card in the message: logo, name, reason; Connect (one click / token / sign-in); "Connected — try again" resends the question                   | `frontend/src/features/chat/**`, `frontend/src/features/customize/**` (reuse of connect helpers) | T2      | Card renders from the event, connects all three auth kinds, retry resends; design system respected                                          |
| T4  | Verify: typecheck, tests, build, live check                                                                                                              | —                                                                                                | T1–T3   | All gates green                                                                                                                             |

## Known Issues

### Pre-audit vendor & connector issues

- PagerDuty: Sara requests every scope PagerDuty advertises. A Scoped OAuth app limited to fewer
  scopes may refuse that; needs one real sign-in with a user app. EU accounts use
  `mcp.eu.pagerduty.com`, which isn't in the catalog (same for Intercom EU).
- DeepWiki `read_wiki_contents` on large repos (React: ~718K chars) is cut to the 12K-character
  tool-result cap; the model should prefer `ask_wiki_question` there.
- GitHub catalog says "Actions runs"; GitHub's default toolsets may not include Actions. Confirm
  with a PAT run.

### Hostile audit findings (2026-12-18)

- **BLOCKING (FIXED) — Card injection via model or tool output**: The model or an MCP tool could
  emit a raw ` ```sara-connector ` / `~~~sara-connector` fence (including for
  `needsVendorApproval` connectors) and render an interactive card in `AssistantResponse`. Fixed by
  stripping all model-emitted connector-card fences (`stripConnectorCardFences`) across every chat
  response path (primary tool loop, fallback loop, swarm, plain generation, stream and non-stream)
  before appending authoritative tool-verified cards, guarding streaming `onDelta` so stripping
  never duplicates streamed text, and rejecting `needsVendorApproval` entries in
  `parseConnectorCard`.
- **BLOCKING (FIXED) — `ownOAuthClient` bypassed when `registration_endpoint` is advertised**:
  `startMcpOAuth` only returned `needs_oauth_client` when `!metadata.registrationEndpoint`, so
  `ownOAuthClient` connectors that still advertise a partner-only registration endpoint (such as
  Dropbox) attempted DCR instead of prompting for the user's OAuth app. Fixed by enforcing
  `requiresOwnClient = Boolean(fromCatalog?.ownOAuthClient || !metadata.registrationEndpoint)` and
  matching catalog URLs via `normalizeConnectorUrl`.
- **BLOCKING (FIXED) — Host-header spoofing and CDN cache poisoning on CIMD endpoint**:
  `GET /api/oauth/client-metadata.json` built `client_id` directly from `req.protocol` and
  `req.get("host")` with `Cache-Control: public, max-age=3600` and no `Vary` header. Fixed by
  honoring a validated `PUBLIC_APP_ORIGIN` env var when set, strictly validating `Host` (`400` +
  `Cache-Control: no-store` on malformed hosts), and emitting `Vary: Host, X-Forwarded-Proto` for
  request-derived origins.
- **BLOCKING (FIXED) — Overly permissive OAuth `redirectUri` validation**: `validRedirectUri`
  accepted any `/chat` query string or hash fragment instead of the exact canonical
  `MCP_OAUTH_RETURN_PATH`. Tightened to require `pathname + search === MCP_OAUTH_RETURN_PATH` and
  an empty `hash`.
- **BLOCKING (FIXED) — Unguarded `sessionStorage` return URL parsing**: `ConnectorsPanel` passed
  the raw `sara:connector-card-return` value directly to `new URL(...)` without `try/catch` or
  `/chat` path restriction. Replaced with `safeChatReturnUrl` (try/catch, same-origin
  `http:`/`https:`, pathname `"/chat"`).
- **BLOCKING (FIXED) — Unvalidated `openOAuthState` payload**: `openOAuthState` cast decrypted JSON
  directly without verifying required fields or that `tokenEndpoint` is HTTPS. Added runtime
  schema and HTTPS `tokenEndpoint` validation.
- **BLOCKING (FIXED) — Missing `tokenCheckTool` on OAuth completion and missing `connectorCards` on
  fallback tool loop**: `completeMcpOAuth` omitted catalog `tokenCheckTool` when calling
  `countServerTools`, and the `!primaryAdapter` (`runAnthropicToolLoop`) fallback in
  `chat.service.ts` dropped `connectorCards`. Both are now wired.
- **NON-BLOCKING (FIXED) — CIMD self-check latency and repeated fetches**: `metadataDocumentClientId`
  re-fetched Sara's own origin on every OAuth start without a short timeout or cache. Added a 3s
  timeout and a 5-minute per-fetcher `WeakMap` cache.
- **NON-BLOCKING (FIXED) — Exceeding `MAX_CARDS_PER_TURN` terminated the turn**: Returning
  `terminatesTurn: true` when the cap was reached prematurely ended the turn instead of returning
  `isError: true`. Fixed in `connectorSuggestion.ts`.
- **NON-BLOCKING (FIXED) — UX & state polish**: `ConnectorsPanel` now computes `connectedCatalogIds`
  via `catalogIdForServer(server)` (catching URL-matched custom entries); `ConnectorCard` preserves
  `sara:connector-card-return` before redirecting on `OAuthClientRequiredError`, adds a
  `"Sign-in expired"` badge when `reconnect` is active, and aligns error text to `text-rose-600`.
- **NON-BLOCKING (OPEN — accepted trade-off) — HTTP 403 on DCR maps unconditionally to "not
  approved"**: Intentional for Figma's 403 registration refusal; transient WAF/Cloudflare 403s
  would also surface that message.
- **NON-BLOCKING (OPEN — accepted trade-off) — Stateless sealed OAuth `state`**: `state` is
  AES-GCM sealed with a 10-minute TTL and bound to `uid` + PKCE `code_verifier`, relying on the
  vendor authorization server's single-use authorization code enforcement rather than a server-side
  state replay table.

## Status (2026-12-18)

T1–T4 and hostile security/UX audit remediation done. Verified gates: `npm run typecheck`,
`npm run lint` (0 errors, 213 pre-existing warnings), `npm run format:check`,
`npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`, and `npm run build`
all pass. Tests via `node --import tsx --test`: `packages/contracts` (193/193 pass), `frontend`
(879/879 pass), and all targeted connector/chat/OAuth/adapter suites (38/38 + 42/42 + 20/20 pass,
0 fail). Full `backend` `npm test` hit local sandbox `listen EPERM` on loopback HTTP server tests
(1,152 pass, 68 sandbox-blocked `listen EPERM`, 1 pre-existing skip) and should be re-run outside
the network-isolated sandbox.

Still open:

- Vercel CIMD sign-in can only be proven on the deployed origin (`https://www.tosara.in`): the
  sign-in server must be able to fetch `/api/oauth/client-metadata.json` there.
- Semgrep, Vercel, Notion, Linear, Atlassian, monday.com, Canva, Neon, PayPal, PostHog, Postman, Honeycomb, Axiom, Railway, LaunchDarkly, Socket, Apify, ClickUp, Todoist, Lucid, HeyGen and Airtable advertise CIMD, so in production Sara signs in to them with its
  metadata document rather than registration. Prove each with one real sign-in after deploy.
- `suggest_connector` is not offered in Teamwork or in slash-command modes.
