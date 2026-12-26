# Sara agent orchestration

## Status

Orchestration slices 06–10 and Phase 2 slices 2A–2D are implemented locally. Phase 3A has started with OpenAI-compatible and Gemini single-turn tool adapters behind the existing provider-neutral seam. Supervision is detached from specialist completion and fenced at phase close. Per-run telemetry contains aggregate counters only; tool arguments, paths, excerpts, and model text stay out of telemetry. The Pino sink writes a compact version of that record to preserve stdout headroom. Tool activity is an ephemeral running-card status, while settled cards retain only a compact count summary. Workspace tools need readable files. Since 2026-12-26 they are on by default ([agent parity](../agent-parity/choices.md), choice 17). Provider parity has not had a real-provider Preview smoke test, and production remains unverified.

Next pickup: enable the feature flag only in Preview and run the real-Anthropic tool-use smoke check against a small fixture workspace before enabling it in production. Keep shadow supervision enabled until compute and critical-path ROI is measurable.

Global checklist:

- [x] Replace keyword-only swarm activation with coordinator-selected direct/swarm routing for full chat; explicit `swarmMode` and voice behavior remain authoritative. ([slice 01](slices/01-model-directed-routing.md))
- [x] Ensure one owner emits truthful run, specialist, review, handoff, synthesis, failure, and cancellation states across stream and non-stream calls. ([slice 02](slices/02-lifecycle-truth.md))
- [x] Make explicit review edges and handoffs inspectable and ensure synthesis uses only returned reports and review messages. ([slice 03](slices/03-review-handoffs.md))
- [x] Refine live and archived UI to show actual assignments, arriving reports, review transitions, failures, and coordinator synthesis in Sara's visual system. ([slice 04](slices/04-visible-workflow.md))
- [x] Prove the one-prompt end-to-end flow with deterministic provider fixtures and browser evidence. ([slice 05](slices/05-end-to-end-proof.md))
- [x] Keep supervision off the specialist critical path and fence late decisions after the phase closes. ([slice 06](slices/06-nonblocking-supervision.md))
- [x] Record privacy-safe per-run telemetry and compare active with 20% shadow supervision. ([slice 07](slices/07-baseline-telemetry.md))
- [x] Return compact specialist results with explicit mechanical signals and synthesis-readable claims. ([slice 08](slices/08-structured-results.md))
- [x] Derive phase deadlines from the request deadline while protecting at least 25 seconds for synthesis. ([slice 10](slices/10-phase-budgets.md))
- [x] Remove routine peer-review chatter; run at most one bounded verifier only for explicit machine-gatable triggers. ([slice 09](slices/09-conditional-verification.md))
- [x] Give eligible specialists bounded, read-only workspace tools behind the session boundary; force a fresh no-tools wrap-up and preserve per-turn usage and partial evidence. (Implementation lives in `backend/src/domains/chat/application/swarmToolSession.ts` and provider adapters.)
- [ ] Complete Phase 3A control-plane model tiering and run real-provider Preview smoke tests for OpenAI-compatible and Gemini adapters.
- [x] Issue per-slot runtime evidence IDs, validate claim references against successful same-slot observations (including coalesced reads), and preserve bounded partial evidence. (Implementation lives in `backend/src/domains/chat/application/evidenceLedger.ts`, `specialistEnvelope.ts`, and `verificationGate.ts`.)
- [x] Keep tool progress ephemeral, render a compact settled card summary, and record privacy-safe aggregate tool telemetry under the logger line-size ceiling.

The orchestrator creates a stable sessionId per specialist and calls `runAgentSession` with isolated prompt/messages, cancellation, streamed report updates, and tool lifecycle callbacks. Tool-capable providers own one single-turn adapter call at a time; the swarm session owns the bounded loop, read-only dispatch, phase checks, and fresh tool-free envelope turn. Partial successful tool results remain available to synthesis if a specialist stops early. This is session isolation at the orchestration boundary, not a separate OS process. New telemetry must contain no prompts, user text, reports, or model output. No database migration is planned; new contract fields remain optional so archived runs without them continue to render.

