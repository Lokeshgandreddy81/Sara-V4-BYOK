# Sara V4 current internal state: Roadmaps x FSRS-6 x /diagnose x Chat (read-only code investigation, 2026-12-24)

Scope: what exists today in the repo at `main` (HEAD `a9d5c144`) relevant to a plan to (1) store roadmap node progress server-side, (2) derive node mastery/decay from FSRS-6 and /diagnose verdicts with due-for-review badges, (3) pass roadmap context into chat. All sources are repo files cited as `path:line` (relative to repo root). Two ad-hoc verification scripts were run from the scratchpad (not committed); their results are reported as such.

## 1. Roadmap progress storage today

### Takeaway

Roadmap progress is 100% browser `localStorage`, in two separate, incompatible stores; there is no backend route, repository, table, or Supabase migration for roadmap progress anywhere. The catalog store is per-user keyed but has no cross-tab, cross-device, or anonymous-to-signed-in sync.

### Cited Findings

- Catalog store status model is `"todo" | "in_progress" | "completed" | "skipped"`, entry = `{ status, note?, proofUrl?, updatedAt }`, map keyed by node id — [roadmapProgressStore.ts:1-10](frontend/src/features/roadmaps/services/roadmapProgressStore.ts)
- Storage key = `roadmap_node_progress_v1:<encodeURIComponent(userId or "anonymous")>:<encodeURIComponent(roadmapKey)>` — one localStorage value per (user, roadmap) — [roadmapProgressStore.ts:43, 69-72](frontend/src/features/roadmaps/services/roadmapProgressStore.ts)
- `roadmapKey` = the catalog `roadmapId` if present, else a slug of the display title — [roadmapProgressStore.ts:54-67](frontend/src/features/roadmaps/services/roadmapProgressStore.ts)
- Sanitizer drops invalid statuses, truncates `proofUrl` to 500 chars, and omits bare `todo` entries (todo with no note/proof is deleted, not stored) — [roadmapProgressStore.ts:74-101, 154-156](frontend/src/features/roadmaps/services/roadmapProgressStore.ts)
- `updatedAt` is a per-node client `Date.now()` timestamp (set on every status/note/proof change) — the only conflict-resolution primitive that exists — [roadmapProgressStore.ts:161, 186, 211](frontend/src/features/roadmaps/services/roadmapProgressStore.ts)
- Writes are whole-map read-modify-write (`load` -> spread -> `save`) — [roadmapProgressStore.ts:145-166](frontend/src/features/roadmaps/services/roadmapProgressStore.ts)
- Change notification: in-memory listener set + a same-window `CustomEvent("sara-roadmap-progress-update")`; there is no `window` `storage` event listener, so a second tab is not updated — [roadmapProgressStore.ts:44, 117-143, 225-256](frontend/src/features/roadmaps/services/roadmapProgressStore.ts)
- Status cycle: todo -> in_progress -> completed -> todo; skipped -> todo — [roadmapProgressStore.ts:218-223](frontend/src/features/roadmaps/services/roadmapProgressStore.ts)
- Completion % excludes `skipped` from the denominator — [roadmapProgressStore.ts:258-279](frontend/src/features/roadmaps/services/roadmapProgressStore.ts)
- `"anonymous"` is the only fallback scope; grep found no code that migrates anonymous progress to a user scope on sign-in (only two `anonymous` hits: this store and learning-plan selection) — [roadmapProgressStore.ts:70](frontend/src/features/roadmaps/services/roadmapProgressStore.ts); [learningPlanSelection.ts:92](frontend/src/features/roadmaps/services/learningPlanSelection.ts)
- Consumers of the catalog store: `useRoadmapProgressController` (userId = `useChatAuth().user?.uid`) — [RoadmapIdContext.tsx:88-111, 163-198](frontend/src/features/roadmaps/components/RoadmapIdContext.tsx); Explorer concept-search progress — [RoadmapExplorer.tsx:173-182](frontend/src/features/roadmaps/components/RoadmapExplorer.tsx); learning-plan overview — [learningPlanProgress.ts:164-172](frontend/src/features/roadmaps/services/learningPlanProgress.ts)
- Second, separate store in `roadmapEngine.ts` for PDF-chapter-generated roadmaps: key `roadmap_progress_<docKey>`, value `Record<nodeId, "todo"|"in_progress"|"completed">` (no `skipped`, no `updatedAt`, NOT user-scoped), event `"roadmap-progress-update"` — [roadmapEngine.ts:6, 1058-1131](frontend/src/features/roadmaps/services/roadmapEngine.ts); used by [RoadmapCanvas.tsx:353, 391-422](frontend/src/features/roadmaps/components/RoadmapCanvas.tsx)
- `RoadmapCanvas` also reads notes via the catalog store under key `canvas:${docKey}` with no `userId`, i.e. the `"anonymous"` scope even for signed-in users — [RoadmapCanvas.tsx:383-388](frontend/src/features/roadmaps/components/RoadmapCanvas.tsx)
- Learning-plan selection is also localStorage (`roadmap_learning_plan_v1:<user|anonymous>`) — [learningPlanSelection.ts:9-10, 91-128](frontend/src/features/roadmaps/services/learningPlanSelection.ts)
- No migration mentions roadmaps: `grep -i roadmap supabase/migrations` returns nothing; the 32 migrations listed run from `20261028000000_openedup_app_schema.sql` to `20261224000000_chapter_chat_threads.sql` — [supabase/migrations/](supabase/migrations)
- No backend roadmap-progress route/repository: `grep -iE 'roadmapProgress|roadmap_progress|roadmapContext|learningPlan'` over `backend/src` and `packages/contracts/src` returns zero hits — (grep, this session)
- Existing tests pin per-user/per-roadmap persistence, todo-removal, cycle, skipped denominator, flatten order, proof URLs — [roadmapProgressStore.test.ts:52-146](frontend/src/features/roadmaps/services/roadmapProgressStore.test.ts)
- The roadmap-learning-plan spec explicitly deferred sync: "V1 persists selection in local storage ... does not promise cross-device sync. No database migration or backend endpoint is needed." and "Roadmap progress is currently browser-local and generally keyed by display-derived document keys. Do not merge node IDs or write a second progress system in this feature. A later slice can standardize cross-device progress if product needs it." — [specs/roadmap-learning-plan/README.md:23, 51-52](specs/roadmap-learning-plan/README.md)

