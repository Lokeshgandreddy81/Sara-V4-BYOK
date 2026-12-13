# Evidence and reproduction notes

[Issue register](findings.md) · [Product plan](README.md)

These results describe the local baseline. The probes document current bugs, so the observed outputs below are not acceptance targets. No real API keys were used for these checks.

## Existing automated checks

| Scope                  | Passed | Failed | Skipped |
| ---------------------- | -----: | -----: | ------: |
| Root chaos command     |     22 |      0 |       0 |
| Focused backend suite  |    179 |      0 |       0 |
| Focused frontend suite |     74 |      0 |       0 |

Commands from the repository root follow. The backend suite uses the repository's local test configuration only. It must never be used to configure a production runner.

```sh
npm run test:chaos
(cd backend && NODE_ENV=test SANDBOX_MODE=unsafe-local node --import tsx --test --test-concurrency=1 src/domains/chat/application/{subagent*,agentSwarmOrchestrator,dynamicLeadOrchestrator,activeSwarmRegistry,swarm*,toolPermissionGate,providerToolLoop,backgroundChatRunManager}.test.ts src/domains/chat/repositories/subagentRunRepository.test.ts)
(cd frontend && node --import tsx --test $(find src/features/chat -name '*.test.ts' | grep -Ei '(AgentSwarmPanel|AgentWorkspaceLayoutMenu|thinkingProgress|AgentInspectorDrawer|subagentStatusReconciliation|chatRun|conversationFork|streamReplay|permissionGate)'))
```

## Local probes

| Case                              | Observed result                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finalize followed by dispose      | Success snapshot completed. Captured writes running → completed → cancelled. Failure snapshot failed. Captured writes running → failed → cancelled. Mock repository recorded calls, without testing database latency                                                                                                                                                                                 |
| Ten-token allowance with one slot | Before releasing the first mock call both workers were running in the UI state. The second reached 20 aggregate tokens. A subsequent managed launch was refused. A legacy call reached 30                                                                                                                                                                                                            |
| Artifact contention               | Two independent SharedArtifactStore objects initialized with the same empty file path each published the same key with expectedVersion 0. Both reported version 1. Reload returned only the second writer                                                                                                                                                                                            |
| Rolling transcript                | With 100 default-ID appends, the last 96 messages had 93 unique IDs. The last four shared the same ID                                                                                                                                                                                                                                                                                                |
| Cron persistence                  | cronScheduleToTaskInput for `*/15 * * * *` returned daily, 09:00, UTC                                                                                                                                                                                                                                                                                                                                |
| SQLite repository checks          | A completed row accepted a cancellation flag. Reusing a same-owner row in conversation B left A with zero rows and B with one. Deleting a conversation left one child accessible in the repository. These were isolated local database checks                                                                                                                                                        |
| Frontend state checks             | Nine worker updates produced eight displayed workers. Full nine-worker validation failed. Cost metadata disappeared during normalization. A midstream update without swarm_started did not reconstruct swarm mode. Resume omitted sources and left a queued follow-up. An older durable record could override a mapped snapshot. These were reducer and store checks, without an interactive browser |

### Reproduce lifecycle and budget behavior

Run each block independently from `backend/` after building contracts. Each uses only mocked generation and a temporary workspace.

