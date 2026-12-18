# Subscription and OAuth LLM connect (Track 2)

Goal: a signed-in user can connect an LLM account by signing in, not only by pasting an API key,
without breaking Sara's rules from [../byok-hardening/README.md](../byok-hardening/README.md):
an account is required, secrets live only in the per-user encrypted vault, Sara holds no
provider key of its own, and a stored credential only ever goes to its pinned endpoint.

Research date for every provider fact below: 2026-12-18 (sources in [choices.md](choices.md)).

## Provider support matrix

| Provider / plan             | Method                            | Phase 1 status    | Why                                                                                                                                                                                                        |
| --------------------------- | --------------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenRouter (all its models) | OAuth PKCE (`openrouter.ai/auth`) | **Built**         | Official, documented for third-party apps, no app registration or client secret. The exchange returns a user-controlled OpenRouter key, billed to the user and revocable by them.                          |
| GitHub Copilot              | GitHub device flow                | **Blocked (D-1)** | The device flow is official, but no sanctioned HTTP chat API takes the token: Copilot's own API is undocumented for third parties, and GitHub Models (Sara's `github-models` provider) retired 2026-07-30. |
| ChatGPT Plus/Pro            | none (consumer subscription)      | Not enabled (D-2) | No public third-party OAuth API for consumer plans; reusing first-party client IDs breaks ToS and risks the user's account.                                                                                |
| Claude Pro/Max              | none (consumer subscription)      | Not enabled (D-2) | Same as above. API keys (Anthropic Console) stay the supported path.                                                                                                                                       |
| Every other provider        | API key (unchanged)               | Unchanged         | Existing BYOK flow, endpoint pinning and probes stay as they are.                                                                                                                                          |

## Tasks

| ID  | Owner       | Write scope                                                                                                         | Depends on | Definition of Done                                                                                                                                                                                                                       |
| --- | ----------- | ------------------------------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | coordinator | `specs/subscription-oauth-connect/**`                                                                               | —          | Matrix, record shape, flows, blockers and Phase 2 options written down; decisions in `choices.md`.                                                                                                                                       |
| T2  | coordinator | `packages/contracts/src/types/models.ts`, `packages/contracts/src/schemas/index.ts` (credential/OAuth schemas only) | T1         | `ProviderMetadata.authMethods` and `PROVIDER_OAUTH_RETURN_PATH` exist; only `openrouter` advertises `oauth_pkce` (its `custom` sibling reuses the key); request/response schemas for the OpenRouter flow; `PROVIDER_CATALOG` tests pass. |
| T3  | coordinator | `backend/src/domains/credentials/**`                                                                                | T2         | Start/complete endpoints; sealed state bound to the user; SSRF-guarded exchange; key saved only in the vault with `authKind: "oauth"`; never returned; pinned to OpenRouter; list endpoint reports how each provider was connected.      |
| T4  | coordinator | `frontend/src/features/customize/**`                                                                                | T3         | "Connect with OpenRouter" on the OpenRouter card, the return handled, a "Signed in · date" status, reconnect and disconnect; the API-key form stays for every provider.                                                                  |

Gates after each slice: `backend/src/domains/credentials/**/*.test.ts` and the contracts tests.
Final gate from the repository root: `npm run typecheck && npm test && npm run build && npm run audit:secrets`.

## Credential record (vault, slot = provider id)

```ts
interface ProviderCredential {
  apiKey: string; // the bearer credential sent upstream (unchanged meaning)
  baseUrl?: string; // pinned endpoint override (unchanged)
  authKind?: "api_key" | "oauth"; // absent = "api_key" (every record written before this)
  oauth?: {
    method: "oauth_pkce" | "oauth_device";
    connectedAt: number; // ms epoch
    accountId?: string; // provider's user id, for display only
    // Reserved for providers that issue expiring tokens (see D-3). Not in the Phase 1 type and
    // not written; they are added with the first provider that needs them:
    // refreshToken?: string;
    // expiresAt?: number;
  };
}
```

- Every existing reader keeps using `apiKey`, so chat, team presets, fallbacks and scheduled runs
  need no change. Saving an API key over an OAuth credential replaces it (and the other way round).
- An OAuth credential is pinned to the provider's catalog endpoint: `PATCH /api/credentials`
  refuses to move it (the user never saw the key, so the "type the key again" rule from
  byok-hardening D1-A could never be met anyway).

## OpenRouter PKCE flow

1. `POST /api/credentials/openrouter/oauth/start` `{ redirectUri }` (signed in). The redirect must
   be this app's own Providers return URL on the request's origin (HTTPS, or localhost outside
   production). The server makes a PKCE pair and seals `{ uid, provider, verifier, redirectUri,
exp }` with AES-256-GCM under the vault key (own purpose AAD), and returns
   `https://openrouter.ai/auth?callback_url=…&code_challenge=…&code_challenge_method=S256&state=…&key_label=Sara`.