### Inferences

- A server-side store would be new schema (Rule 12 audit-gated) and has to reconcile two local formats; the chapter-roadmap store (`roadmap_progress_<docKey>`) is unscoped by user, so importing it on sign-in could attribute a shared-browser user's progress to whoever signs in.
- The per-node `updatedAt` makes per-node last-writer-wins merge feasible for the catalog store; the chapter store has no timestamps, so any merge there is lossy.

### Gaps

- No production data was queried (Supabase MCP unavailable in this session), so how many users actually have localStorage roadmap progress is unknown; it cannot be measured server-side today because none of it reaches the server.

## 2. Roadmap and node identity (frontend vs backend, stability)

### Takeaway

Catalog roadmap ids are hand-written stable slugs; node ids are `slug(title)` computed at runtime in each page data file, and a static `roadmapConceptIndex.json` (no generator in repo) copied byte-for-byte to the backend snapshot. Today the ids agree exactly frontend vs backend, but nothing enforces that, and renaming a node title silently changes its id (orphaning progress).

### Cited Findings

- Catalog ids are literal strings (`"frontend"`, `"skill-ai-agents"`, ...) in `ROADMAP_CATALOG` — [roadmapCatalog.ts:12-60](frontend/src/features/roadmaps/data/roadmapCatalog.ts)
- Page-tree node ids are derived from titles: `const slug = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-")...; const n = (title, ...) => ({ id: slug(title), title, ... })` — [frontendRoadmapData.ts:31-40](frontend/src/features/roadmaps/pages/catalog/roles/frontendRoadmapData.ts); the same local `slug` helper appears in 94 page/data files (grep count); at least one file (`uxDesignRoadmapData.ts`) uses explicit ids `n(id, title)` — [uxDesignRoadmapData.ts:22](frontend/src/features/roadmaps/pages/catalog/roles/uxDesignRoadmapData.ts)
- Checkpoint ids are synthetic: `checkpoint:${stageId}` — [roadmapProgressStore.ts:310-312, 376-385](frontend/src/features/roadmaps/services/roadmapProgressStore.ts)
- Duplicate ids inside one roadmap are silently de-duplicated on flatten (first wins) — [roadmapProgressStore.ts:324-328](frontend/src/features/roadmaps/services/roadmapProgressStore.ts)
- Concept index format: `{ [roadmapId]: [nodeId, nodeTitle, stageContext][] }` — [roadmapConceptIndex.json](frontend/src/features/roadmaps/data/roadmapConceptIndex.json); backend type `ConceptIndexTuple = [nodeId, nodeTitle, stageContext]` — [knowledgeGroundingTools.ts:27](backend/src/domains/chat/application/knowledgeGroundingTools.ts)
- Measured (ad-hoc script, this session): concept index holds 95 roadmaps, 13,881 nodes, 0 duplicate ids within a roadmap. Contrast: the 2026-12-20 brutal audit describes "static JSON (8 roadmaps)" and "1,601 node guides", which is stale — [2026-12-20-sara-v4-brutal-audit.md:25, 123](docs/audits/2026-12-20-sara-v4-brutal-audit.md)
- Measured (ad-hoc script, this session): flattening every exported sections array in all 94 `pages/catalog/*/*Data.ts` files with `flattenTreeSectionsToTopics` yields 13,767 non-checkpoint ids, and 100% (94/94 files, 0 unmatched ids) exist in the concept index; `checkpoint:*` ids are not in the index (e.g. frontend: tree 118 ids, index 115, the 3 extras are `checkpoint:javascript`, `checkpoint:css-frameworks`, `checkpoint:testing`).
- `sync-knowledge-grounding-data.ts` does NOT regenerate node ids; it copies `roadmapConceptIndex.json` and `nodeGuides/*.json` byte-for-byte ("the frontend files are the source of truth") into `backend/src/domains/chat/application/knowledgeGroundingSnapshot/`, plus serializes `ROADMAP_CATALOG`; `--check` fails CI when the snapshot differs — [scripts/sync-knowledge-grounding-data.ts:1-7, 115-150, 160-185](scripts/sync-knowledge-grounding-data.ts); npm scripts — [package.json:33-34](package.json)
- No generator for `roadmapConceptIndex.json` exists in the repo (grep for the filename across `.ts/.mjs/.py/.js` outside src finds only the sync script, `copyKnowledgeGroundingSnapshot.mjs` and `specs/roadmap-node-guides/tools/make_todo.py`); last two commits touching it: `762c39f2`, `09d33c38` (git log).
- Existing tests only check every catalog roadmap has non-empty index entries (>10,000 total) and that guide keys exist in the index; no test asserts index ids == page-tree ids — [roadmapConceptSearch.test.ts:12-26](frontend/src/features/roadmaps/services/roadmapConceptSearch.test.ts); [nodeGuides.test.ts:44-58](frontend/src/features/roadmaps/data/nodeGuides/nodeGuides.test.ts); [roadmapCatalog.test.ts:111-122](frontend/src/features/roadmaps/data/roadmapCatalog.test.ts)
- Backend `lookup_roadmap_node` reads `roadmapConceptIndex.generated.json` from the snapshot and returns `roadmapId`/`nodeId` from it — [knowledgeGroundingTools.ts:15, 140-176, 309-395](backend/src/domains/chat/application/knowledgeGroundingTools.ts)
- Learning-plan "next up" uses concept-index node ids to read the same progress maps the roadmap pages write — [learningPlanProgress.ts:15-23, 164-172](frontend/src/features/roadmaps/services/learningPlanProgress.ts)
- Chapter-generated roadmaps (RoadmapCanvas / `generateRoadmapFromChapters`) are a different id space, keyed per document (`docKey`) — [roadmapEngine.ts:855-981](frontend/src/features/roadmaps/services/roadmapEngine.ts)

