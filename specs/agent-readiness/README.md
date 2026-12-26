# Agent readiness: tool calling, multi-agent handoffs, connectors

Goal: no known blocking defect in how Sara calls tools, hands work between agents, and uses the
user's connectors, across every provider Sara supports. Nothing is pushed until this holds.

Ground rules (from `specs/byok-hardening` and `specs/connectors-plugins`):

- Sara never pays for a user's work. Every model, search and connector call uses the user's own
  credentials.
- Plugins never run code on Sara's server, and users never start processes on it.
- Every connector tool call is approvable by a person. Unattended runs get no connector tools.

## Audit findings (2026-12-17)

1. MCP tool names can reach 69 characters (`mcp_` + 32 + `_` + 32). Anthropic, OpenAI and
   Gemini all cap tool names at 64, so the request fails. Truncated names can also collide,
   which every provider rejects.
2. Tool input schemas from MCP servers are passed through almost unchanged:
   - Gemini rejects common shapes: tools with no arguments (empty `properties`), `$ref`/`$defs`,
     type arrays such as `["string","null"]`, string formats other than `date-time`, `const`,
     `oneOf`/`allOf`, arrays without `items`, and `required` entries that don't exist.
   - Anthropic and OpenAI reject top-level `anyOf`/`oneOf`/`allOf` and a top-level type other
     than `object`.
3. The MCP client reads only the first page of `tools/list`. Image, audio and resource results
   are dumped as raw JSON and cut off without a marker.
4. Any image in a turn turns tools off (`!hasImages` in `canRunPrimaryToolLoop`). "File an issue
   for this screenshot" cannot work.
5. To check: temporary chats (no `conversationId`) never get tools.
6. To check: delegated sub-agents never get the user's connectors, even though sub-agent tool
   calls can already be approved inline.
7. The catalog covers 24 servers. Codex, Antigravity, Lovable and Claude list many more hosted
   servers.
8. Nothing has exercised the MCP client against a real server end to end.

## Tasks

Each task has one owner (the coordinator, working sequentially), a write scope and a Definition
of Done. Every task ends green on the touched suites before the next one starts.

| Task                       | Scope                                                                                      | Definition of Done                                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T1 Tool names              | `subagentExternalAdapters.ts`                                                              | Every MCP tool name is ≤64 characters, matches `^[a-zA-Z0-9_-]+$`, starts with a letter and is unique across all servers. Tests cover long, colliding and non-Latin names.                                                     |
| T2 Tool schemas            | new `providers/toolSchema.ts`; the three adapters; MCP bindings                            | Portable schema for all providers: local refs inlined, meta keys dropped, top level is a plain object. Gemini gets its OpenAPI subset; a tool with no arguments sends no `parameters`. Tests use real-world MCP schema shapes. |
| T3 MCP client completeness | `subagentExternalAdapters.ts`                                                              | `tools/list` follows `nextCursor` up to the per-server cap. Results render text, images, audio, embedded resources, links and `structuredContent` sensibly, with a truncation marker.                                          |
| T4 Images with tools       | `chat.service.ts`; adapters; native Anthropic loop                                         | Images reach the tool loop on every provider in its own format. Tools stay on when images are attached to a vision model.                                                                                                      |
| T5 Temporary chats         | `chat.service.ts`                                                                          | Decide and implement, with the reason recorded below.                                                                                                                                                                          |
| T6 Connectors in handoffs  | coordinator and sub-agent tools                                                            | Decide and implement. Any sub-agent connector call is approved by the user.                                                                                                                                                    |
| T7 Catalog parity          | `connectorCatalog.ts`; plugin catalog                                                      | Every hosted server those products list and Sara can reach (public HTTPS, OAuth or token, no local process) is in the catalog and probed live.                                                                                 |
| T8 Live verification       | scripts and tests                                                                          | Sara's MCP client runs `initialize`, `tools/list` and `tools/call` against real public servers over both transports. The live provider check is documented for the user's own keys.                                            |
| T9 Teamwork connectors     | `swarmConnectorTools.ts`, `swarmToolSession.ts`, `chat.service.ts`, both Teamwork planners | Teamwork specialists can use the user's connectors when the planner grants them; every call is approval-gated, named, and cited as evidence.                                                                                   |
| T14 Google Workspace       | `connectorCatalog.ts`, `mcpOAuth.ts`, `connector.controller.ts`, `ConnectorsPanel.tsx`     | All eight Google apps in the directory, probed live; sign-in with the user's own Google OAuth app asks for a refresh token and only the scopes the tools need; the form says how to set the app up.                            |

