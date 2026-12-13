# Sara multiagent workspace | Founder review

**13 December 2026 · halfdev · 6f8261d0 · product and engineering audit**

**Decision.** Keep the current context-only specialists available for supervised work. Hold broader autonomous execution, unattended spending and parallel write access until the release blockers below are closed. Make the first release prove that users can control, recover and verify a delegated run.

[Issue register with code locations, fixes and tests](findings.md) · [Evidence and reproducible checks](evidence.md) · [Scope and ownership](choices.md)

## The product promise

Give Sara one goal. See the proposed workers, the evidence each can access, the providers that will receive data and the spending limit. Interrupt one worker without losing the team. Return tomorrow, inspect the exact evidence and accept only the changes you trust.

Start with a BYOK user investigating a change across a codebase, product requirements and attached documents. A single successful workflow is more convincing than a large number of agent cards.

### The first demo to ship

1. Ask Sara to investigate a checkout regression using a repository, a requirements PDF and a failing test. The plan proposes a repository reader, a document analyst and a verifier. Each assignment specifies allowed inputs, expected output, dependencies, model and budget. If any input is unavailable, the plan says so.
2. The first two agents run in parallel. Open either child directly. A file citation opens the exact revision and line. A document citation opens the page. The verifier waits for both artifacts.
3. Tell the document analyst to exclude an outdated appendix. Show queued, delivered and incorporated separately. Stop the reader mid-turn. Show cancellation pending until the worker confirms. Keep any proven partial findings.
4. Refresh the browser, then reconnect from another session. Show one run, the same workers, prior approvals, exact artifacts and the remaining budget. No extra provider calls occur from reconnecting.
5. The lead names the missing evidence. Retry only the stopped worker. The verifier reruns only conclusions that depend on changed evidence. Show what changed and retain the old answer.
6. In a later write-enabled release, an implementer proposes an isolated patch. Show changed files, the test command and its exit status. Allow comments, selective acceptance and rollback. Never merge on the strength of a generated summary.

## What ships in the code today

| Area        | Existing foundation                                                                                                            | Boundary to explain to users                                                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routing     | Auto, Swarm, Direct and Plan. Unified provider tool loop, fixed planner and optional dynamic lead                              | Modes take different execution paths. Direct still exposes delegation on eligible tool-loop turns                                                     |
| Specialists | Six built-in roles, skill definitions, temporary custom roles, nested delegation, steering, scratch space, board and artifacts | Default unified specialists are context-only. The lead has different permissions. Workspace reading through other paths requires a flag and preflight |
| Parallelism | Unified coordinator defaults to eight concurrent turns, depth three and 48 managed instances per coordinator                   | Queued and historical workers are different from concurrent slots. Several client limits assume eight total                                           |
| Workspace   | Transcript rows, live dock, inspector, messaging, cancellation, multi-pane layouts, dependency view                            | The inspector has follow-ups today. A stable, independently addressable child session with versioned work remains a product gap                       |
| Evidence    | Structured results, evidence IDs, conditional verification, shared versioned artifacts, source and tool traces                 | These features differ by orchestration path. A claim has to link to the actual input or execution                                                     |
| Recovery    | SSE replay, run checkpoints, compaction, persisted child rows and historical replies                                           | Replay, resuming a worker and starting a new model response are distinct operations                                                                   |
| BYOK        | 24 catalog providers, 962 chat models. The runtime provider predicate accepts 13 provider IDs including custom                 | Provider eligibility does not establish per-model tool support, live availability or identical pricing. Nine chat entries have no price metadata      |
| Automation  | In-run timers, cron and a bridge to durable scheduled tasks                                                                    | A durable task currently invokes chat with a prompt and model. It does not reproduce an entire workspace with checkpoints and approvals               |

Source map and measured counts are in [evidence](evidence.md). Feature availability in a deployed environment was not tested.

## Competitive direction