### Inferences

- `(roadmapId, nodeId)` from the concept index is usable today as a shared frontend/backend key for catalog roadmaps, but a server-side progress table keyed on it inherits title-slug fragility: any title edit renames the id with no alias map. A cheap invariant test (index ids == page-tree ids) plus a rename/alias policy would be prerequisites.
- `checkpoint:*` ids would be rejected by any backend validation that checks ids against the concept index.

### Gaps

- Unknown how the concept index was originally generated or whether node titles have been edited since (no generator, no history of id renames found).

## 3. FSRS-6 engine: storage, keying, linkage, mastery computation

### Takeaway

FSRS state lives in Postgres only as one opaque JSON blob per `(user_id, conversation_id)` in `flashcards_sessions`; cards are keyed by deck (conversation or `doc:<documentHash>`), and carry free-text LLM `tags` but no roadmap/node linkage. `fsrsMasteryEngine.computeConceptMasterySummary` already groups by lower-cased tag and computes retrievability/mastery/due counts, and is consumed only by `GET /api/chat/flashcards/mastery` -> `FsrsMasteryPanel` inside a deck summary in chat.

### Cited Findings

- Table: `flashcards_sessions(user_id TEXT, conversation_id TEXT, state_json TEXT, updated_at BIGINT, PK(user_id, conversation_id))`, RLS enabled, all revoked from `anon`/`authenticated`, `service_role` only — [20261217020000_flashcards_sessions.sql:1-13](supabase/migrations/20261217020000_flashcards_sessions.sql)
- Repository: `get`, `listByUser`, `save` — [flashcardsStateRepository.ts:50, 72, 92](backend/src/domains/chat/repositories/flashcardsStateRepository.ts); persistence wrappers load into / save from an in-process singleton `flashcardsStore` — [flashcardsPersistence.ts:9-53](backend/src/domains/chat/application/flashcardsPersistence.ts)
- Card contract: `id, deckId, front, back, hint?, tags: string[], propositionName?, sourceDocumentHash?, sourcePageNumber?, sourceExcerpt?, schedule: FsrsState, latestRating?, archived?, createdAt, updatedAt`; deck has `ownerId, conversationId?, title, description?, topic?` — no roadmapId/nodeId/conceptId field — [packages/contracts/src/types/flashcards.ts:58-86](packages/contracts/src/types/flashcards.ts)
- `FsrsState = { due, dueDay?, stability, difficulty, elapsed_days, scheduled_days, reps, lapses, learning_steps, state, last_review }` — [flashcards.ts:28-42](packages/contracts/src/types/flashcards.ts)
- Tags are optional free text from the LLM tool schema ("Optional short tags for organizing the card.") — [flashcardsTools.ts:231-235](backend/src/domains/chat/application/flashcardsTools.ts); draft service passes through model tags — [flashcardsDraftService.ts:85-100](backend/src/domains/chat/application/flashcardsDraftService.ts)
- `/flashcards` prompt tells the model to call `lookup_roadmap_node` "if relevant to anchor the concept", but the result is not stored on the card — [flashcardsTools.ts:159-161](backend/src/domains/chat/application/flashcardsTools.ts); tool exposed in flashcards mode — [chat.service.ts:1033-1034](backend/src/domains/chat/application/chat.service.ts)
- Scheduler is a port of ts-fsrs 5.2.3 (FSRS-6) with 21 default weights `W` (w20 = 0.1542) — [flashcardsScheduler.ts:15-22](backend/src/domains/chat/application/flashcardsScheduler.ts)
- Mastery engine header claims it serves "LearnHarness & Roadmaps ... so roadmap nodes and flashcards reflect actual memory decay rather than static completion checkmarks" — [fsrsMasteryEngine.ts:1-7](backend/src/domains/chat/application/fsrsMasteryEngine.ts) — but no roadmap code calls it (grep of all callers below).
- `computeRetrievability`: `R = (1 + FACTOR * elapsedDays / S)^DECAY`, `DECAY = -0.1542` hard-coded (default w20, not per-user), returns 0 for `new` cards — [fsrsMasteryEngine.ts:14-15, 79-89](backend/src/domains/chat/application/fsrsMasteryEngine.ts)
- `computeConceptMasterySummary`: buckets non-archived cards by each lower-cased tag (untagged -> `"general"`); per bucket computes avg R, avg S, avg D, dueCount (`due <= now`), lapses, `nextDueAt`; `masteryScore = (0.55*avgR + 0.3*stabilityFactor(log1p(S)/log1p(30)) + 0.15*coverage - min(0.02*lapses, 0.2)) * 100` (0 if nothing reviewed); bands fragile <40, developing <65, proficient <85 — [fsrsMasteryEngine.ts:91-192](backend/src/domains/chat/application/fsrsMasteryEngine.ts)
- Also exports `planExamReadiness`, `selectLoadBalancedIntervalDays`, `forecastRetentionCurve` — [fsrsMasteryEngine.ts:198, 273, 322](backend/src/domains/chat/application/fsrsMasteryEngine.ts)
- Only backend consumer: `handleGetFlashcardsMastery` (`GET /chat/flashcards/mastery`), which with `conversationId` loads that thread, otherwise `listFlashcardsSnapshotsForUser` across all snapshots, then calls `computeConceptMasterySummary` / `forecastRetentionCurve` / `planExamReadiness` — [chat.controller.ts:3865-3934](backend/src/domains/chat/http/chat.controller.ts); routes — [chat.routes.ts:349-383](backend/src/domains/chat/http/chat.routes.ts)
- Only frontend consumer: `fetchFlashcardsMastery` — [learningCardsApi.ts:247-275](frontend/src/features/chat/state/learningCardsApi.ts) -> `FsrsMasteryPanel` (renders `conceptKey`) — [FsrsMasteryPanel.tsx:60, 193-198](frontend/src/features/chat/components/flashcards/FsrsMasteryPanel.tsx) -> mounted only in `FlashcardDeckSummary` — [FlashcardDeckSummary.tsx:134](frontend/src/features/chat/components/flashcards/FlashcardDeckSummary.tsx)
- No FSRS/mastery/due reference anywhere in `frontend/src/features/roadmaps` (grep for `fsrs|retrievab|due for review|mastery` hits only the client-side "Mastery check" quiz) — [RoadmapTopicTutorPanel.tsx:10-11, 226-294](frontend/src/features/roadmaps/components/RoadmapTopicTutorPanel.tsx)
- Provenance: `fsrsMasteryEngine.ts` was introduced in commit `e67c24c9` "feat(wave15): stateful FSRS-7 mastery engine ..." (note "FSRS-7" in the message vs "FSRS-6" in code); no spec, audit, or choices file references `fsrsMasteryEngine`, `computeConceptMasterySummary`, or `/flashcards/mastery` (grep over `specs/` and `docs/`).
- Prod usage evidence (from the 2026-12-22 audit, live query that day): `flashcards_sessions` had 1 session / 1 user — [2026-12-22-fsrs-loop-brutal-audit.md:12-13](docs/audits/2026-12-22-fsrs-loop-brutal-audit.md)