## Status

| Task                      | Status                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1 Tool names             | Done: `mcpToolName` caps at 64, sanitizes, and adds a hash suffix on overflow or collision.                                                             |
| T2 Tool schemas           | Done: `toPortableToolSchema` and `toGeminiToolParameters` in `providers/toolSchema.ts`, used by all three adapters and the MCP bindings.                |
| T3 MCP client             | Done: `tools/list` pagination; `formatMcpToolResult` renders every content type with a truncation marker.                                               |
| T4 Images with tools      | Done: images reach the tool loop on Anthropic, Gemini and OpenAI-compatible providers.                                                                  |
| T5 Temporary chats        | Decided: tools stay off (see Decisions).                                                                                                                |
| T6 Connectors in handoffs | Done: per-handoff `UseConnectors` grant with per-call approval.                                                                                         |
| T7 Catalog parity         | Done: 70 connectors (46 added, all probed live on 2026-12-17) and 17 plugins.                                                                           |
| T8 Live verification      | Done: `npm run test:mcp-live` passes 10/10 against real servers on both transports.                                                                     |
| T9 Teamwork connectors    | Done: `connectors` capability, granted per specialist by the planner or the dynamic lead.                                                               |
| T14 Google Workspace      | Done: 78 connectors; Gmail, Drive, Calendar, Docs, Sheets, Slides, Chat and Tasks on Google's no-elicitation endpoint, narrowed scopes, offline access. |

## Decisions

- **T5, temporary chats keep tools off.** The backend sees a temporary chat only as a missing
  `conversationId`. Turning tools on would mint IDs whose sub-agent rows and sandbox files
  persist, which breaks the promise that a temporary chat leaves no trace.
