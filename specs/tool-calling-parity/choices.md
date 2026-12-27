# Tool calling parity: triage and choices

Findings are from the [audit](../../docs/audits/2026-12-27-tool-calling-parity.md). The owner asked for the same level of tool calling as Antigravity and Codex on 2026-12-27, and for the three open gaps to be closed.

## Triage

| Finding                        | Verdict          | Decision                                                                                   |
| ------------------------------ | ---------------- | ------------------------------------------------------------------------------------------ |
| C-01                           | **ACT NOW (P0)** | Long results are saved where `Read` looks.                                                 |
| C-02                           | **ACT NOW (P0)** | Files that Sara makes open from the chat, and pictures are shown there.                    |
| C-03, C-15                     | **ACT NOW (P1)** | One search with regular expressions for the lead and its agents. Agents read larger parts. |
| C-04, C-05                     | **ACT NOW (P1)** | The model sees pictures, reads PDFs and folders, and gets line numbers.                    |
| C-06, C-07                     | **ACT NOW (P1)** | Several edits per call, tolerant of spacing. OpenAI models also get a patch tool.          |
| C-08, C-09                     | **ACT NOW (P1)** | Commands run up to ten minutes, also in the background.                                    |
| C-10                           | **ACT NOW (P1)** | The lead makes and edits pictures with the user's own Google or OpenAI key.                |
| C-11, C-12, C-13               | **ACT NOW (P1)** | Connector resources, whole results, and tool lists that are remembered for a while.        |
| C-14                           | **ACT NOW (P2)** | A script can call the tools. This replaces "scale-gated" in the agent parity choices.      |
| G-01, G-02, G-03               | **ACT NOW (P1)** | Asked for by the owner.                                                                    |
| Working on the user's computer | **REJECT**       | Needs an app of its own. A website cannot reach the user's folders.                        |
| Language server                | **REJECT**       | Off by default in OpenCode, and too heavy for a sandbox that lives for minutes.            |

## Choices

### Files and commands

1. **One set of tools works in both places,** on the server's own disk in development and in Vercel Sandbox in production. The same small script lists, reads and searches there, so that both behave alike. The code is in `backend/src/platform/sandbox/`, because skills and chat both need it.
2. **An edit forgives spacing and quotes, but never guesses.** If two places are equally close, it is refused. Several edits in one call are made together or not at all.
3. **OpenAI's newer models get `ApplyPatch` in place of `Edit`.** They were trained on it. Other models do better with `Edit`.
4. **A background command belongs to one answer and to the lead.** It ends with the answer, so nothing runs that the user cannot see. Typing into it asks for approval as a command does. Looking at it and stopping it do not.
5. **A changed file allows the same command again.** The guard against repeated calls used to stop the tests that a model ran again after its fix.

### Pictures

6. **A picture follows the tool results of its step, with a line that says which tool showed it.** Every provider accepts this order.
7. **A picture is held back when it could show what the user hides.** While personal details are redacted and the user has not agreed to send pictures, the model gets a sentence instead.
8. **At most 16 pictures or 14 million characters of them stay in a request.** Then the older half makes room at once, because each removal costs the provider's cache.
9. **Sara makes pictures only with the user's own key,** the one in use or another that the user approved as a fallback. In Ask mode she asks first, because each picture costs money.

### Connectors

10. **The list of a connector's tools is remembered for 10 minutes,** for one user, address and access. A failed call forgets it. A connector that is down is asked again after a minute.
11. **What a connector has to read comes as two ordinary tools,** so permissions, search and names work as for its other tools.
12. **A long result goes to a file in the chat's workspace,** as any other result does, and is no longer cut.

### Scripts

13. **A script has nothing but its tools.** It has no files, network, clock or packages. Each call goes through the same checks, approvals and rows in the chat as a call by the model, so a script can do nothing that the model could not do.
14. **Only tools whose result a script can use are open to it.** Agents, questions, files for the user and pictures are left to the model, because they talk to the user or cost money per call.
15. **A script may compute for 5 seconds and call 100 tools.** Waiting for tools or for the user does not count. `TOOL_SCRIPTS_ENABLED=false` turns scripts off.

### The three open gaps

16. **An agent keeps what it read in files, documents and web pages.** What a connected service returned, and what was sent to it, is left out. The 12 newest agents of a chat are kept, with 120,000 characters each, in a table of their own (`subagent_threads`), so that the list of agents stays quick to load. It is deleted with the chat and the account.
17. **Ten levels of agents share the limits of one answer** on number, time and money. An agent that waits for its own agents gives up its place, so deep nesting cannot block itself.
18. **Agents that come with skills may read, and nothing else.** The owner said yes on 2026-12-27. Writing, commands, the browser and connectors still need a decision of their own.

### Within one step

19. **Calls that use the same files keep the order in which the model made them.** A change waits for every earlier call that uses files, and the later ones wait for the change. Reads still run side by side, and so do commands, scripts and agents. Codex likewise [runs a patch alone](https://github.com/openai/codex/blob/main/codex-rs/core/src/tools/parallel.rs). Before, several edits of one file in a step could undo each other, and a command could miss the file written just before it.
20. **The user's stop reaches a running tool directly.** A tool often starts while the model is still writing, and it used to listen only until the model was done. After that a stopped command ran to its end, which can take ten minutes.