### Inferences

- Deriving node mastery from FSRS today would require either (a) a structured `roadmapId/nodeId` field on cards (contract change, additive optional like the F2 provenance fields), or (b) mapping free-text tags to node ids (fuzzy, unreliable). The existing `computeConceptMasterySummary` bucketing could be reused with a node key in place of tags.
- With ~1 FSRS user in prod as of 2026-12-22, FSRS-derived node badges would be empty for nearly all roadmap users; the decay signal is data-starved.
- The mastery formula's weights (0.55/0.3/0.15, 30-day saturation, lapse penalty) are unvalidated heuristics with no cited source or eval in the repo.
- Reading all of a user's `state_json` blobs per request (`listByUser` + JSON parse) is fine at current volume but is the scale-gated F6 normalization trigger area.

### Gaps

- Current prod row counts for `flashcards_sessions` after the 2026-12-22 FSRS study-loop work are unknown (no DB access this session).

## 4. /diagnose anchor and verdict: persistence and write-back

### Takeaway

/diagnose records a catalog-sourced anchor `(roadmapId, nodeId, ...)` and a verdict `{ verified: string[], gap: string, nextStep: string }`; all of it is free text except the anchor ids. It is persisted only inside the per-conversation `teaching_practice_sessions` blob, is wiped when the conversation enters another mode or a new /diagnose, is displayed as a read-only card, and is never written to roadmap progress or FSRS.

### Cited Findings