2. OpenRouter sends the user back to `/chat?view=customize&category=Providers&code=…&state=…`.
3. The page posts `{ code, state }` to `POST /api/credentials/openrouter/oauth/complete`. The
   server opens the state, requires the same signed-in user, exchanges at
   `POST https://openrouter.ai/api/v1/auth/keys` through the DNS-pinned public-HTTPS fetch, and
   saves the returned key to the `openrouter` vault slot. The response says only that it worked.
4. The existing OpenRouter sibling rule means one connection serves both the `openrouter` and
   `custom` (free models) providers, as a pasted key does today.

## Blockers and decisions for Sara (Stakeholder)

- **D-1 (BLOCKER): GitHub Copilot has no sanctioned HTTP inference target.** The brief assumed a
  device-code flow could connect a Copilot subscription. The flow itself is official, but:
  GitHub Models, the only documented OpenAI-compatible endpoint that took GitHub user tokens, was
  fully retired on 2026-07-30 (so Sara's existing `github-models` provider is dead, see Known
  Issues); Copilot's chat API (`copilot_internal` token exchange) is undocumented and works only
  with allowlisted first-party client IDs; the sanctioned route is the GitHub Copilot SDK, which
  embeds the Copilot agent runtime. Options in `choices.md`. Nothing GitHub-related was built.
- **D-2: Consumer subscriptions (ChatGPT, Claude) stay off by default.** Phase 2 options (local
  companion bridge, or an opt-in experimental paste-back) are designed in `choices.md` for a
  decision.
- **D-3: Token refresh.** Phase 1's only OAuth provider returns a non-expiring key, so no refresh
  code ships. The record reserves `refreshToken`/`expiresAt`, and `choices.md` fixes the refresh
  contract (single-flight per user and provider, re-read before save, mark for reconnect on
  failure), so the first provider with expiring tokens follows the MCP pattern.

## Where it lives

- Contracts: `ProviderAuthMethod`, `ProviderMetadata.authMethods`, `providerAuthMethods()`,
  `PROVIDER_OAUTH_RETURN_PATH` in `packages/contracts/src/types/models.ts`; the two request
  schemas in `packages/contracts/src/schemas/index.ts`.
- Backend (`backend/src/domains/credentials/`):
  - `application/oauthState.ts`: the sealed-state helper, now shared by MCP sign-in and provider
    sign-in, each with its own purpose AAD.
  - `application/providerOAuth.ts`: the authorize URL and the code exchange.
  - `application/credentialVault.ts`: the record's `authKind` and `oauth` fields.
  - `http/oauthRedirect.ts`: the redirect check, shared with the Connectors flow.
  - `http/providerOAuth.controller.ts`: the start and complete handlers.
  - `http/credential.routes.ts`: `POST /:provider/oauth/start|complete`, rate-limited.
  - `http/credential.controller.ts`: `connections` in `GET /api/credentials`, and the 409 when
    someone tries to move a signed-in credential.
- Frontend (`frontend/src/features/customize/`): `services/providerOAuth.ts` (API calls and return
  parsing), `services/useProviderOAuthReturn.ts` (finishes the return once per page load),
  `components/ProviderSignIn.tsx` (the row on the card), `connections` in `services/keyStore.ts`,
  and the row wired into `pages/CustomizePage.tsx`.

## Verification (2026-12-18)

- After each slice: contracts tests 195/195; credentials tests 71/71 (this includes the new
  `providerOAuth.controller.test.ts` and the vault round-trip test; the MCP sign-in tests still
  pass with the shared state helper).
- Customize tests pass, including the new `providerOAuth.test.ts`, `ProviderSignIn.test.ts` and
  the connections test in `keyStore.test.ts`.
- From the repository root: `npm run typecheck`, `npm test` (195 + 1,270 with 1 skipped + 896 +
  14, 0 failures), `npm run build` and `npm run audit:secrets` all pass. `npm run lint` reports 0
  errors. The feature-boundary and backend-domain-boundary checks pass, with no new cross-domain
  edges. Prettier is clean on every file this track created or changed.

## Known Issues

- `github-models` (GitHub Models) is still in `PROVIDER_CATALOG`, but the service retired on
  2026-07-30, so any key saved for it fails. Removing it touches chat model routing and the
  frontend model picker, which are outside this track's scope. Raised for the Coordinator.
- Not checked against live OpenRouter: the code and tests follow OpenRouter's PKCE docs, but no
  real sign-in has been run. In particular, the callback URL already has a query string
  (`?view=customize&category=Providers`), so OpenRouter must append `code` and `state` to it
  rather than add a second `?`. Run one real sign-in in a browser before release.
- A signed-in key does not expire, so nothing is marked for reconnect today. If OpenRouter revokes
  it, chat shows the provider's normal invalid-key error, and reconnecting fixes it.