## Goal and boundaries

Implementation decisions that constrain future orchestration slices are recorded in [choices.md](choices.md).

For a normal full chat turn, Sara's coordinator chooses whether the request should be answered directly or decomposed. When decomposed, Sara plans distinct roles, starts their work in parallel, records results and failures, conditionally audits concrete structured risk signals, then streams one synthesized answer. The UI shows the live run and preserves its final report. Simple questions remain direct; voice and explicit `swarmMode: off` stay direct; explicit `swarmMode: swarm` forces decomposition.

Keep the current shared request and SSE protocol compatible where possible. Keep `packages/contracts` as the sole owner of wire state, the backend orchestrator as the owner of run lifecycle, the frontend reducer as the owner of client projection, and `AgentSwarmPanel` as the owner of presentation. Tool implementations plug into the session adapter and must report actual tool activity; the orchestration layer must not fabricate tool events or claim independent OS processes.

## Code reconnaissance

- `backend/src/domains/chat/application/agentSwarmOrchestrator.ts` owns coordinator routing, parallel specialist calls, supervision, conditional verification, failure states, and streamed synthesis. Legacy peer-review and handoff events remain read-only presentation data.
- `backend/src/domains/chat/application/chat.service.ts` resolves the coordinator route before provider tool-loop selection in streaming and non-streaming paths.
- `backend/src/domains/chat/http/chat.controller.ts` streams typed swarm events and a terminal `done` snapshot.
- `packages/contracts/src/types/chatProgress.ts` owns the event and state shapes.
- `frontend/src/features/chat/components/thinkingProgress.ts` folds SSE events into live state; `ChatMessages.tsx` mounts live and archived panels; `AgentSwarmPanel.tsx` displays reports and status.
- Existing focused coverage is in `backend/src/domains/chat/application/agentSwarmOrchestrator.test.ts`, `frontend/src/features/chat/components/thinkingProgress.test.ts`, and `AgentSwarmPanel.test.ts`.

Three independent plan drafts agreed that the visible event path and most orchestration phases already existed. The implementation removed regex activation, added terminal failure/cancellation events, added explicit recipient responses for peer handoffs, streams specialist reports, and exposes tool-event/session adapter seams. Remaining risks: the default adapter does not execute tools; coordinator routing adds a model request to full chat; and the panel still needs screenshot review and a full swarm HTTP/SSE browser proof.

## Invariants

1. Every accepted event is grounded in an orchestrator transition or returned provider result; no UI status is inferred from elapsed time or narration.
2. One backend state machine owns the run. SSE and persisted terminal state are projections of that state.
3. A specialist is `completed` only after a non-empty report. A review is complete only after its review result exists. A run is complete only after synthesis returns.
4. Partial specialist or review failure is shown as partial; cancellation and total failure are terminal and do not erase useful completed work.
5. Synthesis can cite only reports and any bounded verification issues actually present in its dossier.
6. Model-directed routing replaces the keyword regex as the automatic route decision. Explicit request mode and voice constraints remain host-owned.
7. Existing non-swarm answers, response persistence, validation, visual rendering, SSE token protocol, and archived conversations continue to work.
8. Specialist completion never waits for supervision. A closed specialist phase cannot be mutated by a late supervisor response.
9. Telemetry is text-free; missing provider usage stays explicitly missing and is never counted as zero measured usage.
10. TypeScript gates compare only explicit constrained fields; free-text claims are evaluated by Sara or one bounded verifier, never by pretending string matching detects semantic contradiction.
11. Every phase deadline is bounded by the request deadline, with at least 25 seconds reserved for synthesis.
12. Tool execution is opt-in by provider and requires readable workspace data; specialists receive only planned read-only capabilities.
13. A tool-bearing Anthropic transcript is never reused in the final no-tools turn; compact findings are sent in a fresh request to avoid invalid tool-history pairing.
14. Each provider turn reports usage independently, and already-collected successful evidence survives specialist cancellation for Sara's synthesis.

