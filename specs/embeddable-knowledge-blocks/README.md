# On-Demand Roadmap Blocks & Benchmark Boards in Chat / Side Panel

## Problem

Learners frequently ask Sara to surface a specific section of a curated Roadmap (e.g., _"give me the entire Linear Algebra block from the Machine Learning roadmap"_) or a curated Benchmark view (e.g., _"bring the Sara Analysis benchmark board here"_). Answering with plain text forces the learner to leave the conversation and navigate to Roadmaps or Benchmarks separately.

## Goal

Allow Sara to resolve and render real, interactive **Roadmap Blocks** (`roadmap_block`) and **Benchmark Boards** (`benchmark_board`) on demand—either **inline in chat** when compact (`placement: "inline"`) or **landed in the right-side workspace panel** when large or full-board (`placement: "panel"`), with an inline preview card and one-click **"Open in side panel" / "Open board"** trigger in chat.

## Non-Goals

- Do not change or regress existing standalone Roadmaps or Benchmarks pages.
- Do not break or remove existing `WorkspacePanelPayloadSchema` variants (`roadmap_diff`, `lab_dock`, `document`, `artifact`, `connector_feed`).
- Do not modify or revert `frontend/src/features/customize/components/ConnectorsPanel.tsx`.
- Do not bloat `backend/src/domains/chat/application/tools.service.ts` past its 3,343-word cap (place concise guidance in `chat.service.ts` `dynamicToolGuidance`).
- Do not violate `check:feature-boundaries` (`chat` imports `roadmaps` and `benchmarks` exclusively through their `publicApi.ts`).

## Task Slices & Allowed Write Scopes

### T1 — Phase 0: Additive Contracts & Spec (Coordinator, Sequential)

- **Write Scope:**
  - `specs/embeddable-knowledge-blocks/README.md`
  - `specs/embeddable-knowledge-blocks/choices.md`
  - `packages/contracts/src/schemas/workspacePanel.ts`
  - `packages/contracts/src/types/workspacePanel.ts`
  - `packages/contracts/src/schemas/workspacePanel.test.ts`
- **Deliverables:** Additive `.strict()` schemas for `roadmap_block` and `benchmark_board` in `WorkspacePanelPayloadSchema` and `KnowledgeBlockPayloadSchema`, TypeScript types, and contract unit tests.

### T2 — Phase 1, Worker A (`feat/embed-roadmap-block`): Embeddable Roadmap Block Renderer

- **Write Scope:**
  - `frontend/src/features/roadmaps/components/EmbeddableRoadmapBlock.tsx`
  - `frontend/src/features/roadmaps/components/EmbeddableRoadmapBlock.test.ts` (or `.tsx`)
  - `frontend/src/features/roadmaps/publicApi.ts`
- **Deliverables:** Chrome-free interactive roadmap section/block renderer supporting compact inline mode (`<= 8` nodes) and full panel mode (`> 8` nodes or full roadmap), 1-click node actions (**Explain**, **Diagnose**, **Practice**, **Flashcards**), and an **"Open in side panel"** button.

### T3 — Phase 1, Worker B (`feat/embed-benchmark-board`): Embeddable Benchmark Board Renderer

- **Write Scope:**
  - `frontend/src/features/benchmarks/components/EmbeddableBenchmarkBoard.tsx`
  - `frontend/src/features/benchmarks/components/EmbeddableBenchmarkBoard.test.ts` (or `.tsx`)
  - `frontend/src/features/benchmarks/publicApi.ts`
- **Deliverables:** Chrome-free wrapper over existing Benchmark views (`overview` / Sara Analysis Intelligence Index, `leaderboard`, `coding_agents`, `comparator`, `evaluation`), supporting inline preview card + **"Open board"** trigger for `placement: "panel"` and direct inline rendering for compact views (`placement: "inline"`).

### T4 — Phase 1, Worker C (`feat/embed-knowledge-tool`): Backend Knowledge Block Resolution Tool

- **Write Scope:**
  - `backend/src/domains/chat/application/knowledgeBlockTools.ts`
  - `backend/src/domains/chat/application/knowledgeBlockTools.test.ts`
- **Deliverables:** `embed_knowledge_block` read-only tool reusing `knowledgeGroundingSnapshot/` data via `knowledgeGroundingTools.ts` to resolve roadmap sections (by `roadmapId`, `sectionQuery`, or `nodeIds`) and benchmark boards (`overview`, `leaderboard`, `coding_agents`, `comparator`, `evaluation`), computing `placement: "inline" | "panel"` from size, returning `found: false` cleanly on misses without fabricating IDs.

### Phase 2 — Sequential Integration & Verification (Coordinator)

- Merge `feat/embed-roadmap-block`, `feat/embed-benchmark-board`, and `feat/embed-knowledge-tool` into `main`.
- Wire `embed_knowledge_block` into `backend/src/domains/chat/application/chat.service.ts` (tool registration, `PLAN_MODE_READ_ONLY_TOOLS`, `dynamicToolGuidance`, `workspacePanel` capture), `toolPermissionGate.ts`, `agentSwarmOrchestrator.ts`, and `chat.controller.ts` (`workspacePanel` propagation on JSON and SSE `done` responses).
- Wire inline block/preview card rendering into `frontend/src/features/chat/components/ChatMessages.tsx` and side-panel landing/auto-open into `frontend/src/features/chat/components/RightWorkspacePanel.tsx` and `frontend/src/features/chat/components/ChatWindow.tsx`.
- Run all repository verification gates.
