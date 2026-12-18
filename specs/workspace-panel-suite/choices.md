# Architectural Choices — Workspace Panel Suite

1. **Strict Discriminated Union in `@charan-interiors/contracts`:**
   - `WorkspacePanelPayloadSchema` uses `z.discriminatedUnion("kind", [...])` with `.strict()` variants for `roadmap_diff`, `lab_dock`, `document`, `artifact`, and `connector_feed`.
   - `connector_feed` item URLs are validated at the schema and renderer layers to allow only safe `http:` / `https:` URLs (rejecting `javascript:`, `data:`, and `file:` schemes) and never render raw JSON payloads.

2. **Precomputed Diff Support + Live Progress Overlay:**
   - `RoadmapDiffPanelPayloadSchema` requires `leftRoadmapId` and `rightRoadmapId` and allows optional server-computed node lists (`sharedNodes`, `leftOnlyNodes`, `rightOnlyNodes`, `recommendedNextNodes`) so `roadmapDiffTool.ts` can ground the comparison in the real knowledge-grounding snapshot without an extra client round-trip.
   - `RoadmapDiffPanel.tsx` overlays user progress using only the public barrel export from `../../../../roadmaps` (`getStoredRoadmapProgress` / `subscribeToRoadmapProgress`) to strictly satisfy `npm run check:feature-boundaries`, highlighting completed nodes and surfacing 1–2 recommended next nodes.

3. **Zero Re-implementation of Lab Cards:**
   - `DockedLabPanel.tsx` wraps the existing `CodingChallengeSession`, `DebugLabSession`, `SqlLabSession`, and `DrawingPadPanel` (or `DrawingPadCard`) full-height in the right workspace panel with a clean "Pop out / Dock right" toggle so chat remains uncluttered on the left.

4. **Prompt Budget Hygiene (`tools.service.ts <= 3343` words):**
   - Backend guidance for `compare_roadmaps` (`roadmap_diff`) and `workspacePanel` triggers lives inside `buildDynamicToolGuidance` in `chat.service.ts` rather than expanding static system prompt text in `tools.service.ts`.

5. **Safe HTML & Mermaid Artifact Rendering:**
   - `ArtifactPreviewPanel.tsx` renders `html` artifacts inside a sandboxed `<iframe sandbox="allow-scripts" srcDoc={...}>` (without `allow-same-origin`), renders `mermaid` diagrams with a clean toggle between diagram view and formatted source, and renders `composite` payloads as structured editorial sections.

6. **Preserving Uncommitted Work:**
   - Existing uncommitted changes in `frontend/src/features/customize/components/ConnectorsPanel.tsx` are untouched throughout all phases.