- Anchor type: `{ roadmapId, roadmapTitle?, nodeId, nodeTitle, stageContext?, previousNodeTitles?, nextNodeTitles? }`; session `diagnostic = { roadmapLookedUp, anchor?, posedCount, checks[], verdict? }` — [packages/contracts/src/types/teachingPractice.ts:120-159](packages/contracts/src/types/teachingPractice.ts)
- Anchor is parsed from the `lookup_roadmap_node` tool's own JSON (`matchedNodes[0]`), "so every ID comes from the catalog, never the model"; only the first successful match is kept — [diagnoseSession.ts:47-93](backend/src/domains/chat/application/diagnoseSession.ts); [specs/roadmap-diagnose/choices.md:58-66](specs/roadmap-diagnose/choices.md)
- Verdict schema: `verified: string[]` (each 1-300 chars, max 12), `gap: string`, `nextStep: string` — free text described as "Prerequisites/concepts the learner demonstrated" — [teachingPracticeTools.ts:510-536](backend/src/domains/chat/application/teachingPracticeTools.ts); [packages/contracts/src/schemas/teachingPractice.ts:313-322](packages/contracts/src/schemas/teachingPractice.ts)
- `recordReadinessVerdict` requires >=2 answered checks and no open question, then switches to `mode: "teaching"`, converts verdict to the teacher's probe assessment, and stores `diagnostic.verdict` in the in-memory session — [teachingPracticeState.ts:683-724](backend/src/domains/chat/application/teachingPracticeState.ts); verdict-to-assessment — [teachingPracticeState.ts:120-134](backend/src/domains/chat/application/teachingPracticeState.ts)
- Persistence: `teaching_practice_sessions(user_id, conversation_id, state_json, updated_at)`, PK `(user_id, conversation_id)`, RLS on, server-only — [20261217000000_teaching_practice_sessions.sql:1-12](supabase/migrations/20261217000000_teaching_practice_sessions.sql); repository has only `get` and `save` (no `listByUser`) — [teachingPracticeStateRepository.ts:26, 42](backend/src/domains/chat/repositories/teachingPracticeStateRepository.ts); load/save wrappers — [teachingPracticePersistence.ts:5-34](backend/src/domains/chat/application/teachingPracticePersistence.ts)
- Diagnostic state is reset on new /diagnose (`diagnostic: { roadmapLookedUp: false, posedCount: 0, checks: [] }`) and dropped on default/teaching/practice entry — [teachingPracticeState.ts:268-300](backend/src/domains/chat/application/teachingPracticeState.ts); invariant I5 "Entering /teaching, /practice, or default mode drops all diagnostic state" — [specs/roadmap-diagnose/README.md:35](specs/roadmap-diagnose/README.md)
- Learner-facing metadata carries anchor, counts, and the verdict — [teachingPracticeState.ts:107-117, 150-151](backend/src/domains/chat/application/teachingPracticeState.ts)
- Frontend shows the verdict once via `ReadinessVerdictCard` (display only: anchor title + verified/gap/next) — [ChatMessages.tsx:1894-1903](frontend/src/features/chat/components/ChatMessages.tsx); [ReadinessVerdictCard.tsx:2-40](frontend/src/features/chat/components/teaching-practice/ReadinessVerdictCard.tsx); show-once logic — [teachingPracticeMessage.ts:106-120](frontend/src/features/chat/state/teachingPracticeMessage.ts)
- No write-back: grep for `setCatalogTopicStatus`/`saveCatalogRoadmapProgress` callers finds only roadmap components (RoadmapIdContext, RoadmapCanvas, Explorer, learning plan), none in chat/teaching code; the verdict card has no click handler or progress import.
- Known issue F4: verdict card keys `verified` items by text and the schema does not dedupe — [specs/roadmap-diagnose/README.md:72-87](specs/roadmap-diagnose/README.md)

### Inferences

