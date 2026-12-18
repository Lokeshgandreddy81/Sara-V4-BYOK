# Workspace Panel Suite — Resizable Right-Side Workspace Panel

## Goal

Expand Sara's resizable right-side workspace panel across all remaining learning, document, artifact, roadmap comparison, and connector scenarios using a single discriminated union contract (`WorkspacePanelPayloadSchema`) and modular panel renderers.

## Ownership & Allowed Write Scopes (`T1`–`T5`)

| Task                 | Owner       | Branch / Worktree               | Allowed Write Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Forbidden Files                                                                                           |
| -------------------- | ----------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **T1 (Phase 0)**     | Coordinator | `main`                          | `specs/workspace-panel-suite/**`, `packages/contracts/src/types/workspacePanel.ts`, `packages/contracts/src/types/index.ts`, `packages/contracts/src/schemas/workspacePanel.ts`, `packages/contracts/src/schemas/workspacePanel.test.ts`, `packages/contracts/src/schemas/index.ts`                                                                                                                                                                                                         | `frontend/src/features/customize/components/ConnectorsPanel.tsx`                                          |
| **T2 (Phase 1A)**    | Worker A    | `feat/panel-labs`               | `frontend/src/features/chat/components/workspace-panels/DockedLabPanel.tsx`, `frontend/src/features/chat/components/workspace-panels/DockedLabPanel.test.ts`                                                                                                                                                                                                                                                                                                                                | `ChatWindow.tsx`, `ChatMessages.tsx`, `chat.service.ts`, `RightWorkspacePanel.tsx`, `ConnectorsPanel.tsx` |
| **T3 (Phase 1B)**    | Worker B    | `feat/panel-docs-media`         | `frontend/src/features/chat/components/workspace-panels/DocumentPreviewPanel.tsx`, `frontend/src/features/chat/components/workspace-panels/ArtifactPreviewPanel.tsx`, `frontend/src/features/chat/components/workspace-panels/DocumentPreviewPanel.test.ts`, `frontend/src/features/chat/components/workspace-panels/ArtifactPreviewPanel.test.ts`                                                                                                                                          | `ChatWindow.tsx`, `ChatMessages.tsx`, `chat.service.ts`, `RightWorkspacePanel.tsx`, `ConnectorsPanel.tsx` |
| **T4 (Phase 1C)**    | Worker C    | `feat/panel-compare-connectors` | `backend/src/domains/chat/application/roadmapDiffTool.ts`, `backend/src/domains/chat/application/roadmapDiffTool.test.ts`, `frontend/src/features/chat/components/workspace-panels/RoadmapDiffPanel.tsx`, `frontend/src/features/chat/components/workspace-panels/ConnectorFeedPanel.tsx`, `frontend/src/features/chat/components/workspace-panels/RoadmapDiffPanel.test.ts`, `frontend/src/features/chat/components/workspace-panels/ConnectorFeedPanel.test.ts`                           | `ChatWindow.tsx`, `ChatMessages.tsx`, `chat.service.ts`, `RightWorkspacePanel.tsx`, `ConnectorsPanel.tsx` |
| **T5 (Phase 2 & 3)** | Coordinator | `main`                          | `frontend/src/features/chat/components/workspace-panels/RightWorkspacePanel.tsx`, `frontend/src/features/chat/components/workspace-panels/index.ts`, `frontend/src/features/chat/components/ChatMessages.tsx`, `frontend/src/features/chat/components/ChatWindow.tsx`, `frontend/src/features/chat/components/chatTypes.ts`, `frontend/src/features/chat/state/modeMetadata.ts`, `backend/src/domains/chat/application/chat.service.ts`, `backend/src/domains/chat/http/chat.controller.ts` | `frontend/src/features/customize/components/ConnectorsPanel.tsx`                                          |

## Contract Variants (`WorkspacePanelPayloadSchema`)

1. `roadmap_diff`: `{ kind: "roadmap_diff", leftRoadmapId, rightRoadmapId, title?, ... }`
2. `lab_dock`: `{ kind: "lab_dock", mode: "coding" | "debug" | "sql" | "draw", targetId, title? }`
3. `document`: `{ kind: "document", title, chapterId?, fileName?, page?, highlightText?, ... }`
4. `artifact`: `{ kind: "artifact", artifactId?, format: "mermaid" | "html" | "composite", title, source }`
5. `connector_feed`: `{ kind: "connector_feed", connectorId, title, summary?, items }`

## Verification Gates (Phase 3)

- `npm run typecheck`
- `npm test` (or `node --import tsx --test` for non-socket suites)
- `npm run build`
- `npm run lint`
- `npm run check:feature-boundaries`
- `npm run check:backend-domain-boundaries`
- `npm run check:knowledge-grounding`
- `npm run audit:secrets`
- `npx prettier --check` on all created/modified files
