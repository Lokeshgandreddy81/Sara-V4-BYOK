# Slice 01 — specialist tool surface

## Contract

Specialists receive only tools that coordinate the workforce. File/workspace access, web search, browser, image generation, sandbox mutation/commands, MCP tools, workflow execution, and scheduling are absent from specialist model schemas and cannot be invoked by name through specialist execution routes. Parent Sara chat capabilities remain outside this slice.

> Since 2026-12-26, general specialists may read files, attached documents and the web again, because the owner opted back in. See [choices 17 and 18](../../agent-parity/choices.md). The rest of this contract holds.

## API seam and owner

`subagentToolPolicy.ts` owns the final specialist allowlist. `subagentExecutor.ts` consumes it when building schemas and dispatching calls; the dynamic lead consumes it when adding specialist tools. Role registries, skills, workflow tool routes, MCP discovery, and `chat.service.ts` composition must not bypass the allowlist. Dynamic lead coordination definitions in `dynamicLeadOrchestrator.ts` remain available; its workspace tool option is disabled for specialist runs.

## Acceptance and verification

- For every built-in and custom/skill specialist, model-facing definitions contain none of the removed capability names or aliases.
- Direct attempts to invoke removed tool names return a bounded unavailable/disabled result and do not reach filesystem, network, sandbox, MCP, browser, image, or workflow executors.
- Core delegation, send/receive message, wait/cancel, and dynamic handoff tools remain in the relevant schemas and pass existing integration coverage.
- Run focused backend tests for `subagentExecutor`, hardening, `dynamicLeadOrchestrator`, `chat.service`, and workflow resilience before slice 02.

## Freedoms

Internal names and whether the allowlist is a local constant or a small policy module are delegated. The removed capability boundary and retained coordination contract are fixed.

## Must stay green

The existing subagent persistence, handoff, sibling cancellation, and workflow tests must not be weakened to make tool removal pass.

## Human feedback that would change this slice

Only the user explicitly opting back into a named specialist capability changes the removal boundary.