- `verified[]` cannot be mapped to node ids reliably; only the single anchor `nodeId` (and its neighbours' titles, not ids) is machine-usable. A verdict -> roadmap write-back could at most mark the anchor node (e.g. "diagnosed, gap = X"), not the verified prerequisites, unless the verdict schema gains node ids validated against the index.
- Because verdicts are per-conversation and overwritten, a user-level "diagnosed nodes" history does not exist; building one needs either a `listByUser` scan of `teaching_practice_sessions` blobs or a new append-only record.
- The verdict is model-judged on 2-3 questions; treating it as mastery evidence is a much weaker signal than FSRS review history.

### Gaps

- No evidence in the repo of how many /diagnose sessions have run in prod.

## 5. Roadmap context in chat today

### Takeaway

Roadmap surfaces in chat send only prose: node actions send `/diagnose <nodeTitle>` (dropping roadmapId/nodeId), the topic chat posts to the chapter-chat endpoint with a synthetic chapter id, and the tutor/handoff prompts embed titles and learner notes. No roadmap progress, status, or mastery reaches the backend prompt, and in-chat roadmap panels show no progress.

### Cited Findings

- Node actions in `ChatWindow` (both the inline-message and workspace-panel call sites) build prompts from titles only: `explain: Explain "${node.nodeTitle}" from the ${node.roadmapTitle} roadmap`, `diagnose: /diagnose ${node.nodeTitle}`, `practice: /practice ${node.nodeTitle}`, `flashcards: /flashcards ${node.nodeTitle}` — [ChatWindow.tsx:6942-6957, 7495-7509](frontend/src/features/chat/components/ChatWindow.tsx); node select sends `Explain "${nodeTitle}" and how it connects to my learning path` with `_roadmapId, _nodeId` ignored — [ChatWindow.tsx:7488-7494](frontend/src/features/chat/components/ChatWindow.tsx)
- Action set `"explain" | "diagnose" | "practice" | "flashcards"` — [EmbeddableRoadmapBlock.tsx:7, 176-178](frontend/src/features/roadmaps/components/EmbeddableRoadmapBlock.tsx); [WorkspaceRoadmapPanel.tsx:201-203](frontend/src/features/roadmaps/components/WorkspaceRoadmapPanel.tsx); neither file references progress/status (grep).
- `RoadmapTopicChatPanel` posts to `/api/chat/chapter/stream` with `chapterId: roadmap:<roadmapId>:<topicId>`, title, and one evidence block (roadmap/topic/group titles, node-guide description, resource links), capped at 8,000 chars; no status/progress — [RoadmapTopicChatPanel.tsx:280-320](frontend/src/features/roadmaps/components/RoadmapTopicChatPanel.tsx)
- `RoadmapTopicTutorPanel` streams via `/api/chat/stream` with prompts from `roadmapTutorService` — [RoadmapTopicTutorPanel.tsx:91-129](frontend/src/features/roadmaps/components/RoadmapTopicTutorPanel.tsx); [roadmapTutorService.ts:221-222](frontend/src/features/roadmaps/services/roadmapTutorService.ts); context = roadmap/section/stage/group/topic titles, summary, note, project idea, learner notes — [roadmapTutorService.ts:32-50](frontend/src/features/roadmaps/services/roadmapTutorService.ts); full-chat handoff prompt is prose with no ids — [roadmapTutorService.ts:113-131](frontend/src/features/roadmaps/services/roadmapTutorService.ts)
- The tutor "Mastery check" is a client-parsed `roadmap-quiz` block whose `correctIndex` is in model output delivered to the client; finishing it shows a "Mark completed" button wired to `onMarkCompleted` (the only learning-activity -> progress link that exists) — [roadmapTutorService.ts:70-80, 153-175](frontend/src/features/roadmaps/services/roadmapTutorService.ts); [RoadmapTopicTutorPanel.tsx:45, 363-366](frontend/src/features/roadmaps/components/RoadmapTopicTutorPanel.tsx)
- Backend chat has no roadmap-context request field; roadmap knowledge enters only via tools: `lookup_roadmap_node`, `open_workspace_panel`, `embed_knowledge_block`, `compare_roadmaps` system-prompt guidance — [chat.service.ts:135-153, 565-578](backend/src/domains/chat/application/chat.service.ts); `lookup_roadmap_node` added to debug/teachback/flashcards/default toolsets — [chat.service.ts:1025-1050](backend/src/domains/chat/application/chat.service.ts)

### Inferences

- Because `/diagnose <nodeTitle>` drops ids, the diagnoser re-resolves the node by fuzzy title lookup, so the recorded anchor can land on a different roadmap than the one clicked (many titles like "Git" or "Testing" recur across 95 roadmaps). Passing `roadmapId/nodeId` through the action is the minimal fix for (3) and a precondition for any verdict write-back in (2).
- Any server-side "roadmap context" injection would be a new prompt-surface change; per Rule 12 it is audit-gated, and it would also interact with prompt-cache prefix stability (core wedge item) if injected into the system prompt rather than the user turn.

### Gaps

- Did not trace whether the inline `roadmap_block` payload carries `roadmapId/nodeId` all the way into `ResolvedRoadmapBlockNode` (the handler signature includes both, so it likely does).

## 6. Precedent for localStorage -> Postgres sync

### Takeaway

The direct precedent is Chapter Chat threads (shipped 2026-12-24): one owner-scoped JSON blob per `(user_id, document_id)`, `GET`/`PUT` REST, 1 MB cap, debounced 750 ms client PUT, hydrate-on-mount where local wins if it has content, and blind upsert (no version/ETag). The same blob pattern backs flashcards and teaching sessions; the privacy consent sync is server-authoritative GET/POST.

### Cited Findings

- Migration: `chapter_chat_threads(user_id TEXT, document_id TEXT, threads_json TEXT, updated_at BIGINT, PK(user_id, document_id))`, RLS enabled, revoked from anon/authenticated, `service_role` grant, plus an `authenticated` isolation policy `user_id = auth.uid()::text` — [20261224000000_chapter_chat_threads.sql:1-18](supabase/migrations/20261224000000_chapter_chat_threads.sql)
- Repository: dual-driver (SQLite auto-creates schema; Postgres via migration), id regex `^[a-zA-Z0-9._:-]{1,200}$`, 1 MB cap, `INSERT ... ON CONFLICT DO UPDATE` overwriting the whole blob with server `Date.now()` — [chapterChatThreadRepository.ts:1-99](backend/src/domains/chat/repositories/chapterChatThreadRepository.ts)
- Routes: `GET`/`PUT /chat/chapter/threads/:documentId` behind `requireSupabaseUser` (+ `chatRateLimiter` on PUT) — [chat.routes.ts:313-323](backend/src/domains/chat/http/chat.routes.ts); handlers validate auth, id, object body, 413 on size — [chat.controller.ts:2356-2405](backend/src/domains/chat/http/chat.controller.ts)
- Client: debounced 750 ms non-blocking PUT, skip if payload unchanged, "localStorage keeps the authoritative copy when offline"; hydrate on mount, adopting remote slots only where local has no messages — [ChapterChatPanel.tsx:585-650](frontend/src/features/chapters/components/ChapterChatPanel.tsx)
- Triage that approved it: F4 ACT NOW (P1) "minimal owner-isolated `chapter_chat_threads` table ... non-blocking client sync backed by existing `localStorage` fallback so zero existing chats are lost"; F6 real-time CRDT sync SCALE-GATED until `>2,000` active multi-device users — [specs/main-chat-hybrid-rag/choices.md:10-12](specs/main-chat-hybrid-rag/choices.md); the audit: "Do not require a destructive migration or wipe existing localStorage ... sync lazily and preserve client-side fallback" — [2026-12-21-main-chat-hybrid-rag-and-chapter-sync.md:20-26](docs/audits/2026-12-21-main-chat-hybrid-rag-and-chapter-sync.md)
- Other server-only blob tables use RLS + revoke without an `authenticated` policy (flashcards, teaching) — [20261217020000_flashcards_sessions.sql:11-13](supabase/migrations/20261217020000_flashcards_sessions.sql); [20261217000000_teaching_practice_sessions.sql:10-12](supabase/migrations/20261217000000_teaching_practice_sessions.sql)
- Privacy sync: `saveAccountPiiRedaction` / `syncPiiRedactionFromAccount` call `/api/privacy/consent` (server is the ledger) — [privacyAccountSync.ts:16-53](frontend/src/features/customize/services/privacyAccountSync.ts); prompted by the DPDP finding that localStorage consent is not auditable — [2026-12-20-sara-v4-post-wave-deep-audit.md:30, 60](docs/audits/2026-12-20-sara-v4-post-wave-deep-audit.md)
- `learningPersistence.ts` is localStorage-only (side links, draw sheets), no server sync — [learningPersistence.ts:13-42, 230-260](frontend/src/features/chat/state/learningPersistence.ts)

### Inferences

- Roadmap progress maps fit the chapter-threads blob pattern closely (`(user_id, roadmap_id)` -> progress JSON; max ~13.9k nodes total, tiny rows). The precedent's weaknesses carry over: blind whole-blob upsert means two devices editing different nodes concurrently lose one side unless the server merges per-node by `updatedAt` (which the roadmap entries already carry).
- A per-node normalized table (`user_id, roadmap_id, node_id, status, updated_at, ...`) would make server-side joins with FSRS/diagnose possible but deviates from every existing learning-state precedent (all are JSON blobs).

### Gaps

- No precedent in the repo for importing pre-existing anonymous localStorage data into a signed-in account.

## 7. Specs and audits: relevant findings and existing triage

### Takeaway

"Mastery-tracked Roadmaps" / `user_node_mastery` is recommended in the 2026-12-20 brutal audit (P2) but has never been triaged in any choices.md; the FSRS loop audit's triage (F1-F5 ACT NOW, F6-F8 DEFER, F9-F10 REJECT) is the governing precedent for FSRS scope, and the learning-plan spec explicitly deferred cross-device progress.

### Cited Findings

- 2026-12-20 brutal audit: ~400 users; #1 strategic risk is feature sprawl — [2026-12-20-sara-v4-brutal-audit.md:15, 134](docs/audits/2026-12-20-sara-v4-brutal-audit.md); learning section recommends "a lightweight `user_node_mastery` graph (BKT/Elo) over the 1,601 roadmap nodes" + `verified_at` staleness — [:121-126](docs/audits/2026-12-20-sara-v4-brutal-audit.md); wedge = "verified technical learning & document-grounded workspace (`chapter_engine` + LearnHarness + FSRS-6 + mastery-tracked Roadmaps + Coding/SQL labs)" — [:145](docs/audits/2026-12-20-sara-v4-brutal-audit.md); P2 item 1 "Mastery-driven technical learning loop: BKT/Elo `user_node_mastery` graph" — [:175-176](docs/audits/2026-12-20-sara-v4-brutal-audit.md)
- No `choices.md` triages `user_node_mastery` / node mastery (grep for `user_node_mastery|node mastery` in `specs/` returns nothing).
- 2026-12-22 FSRS loop audit: FSRS study loop "effectively dead in production" (1 session / 1 user); warns against premature schema/ML sprawl ("Normalizing into 5 Postgres tables or building an FSRS weight optimizer for 1 production user violates Rule 12") — [2026-12-22-fsrs-loop-brutal-audit.md:12-15, 51-56](docs/audits/2026-12-22-fsrs-loop-brutal-audit.md); also cites RemNote's success "because cards stay anchored to their source outline node" — [:41-43](docs/audits/2026-12-22-fsrs-loop-brutal-audit.md)
- FSRS triage — [specs/fsrs-study-loop/choices.md:5-16](specs/fsrs-study-loop/choices.md):
  - ACT NOW: F1 `listByUser` + `/due` (P0), F2 provenance fields (P0), F3 Draft->Keep/Edit/Drop (P1), F4 Edit/Archive (P1), F5 quiet `Due (N)` pill shown only when >0 (P1). Spec says all done — [specs/fsrs-study-loop/README.md:1-20](specs/fsrs-study-loop/README.md)
  - SCALE-GATED: F6 multi-table normalization (trigger `>500 active SRS users` or `>100 KB` median `state_json`); F7 per-user FSRS weight optimizer (trigger `>=400` reviews/user); F8 streaks/confetti/push/Anki sync (trigger `>=3` weekly sessions without reminders).
  - REJECT: F9 blind auto-save of AI cards; F10 standalone Anki-clone deck browser.
  - Invariant: "Zero database table migrations required"; "Hide `Due (N)` completely when `totalDue === 0`" — [specs/fsrs-study-loop/README.md:17-21](specs/fsrs-study-loop/README.md)
- roadmap-diagnose spec: C1-C8 decisions (extend teaching session, server-held questions, server-enforced budget, verdict hands off to teaching, server-recorded anchor, verdict shown once as a card); no write-back to roadmap progress is in scope; Known Issues F2 (fixed), F3, F4, F1 follow-up — [specs/roadmap-diagnose/choices.md:1-95](specs/roadmap-diagnose/choices.md); [specs/roadmap-diagnose/README.md:1-36, 72-87](specs/roadmap-diagnose/README.md)
- roadmap-learning-plan spec: no backend sync, no merging node ids, "a later slice can standardize cross-device progress if product needs it" — [specs/roadmap-learning-plan/README.md:23, 51-52, 66](specs/roadmap-learning-plan/README.md)
- learnharness-next choices: `lookup_roadmap_node` exposed to debug lab and teachback for grounding — [specs/learnharness-next/choices.md:14, 20](specs/learnharness-next/choices.md)
- Chapter Chat sync precedent triage (ACT NOW F4, DEFER CRDT F6 at `>2,000` multi-device users) — [specs/main-chat-hybrid-rag/choices.md:10-12](specs/main-chat-hybrid-rag/choices.md)
- `fsrsMasteryEngine.ts` (which claims roadmap use) has no audit/spec trail; it arrived via commit `e67c24c9` (git log).

### Inferences

- The proposed plan is the first concrete attempt at the audit's P2 "mastery-tracked Roadmaps" item; under Rule 12 it needs its own triage, since none exists. The FSRS triage's scale gates (F6 `>500 active SRS users`) and its "1 production user" evidence argue against a heavy node-mastery model (BKT/Elo, normalized tables) now.
- Part (1) server-side progress has a close, recently-approved precedent (Chapter Chat sync) and fixes a real data-loss/cross-device defect; parts (2)-(3) depend on id plumbing (section 5) and a card->node link (section 3) that do not exist yet.

### Gaps

- No product telemetry in the repo on roadmap usage (how many users mark nodes, use /diagnose from roadmap nodes, or use flashcards from roadmap nodes), so there is no internal proof of demand for the mastery badges.

## 8. AGENTS.md Rule 12/13 constraints that apply

### Takeaway

The plan is audit-gated under Rule 12 (new schema, new capability, prompt/state change), and sits inside the Rule 13 core wedge (Active Learning Engine: LearnHarness + FSRS-6); none of the frozen surfaces are involved, but it must add no new slash commands outside the core study/chat set.

### Cited Findings

- Rule 12 audit-gated categories include "Any new user-facing feature, agent capability, workflow, or subsystem" and "Any architectural, database/schema ... or state-management change"; triage into ACT NOW / SCALE-GATED / REJECT in `specs/<feature>/choices.md` is mandatory; specs must link the audit and cite finding IDs — [AGENTS.md, Rule 12](AGENTS.md)
- Rule 13 core wedge: "BYOK Multi-Provider Workspace (prompt caching, OTel ...)", "Source-Grounded Study & Hybrid RAG", "Active Learning Engine (LearnHarness + FSRS-6 spaced repetition)"; frozen: Receipts, Skills Marketplace, Custom Workflows, `abcjs`/`smiles-drawer`, "New slash commands outside the core study/chat set" — [AGENTS.md, Rule 13](AGENTS.md)
- Rule 13 itself does not name Roadmaps in the wedge list; the brutal audit's wedge sentence does ("mastery-tracked Roadmaps") — [2026-12-20-sara-v4-brutal-audit.md:145](docs/audits/2026-12-20-sara-v4-brutal-audit.md)
- Quality gates: `npm run typecheck`, `npm test`, `npm run build`, plus CI gates incl. `check:knowledge-grounding`-style snapshot checks — [AGENTS.md, Mandatory Execution step 4](AGENTS.md); [package.json:33-34](package.json)

### Inferences

- Roadmap progress + FSRS linkage is defensible as "Active Learning Engine" work, but Roadmaps' wedge status rests on the audit text, not Rule 13's explicit list; an adversarial reviewer may challenge whether roadmap UI additions (badges) are wedge or sprawl.
- Passing roadmap context into chat touches the prompt prefix, which the wedge's prompt-caching item makes sensitive.

### Gaps

- None beyond those listed above.