## Slice graph and gates

1. [01 — Model-directed routing](slices/01-model-directed-routing.md): one coordinator decision selects direct response or returns a validated swarm plan. Verify direct, swarm, explicit mode, malformed-plan fallback, and voice paths with an injected provider.
2. [02 — Lifecycle truth](slices/02-lifecycle-truth.md): make the orchestrator's state machine terminal on success, partial failure, total failure, and cancellation; cover both service entry points and the Anthropic early branch.
3. [03 — Review and handoff records](slices/03-review-handoffs.md): define review assignments/edges and result transitions; synthesize only completed evidence; test successful and failed handoffs.
4. [04 — Visible workflow](slices/04-visible-workflow.md): render truthful live and archived activity, including failures and cancellation, with keyboard and mobile behavior checked in the app.
5. [05 — End-to-end proof](slices/05-end-to-end-proof.md): deterministic provider-backed one-prompt flow through HTTP/SSE, reducer, panel, final synthesis, and archive. Run typecheck, tests, build, and Intelligent UI verification.
6. [06 — Nonblocking supervision](slices/06-nonblocking-supervision.md): detached serialized checks, a phase-close abort fence, and deterministic settlement/release tests. **Done** in the current pass.
7. [07 — Baseline telemetry](slices/07-baseline-telemetry.md): privacy-safe run records, 20% shadow decisions, explicit missing usage, release outcomes, and independent critical-path accounting.
8. [08 — Structured results](slices/08-structured-results.md): compact specialist envelopes with validated mechanical fields and typed archived/UI projections; retain plain-text fallback for legacy runs.
9. [10 — Request-deadline budgets](slices/10-phase-budgets.md): use the actual request deadline, 25-second synthesis reserve, planner cap, and coordination minimum window to bound upstream phases. **Done**.
10. [09 — Conditional verification](slices/09-conditional-verification.md): remove routine peer reviews and replies; trigger no verifier by default, and cap flagged runs at one adversarial pass. **Done**.
11. Phase 2 tool access: keep workspace discovery, read-only tools, the Anthropic turn adapter, and its bounded session in their application/provider modules. Telemetry remains aggregate and text-free; card activity is ephemeral and archived summaries are optional.

Each slice preserves existing SSE and archived-state behavior; new result fields are optional. Re-run the smallest owning gate after each fix, then run the repository's required typecheck, test, and build gates before an atomic commit/push.

## Visual review gates

Any slice that changes the UI must use `screenshot-critique` as its last visual acceptance check. Since this feature changes the current chat panel, use `compare-screenshots` against the current state for the affected panel/crop. Review the live swarm panel and one archived run at desktop and 375px widths; out of scope for that visual verdict: unrelated chat-shell navigation, composer, and other Intelligent UI surfaces.

## Known issues and limits

- Workspace tools are locally available for eligible Anthropic, Gemini, and OpenAI-compatible model sessions with a nonempty readable workspace. Since 2026-12-26 they are on by default. The real-provider Preview test that this spec asks for before production is still to be done.
- Single-shot specialists still share the same text context; real information asymmetry depends on future scoped tool integrations.
- Provider results expose normalized input/output/total token counts, but not cached-token counts; aborted streams may omit final usage entirely.
- Free-text claims cannot be reliably compared by deterministic code. Structured machine-gatable signals only trigger verification; they do not establish factual truth.
- The request deadline remains 90 seconds. Phase leases protect a 25-second synthesis reserve; conditional verification shares the same clock.
- A fully automatic model route adds a coordinator request to full chat. Slice 01 must bound its prompt/output and preserve abort behavior.
- Exact concurrent message arrival order is nondeterministic; tests should assert causality and terminal state, not incidental ordering.

## Next Agent Prompt

Next, run the real-Anthropic tool-use smoke check against a small fixture workspace before enabling Phase 2 in production. Preserve legacy archived cards and keep shadow supervision enabled until traces establish ROI.
