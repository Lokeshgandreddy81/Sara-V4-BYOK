# Choices

## Sources (read 2026-12-18)

- OpenRouter OAuth PKCE guide and the `POST /api/v1/auth/keys` reference:
  <https://openrouter.ai/docs/guides/overview/auth/oauth>,
  <https://openrouter.ai/docs/api/api-reference/oauth/exchange-authorization-code-for-api-key>.
  Facts used: `/auth?callback_url&code_challenge&code_challenge_method=S256`, optional `state`
  (returned unchanged on the callback), `key_label`, `limit`, `expiration`; HTTPS callbacks for
  hosted apps; codes are single-use and expire after 10 minutes; the exchange body is
  `{ code, code_verifier, code_challenge_method }` and returns `{ key, user_id }`; the key has no
  expiry by default and the user can revoke it; store it encrypted server-side, never in the
  browser.
- GitHub App user tokens and refresh:
  <https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app>,
  <https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens>.
  Device flow needs the app's own client ID only; tokens (`ghu_`) last 8 hours, refresh tokens
  (`ghr_`) 6 months and rotate on use; a device-flow token refreshes without a client secret.
- GitHub Models retirement:
  <https://docs.github.com/en/github-models/use-github-models/prototyping-with-ai-models>
  ("As of July 30, 2026, GitHub Models has been fully retired … inference API … no longer
  available").
- GitHub Copilot SDK authentication:
  <https://docs.github.com/en/copilot/how-tos/copilot-sdk/authenticate-copilot-sdk/authenticate-copilot-sdk>.
  Third-party multi-user apps may pass their own OAuth/GitHub App user tokens (`gho_`, `ghu_`,
  `github_pat_`) to the SDK; a Copilot subscription is required; no REST chat endpoint is
  documented.

## Phase 1 decisions

- **OpenRouter is the only Phase 1 OAuth provider.** It is the one sanctioned, documented
  third-party sign-in that yields an inference credential billed to the user, and it covers
  Claude, GPT, Gemini, DeepSeek and the rest through one connection. It needs no app
  registration and no client secret, so Sara gains no server-held secret.
- **The OAuth result is stored as the provider credential itself** (`apiKey` = the OpenRouter
  key, `authKind: "oauth"`, `oauth.method: "oauth_pkce"`). Every reader of `apiKey` keeps
  working, so the inference path, sibling-key rule, team presets and fallbacks need no change.
- **State is sealed, not stored**: AES-256-GCM under the vault key with its own purpose AAD
  (`provider-oauth-state:v1`, distinct from MCP's), holding the user id, provider, PKCE verifier,
  redirect URI and a 10-minute expiry, matching OpenRouter's code lifetime. Completing requires
  the same signed-in user. The seal/open helpers are shared with the MCP flow instead of copied.
- **The redirect lands on the app** (`/chat?view=customize&category=Providers`), and the page posts
  the code with the user's session, as the MCP flow does (production `/api` requires a bearer
  token, which a browser redirect cannot carry).
- **The exchange goes through the DNS-pinned public-HTTPS fetch** already bound for connector
  OAuth (`connectorNetwork.oauthFetch`), so it adds no cross-domain import.
- **Pinned endpoint.** An OAuth credential always uses the catalog endpoint; the endpoint-change
  request refuses it with a clear message, and a request header can never redirect it (existing
  T1 rule).
- **We request `key_label=Sara` and no `limit`/`expiration`.** The user can set either on
  OpenRouter's consent form. If they pick an expiry, the key simply stops working and Customize
  offers reconnect after a failed probe, the same as a revoked key.
- **Disconnect deletes Sara's copy only.** OpenRouter has no documented revoke endpoint for an
  OAuth-issued key, so Customize tells the user to delete the key in their OpenRouter settings if
  they want it revoked too.

### Made while building T3–T4

- **One sealed-state helper.** MCP sign-in already sealed its state; that code moved to
  `oauthState.ts`, and both flows now use it under different purpose AADs. A state from one flow
  therefore cannot be opened by the other, and MCP's error messages are unchanged.
- **One redirect check.** The Connectors redirect rule moved to `http/oauthRedirect.ts` and now
  takes the return path as an argument, so both flows enforce the same rule (same origin, exact
  path and query, no fragment, HTTPS unless running locally outside production).
- **Ownership is checked before the network.** If the state belongs to another account, the
  request gets a 403 before any call to OpenRouter, so a stolen state can't use up the code.
- **Responses never include the key or the provider's reply.** `complete` returns only
  `{ connected, provider }`. Errors are Sara's own fixed messages, because OpenRouter's error text
  could echo request details. `GET /api/credentials` adds `connections` with only `method` and
  `connectedAt`; `accountId` stays in the vault.
- **Moving a signed-in credential returns 409**, not 400 or 403: the request is well formed and
  the user did nothing wrong, but this kind of credential can't change endpoint.
- **Unknown `authKind` / `oauth` data reads as a plain API key.** A malformed record can't claim to
  be a sign-in. `updateProviderEndpoint` keeps the connection fields, so resetting the endpoint
  doesn't turn a sign-in into a pasted key.
- **Frontend:** the sign-in row sits above the API-key field on cards whose provider lists
  `oauth_pkce`, so the paste-a-key form stays exactly as it was. When the page loads after a
  sign-in, it removes the code from the address bar first, then finishes the sign-in, so a reload
  can't replay it. That page load also opens the OpenRouter card. Saving a pasted key or
  disconnecting clears the cached sign-in status immediately.

## D-1: GitHub Copilot (blocked, needs a decision)

The brief's assumption fails: a device-flow token has nothing sanctioned to call over HTTP.

| Option                                                                            | What it takes                                                                                                                                                                                                                                                | Recommendation                                                                                       |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| A. Copilot's internal API (`copilot_internal/v2/token` + `api.githubcopilot.com`) | Reuse a first-party client ID (VS Code / Copilot CLI).                                                                                                                                                                                                       | **No.** Undocumented, allowlisted to first-party apps, ToS and ban risk for the user's account.      |
| B. GitHub Copilot SDK, server-side                                                | Sara registers its own GitHub App (device flow on, client ID only), stores the `ghu_`/`ghr_` pair in the vault (refresh needs no secret), and runs the Copilot SDK runtime on the backend with a per-session token. New chat provider adapter (chat domain). | Possible, but it puts an agent runtime with its own tools on Sara's server; needs a security review. |
| C. Copilot SDK in the local companion (see D-2)                                   | The runtime runs on the user's machine with their own sign-in; Sara talks to the companion.                                                                                                                                                                  | **Preferred** if a companion is built: no server-side runtime, no tokens on Sara at all.             |
| D. Drop Copilot                                                                   | Nothing.                                                                                                                                                                                                                                                     | Acceptable for now; OpenRouter covers the same models with user billing.                             |

## D-2: Consumer subscriptions (ChatGPT Plus/Pro, Claude Pro/Max)

Not enabled by default. Neither vendor offers a public OAuth API that lets a third-party web app
spend a consumer subscription; the sign-ins that exist are for their own first-party apps and
CLIs. Using their client IDs from Sara's server would misrepresent Sara as the vendor's app,
breach their terms and risk the user's account being banned. Two designs for a gated Phase 2
decision:

**Local companion / CLI bridge (recommended).** A small open-source desktop app the user installs.
It runs the vendor's own official CLI or SDK under the user's own sign-in on the user's machine
(for example Codex CLI or Claude Code), so the vendor sees its own client used as intended.

- Pairing: Customize shows a one-time code; the companion posts it to
  `POST /api/companion/pair`, receiving a device credential stored in the vault like any other
  secret (revocable from Customize).
- Transport: the companion keeps an outbound WebSocket to Sara (no inbound ports, works behind
  NAT). Sara sends `{ runId, model, messages, tools? }`; the companion streams deltas back.
- Contract: a new `ProviderId` `"companion"` whose adapter forwards to the paired device; the
  model list comes from the companion's `/models` report. The vendor subscription token never
  leaves the user's machine and is never sent to Sara.
- Safety: the companion only accepts work for the paired account, shows each run, and can be
  stopped locally; chats fail clearly when it is offline.

**Opt-in experimental paste-back PKCE (not recommended).** Customize opens the vendor's own sign-in
with a first-party client ID and the user pastes the code back. Rejected for default use for the
ToS and ban reasons above; if ever enabled it must be behind an explicit per-account
acknowledgement and an operator flag, and is out of Phase 1.

## D-3: Refresh contract for expiring OAuth credentials (for the first provider that needs it)

- Refresh happens in `requestCredential.ts` before inference when `expiresAt - now < 60s`, single
  flight per `${uid}:${provider}` within a process, re-reading the vault before saving and keeping
  a credential whose `apiKey` changed meanwhile (same rules as `refreshMcpGrantSingleFlight`).
- On failure the credential is kept and marked `invalid`; the turn fails with
  `MISSING_API_KEY`-style guidance to reconnect, and Customize shows "Sign-in expired".
- Refresh requests go through the same pinned fetch; refresh tokens never leave the vault.
