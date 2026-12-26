# Agent parity

Sara's agents should remember what they read, use the web, always finish with an answer, accept messages while they work, and show what each agent is doing.

- Audit: [2026-12-26-agent-parity.md](../../docs/audits/2026-12-26-agent-parity.md)
- Verdicts and decisions: [choices.md](choices.md)

This builds on the uncommitted [streaming smoothness](../streaming-smoothness/README.md) work and changes several of the same files. One coordinator does the tasks in order, because T1 to T6 share the tool loop.

## Tasks

| Task                        | Findings                               | Write scope                                                                                                                                                                                          | Done when                                                                                                                                  |
| --------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| T1 Web search in chat       | F-CALL-01                              | `webTools.ts`, `chat.service.ts`, `subagentExecutor.ts`, `swarmConnectorTools.ts`, `pluginRuntime.ts`                                                                                                | Auto, Direct, Plan and scheduled runs offer `web_search` when a key is connected, and never without one                                    |
| T2 Working memory           | F-LOOP-01, F-LOOP-06                   | `toolOutputSpill.ts`, `agentLoopResilience.ts`, `swarmToolSession.ts`, both loops                                                                                                                    | Ten files read are ten files remembered, and results are cleared only near the model's limit                                               |
| T3 Always an answer         | F-LOOP-02 to F-LOOP-04                 | `providerToolLoop.ts`, the four adapters, `swarmBudgetClock.ts`, `subagentExecutor.ts`, `chat.service.ts`                                                                                            | A run out of steps, time or budget answers from what it has, and `/goal` runs longer than chat                                             |
| T4 Messages during a run    | F-LOOP-05, F-AGENT-04                  | `activeRunSteering.ts`, both loops, `chat.controller.ts`, `packages/contracts/`, the app's run store and message list                                                                                | A message sent between steps or during the last answer is read in the same run, and none is lost                                           |
| T5 Checked tool calls       | F-CALL-03                              | `toolCallRepair.ts`, both loops, the four adapters                                                                                                                                                   | A near miss runs; a call that cannot run never does, and the model is told why                                                             |
| T6 Reading web pages        | F-CALL-02                              | `webPageReader.ts`, `webPageText.ts`, `safeFetch.ts`, `toolPermissionGate.ts`                                                                                                                        | Public pages are read as text, private addresses are refused, and long pages are cut with a note                                           |
| T7 Capable specialists      | F-AGENT-01 to F-AGENT-05               | `subagentBuiltinTypes.ts`, `subagentToolPolicy.ts`, `subagentPrimitives.ts`, `subagentExecutor.ts`, `specialistBudget.ts`, `dynamicLeadOrchestrator.ts`, `documentTools.ts`, `swarmDocumentTools.ts` | The lead knows what each specialist can do and gets its whole report. General specialists search, and read files, documents and pages      |
| T8 Large connector catalogs | F-CALL-04                              | `connectorToolSearch.ts`, `subagentExternalAdapters.ts`, `toolSchema.ts`, both loops                                                                                                                 | Every connected tool can be found and run, with the same approval as before                                                                |
| T9 Live agent UI            | F-UI-01 to F-UI-05                     | `frontend/src/features/chat/`, `todoTool.ts`                                                                                                                                                         | Plan, running agents and finished steps are part of the same view while a run goes on, on desktop and phone, in light and dark             |
| T10 Zoomed layout           | A bug, found by a failing browser test | `pageZoom.ts`, `chatScrollBehavior.ts`, `ChatMessages.tsx`, `ChatWindow.tsx`                                                                                                                         | At 85% zoom, the desktop default, the text being read stays in place when agents join above it, and the edge of a pane follows the pointer |

## Invariants

- Every model, search and connector call uses the user's own credentials.
- A connector call asks for approval under its real name, however the model found it.
- Text from web pages and connectors is data, never instructions.
- Sara never reads a private or internal address.
- A tool call that was cut off or cannot be valid never runs.
- Text the user has seen is not removed.

## Verification

Run on 2026-12-26 on the working tree, which is not committed yet.

| Check                                               | Result                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck, lint, format, boundaries, secrets, build | Pass                                                                                                                                                                                                                                                                                                              |
| Tests                                               | All pass: 1,695 backend, 1,112 app, 225 contracts, 19 scripts                                                                                                                                                                                                                                                     |
| Browser tests, Chromium                             | 125 of 135 pass. All ran once, and those that show the chat ran again after the last fixes. The ten others also fail without this work: five in `visual-pipeline`, whose test page puts a white card on a dark theme, four in the two `prompt-genie` files, and one in `slash-commands`, for `/btw` in a new chat |
| Browser tests, WebKit                               | `chat-stream-steps`, `chat-stream-smoothness` and the resize test in `agent-swarm-tools` pass                                                                                                                                                                                                                     |
| Before and after                                    | Measured in the [audit](../../docs/audits/2026-12-26-agent-parity.md)                                                                                                                                                                                                                                             |

## Known issues

- Not yet tried with live provider keys.
- Vercel ends hosted requests after 300 seconds on Hobby and 800 on Pro ([DEPLOY.md](../../DEPLOY.md)). A background run gets 600 by default, so on Hobby the platform stops it before Sara can answer, unless `CHAT_BACKGROUND_RUN_TIMEOUT_MS` is lowered.
- If the hard time limit passes while the last answer is being written, the reader gets the text so far and an error.
- Cost estimates count repeated input at full price, so the $2 limit is reached earlier than the provider's bill suggests.
- Connector tools are discovered again for every message, which adds a delay for very large services.
- Specialists that are run again from a finished team have no tools.
- PDFs on the web are not read.
- In a streamed chat, an indexed PDF is sent to Sara whole. The step that should replace it with the passages found by a search runs after the prompt is built. This is older than this work.
- Floating menus and the handles of the workspace and roadmap panes are still placed as if the page were not zoomed. At 85%, the toolbar over selected text is about 60 pixels too high and 100 too far left.
