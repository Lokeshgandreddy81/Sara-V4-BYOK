# Unified tool trace

Goal: every lead-loop tool call (internal tools, connector MCP tools) shows a live, sanitized
intent row when it starts and a resolved path when it finishes, from one generic contract,
without per-tool formatting in `chat.service.ts` and without growing `tools.service.ts`.

## Tasks

| ID  | Task                                                                                              | Write scope                                                              | Depends on | Definition of Done                                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | Generic trace contract: specs, registry, sanitizer, `describeToolStart`, `extractToolResultTrace` | `backend/src/domains/chat/application/toolTrace.ts`, `toolTrace.test.ts` | —          | Start and result traces for Roadmaps, Benchmarks and connector tools; URLs, secrets, control characters, JSON brackets stripped; segment count and length capped                                  |
| T2  | Tools describe themselves: knowledge tools export trace specs; MCP bindings carry their origin    | `knowledgeGroundingTools.ts` (+ test), `subagentExternalAdapters.ts`     | T1         | `formatKnowledgeGroundingActivitySummary` removed; knowledge result traces match the old strings (except lines over 160 chars, now shortened); each binding knows its server and remote tool name |
| T3  | Tool call id reaches `executeCustomTool` and the trace                                            | `providerToolLoop.ts`                                                    | —          | `ProviderToolExecutionContext.toolCallId` and `ProviderToolTrace.toolCallId` are set by the loop; existing loop tests pass                                                                        |
| T4  | Two-phase wiring and capability-scoped connector guidance in the lead loop                        | `chat.service.ts` (+ test)                                               | T1–T3      | Start events carry the input-aware intent, terminal events the resolved path; connector guidance appears only when connector tools are bound                                                      |

## Verification

Recorded in the session report (typecheck, build, lint, boundary checks, knowledge-grounding
check, Prettier on touched files, the five named test files).

## Known Issues

- Plugins expose no tools of their own: a plugin is workflow text plus the connectors it uses.
  Their calls are connector MCP tool calls and are traced as `Connector (<server>)`.
