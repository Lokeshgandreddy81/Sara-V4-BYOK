# Resizable Right-Side Interactive Workspace Panel

## Problem

When a learner asks Sara to start a roadmap (_"I want to learn JS, where do I start?"_), find prerequisites for a topic (_"What do I need to learn closures?"_), or compare AI models (_"Compare Claude Fable 5.2 vs GPT-6.3 Astra"_), Sara currently responds only with text in the chat stream. Learners have to leave the chat to open Roadmaps or Benchmarks separately.

## Goal

Enable Sara to land live, interactive **Roadmaps** (full roadmap canvas or focused node slice) and **Benchmarks** (model comparison or evaluation leaderboard slice) in a resizable right-side split pane directly beside the chat—shifting the chat cleanly to the left on desktop (`>= md`) and presenting a clean full-height slide-over sheet on mobile (`< md`), with 1-click node actions that prefill or send directly into the left chat.

## Non-Goals

- Do not replace or break the 5 existing `WorkspacePanelPayloadSchema` variants (`roadmap_diff`, `lab_dock`, `document`, `artifact`, `connector_feed`).
- Do not read `frontend/` files from `backend/` at runtime; backend grounding stays strictly on `knowledgeGroundingSnapshot/`.
- Do not violate `check:feature-boundaries` (`chat` imports `roadmaps` and `benchmarks` exclusively through their `publicApi.ts`).
- Do not modify or revert existing uncommitted changes in `frontend/src/features/customize/components/ConnectorsPanel.tsx`.

## Task Slices (Single-Owner)

### T1 — Contracts (`packages/contracts`)

- Extend `WorkspacePanelPayloadSchema` in `packages/contracts/src/schemas/workspacePanel.ts` additively with 3 `.strict()` variants:
  - `roadmap`: `{ kind: "roadmap", roadmapId: string, focusNodeId?: string, title?: string }`
  - `roadmap_nodes`: `{ kind: "roadmap_nodes", roadmapId?: string, title: string, nodeIds: string[], reason?: string }`
  - `benchmark`: `{ kind: "benchmark", modelIds?: string[], evaluationId?: string, title?: string }`
- Add corresponding TypeScript types in `packages/contracts/src/types/workspacePanel.ts`.
- Add unit tests in `packages/contracts/src/schemas/workspacePanel.test.ts` covering all 3 new variants, strict extra-key rejection, and `ConversationMessageMetadataSchema` round-trip.

### T2 — Backend Tool & Chat Pipeline (`backend/src/domains/chat/`)

- Add `open_workspace_panel` tool definition, trace spec, and executor in `backend/src/domains/chat/application/knowledgeGroundingTools.ts` validating payloads against `WorkspacePanelPayloadSchema` and resolving canonical roadmap/benchmark metadata from `knowledgeGroundingSnapshot/`.
- Wire `open_workspace_panel` into `runAnthropicSkillsToolLoop` in `backend/src/domains/chat/application/chat.service.ts` (including `PLAN_MODE_READ_ONLY_TOOLS`), capture the latest valid `workspacePanel` payload on the turn, and return `workspacePanel` from `processChat` and `processChatStream`.
- Emit `workspacePanel` in `backend/src/domains/chat/http/chat.controller.ts` on both `handleChat` JSON responses and `handleChatStream` `done` SSE events.
- Update `<knowledge_grounding_instincts>` in `tools.service.ts` (within the `promptOptimization.test.ts` word budget) and `buildDynamicToolGuidance` in `chat.service.ts` so Sara opens the right workspace panel for full roadmaps, focused node slices, and benchmark comparisons while keeping left-side chat concise.
- Add backend unit tests verifying `open_workspace_panel` execution, payload validation, and controller/service round-trip.

### T3 — Embedded Roadmaps & Benchmarks Panel Views (`frontend/src/features/roadmaps/` & `benchmarks/`)

- Create `frontend/src/features/roadmaps/components/WorkspaceRoadmapPanel.tsx`:
  - `kind: "roadmap"`: renders the live interactive `RoadmapCanvas` (mode `"docked"`, no outer page chrome/sidebar), scrolling/highlighting `focusNodeId` when provided, with 1-click node quick actions (`Explain`, `Diagnose` → `/diagnose <node>`, `Practice` → `/practice <node>`, `Flashcards` → `/flashcards <node>`).
  - `kind: "roadmap_nodes"`: renders an interactive prerequisite → target → unlock node slice showing `stageContext`, title, short guide summary (loaded from `nodeGuides/`), and the same 1-click chat actions on any node.
- Create `frontend/src/features/roadmaps/publicApi.ts` exporting `WorkspaceRoadmapPanel` and related types.
- Create `frontend/src/features/benchmarks/components/WorkspaceBenchmarkPanel.tsx`:
  - Renders an interactive model comparison (`ModelComparator` / compact metrics table) when `modelIds` are provided and/or a compact interactive evaluation leaderboard slice when `evaluationId` is provided, using `BENCHMARK_MODELS` and `BENCHMARK_EVALUATIONS`.
- Extend `frontend/src/features/benchmarks/publicApi.ts` to export `WorkspaceBenchmarkPanel`.

### T4 — Resizable Split-Pane Layout (`frontend/src/features/chat/`)

- Extend `ChatMessage` (`chatTypes.ts`) and `ChatModeMetadata` (`modeMetadata.ts`) with `workspacePanel?: WorkspacePanelPayload`, validated via `WorkspacePanelPayloadSchema`.
- Create `frontend/src/features/chat/state/workspacePanelLayout.ts` with pure helpers for:
  - Width clamping (`320px` min, `65%` viewport max, safe defaults).
  - `localStorage` persistence (`sara:workspace-panel-width`).
  - Active workspace panel payload resolution from conversation messages.
- Create `frontend/src/features/chat/components/RightWorkspacePanel.tsx`:
  - Desktop (`>= md`): docked right split-pane with `cursor-col-resize` vertical handle, header with title & kind badge, and close (`×`) button.
  - Mobile (`< md`): full-height slide-over sheet/drawer with backdrop and close button.
  - Renders `WorkspaceRoadmapPanel` / `WorkspaceBenchmarkPanel` via `publicApi.ts` (never raw JSON).
- Wire `RightWorkspacePanel` into `ChatWindow.tsx` inside `.chat-preview-split` alongside `.chat-preview-main` (`flex-1 min-w-[360px]` on desktop when open), auto-opening when an assistant message arrives with `workspacePanel`, allowing reopen from a compact pill on the message, and routing 1-click node actions to prefill/send into the left chat.

### T5 — Unit Tests & Verification Gates

- Unit tests for `workspacePanelLayout.ts` (clamping, persistence, payload resolution) and `modeMetadata.ts` (`workspacePanel` round-trip).
- Run and verify all gates: `npm run typecheck`, `npm test` (or `node --import tsx --test`), `npm run build`, `npm run lint`, `npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`, `npm run check:knowledge-grounding`, `npm run audit:secrets`, and `npx prettier --check` on all created/modified files.
