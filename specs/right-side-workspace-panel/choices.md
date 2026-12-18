# Design Choices — Resizable Right-Side Interactive Workspace Panel

## 1. Additive Extension of `WorkspacePanelPayloadSchema`

- **Choice:** Extend the existing `WorkspacePanelPayloadSchema` discriminated union in `packages/contracts/src/schemas/workspacePanel.ts` with 3 new `.strict()` variants (`roadmap`, `roadmap_nodes`, `benchmark`) rather than creating a parallel schema.
- **Rationale:** `ConversationMessageMetadataSchema` already embeds `workspacePanel: WorkspacePanelPayloadSchema.optional()`. Extending the union keeps persistence, SSE `done` metadata, and frontend parsing unified and backward-compatible with all 5 existing variants (`roadmap_diff`, `lab_dock`, `document`, `artifact`, `connector_feed`).

## 2. Dedicated `open_workspace_panel` Tool Alongside Grounding Tools

- **Choice:** Add `open_workspace_panel` in `backend/src/domains/chat/application/knowledgeGroundingTools.ts` and wire it in `chat.service.ts` so Sara explicitly emits a validated `WorkspacePanelPayload` after (or alongside) calling `lookup_roadmap_node` / `lookup_benchmark_data`.
- **Rationale:** Explicit tool invocation lets the model choose precisely between full roadmap (`roadmap`), focused prerequisite/unlock slice (`roadmap_nodes`), and benchmark comparison/leaderboard (`benchmark`), validates IDs against `knowledgeGroundingSnapshot/`, and avoids brittle heuristics on raw text or lookup calls that are only answering a brief inline question.

## 3. Respecting System Prompt Word Budget

- **Choice:** Add only a concise 2-line rule to `<knowledge_grounding_instincts>` in `tools.service.ts` and place detailed argument/trigger examples in the `open_workspace_panel` tool definition and `buildDynamicToolGuidance` in `chat.service.ts`.
- **Rationale:** `promptOptimization.test.ts` enforces a strict base system prompt word ceiling (`<= 3,343` words). Keeping the base prompt instruction compact prevents budget regressions while giving the model rich guidance whenever the tool is active.

## 4. Cross-Feature Imports Strictly via `publicApi.ts`

- **Choice:** Create `frontend/src/features/roadmaps/publicApi.ts` and extend `frontend/src/features/benchmarks/publicApi.ts` to expose self-contained `WorkspaceRoadmapPanel` and `WorkspaceBenchmarkPanel` components.
- **Rationale:** `frontend/scripts/check-feature-boundaries.mjs` forbids deep cross-feature imports. Encapsulating roadmap canvas/node-slice rendering and benchmark comparator/leaderboard rendering inside their owning features keeps `chat` decoupled and `check:feature-boundaries` green.

## 5. Resizable Split-Pane & Mobile Sheet Pattern

- **Choice:** Render `RightWorkspacePanel` as a flex sibling inside `.chat-preview-split` on desktop (`>= md`) with a `cursor-col-resize` handle clamping width to `[320px, 65% of viewport]` (persisted in `localStorage`), and as a `fixed inset-0 z-50` slide-over sheet on mobile (`< md`).
- **Rationale:** Matches existing `ChatWindow.tsx` split-pane ergonomics while ensuring chat retains at least `360px` on desktop (`md:min-w-[360px]`) and mobile screens remain uncluttered.

## 6. 1-Click Node Actions

- **Choice:** Clicking any node in either the full roadmap canvas or the focused node slice opens an inline action strip offering `Explain`, `Diagnose` (`/diagnose <node>`), `Practice` (`/practice <node>`), and `Flashcards` (`/flashcards <node>`), which directly sends (or prefills when a run is active) into the left chat.
- **Rationale:** Connects the right-side interactive curriculum directly to Sara's existing slash-command learning modes without leaving the conversation.
