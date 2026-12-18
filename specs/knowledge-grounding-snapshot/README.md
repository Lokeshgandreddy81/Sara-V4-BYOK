# Knowledge grounding snapshot hardening

Goal: `lookup_roadmap_node` and `lookup_benchmark_data` work in the production container, read
correct evaluation rows, and fail CI when the backend snapshot drifts from the frontend sources.

## Tasks

| ID  | Task                                                                                                                                          | Write scope                                                                                                                                     | Depends on | Definition of Done                                                                                                                                     |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T1  | Sync script writes one snapshot directory (roadmap catalog, benchmark catalog, concept index, node guides); map `EvaluationResult` rows right | `scripts/sync-knowledge-grounding-data.ts`, `backend/src/domains/chat/application/knowledgeGroundingSnapshot/`                                  | —          | Every evaluation row has `modelId`, `modelName`, `creatorDisplayName`; concept index and node guides exist under the snapshot directory                |
| T2  | `--check` mode, root `sync:knowledge-grounding` / `check:knowledge-grounding` scripts, CI step                                                | `scripts/sync-knowledge-grounding-data.ts`, `package.json`, `.github/workflows/ci.yml`                                                          | T1         | `npm run check:knowledge-grounding` exits 0 on a fresh sync and 1 after editing or adding a snapshot file                                              |
| T3  | Runtime reads only the snapshot directory; build copies it next to `dist/server.js`                                                           | `backend/src/domains/chat/application/knowledgeGroundingTools.ts`, `backend/scripts/copyKnowledgeGroundingSnapshot.mjs`, `backend/package.json` | T1         | No `frontend/` path in the runtime module; a bundle run from a directory without `frontend/` or `backend/src/` still resolves roadmap nodes and guides |
| T4  | Tool description examples use current catalog models; test pins populated evaluation rows                                                     | `knowledgeGroundingTools.ts`, `knowledgeGroundingTools.test.ts`                                                                                 | T1, T3     | Test asserts every row of `critpt-v2-hard-subset` (and every other evaluation) has non-empty `modelName` and `creatorDisplayName`                      |

## Verification

2026-12-18: `npm run typecheck` 0 errors; `npm run build` passes and writes
`backend/dist/knowledgeGroundingSnapshot/`; a bundle of `knowledgeGroundingTools.ts` run from a
scratch directory with no `frontend/` or `backend/src/` resolved roadmap nodes, node guides, the
concept index and evaluation rows; `check:knowledge-grounding` exits 0 when in sync and 1 on an
edited or extra snapshot file; the two new tests fail against the old data and pass against the
new snapshot; lint, boundary checks and `audit:secrets` pass. `npm test`: 2,250 of 2,251 pass (see
Known Issues).

## Known Issues

- `promptOptimization.test.ts` (system prompt <= 3,200 words, now 3,561) fails because of the
  uncommitted `<knowledge_grounding_instincts>` block in `tools.service.ts`. It is outside this
  spec's write scope; the block needs trimming or the budget needs revisiting.
- `format:check` flags `subagentExecutor.ts` and `CustomizeSkillsTab.tsx`, both from other
  uncommitted work and outside this scope.
