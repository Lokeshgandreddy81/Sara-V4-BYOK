# Choices

1. **Card as a fenced block in the reply (` ```sara-connector `), not a new stream event or
   metadata field.** The block is saved with the message content, so the card renders again on
   reload, in history and in shared views, with no schema change. Sara appends it after the
   presentation pass, so that pass can never rewrite or drop it.
2. **The model decides, through a `suggest_connector` tool.** Its input is limited to an enum of
   catalog connectors the user hasn't connected (switched off for this chat still counts as
   connected). It ends the turn, keeps at most two cards, and is offered only to signed-in users
   in a normal chat, not in Teamwork or slash-command modes.
3. **"Try again" sends a follow-up** ("I've connected X. Please answer my previous question.")
   instead of replaying the original request: history carries the question, and nothing is
   re-sent silently.
4. **Sign-in from a card goes through the existing return URL.** That URL is fixed because the
   client metadata document lists it. The card stores the chat URL in sessionStorage, and the
   Connectors page sends the user back there once sign-in succeeds.
5. **CIMD before DCR.** Where the sign-in server advertises `client_id_metadata_document_supported`
   and the app origin is HTTPS, Sara uses `https://<origin>/api/oauth/client-metadata.json` as its
   client ID. It reads the document back first, and falls back to dynamic registration when that
   fails (localhost, misrouted deploy). This is what lets Vercel work in production.
6. **CIMD origin pinning and cache safety.** `GET /api/oauth/client-metadata.json` honors a
   validated `PUBLIC_APP_ORIGIN` environment variable when set (avoiding host-header spoofing
   behind misconfigured proxies). When derived from request headers, the `Host` value is strictly
   validated (`400` + `Cache-Control: no-store` on invalid hosts) and responses include
   `Vary: Host, X-Forwarded-Proto` so CDNs cannot poison cache across origins.
7. **CIMD self-check timeout and per-fetcher cache.** `metadataDocumentClientId` uses a dedicated
   3-second timeout (so an unreachable self-origin cannot stall OAuth start) and caches positive
   results for 5 minutes in a `WeakMap` keyed by the `OAuthFetch` implementation (avoiding
   cross-test pollution while preventing redundant self-fetches in production).
8. **Exact canonical OAuth `redirectUri` and `safeChatReturnUrl`.** `startMcpOAuth` accepts only
   same-origin redirects whose `pathname + search` exactly matches `MCP_OAUTH_RETURN_PATH` with no
   fragment. After OAuth completion, `ConnectorsPanel` validates the saved `sessionStorage` return
   URL through `safeChatReturnUrl` (same-origin `http:`/`https:`, pathname `"/chat"`, no throw on
   malformed values) before navigating back.
9. **`ownOAuthClient` always skips DCR.** Even if an `ownOAuthClient` catalog connector (such as
   Dropbox) advertises a `registration_endpoint`, `startMcpOAuth` skips dynamic registration,
   reuses any saved per-user client on reconnect, or returns `422 needs_oauth_client`.
10. **Defense-in-depth against card injection.** `stripConnectorCardFences` strips model- or
    tool-emitted ` ```sara-connector ` / `~~~sara-connector` blocks (closed or unclosed) from
    every chat response path before Sara appends its own tool-verified cards. `parseConnectorCard`
    also rejects `needsVendorApproval` connectors on the frontend.
11. **Strict live check and opt-in CI workflow.** `runMcpLiveCheck.ts` enforces that every
    `auth: "none"` catalog connector has a live probe case and non-empty tool descriptions.
    `.github/workflows/mcp-live-check.yml` runs on manual `workflow_dispatch` and a weekly schedule
    gated on `vars.ENABLE_LIVE_MCP_CHECK == 'true'`, keeping live network checks out of default CI.
