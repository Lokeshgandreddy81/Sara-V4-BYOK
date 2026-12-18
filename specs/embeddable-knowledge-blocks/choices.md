# Architectural Choices — Embeddable Knowledge Blocks

## 1. Contract Placement (`WorkspacePanelPayloadSchema` + `KnowledgeBlockPayloadSchema`)

- **Decision:** Add `roadmap_block` and `benchmark_board` as `.strict()` variants directly inside `WorkspacePanelPayloadSchema` (already mounted on `ConversationMessageMetadataSchema.workspacePanel`), and export a narrowed `KnowledgeBlockPayloadSchema` union of those two variants.
- **Rationale:** Reuses the existing `workspacePanel` transport channel on assistant message metadata without inventing a parallel schema hierarchy, while enabling strict runtime validation on both backend tool outputs and frontend renderers.

## 2. Placement Policy (`inline` vs `panel`)

- **Roadmap blocks:** `<= 8` resolved nodes → `placement: "inline"` (compact interactive card in chat with an **"Open in side panel"** button); `> 8` nodes or full roadmap → `placement: "panel"` (inline preview card in chat + auto-open in the right-side panel).
- **Benchmark boards:** Single evaluation chart (`view: "evaluation"`) or compact `<= 2`-model comparison (`view: "comparator"` with `<= 2` `modelIds`) → `placement: "inline"`; full boards (`overview`, `leaderboard`, `coding_agents`, or `> 2`-model `comparator`) → `placement: "panel"` (inline preview card + **"Open board"** button + auto-open in right-side panel).

## 3. Feature Boundary Compliance

- **Decision:** Export `EmbeddableRoadmapBlock` exclusively from `frontend/src/features/roadmaps/publicApi.ts` and `EmbeddableBenchmarkBoard` exclusively from `frontend/src/features/benchmarks/publicApi.ts`.
- **Rationale:** Satisfies `npm run check:feature-boundaries` (`chat` never deep-imports internal files of `roadmaps` or `benchmarks`).

## 4. Prompt Word-Cap Discipline

- **Decision:** Do not add prompt text to `backend/src/domains/chat/application/tools.service.ts` (keep under its 3,343-word cap). Provide concise tool usage guidance via `dynamicToolGuidance` in `chat.service.ts` when `embed_knowledge_block` is present in `allTools`.

## 5. Grounding & Non-Fabrication

- **Decision:** `embed_knowledge_block` resolves roadmaps, sections, node IDs, evaluations, and model IDs exclusively against `backend/src/domains/chat/application/knowledgeGroundingSnapshot/`. Any unmatched roadmap, section, evaluation, or model returns `{ found: false }` with zero fabricated IDs.
