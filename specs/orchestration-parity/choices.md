# Orchestration parity: triage and choices

Findings are from the [audit](../../docs/audits/2026-12-27-orchestration-parity.md).

## Triage

| Finding                                        | Verdict          | Decision                                                                                                                            |
| ---------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| O-01                                           | **ACT NOW (P0)** | An agent keeps its working context between tasks.                                                                                   |
| O-02                                           | **ACT NOW (P0)** | The lead can continue the agents of earlier answers.                                                                                |
| O-03                                           | **ACT NOW (P1)** | A finished agent that the user writes to can look things up again.                                                                  |
| O-04                                           | **ACT NOW (P1)** | Agents can write to their lead and to each other.                                                                                   |
| O-05                                           | **ACT NOW (P1)** | The lead can interrupt an agent without losing it.                                                                                  |
| O-06                                           | **ACT NOW (P1)** | The lead can pass the conversation on. It is off unless the lead asks for it.                                                       |
| O-07                                           | **ACT NOW (P0)** | Every agent is shown, under the one that started it.                                                                                |
| O-08                                           | **ACT NOW (P1)** | Agents work at the effort the user chose.                                                                                           |
| O-09                                           | **ACT NOW (P2)** | `@` in the composer also offers the agents of the chat.                                                                             |
| O-10                                           | **ACT NOW (P0)** | The lead always hears that an agent is done, also when the user stopped it.                                                         |
| O-11                                           | **ACT NOW (P1)** | An agent that was cut off with its answer can be continued.                                                                         |
| O-12                                           | **ACT NOW (P1)** | A type that the lead defined is kept with the agents that have it.                                                                  |
| O-13                                           | **ACT NOW (P0)** | Everything agents use counts as the user's spending.                                                                                |
| O-14                                           | **ACT NOW (P1)** | A team member that is run again reads with the tools it had.                                                                        |
| O-15                                           | **ACT NOW (P2)** | The lead may give an agent its own effort.                                                                                          |
| More than three levels of nesting              | **ACT NOW (P1)** | Deferred at first. The owner asked for it on 2026-12-27, see G-02 in the [tool calling choices](../tool-calling-parity/choices.md). |
| Reading tools for the agents that skills bring | **ACT NOW (P1)** | Waited for the owner, who said yes on 2026-12-27. See G-03 in the [tool calling choices](../tool-calling-parity/choices.md).        |
| Agents defined in repository files             | **REJECT**       | Sara is a web workspace. Skills and team presets hold such definitions.                                                             |

## Choices

### What an agent remembers

1. **An agent keeps its whole conversation while the answer runs, with everything it read.** After that, its task, its messages, its reports and what it read in files, documents and web pages are saved. What a connected service returned is not, because it may be private and is often out of date by then ([choice 16](../tool-calling-parity/choices.md)).
2. **An agent of an earlier answer goes on under its own ID.** The lead is told about the 12 newest. Such an agent works with the model and effort of the new message, asks for permission again, and adds to what it has cost so far.
3. **Two kinds of agents cannot be continued:** those the user stopped, and implementers, because their copy of the files is gone. A new implementer can take over the report.
4. **Being cut off is not being stopped.** What an agent had written when its answer ended is kept and marked as unfinished, and never passed on as its report.
5. **An agent never comes back with more than it had.** If its type no longer exists, it gets none of the tools that a general agent would have in addition.

### Talking to each other

6. **A message arrives at the recipient's next step and says who sent it.** It is labelled as information, because a web page that one agent read must not be able to give orders to another. An agent may send 8 messages per task, so that two of them cannot keep each other busy.
7. **Agents of a workflow write to nobody.** The workflow's script decides what each of them knows.
8. **An interruption with a message sets the agent on its new course at once. Without one, the agent waits,** and the lead goes on.
9. **The conversation is passed on only when the lead asks for it.** It costs tokens and distracts, and Antigravity and OpenCode start fresh too. Tool results are left out, because they can hold what a connected service returned.

### Time, effort and money

10. **Agents work at the effort of the message, and the lead can set another for one agent.** An agent that starts others passes its effort on. Deep thinking gets more room to write and twice the time, 10 minutes. OpenRouter and custom providers keep the small room, because OpenRouter refuses a request that the account's credit could not cover. Teamwork keeps the provider's default effort.
11. **What agents use is recorded for each model as chat usage.** The table allows no other source without a migration. It is recorded for answers that failed or were stopped as well.
12. **Messages to an agent and team reruns stop at the user's monthly limit,** as the chat does.

### Writing to an agent

13. **A finished agent gets only the reading tools it had.** Nobody can approve anything outside of an answer. It has 12 steps and 110 seconds to look things up, since the request ends after 180.
14. **It opens only links that the user wrote.** A link in a report or a task may have come from a web page, and could carry private text out. The agent can still find the page again with a search.
15. **A message that starts with `@` and an agent goes to that agent.** With files or a quote, or with the name further on in the text, it goes to Sara, who can use both. If a name was used twice, the newest agent is meant.
16. **Agents are listed under the one that started them.** Those of a workflow are not listed, because the workflow shows its own steps.

### Running a team again

17. **A member reads again with the tools it had, and its citations are checked again.** This replaces the rule of single-turn reruns in item 18 of the [workspace choices](../multiagent-workspace/choices.md). Implementers and browser agents still need a full run, because they ask for approvals.
18. **The members share the 180 seconds of the request.** One member can look things up for about two minutes, four for a few seconds each. A member gets the whole reports it builds on, up to 24,000 characters in all, as in a full run.
19. **A rerun replaces the attempt before it.** It is the one the lead continues later.