| Benchmark                                                                                                                               | Observable behavior in official documentation                                                                               | Sara decision                                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Codex subagents](https://developers.openai.com/codex/subagents) and [Git worktrees](https://developers.openai.com/codex/app/worktrees) | Parallel specialist delegation and inherited sandbox restrictions. Separate project chats can use independent Git worktrees | Inherit the strictest applicable policy. Start with parallel readers. For parallel edits, expose each base revision, changed files and conflicts. Worktrees are a separate capability from spawning a child |
| [Antigravity custom subagents](https://antigravity.google/docs/subagents/) and [artifacts](https://antigravity.google/docs/artifacts/)  | Open a child conversation, message it directly, wake an idle agent and review plans, diffs or recordings with feedback      | Build the workspace around reviewable deliverables. Route comments to the exact worker and artifact version. Show which actions are awaiting approval                                                       |
| [OpenCode agents](https://opencode.ai/docs/agents/) and [permissions](https://opencode.ai/docs/permissions/)                            | Background child sessions with fresh context, parent launch permissions and configurable child permissions                  | Offer a reusable specialist library and explicit invocation. Preview which files, tools and provider each child will actually receive                                                                       |

**Where Sara can differentiate.** Make mixed-provider work auditable across code and documents. Every important conclusion should reveal who produced it, under which model and endpoint policy, using which evidence, what the verifier disputed and what it cost. Let a user rerun a single disputed finding with a different authorized provider. Validate this proposition with users before expanding the agent catalog.

## Workspace design

| Surface             | Primary job                       | Minimum interaction                                                                                                                                                   |
| ------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project sidebar     | Find work across conversations    | Active, awaiting approval, interrupted and finished. Filter by project and owner. Deep-link to run or child                                                           |
| Center canvas       | Understand progress               | Default to a compact task list with prerequisites, blocked reason, current action, elapsed time and latest result. Keep the existing graph and split views optional   |
| Child detail        | Intervene precisely               | Objective, context manifest, model, effective access, attempt history, visible transcript, tool results, steering receipts, retry, stop and branch from checkpoint    |
| Review pane         | Decide what to accept             | Versioned reports, source links, test output, visual evidence and diffs. Comment, request revision, accept, reject or revert                                          |
| Approval inbox      | Resolve blocking decisions        | Group by action and scope. Show requester, affected resources, provider destination and estimated spend. Approve once, narrowly for this run, or deny                 |
| Composer and mobile | Preserve control on small screens | Target lead or named child, show expected cost and route, switch via keyboard, announce status changes, keep Stop accessible. Use a full-screen detail view on phones |

Keep model reasoning private. Show plans, actions, observations, sources, results and unresolved questions. Never display API keys or full sensitive tool payloads in activity logs.

## Delivery sequence

Each numbered row is a proposed independently reviewable change. The issue IDs refer to the [register](findings.md). Changes sharing the same executor or controller should land sequentially.

| Order | Accountable team    | Change and dependencies                                                                            | Acceptance                                                                                        |
| ----- | ------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1     | Runtime             | Separate disposal from cancellation, F01                                                           | Completion and failure survive cleanup, delayed writes and reload                                 |
| 2     | Platform            | Require explicit approval modes and isolate workflow execution, F02–03. Land each guard separately | No implicit grants or unisolated workflow execution in hosted mode                                |
| 3     | BYOK                | Enforce destination consent, F04                                                                   | Only the chosen provider or explicitly approved alternatives receive work                         |
| 4     | Runtime             | Unify budget admission and reservation, F05–07                                                     | No disallowed call starts across normal, queued, legacy, retry and fallback paths                 |
| 5     | Storage             | Introduce immutable run and attempt identity, F08–10                                               | Deletion, overlapping runs, stale writes and server restart preserve ownership and terminal state |
| 6     | Runtime             | Deliver command receipts, F11–13, after 5                                                          | Two-server stop and steering pass with no duplicate billing                                       |
| 7     | Contracts           | Align event limits and metadata, F14–16, after 5                                                   | 48 workers across waves remain inspectable. Every known cost survives reload                      |
| 8     | Client              | Unify replay and normal finalization, F17–20, after 5 and 7                                        | Two reloads preserve one answer, citations, commands and follow-ups                               |
| 9     | Workspace           | Resolve artifact conflicts and workspace semantics, F21–22                                         | Concurrent publishes are safe. Every workspace exposes its true isolation mode                    |
| 10    | Product             | Enforce mode and capability promises, F23–24                                                       | Direct makes zero child calls. Every advertised tool is available and permitted                   |
| 11    | Automation          | Repair scheduling and credential behavior, F25–30                                                  | No ghost schedules, changed recurrence, silent key persistence or wrong-model jobs                |
| 12    | Design and runtime  | Deliver the supervised demo after 1–10                                                             | Real child navigation, evidence review and retry without rerunning successful siblings            |
| 13    | Platform and review | Enable isolated writes in a preview project after 12                                               | Conflict checks, patch review, tests and rollback pass before broader enablement                  |

### Implementation contract

- Generate immutable IDs for conversation, parent run, child, attempt, command and artifact version. Treat role names as labels. Keep a server sequence per run. Reject changes from an older attempt or a stale worker lease.
- Store transitions and side effects in a durable transaction or outbox. Make SSE a replayable view. Attach every cursor to a reconstructable snapshot. Provide a bounded compatibility view for archived messages and page the complete history.
- Separate execution state from the ability to continue a session. A completed attempt stays completed. A follow-up creates a linked attempt. A stop request is pending until acknowledged. Preserve partial results with an explicit completeness flag.
- Apply the same permission, routing, resource and budget checks to every launch path. Start with one shared library inside the existing backend. A new distributed service is unnecessary until measurements show otherwise.
- Keep model-generated text separate from observed facts. Store artifact hashes, source revisions, test results, author, reviewer and dependency versions. Record missing usage as unknown. Limit telemetry to aggregate counters and opaque IDs.

### Go or no-go

Use deterministic fixtures first, then an authorized, spend-limited provider matrix. Compare Direct, Auto and explicit Swarm on identical tasks, models and tools. Include simple questions where a team is wasteful, dependent work, conflicting evidence, provider outages, long runs, permissions, disconnects and concurrent edits.

- Require zero unintended provider transfers, unauthorized writes, false stop confirmations, duplicate final messages and lost terminal outcomes in the release suite.
- Require every test claim to link to a recorded command and exit status. Every important unsupported conclusion must be labeled. Track reviewer acceptance and factual accuracy separately from response length.
- Measure time to first useful evidence, median and p95 completion time, cost per accepted outcome, unpriced usage rate, retries, abandoned runs, steering delivery and cancellation latency. Break results down by route, provider and team size.
- Promote Auto on task classes where blind review shows an improvement worth the additional latency and expense. Keep direct answers as the default for simple requests. Do not increase concurrency or nesting just to match another product.

## Known issues and limits

This is a source and fixture audit. No live provider evaluation, real-money billing validation, production isolation assessment, multi-host deployment test or interactive browser walkthrough was performed. Product parity and end-to-end reliability remain unproven. The issue register distinguishes reproduced cases, code-path findings, policy decisions and capability gaps.
