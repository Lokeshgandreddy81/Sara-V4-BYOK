# Sara agent workforce — release tool scope and reliability

## Next Agent Prompt

Implementation status: specialist tool removal, coordination reliability checks, and activity timeline refinement are complete. Parent-level chat tools remain outside this release boundary. Local verification is green; a production Safari run and screenshot critique remain unverified.

Global TODO:

- [x] [Slice 01](slices/01-specialist-tool-surface.md): remove specialist execution/access tools; retain only coordination primitives.
- [x] [Slice 02](slices/02-coordination-reliability.md): verify parallel launch, handoff, failure/cancel isolation, persistence and synthesis end to end; fix demonstrated blockers only.
- [ ] [Slice 03](slices/03-activity-presentation.md): visual screenshot acceptance and unprimed critique are still pending.

## Goal

For the current release, specialist agents must not advertise or execute general-purpose workspace/file, web-search, browser, image-generation, shell/write/edit, MCP, workflow or scheduling capabilities. Keep the multi-agent workforce itself usable: specialists can be launched in parallel, receive and send coordination messages/handoffs, be waited on or cancelled individually, and return findings for synthesis. The UI must show only activity the system observed and must not imply removed tools ran.

> Amended 2026-12-17 (`specs/agent-readiness`, T6): the lead may grant a specialist the user's own connectors (MCP tools and web search) for one handoff via `UseConnectors`. Each such call is approval-gated, the grant cannot widen down the tree, and every other restriction above still holds.
>
> Amended 2026-12-26 ([agent parity](../agent-parity/choices.md), choices 17 and 18): the owner allowed general specialists to read the workspace, attached documents and the web by themselves. Nothing else was opened: no writing, commands, browser, images, workflows or scheduling, and connectors only as above.

This restriction applies to specialist/subagent execution, including the dynamic swarm path. Parent Sara chat tools outside the specialist boundary remain unchanged unless an integration test shows they are reintroduced to a specialist.

## Architecture and ownership

- The current-release specialist tool policy has one owner: `backend/src/domains/chat/application/subagentToolPolicy.ts`. Model-schema construction and every specialist dispatch path must consume it.
- Specialist tool definitions and role defaults: `backend/src/domains/chat/application/subagentBuiltinTypes.ts`, `subagentPrimitives.ts`, `subagentExecutor.ts`.
- Lead swarm coordination and workspace-tool gating: `backend/src/domains/chat/application/dynamicLeadOrchestrator.ts`, constructed by `chat.service.ts`.
- Tool/coordination event projection: `backend/src/domains/chat/application/subagentUiProjection.ts`, `dynamicLeadOrchestrator.ts`, contract `packages/contracts/src/types/chatProgress.ts`.
- Agent activity surfaces: `frontend/src/features/chat/components/AgentInspectorDrawer.tsx` and `AgentSwarmPanel.tsx`.

Coordination tools that remain available: `define_subagent`, `invoke_subagent`, `send_message`, `manage_subagents`, and the dynamic lead's `spawn_agent`, `send_input`, `wait_agent`, `close_agent`, and `share_note`; retain swarm/board and isolated scratch coordination where it is part of an existing launch/handoff path. No general-purpose tool may be reintroduced through role configuration, MCP, workflow `call_tool`, or a legacy alias.

## Slice graph

```mermaid
flowchart LR
  S1[01 Specialist tool policy] --> S2[02 Coordination reliability]
  S1 --> S3[03 Activity presentation]
  S2 --> S3
```

The three planning drafts agreed on tool-construction seams and the risk of an alternate route restoring removed capabilities. One planning model could not run because its local CLI was not authenticated; the three available independent drafts were synthesized here.

## Known issue / explicit uncertainty

The Safari trace proves that `list_files`, `Glob`, and `web_search` were attempted and reported failed, and the lead turn then hit a Gemini quota/rate-limit error. The trace does not expose the underlying tool error payloads, so it does not establish why each call failed. Local implementation tests prove the workspace helpers and subagent dispatch function in fixtures, not that the deployed environment is configured. Slice 01 eliminates those general tools from current specialist model schemas so those calls stop being advertised; it does not claim to repair the deployed search or workspace configuration.

## Review map

- Backend schema and direct invocation tests must verify removed names are absent and direct attempts cannot route through alternate executors.
- Coordination tests must demonstrate actual overlap, a message/handoff, one failure or cancellation while a sibling continues, settled statuses, and final synthesis from completed results.
- UI acceptance uses a screenshot at the same inspector framing as the user's supplied `Tool activity` screenshot, plus an unprimed screenshot critique.
- Final repository gates: `npm run typecheck --workspaces --if-present`, `npm run test --workspaces --if-present`, `npm run build`.
