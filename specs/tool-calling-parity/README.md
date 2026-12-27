# Tool calling parity

Sara's lead and its agents should have the tools that Antigravity, Codex and OpenCode have, and get as much back from them.

- Audit: [2026-12-27-tool-calling-parity.md](../../docs/audits/2026-12-27-tool-calling-parity.md)
- Verdicts and decisions: [choices.md](choices.md)

One coordinator did the tasks in order, because many of them change the workspace tools and `chat.service.ts`. A task started when the tests of the one before it passed. The modules for files, commands and scripts are in `backend/src/platform/sandbox/`, where skills and chat can both use them.

## Tasks

| Task                      | Finding     | Write scope                                                                                                              | Done when                                                                                                       |
| ------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| T1 Nesting                | G-02        | `subagentExecutor.ts`                                                                                                    | Agents can be ten levels deep within the limits on number, time and money                                       |
| T2 Skill agents read      | G-03        | `subagentPrimitives.ts`, `subagentExecutor.ts`, `subagentToolPolicy.ts`                                                  | An agent of a skill reads files, documents and the web, and nothing else                                        |
| T3 Kept reading           | G-01        | `subagentRunRepository.ts`, `agentThread.ts`, `subagentExecutor.ts`, database schema                                     | A continued agent answers from what it read in an earlier answer. Nothing from a connected service is saved     |
| T4 Saved results          | C-01        | `toolOutputSpill.ts`, `providerToolLoop.ts`, `workspace.ts`                                                              | On Vercel, `Read` opens the file that a long result names                                                       |
| T5 Search                 | C-03, C-15  | `fileTools.ts`, `workspaceInspector.ts`, `swarmWorkspaceTools.ts`                                                        | The lead and agents find a regular expression in any folder, and a slow one cannot hold up the server           |
| T6 Pictures for the model | C-05        | `toolImage.ts`, `providerToolLoop.ts`, `agentLoopResilience.ts`, `toolOutputSpill.ts`                                    | Every provider's request carries the picture that a tool returned. Models without vision get a sentence instead |
| T7 Read                   | C-04        | `fileTools.ts`, `workspaceInspector.ts`                                                                                  | Pictures, PDFs and folders can be read, lines are numbered, and a long file says how to go on                   |
| T8 Edit and patch         | C-06, C-07  | `textEdits.ts`, `patchFormat.ts`, `fileTools.ts`                                                                         | Several edits are applied together or not at all, and the result shows the changed lines                        |
| T9 Commands               | C-08, C-09  | `sandboxExecutor.ts`, `commandSession.ts`, `sandboxTools.ts`                                                             | A command can be followed, written to and stopped, and ends with the answer at the latest                       |
| T10 Connectors            | C-11 – C-13 | `subagentExternalAdapters.ts`, `mcpServerOffer.ts`, `mcpToolResult.ts`, `chat.service.ts`                                | Resources can be listed and read, a long result is kept, and the second message needs no new listing            |
| T11 Pictures for the user | C-10, C-02  | `imageGeneration.ts`, `chat.service.ts`, `skill.controller.ts`, `frontend/src/app/files/`, `frontend/src/features/chat/` | Sara makes and changes a picture, and it is shown in the chat                                                   |
| T12 Scripts               | C-14        | `scriptRunner.ts`, `toolScript.ts`, `providerToolLoop.ts`, `chat.service.ts`                                             | A script calls several tools, each with its usual approval, and only its result reaches the model               |

## Invariants

- A tool that changes something or runs a command asks as it did before. No new tool gets around an approval.
- No path leads out of the chat's workspace, also through links.
- What a connected service returned is not saved with an agent.
- A program that a model started never outlives the answer.
- No key of a user reaches the sandbox, a script or a log.

## Verification

Run on 2026-12-27, before commit `5051d743`.

| Check                                               | Result                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Typecheck, lint, format, boundaries, secrets, build | All pass. Lint reports no errors                                                                                                                                                                                                                                                                                                                                                                                         |
| Tests                                               | Backend: 1,841 pass, 3 skipped because they need a live key, a Postgres database or another repository. App: 1,134 pass. Contracts: 226 pass. Scripts: 14 pass                                                                                                                                                                                                                                                           |
| Browser tests, Chromium                             | 152 of 153 pass. The other one, in `workspace-navigation.spec.ts`, ran out of time while more tests were running, and passed three times on its own                                                                                                                                                                                                                                                                      |
| Browser tests, Intelligent UI                       | All 46 pass                                                                                                                                                                                                                                                                                                                                                                                                              |
| Browser tests, WebKit                               | 128 of the 132 tests that run in WebKit pass. Three of the other four failed on commit `bbb04b1a` too: the stand-in server in `fakeSara.ts` gave a wrong answer after a reload. It is corrected, and the three pass four times in a row. The last one, in `connectors-panel.spec.ts`, fails now and then and passed three times on its own, see the [known issues](../orchestration-parity/README.md) of the work before |
| Before and after                                    | Results per finding are in the [audit](../../docs/audits/2026-12-27-tool-calling-parity.md)                                                                                                                                                                                                                                                                                                                              |

After the push, the test step of CI failed. Its log needs a login, so the tests were run here the way CI runs them, with Node 24. One failed: a command had missed the file written just before it. The cause and a second fault that came to light with it are fixed, see [choices 19 and 20](choices.md#within-one-step). All tests pass that way now, and four of the six new ones fail without the fixes. CI had one more failure, which only shows on Linux, see [the sandbox spec](../sandbox-parity/README.md). An answer that the user stops ends after 10 ms. Before, it went on until the running command had finished.

## Known issues

- Not yet tried with live provider keys, a real Vercel Sandbox or files in Supabase storage. Making pictures was tested against a stand-in for Google and OpenAI.
- The migration `20261227000000_subagent_threads.sql` has to be applied. Until then a continued agent opens its files and pages again, and nothing else changes.
- What a picture costs is not counted toward the user's monthly limit.
- A background command that was started in Docker mode cannot be reached by another command, for example to call a server that it started. Production does not use this mode.
- A connector that gets a new tool shows it after 10 minutes at the latest.
- A chat's list of steps keeps the 60 newest, so a script with more calls than that loses its first rows.
- When two agents start together, a message waits up to 3 seconds for the other one to be set up. After that the sender is told that there is no such agent.