- **T6, connectors in handoffs are an explicit per-handoff grant.** This supersedes the
  "specialists are context-only" rule in `specs/sara-agent-workforce` for connectors only:
  - `invoke_subagent` offers a `UseConnectors` flag only when the run has a permission
    coordinator and the user has at least one connector. It defaults off, so specialists cost no
    extra connector tokens unless the lead asks. (Since 2026-12-26 they read files, documents and
    the web without a grant; see [agent parity](../agent-parity/choices.md), choice 17.)
  - A granted specialist gets the user's MCP tools, plus `web_search` when the user has a search
    key. Every specialist tool call goes through `executeGuardedChildTool`, so each MCP call asks
    the user (labelled with the specialist's role) in Ask mode; Auto mode follows the user's own
    rules, exactly as for the lead.
  - A grant never widens down the tree: a specialist without connectors cannot hand them to its
    own child, and the grant adds no workspace, write, browser or shell tools.
  - Workflow `call_tool` reaches only sandbox tools, never MCP bindings, so it cannot bypass the
    grant.
- **T9, Teamwork gets connectors as a capability.** `connectors` joins `workspace_files`. The
  planner (or the dynamic lead's `spawn_agent` with `useConnectors`) grants it only to
  specialists whose assignment needs the user's apps, and only when the user has connectors and
  the turn is not plan mode. Connector tools run through the same session as workspace tools:
  every call goes through the permission coordinator labelled with the specialist's name, and
  results enter the evidence ledger so findings can cite them. MCP tools are not read-only, so
  identical calls are never merged or cached; web search results are. Connectors are discovered
  lazily on the first granted specialist, so turns that never reach Teamwork pay nothing, and
  specialists without the grant keep their plain streaming model call.
- **T10, Teamwork keeps tools with images.** The image check that disabled Teamwork's tool
  path is gone (both routes already reject models without image input). The dynamic lead's
  coordination turns and every specialist tool session carry the user's images on the last user
  message, exactly as plain specialist calls already did, so a connector or workspace specialist
  can act on a screenshot.
- **T11, the dynamic Teamwork lead calls connectors itself.** Its tool list gains the user's
  connector tools (discovered once per Teamwork run, shared with granted specialists), but only
  when a permission coordinator exists. Each call is approved like a chat call, a denial is
  returned to the lead as `denied` and the prompt tells it not to retry, and results enter the
  evidence ledger. This also fixed a forwarding bug: the orchestrator copied dynamic-lead
  options field by field and dropped `connectorsAvailable`, so `useConnectors` never reached a
  real run.
- **T12, the dynamic lead is Teamwork's default.** `isDynamicLeadEnabled` is now on unless
  `SWARM_DYNAMIC_LEAD_ENABLED=false`, which restores the fixed planner-plus-synthesis Teamwork.
  So by default the Teamwork lead runs a tool loop, calls the user's connectors itself, and can
  grant them to specialists. Simple prompts outside Teamwork are still sent straight to a direct
  answer by `shouldBypassDynamicLead`; an explicit Teamwork request is never bypassed.
- **T13, the offline benchmark measures the dynamic lead.** Its scripted provider now answers
  the lead's own turns (spawn two specialists, `wait_agent`, then the answer) and the
  specialists' findings envelopes, so Swarm mode benchmarks Teamwork as shipped. Each sample
  records `dynamicLeadTurns`, and the harness asserts 3 for every non-cancelled swarm workload
  and 0 for Direct and Auto, so a silent fallback to the fixed planner fails the suite.
- **T4, images go to the lead only.** Sub-agents see a text note instead of image data, so one
  attached screenshot is not re-sent (and re-billed on the user's key) to every specialist.
- **T7, plugins can list alternatives.** `connectorMode: "any"` lets one plugin work with
  whichever analytics, CRM, meeting or docs tool the user already has.

- **T14, one "Google Workspace" category.** The eight Google apps share one catalog helper
  (`googleWorkspace()`), so endpoint, sign-in, scopes and setup text stay uniform.
- **T15, MCP form elicitation (supersedes `/mcp/v1self`).** Google's `/mcp/v1` stops sensitive
  calls (sending mail or Chat messages, sharing files, deleting events or tasks) for a
  confirmation form and blocks them for clients without elicitation. Sara now declares form
  elicitation and answers it two ways: Google's in-result `input_required` (the call is repeated
  with `requestState` and `inputResponses`), and a server's `elicitation/create` request inside
  a Streamable HTTP call stream (answered by POST on the same session). Sara collects only
  confirmations, a single approval-choice field (`ALLOW_ONCE` / `DENY_ONCE`) or a single
  boolean, through its own approval prompt (`confirmServerAction`): asked every time, titled
  "<server> asks you to confirm", never remembered, and "no" when nobody can answer. Any other
  form, and URL mode, is declined. All eight Google connectors moved back to `/mcp/v1`.
- **T16, a form prompt for other elicitations.** A form that isn't a confirmation is turned
  into fields (`elicitationForm.ts`: text with email, URL, date and date-time formats; numbers
  with bounds; yes/no; single and multiple choice; at most 12 fields and 50 options) and shown
  in the permission dock as a form titled "<server> needs some information", with a warning
  never to enter passwords, keys or tokens. A form with any field Sara can't show faithfully
  (nested objects, files, unknown formats) is declined rather than half-shown. The server checks
  the answers against the form when the request resolves and sends back only the form's own
  fields; answers that don't fit return 422 and leave the request open, and the dock shows it
  again. Connector questions are marked `oneTime`, so the dock offers no "Allow always".
- **T17, forms everywhere a request is shown.** The approvals inbox and an agent's approval bar
  (in the swarm row and the inspector) render the same form panel (`ElicitationFormPanel`,
  sharing `useElicitationForm` with the dock), and pass the answers with the request's own id.
  Inbox items carry `oneTime` and `form` (`ChatElicitationFieldSchema` in contracts), so
  connector questions show no "Approve for run" there either; answers that don't fit the form
  show an error in the inbox and leave the request open.
- **T18, elicitation on the older SSE transport.** Its one event stream carries every call's
  replies, so a server's `elicitation/create` names no call. Sara answers (by POST to the
  message endpoint) only when exactly one call that can answer is in flight; with several, it
  replies with an error rather than ask the user about the wrong tool. Server requests no longer
  resolve a pending call that happens to share their id. The 2024-11-05 protocol predates
  elicitation, so only servers that send it anyway use this.
- **T15, capability metadata only for stateless servers.** Google keeps no session, so it reads
  client capabilities from `_meta` on every request. Sending the protocol-version key there
  makes Google answer "Header mismatch", and Exa (which keeps a session) fails with 520 on the
  extra metadata, both found by the live check. So `_meta` carries clientInfo and capabilities
  only, and only to servers that issued no `Mcp-Session-Id`.
- **T14, narrowed scopes.** Google's metadata lists every Gmail scope, full mailbox access
  (`https://mail.google.com/`) included. A catalog entry can set `oauthScopes`; Gmail asks for
  `gmail.readonly`, `gmail.compose`, `gmail.modify` and Drive for `drive.readonly`, `drive.file`,
  as Google's setup guide lists. A server added by hand still asks for what it advertises.
- **T14, refresh tokens.** Google ignores the `offline_access` scope and issues a refresh token
  only for `access_type=offline&prompt=consent`, so Sara adds both when the issuer is
  `accounts.google.com`. Other servers get `offline_access` only when they advertise it.
- **T14, Google Workspace Live Sync removed.** The old receipt-import dialog signed users in
  through an operator `GOOGLE_CLIENT_ID`, putting every user's Google usage on the operator's
  project. Nothing opened it any more. Removed: the dialog, its Google client code and session
  store, `/api/workspace-config`, `GOOGLE_CLIENT_ID`, and Google's origins in the CSP. Cost
  centers moved to `features/chapters/data/costCenters.ts`.
- **T14, per-server tool cap 24 → 64.** Gmail lists 25 tools and the old cap silently dropped
  one; GitHub and Atlassian list more. The 80-tool total per turn is unchanged.

- **T19, connector questions in Auto mode.** Auto mode pre-approves Sara's own tool calls; it
  never answered a connector's confirmation or form, so those were declined and Gmail could not
  send. A connector's question now reaches the person in every mode (`onAskServer`), while Sara's
  own calls stay unprompted in Auto mode. A host-side auto-yes would defeat the confirmation the
  server asked a human for, so Sara never answers one by itself.
- **T19, interoperability with the MCP reference server.** Running the downloaded
  `@modelcontextprotocol/server-everything` 2.4.1 was not permitted here, so its
  `trigger-elicitation-request` form (13 fields, every supported type) and the SDK's in-band
  `input_required` rounds are copied into a test that runs through discovery, the parser and the
  validator. The form limit rose from 12 to 24 fields because the reference form has 13.

## Known Issues

- Temporary chats have no tools (by decision, above).
- A legacy SSE MCP server that sends nothing for 5 minutes during one turn is disconnected; the
  next turn reconnects.
- No sign-in has been completed with a real vendor account, and no live provider tool-calling
  run has used real keys. The user can run `npm run test:byok-live` with their own keys.
- Four catalog servers (Slack, HubSpot, Box, PagerDuty) offer no dynamic client registration, so
  they need the user's own OAuth app, which Sara already supports.
- Each tool-using turn reconnects to every MCP server, so a slow server can add up to 8 seconds.
- Elicitation: URL mode is declined, and forms with fields Sara can't show are declined. No real
  Google confirmation has been answered yet, since that needs a signed-in account, and the
  reference server has only been matched by a copied test, not run.
- Gmail and Drive: no real Google sign-in has been completed. Sara sends the RFC 8707 `resource`
  parameter, which Google's acceptance of is unverified without an account. Google's usage
  quotas apply to the user's own Cloud project.

## Verification

- Unit and integration tests: `toolSchema.test` 7/7, `subagentExternalAdapters.test` 3/3,
  `swarmToolAdapters.test` 12/12, `subagentToolPolicy.test` 2/2, catalog invariants 2/2, and the
  chat domain suite 718/718 (including the image E2E and the two T6 handoff tests).
- Live: `npm run test:mcp-live` 10/10 (DeepWiki, CoinGecko over legacy SSE, Context7,
  Cloudflare Docs, Hugging Face, Microsoft Learn, AWS Knowledge, Exa, OpenAI Docs, Astro Docs).
- Catalog: every one of the 70 connector URLs answered an MCP `initialize` live; every OAuth one
  published discovery metadata; every docs link resolved.
- Full gates (2026-12-17): typecheck, build, lint (0 errors, 197 warnings, unchanged), feature
  and backend boundaries (36 edges, none new) and secrets audit all pass. `npm test`: contracts
  152/152, backend 1072/1073 after T9 (1 skipped), frontend 744/745; the one failure is
  `RoadmapTopicInspector.test.ts` from the separate, uncommitted roadmap work.
- Browser: `connectors-panel.spec.ts` 4/4 on Chromium and WebKit.
- T9: `swarmConnectorTools.test` 3/3, Teamwork planner grant 1/1, dynamic lead grant 1/1, and a
  live run of the Teamwork connector session against DeepWiki (real discovery and tool call, a
  scripted model): the approval named the specialist and the result became cited evidence.
- T10: session image test 1/1, dynamic lead image test 1/1, and a `processChat` Teamwork E2E with
  an image (mocked provider HTTP) where the connector specialist's request carried both
  `web_search` and the image. Reinstating the old image check makes that E2E fail.
- T11: lead approval tests 2/2, and a `processChat` Teamwork E2E with the dynamic lead on where
  the lead called `web_search` itself, got the result back, and offered `useConnectors`.
  Removing the orchestrator forwarding makes that E2E fail.
- Gates after T11: typecheck, lint (0 errors), boundaries and secrets pass; `npm test` contracts
  163/163, backend 1105/1106 (1 skipped), frontend 757/758 (the roadmap failure). The root
  `npm run build` fails only on `codingChallenges.test.ts` from separate in-progress
  coding-challenges work; the backend and frontend builds pass on their own.
- T12: the Teamwork-lead E2E now runs with the flag unset (the default) and passes; a new E2E
  with `false` confirms no lead tool loop runs (it fails if the flag is forced on).
- Gates after T12: lint (0 errors), boundaries, secrets, backend and frontend builds pass;
  contracts 167/167; backend 1113/1115 and frontend 756/759. Every failure (typecheck: the
  `"coding"` chat mode in the flashcards/teaching lines of `chat.service.ts`, a missing module in
  `codingChallengesTools.ts`, `ComposerAutocompleteMenu.tsx`; tests: `pose_coding_challenge`,
  `TeachingPracticeModePill`, `RoadmapTopicInspector`) belongs to separate in-progress work
  (coding challenges, teaching practice, roadmaps) in the same working tree.
- T13: benchmark suites 10/10. A swarm run logs `mode: dynamic_lead` with 3 lead turns, 2 spawns
  and 1 wait (6 model calls); all 6 workloads are accepted, steering reaches the lead (160 ms on
  the fake clock) and the cancel probe still cancels. Runs with the same seed are bit-for-bit
  identical. Gates after T13: backend 1115/1116 (1 skipped), contracts 167/167, frontend
  762/763 (the roadmap failure); lint 0 errors (the 5 new warnings are in
  `CodingChallengeCard.tsx`); the one typecheck error is in `codingChallengesTools.ts`.
