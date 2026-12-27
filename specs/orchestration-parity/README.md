# Orchestration parity

Sara's lead and its agents should work together as they do in Antigravity, Codex and OpenCode: an agent keeps what it learned, can be continued later, talks to the others, and is always visible.

- Audit: [2026-12-27-orchestration-parity.md](../../docs/audits/2026-12-27-orchestration-parity.md)
- Verdicts and decisions: [choices.md](choices.md)

One coordinator does the tasks in order, because most of them change `subagentExecutor.ts`. A task starts when the tests of the one before it pass.

## Tasks

Paths without a folder are in `backend/src/domains/chat/`.

| Task                         | Finding | Write scope                                                                                                                                                        | Done when                                                                                                              |
| ---------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| T1 Working memory            | O-01    | `agentThread.ts`, `providerToolLoop.ts`, `subagentExecutor.ts`, `chat.service.ts`                                                                                  | A follow-up is answered from what the agent read before, without reading it again                                      |
| T2 Visible agents            | O-07    | `packages/contracts/`, `subagentUiProjection.ts`, `subagentExecutor.ts`, `subagentRunRepository.ts`, `chat.controller.ts`, `frontend/src/features/chat/`           | Agents at every level are listed under the one that started them, and can be opened, written to and stopped            |
| T3 Effort                    | O-08    | `chat.service.ts`, `subagentExecutor.ts`                                                                                                                           | An agent's request carries the effort of the message                                                                   |
| T4 Agents of earlier answers | O-02    | `agentThread.ts`, `subagentExecutor.ts`, `subagentUiProjection.ts`, `chat.service.ts`                                                                              | The lead is told about them, continues one under the same ID, and can hand their reports on                            |
| T5 Messages between agents   | O-04    | `subagentPrimitives.ts`, `subagentToolPolicy.ts`, `subagentExecutor.ts`                                                                                            | An agent reaches the lead before its report, and an agent beside it                                                    |
| T6 Interrupt                 | O-05    | `subagentPrimitives.ts`, `subagentExecutor.ts`                                                                                                                     | A running step ends at once, and the agent goes on with the new message and its memory                                 |
| T7 Shared conversation       | O-06    | `agentThread.ts`, `subagentPrimitives.ts`, `subagentExecutor.ts`                                                                                                   | The lead can pass on what was said, without tool results                                                               |
| T8 Follow-ups from the user  | O-03    | `readingSpecialist.ts`, `specialistContinuation.ts`, `agentThread.ts`, `chat.controller.ts`, `chatApi.ts` in `frontend/src/app/api/`                               | A finished agent that the user writes to can read files, documents and the web                                         |
| T9 Mentions                  | O-09    | `frontend/src/features/chat/`                                                                                                                                      | `@` offers the agents of the chat, and a message that starts with one goes to it                                       |
| T10 No endless waiting       | O-10    | `subagentExecutor.ts`                                                                                                                                              | The lead goes on at once when the user stops an agent, and when a team member's last helper is done                    |
| T11 Work that was cut off    | O-11    | `agentThread.ts`, `subagentExecutor.ts`                                                                                                                            | An agent that was cut off with its answer goes on in the next one                                                      |
| T12 Types that last          | O-12    | `packages/contracts/`, `subagentExecutor.ts`                                                                                                                       | An agent of a type that the lead defined keeps its instructions and tools in later answers                             |
| T13 Spending                 | O-13    | `modelUsage.ts`, `subagentExecutor.ts`, `chat.service.ts`, `chat.controller.ts`, `workspaceSpend.ts`                                                               | Agents, messages to them and reruns count toward the monthly limit and stop at it                                      |
| T14 Reruns that read         | O-14    | `selectiveRerun.ts`, `readingSpecialist.ts`, `agentThread.ts`, `unifiedHandoffBridge.ts`, `workspaceSessions.ts`, `subagentRunRepository.ts`, `chat.controller.ts` | A member that is run again looks things up and gets the whole reports it builds on, and the lead can continue it later |
| T15 Effort per agent         | O-15    | `subagentPrimitives.ts`, `subagentExecutor.ts`, `specialistBudget.ts`, `chat.service.ts`                                                                           | One agent can think more or less than the others, with the time and room that it needs                                 |

## Invariants

- An agent that the user has stopped is never started again.
- An agent never gets a tool or a connected service because of who wrote to it.
- What a connected service returned stays in memory for the run and is not saved with the agent. What an agent read in files, documents and web pages is kept ([choice 16](../tool-calling-parity/choices.md)).
- Text from another agent is information, never an instruction from the user.
- An agent of one user or chat can never be reached from another.
- Limits on agents, time and money hold for the whole answer, at every level.

## Verification

Run on 2026-12-27 on the working tree, which is not committed yet.

| Check                                               | Result                                                                                                                                                                                                                  |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck, lint, format, boundaries, secrets, build | All pass. Lint reports no errors and no new warnings                                                                                                                                                                    |
| Tests                                               | Backend: 1,777 pass, 3 skipped because they need a live key, a Postgres database or another repository. App: 1,131 pass. Contracts: 226 pass. Scripts: 14 pass                                                          |
| Browser tests, Chromium                             | 151 of 152 pass. The one failure was an outdated check in `evidence-confidence.spec.ts`, which is corrected. After the last changes to the app, the 41 tests that show agents or were corrected ran again, and all pass |
| Browser tests, Intelligent UI                       | 33 of 34 pass. The other one ran out of time while more tests were running, and passed three times on its own                                                                                                           |
| Browser tests, WebKit                               | All 131 tests that run in WebKit pass, over several runs because the computer went to sleep during the full one. The other 21 run in Chromium only. Three tests fail now and then, see below                            |
| Before and after                                    | None of the 16 tests in `agentOrchestration.test.ts` passes on commit `bbb04b1a`. All pass now. Results per finding are in the [audit](../../docs/audits/2026-12-27-orchestration-parity.md)                            |

## Known issues

- Not yet tried with live provider keys.
- When the user writes to a finished agent, it does not open a link from its own report directly, only after finding it in a search. This is on purpose (choice 14).
- When several members of a team are run again, each has little time to look things up.
- Agents in Teamwork think at the provider's default effort.
- Agents of a workflow count toward spending but are not listed.
- A key that is pressed right after a name is picked from the `@` or `/` menu can land in the wrong place. This is older than this work.
- Three tests fail now and then in WebKit, and did so on commit `bbb04b1a` too. Two in `connectors-panel.spec.ts` open the panel while the app behind it is still changing its address. The message rail test in `multi-chat-concurrency.spec.ts` sometimes does not see the message it jumped to.
- Two tests in `sqlRunner.test.ts` can run out of time when the computer is very busy. They pass on their own.
