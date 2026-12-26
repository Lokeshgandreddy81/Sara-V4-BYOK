# Agent parity: triage and choices

Findings are from the [audit](../../docs/audits/2026-12-26-agent-parity.md).

## Triage

| Finding                                 | Verdict                 | Decision                                                                                                                                      |
| --------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| F-CALL-01                               | **ACT NOW (P0)**        | Ordinary chat offers `web_search` whenever the user has a search key.                                                                         |
| F-LOOP-01, F-LOOP-06                    | **ACT NOW (P0)**        | Results are cut and cleared by the size of the model's context window, not by a fixed count. Old ones are cleared in batches, near the limit. |
| F-LOOP-02, F-LOOP-03, F-LOOP-04         | **ACT NOW (P0)**        | Every run ends in an answer. The last step, or the last seconds, are kept for writing it. `/goal` gets its longer run.                        |
| F-LOOP-05                               | **ACT NOW (P0)**        | Messages join the run until it really ends.                                                                                                   |
| F-CALL-02                               | **ACT NOW (P1)**        | A read-only `web_fetch` tool.                                                                                                                 |
| F-CALL-03                               | **ACT NOW (P1)**        | Near-miss names and simple type slips are repaired. Anything else is returned with the exact problem.                                         |
| F-CALL-04                               | **ACT NOW (P1)**        | Large connector catalogs are searched on demand with the ranking code that already exists.                                                    |
| F-AGENT-01, F-AGENT-02                  | **ACT NOW (P1)**        | The lead sees every specialist and what it can do. General specialists look things up themselves (choices 17 and 18).                         |
| F-AGENT-03, F-AGENT-04, F-AGENT-05      | **ACT NOW (P1)**        | The lead waits for its agents and gets their whole reports. Money, not a token count, decides when a run ends.                                |
| F-UI-01 to F-UI-05                      | **ACT NOW (P1)**        | Plan, agents and steps are visible together while a run goes on.                                                                              |
| Summarizing the conversation in advance | **SCALE-GATED (DEFER)** | Sara already summarizes when a provider reports an overflow. Trigger: overflow recoveries in more than 2% of runs.                            |
| Code mode (tools called from a script)  | **SCALE-GATED (DEFER)** | It needs a sandbox for every call. Trigger: users with more than 200 connector tools.                                                         |
| Editing files on the user's computer    | **REJECT**              | It needs a local program. Sara is a web workspace, and nothing a user connects may run on its server.                                         |
| Copying the products' look              | **REJECT**              | The behavior is adopted. Sara keeps its own design system.                                                                                    |

## Choices

### Every run

1. **The answer is an extra turn after the last step.** It keeps the tools and forbids their use with `tool_choice: none`, because removing them would discard the cached prompt. A provider that refuses the setting is asked again without it. If the model still writes nothing, the reader is told what happened.
2. **Part of the time is kept for the answer:** 15%, up to 90 seconds, or 30%, up to 3 minutes, at Extra and Max effort. Teamwork follows the same rule.
3. **Old results are cleared at 60% of the model's window, and at 180,000 tokens at the latest.** Some models charge more per token for requests above 200,000. The limit is 100,000 when the window is unknown and 40,000 for a specialist.
4. **A result may have 2,000 lines or 50,000 characters,** as in OpenCode.

### Messages during a run

5. **The app keeps a message until the server says that Sara has read it.** What is still unread when the run ends is sent next, so none is lost.
6. **A message gives the run fresh steps.** When time or budget is used up, it waits for the next run.
7. **The reply being written is not interrupted.** If Sara has only written text so far, the answer starts over with the new message, which is quicker and loses no work.
8. **Messages with files wait for the end of the run.** Files are prepared per request.
9. **A message is saved as a step of the answer,** and later requests include it.
10. **Teamwork holds back a reply until its agents have reported.**

### Tool calls

11. **Only what can mean one thing is repaired:** the spelling of a name, a number written as text, one item where a list belongs, arguments encoded twice. Nothing else is guessed. The conversation keeps the call as the model wrote it.
12. **An unknown tool is refused at once,** without asking for approval. A tool that Sara has but does not offer here explains itself.

### Web pages

13. **Sara's server opens public pages itself.** This needs no key and costs the user nothing, but it is the one outside request that does not use the user's credentials.
14. **A link opens without asking if the run came across it,** in the user's message, a search result or a page it read. An address the model made up needs approval, because it could carry private text out. Counting links on pages leaves a narrow way out. Claude's own web fetch follows [the same rule](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool).
15. **An approval covers the site for the rest of the run.** A redirect to another site is reported, not followed.
16. **The page reader is our own code,** which avoids a new dependency. It does not read PDFs. In chat, a page past the limit in choice 4 goes into a file that Sara can read on. Teamwork gets the first 20,000 characters.

### Specialists

17. **General specialists read the workspace, attached documents and the web by themselves.** An [earlier decision](../sara-agent-workforce/slices/01-specialist-tool-surface.md) took this away and says that only the user can give it back. The owner did so on 2026-12-26. Writing, commands, the browser and the user's connectors stay as closed as before. `SPECIALIST_READING_ENABLED=false` turns reading off again. In Teamwork, the web comes with the connectors that the lead hands over for an assignment.
18. **A specialist reads attached documents in full.** The chat itself may hold less: a Teamwork assignment quotes the first 4,000 characters, and an indexed PDF is replaced by the eight passages that a search found. The tools get the whole text, and a page that is cut can be read on. Reading a document never asks for approval, because the user attached it.
19. **Money decides when a run ends.** The limit of $2 stays. The token limit rose from 250,000 to 3,000,000 and now only guards against a wrong price. Models without a known price keep 250,000. Limits set by an operator win, now in Teamwork too.
20. **A specialist gets 20 steps and up to 5 minutes, and always ends before its lead has to answer.** It is not started with less than 10 seconds left, and reports once 85% of the budget is used.
21. **The lead gets whole reports,** up to 40,000 characters. The app and the saved chat keep the first 2,000.
22. **Output limits include 12,288 tokens of room to think** for models that think.

### Connectors

23. **Services are listed whole while they fit,** up to 80 tools and 150,000 characters of schemas. The others are searched, up to 500 tools per service and 1,000 in all.
24. **The search is a fixed pair of tools,** `find_connector_tools` and `call_connector_tool`. The tool list stays the same during a run, which keeps the cached prompt, and it works with every provider. The search that Claude and OpenAI offer works only on some of their models.
25. **A call through the search is unwrapped before anything else happens,** so checks, approvals and the activity feed show the tool that really runs.
26. **Gemini gets an open-ended object as text,** which is read back before the call runs. Gemini has [refused whole requests](https://discuss.ai.google.dev/t/gemini-api-2-0-flash-exp-requires-non-empty-properties-for-open-ended-object-parameters/64086) over such objects.
27. **`buildDeferredToolCatalog` stays unused.** Only the ranking next to it is needed.

### Live view

28. **Agents are listed while one of them works, then fold away.** A saved answer starts folded. What the reader opens or closes stays that way.
29. **Finished steps are listed from the second step on.** One quick step would only open and close the list.
30. **The plan is not pinned.** It stays at the top of the answer, because the owner removed the pinned banner in `4845e691`. On a phone it scrolls away with the text.
31. **A run that was stopped or broke off keeps its steps, plan and agents,** and none of them is shown at work any more.