```sh
NODE_ENV=test node --import tsx --input-type=module <<'JS'
import {createSubagentToolCoordinator} from './src/domains/chat/application/subagentExecutor.ts';
import fs from 'node:fs/promises';
const dir=await fs.mkdtemp('/tmp/sara-inspect-');
try {for(const fail of [false,true]) {
 const events=[], writes=[];
 const c=createSubagentToolCoordinator({baseSubagentTools:[],writeTools:[],upstreamModelId:'claude-sonnet-4-5',conversationId:'audit'+fail, sandboxBaseDir:dir, parentWorkspaceDir:dir+'/workspace', apiKey:'fixture',onProgress:e=>{if(e.type==='swarm_agent_update')events.push(e.agent.status)},subagentPersistence:{userId:'audit',conversationId:'audit'+fail,repository:{upsertRun:async(_,row)=>writes.push(row.status),appendMessage:async()=>{},appendToolEvent:async()=>{}}},runToolLoop:async()=>{if(fail)throw new Error('fixture failure');return {finalText:'Complete.'}},executeSandboxTool:async()=>({content:''})})
 await c.executeTool('invoke_subagent',{Role:'audit',Prompt:'Check this fixture only.'});
 for(let i=0;i<100 && c.hasActiveSubagents();i++)await new Promise(r=>setTimeout(r,10))
 const snapshot=c.finalizeUiProjection();
 await c.dispose();await new Promise(r=>setTimeout(r,15));
 console.log(JSON.stringify({fail,snapshot:snapshot?.agents.map(a=>a.status),events,writes}))
}}finally{await fs.rm(dir,{recursive:true,force:true})}
JS
```

```sh
NODE_ENV=test node --import tsx --input-type=module <<'JS'
import {createSubagentToolCoordinator} from './src/domains/chat/application/subagentExecutor.ts';
import fs from 'node:fs/promises';
const dir=await fs.mkdtemp('/tmp/sara-budget-');
let release; const blocked = new Promise(r=>release=r);
let calls=0;
const c=createSubagentToolCoordinator({baseSubagentTools:[],writeTools:[],upstreamModelId:'claude-sonnet-4-5',conversationId:'audit', sandboxBaseDir:dir, parentWorkspaceDir:dir+'/workspace', apiKey:'fixture',maxRunTokens:10,maxConcurrentSubagents:1,runToolLoop:async()=>{calls++;await blocked;return {finalText:'Done.',usage:{inputTokens:5,outputTokens:5,totalTokens:10}}},executeSandboxTool:async()=>({content:''})});
try{
 for(const Role of ['A','B'])await c.executeTool('invoke_subagent',{Role,Prompt:'Read the supplied context.'});
 console.log('pre',calls,c.listDirectRecords().map(x=>x.status));release();
 for(let i=0;i<100 && c.hasActiveSubagents();i++)await new Promise(r=>setTimeout(r,10))
 console.log('post',calls,c.getBudgetSnapshot());
 const rejected=await c.executeTool('invoke_subagent',{Role:'C',Prompt:'check'});
 const legacy=await c.executeTool('Subagent',{role:'D',prompt:'check'});
 console.log({newBlocked:rejected.isError,legacy:legacy.content,calls,used:c.getBudgetSnapshot().tokensUsed})
}finally{await c.dispose();await fs.rm(dir,{recursive:true,force:true})}
JS
```

## Capability inventory

- The actual provider-level predicate in `backend/src/domains/chat/providers/swarmToolAdapters.ts` returns true for anthropic, openai, google, deepseek, kimi, qwen, xai, openrouter, groq, mistral, together, fireworks and custom. Google has its own adapter. This is distinct from the catalog flag. Model-specific support and endpoint availability require additional checks.
- The Node registry returned 962 chat models with nine missing pricing entries. Missing pricing is not evidence of a free model. For example, the same upstream name kimi-k3.1-pro appeared in multiple providers with distinct catalog input prices. These are local snapshot observations, not current provider quotes.
- Default unified roles in `subagentBuiltinTypes.ts` are self, research, planner, ai-architect, deployment-expert and performance-optimizer. `subagentToolPolicy.test.ts` deliberately excludes general file access, browser, web search, shell and MCP tools for these specialists.
- `chat.service.ts` enables the multiagent and unified flags by default. The dynamic lead and `swarmWorkspaceTools.ts` workspace flag require opt-in. Actual routing depends on provider, model, image presence, skills, credentials, conversation and request mode.
- The older `specs/opencode-subagent-ui/README.md` is historical. Inspect `AgentInspectorDrawer.tsx`, `ChatWindow.tsx`, `chat.routes.ts` and `chat.controller.ts` for current messaging and persistence. The older lifecycle note about a cross-process 404 also predates the durable cancel acknowledgment.
