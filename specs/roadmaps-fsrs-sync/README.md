# Roadmaps × FSRS-6 Sync — server progress, node ids, grounded tutor context

Goal: roadmap progress survives devices and Safari eviction, every roadmap action carries real
`roadmapId`/`nodeId`, a /diagnose result is remembered on the node it diagnosed, new flashcards
know which node they belong to, and chat turns tied to a node get a small, server-built roadmap
context — **without** FSRS mastery scores, decay badges or credit propagation on the map.

Audit (Rule 12): [2026-12-24-roadmaps-fsrs-sync.md](../../docs/audits/2026-12-24-roadmaps-fsrs-sync.md).
Triage and design decisions: [choices.md](choices.md).

Resolves audit findings **F1, F2, F3, F4, F9, F11, F14, F16, F17, F18, F20, F21 (constraint), F22**.
Deferred with triggers: **F5, F7, F8**. Rejected: **F6, F10, F12, F13, F15, F19, F21 (always-on)**.

## Invariants

- **I1 — Ids are catalog ids.** Every stored or transmitted `roadmapId`/`nodeId` is validated
  against the live concept index (plus the `checkpoint:*` allowlist); unknown ids are rejected on
  write and filtered (never deleted) on read. (F3, F16)
- **I2 — Ids are frozen.** A node-id change requires an alias entry; the invariant test fails
  otherwise. (F3)
- **I3 — Per-node, server-ordered writes.** Progress is written one node at a time with the
  monotonic `updated_at` guard and the server clock; no endpoint replaces a whole roadmap. Resets
  are `todo` rows. (F2)
- **I4 — Owner from the token.** `user_id` comes only from the verified Supabase token; RLS on,
  `anon`/`authenticated` revoked. (F2)
- **I5 — Import never overwrites.** The one-time import is uid-scoped, `ON CONFLICT DO NOTHING`,
  runs once per user, and never uploads `anonymous` or chapter-roadmap keys. (F4, F5, F6)
- **I6 — Diagnosis is provisional and server-written.** Only the /diagnose verdict path writes
  `diagnosed_at`/`diagnosis_gap`/`diagnosis_next_step`, only on the anchor node, and never changes
  `status`. (F14)
- **I7 — FSRS state changes only through card reviews.** No quiz, diagnose or roadmap event writes
  FSRS card state. (F15)
- **I8 — No decay UI, no propagation.** No mastery %, decay colour, demotion or neighbour credit on
  roadmap nodes. (F8, F10, F12, F13)
- **I9 — Status is learner-declared.** UI and tutor context never call `status` "verified"; only
  F14 records and FSRS reviews may be called checked. (F20)
- **I10 — Context is ids-in, data-out.** Roadmap context is built server-side from ids, wrapped as
  a delimited data block in the current user turn (never the system prefix), carries no learner
  free text and no answer keys, and is attached only to node-tied turns. (F17, F18, F21)

## Tasks

| ID  | Owner       | Status | Write scope                                                                                                                                                                                                                                                                                     | Depends on | Definition of Done                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --- | ----------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| T0  | coordinator | done   | `specs/roadmaps-fsrs-sync/**`, `docs/audits/2026-12-24-roadmaps-fsrs-sync.md`                                                                                                                                                                                                                   | —          | Audit committed; triage + spec written before code.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| T1  | worker      | done   | `packages/contracts/src/schemas/index.ts` + types (`roadmapAnchor` only), `frontend/src/features/chat/components/ChatWindow.tsx` (node-action handlers only), `backend/src/domains/chat/application/{chat.service.ts (anchor seeding only),diagnoseSession.ts,teachingPracticeState.ts}`, tests | —          | **F16, fast path.** Node actions send `roadmapAnchor`; backend validates it against the index and seeds the /diagnose anchor directly, falling back to `lookup_roadmap_node` when absent/invalid. Test: two roadmaps sharing a node title anchor to the clicked one; an invalid id falls back.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| T2  | worker      | done   | `frontend/src/features/roadmaps/services/roadmapIdInvariant.test.ts` (new), `frontend/src/features/roadmaps/data/{roadmapNodeIdAliases.json,roadmapNodeIdBaseline.json}` (new), the "Node ids are frozen" note below                                                                            | —          | **F3.** Test fails if any page-tree node id is missing from the concept index (checkpoints allowlisted) or if an id disappears without an alias entry. Passes on current `main`. Done: also fails on index ids with no page node and on ids missing from the frozen baseline; rename and alias paths mutation-checked.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| T3  | worker      | done   | `supabase/migrations/<ts>_roadmap_node_progress.sql`, `backend/src/domains/chat/repositories/roadmapNodeProgressRepository.ts` (+test), `chat.routes.ts`/`chat.controller.ts` (roadmap progress handlers only), `packages/contracts` (progress types/schemas)                                   | T2         | **F1, F2, F20, F22.** Table per C2 with RLS per I4. `GET /chat/roadmaps/:roadmapId/progress`, `PUT /chat/roadmaps/:roadmapId/nodes/:nodeId` (status only, C3), `POST /chat/roadmaps/progress/import` (I5). Tests: stale write returns "stale" and changes nothing; concurrent writes to two nodes both persist; unknown id rejected; diagnosis columns not writable via PUT. Count queries for F5/F8 triggers documented in this README. Done: migration `20261225000000_roadmap_node_progress.sql`; renamed rows read back under the new id via the alias map, now shipped in the backend snapshot; progress routes get their own rate-limit budget (240/min); import logs counts for F5. Migration must be applied before deploy.                                                                                      |
| T4  | worker      | done   | `frontend/src/features/roadmaps/services/roadmapProgressStore.ts` (+ a new `roadmapProgressSync.ts`), their tests                                                                                                                                                                               | T3         | **F1, F4.** Signed-in users hydrate from the server with the local copy as offline fallback; each status change is a per-node PUT; `storage` listener refreshes other tabs; one-time import of uid-scoped keys with marker and "imported N / skipped M" result; chapter-roadmap keys counted, not uploaded. Guests unchanged. Done: unacknowledged changes wait in a per-user outbox so offline edits survive hydration; checkpoints, notes and proof links stay local-only; aliases are applied to local reads and the import.                                                                                                                                                                                                                                                                                          |
| T5  | worker      | done   | `backend/src/domains/chat/application/{teachingPracticeState.ts (verdict hook only),diagnoseSession.ts}`, `roadmapNodeProgressRepository.ts` (diagnosis write), roadmap node UI that renders the record, tests                                                                                  | T1, T3     | **F14.** A successful `diagnose_verdict` with an anchor writes the provisional record on that node only (I6); node shows "checked {date} · gap: …". Tests: status unchanged; neighbours untouched; no write without an anchor. Done: `recordDiagnoseVerdictOnNode` runs after a successful verdict for signed-in users; the inspector shows the line with the next step; the verdict's `verified` list is never written.                                                                                                                                                                                                                                                                                                                                                                                                 |
| T6  | worker      | done   | `packages/contracts/src/{types,schemas}/flashcards.ts` (optional ids), `backend/src/domains/chat/application/flashcardsTools.ts`, `ChatWindow.tsx` (flashcards node action passes `roadmapAnchor` — after T1 merges), tests                                                                     | T1         | **F9.** New cards carry optional `roadmapId`/`nodeId` taken only from the lookup tool's JSON or the request's `roadmapAnchor`, validated (I1). Old cards parse unchanged. No FSRS state touched (I7). Done: ids come only from the request's validated `roadmapAnchor` (the lookup-tool path was not needed); only newly created cards are labelled; the frontend part already shipped with T1.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| T7  | worker      | done   | `backend/src/domains/chat/application/{flashcardsScheduler.ts,fsrsMasteryEngine.ts}` (version constant, decay from weights, header), `flashcardsScheduler.test.ts`, new golden fixture                                                                                                          | —          | **F11, F22.** One pinned FSRS-6 model constant; `DECAY` read from the active weights; golden `rate()` fixture asserted in every run (C5); engine header says "flashcard mastery panel only". Done: `FSRS_MODEL` exported from the scheduler; mastery engine reads its decay; 32 golden vectors (TZ pinned to UTC) checked every run, and against learnharness where checked out.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| T8  | worker      | done   | `backend/src/domains/chat/application/roadmapContext.ts` (new) + test, `chat.service.ts` (context attach only), `frontend` roadmap panel turns passing `roadmapAnchor`                                                                                                                          | T1, T3, T5 | **F17, F18, F21.** `<roadmap_context>` built per I10 and appended to the current user turn only when `roadmapAnchor` is set. Tests: no answer keys or notes; orphan ids omitted; system prompt byte-identical with and without context. Rubric eval: ≥10 node-tied prompts graded with vs without context, results recorded here; cache-hit rate checked via `gen_ai.*`. Done, partly: block built and attached for every request with a valid `roadmapAnchor` (node actions and node explain; skipped on the /diagnose start turn, which carries the T1 note). **Not done:** the rubric eval and the cache-hit check need a live provider key, so they are open in Known Issues. Roadmap side panels were not wired: the topic chat panel uses the chapter-chat endpoint, and the tutor panel is not rendered anywhere. |
| T9  | verifier    | done   | `specs/roadmaps-fsrs-sync/README.md` (Verification / Known Issues only)                                                                                                                                                                                                                         | T1–T8      | Independent review against I1–I10 and each DoD; required gates green.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

**Parallel lanes:** T1, T2 and T7 are independent and can run at once. T6 needs T1's contract
field. T3 → T4 are sequential. T5 and T8 wait for their dependencies. `ChatWindow.tsx` and
`chat.service.ts` are shared hotspots: T1, T6 and T8 touch them, so those merge one at a time.

Gates after each task: the owning workspace's tests + root `npm run typecheck`.
Final gates (repo root): `npm run typecheck`, `npm test`, `npm run build`, `npm run lint`,
`npm run format:check`, `npm run check:feature-boundaries`, `npm run check:backend-domain-boundaries`,
`npm run check:knowledge-grounding`, `npm run audit:secrets`.

## Node ids are frozen (I2, T2)

Node ids are `slug(title)`, so renaming a node changes its id and orphans every learner's saved
progress on it. Three committed files hold the contract, enforced by
[roadmapIdInvariant.test.ts](../../frontend/src/features/roadmaps/services/roadmapIdInvariant.test.ts):

- `data/roadmapConceptIndex.json` lists exactly the progress keys each roadmap page produces
  (checkpoints excluded).
- `data/roadmapNodeIdBaseline.json` records every id ever published. It only grows: after adding
  nodes, run `UPDATE_ROADMAP_ID_BASELINE=1 npm test -w frontend` and commit the result.
- `data/roadmapNodeIdAliases.json` maps `{ "<roadmapId>": { "<oldId>": "<newId>" | null } }`. Any
  baseline id missing from the index needs an entry; `null` retires a node on purpose. T3 and T4
  apply these aliases when reading and importing saved progress.

To rename a node: change the title, update the concept index to match, add the alias, run
`npm run sync:knowledge-grounding`, then run the tests.

## Deferred triggers (measured from the T3 table and T4 import)

| Finding                 | Reopen when                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| F5 chapter-roadmap sync | ≥25 distinct users report chapter-roadmap keys during import, or ≥3 user reports of lost chapter-roadmap progress   |
| F7 CRDT / sync engine   | >2,000 active multi-device users                                                                                    |
| F8 node review marker   | ≥100 users each with ≥10 node-linked cards reviewed in the trailing 30 days, and true retention within ±5 pts of DR |

**Count queries** (run against production Postgres; none are automated yet):

- Adoption: `SELECT count(DISTINCT user_id) FROM roadmap_node_progress;`
- F5: distinct `userId` in `INFO /api/chat/roadmaps/progress/import` log events with
  `localOnlyRoadmapCount > 0`.
- F8: users with ≥10 node-linked cards (`roadmapId` set, from T6) reviewed in the last 30 days,
  read from `flashcards_sessions.state_json` review logs; true retention per user from the same logs.
- F7: no instrument yet; needs per-device ids, which Sara does not record.

## Out of scope

Chapter-PDF roadmap sync, anonymous server progress, any mastery score or decay styling on the map,
credit propagation, prerequisite-graph generation, quiz → FSRS writes, always-on progress injection,
and new slash commands (Rule 13).

## Verification

**T9 independent verifier: PASS, no blocking defects** (2026-12-24). Read-only review of
`0c1f1f47`, `42bf9bdd`, `4f2587c4`, `43557d17`, `7ac7dc92`, `c7d1c629`, `defeaf95`, `a60bfb08`
against I1–I10, C1–C5 and each DoD. No rework round was needed (Rule 11).

- Security (I4): all routes behind `requireSupabaseUser`, `user_id` only from `req.principal.uid`,
  RLS on with `anon`/`authenticated` revoked, strict request schemas without diagnosis fields.
- Guarded upsert: correct on SQLite and Postgres; the Postgres adapter maps `?` to `$n` and
  returns `rowCount` as `changes`, so "stale" is reported correctly (checked by reading, not by a
  Postgres test).
- I5–I10 hold as specified. Deploying before the migration degrades to local-only progress with
  queued changes and no data loss.
- T7 golden vectors pass under UTC−8, UTC+5:30 and UTC+14.

Coordinator gates on `a60bfb08` (repo root): `npm run typecheck` 0 errors; `npm test` all green
(contracts 225/225, backend 1498 pass / 3 skipped — two learnharness cross-checks and the live
Anthropic test — frontend 1047/1047, autonomous-sync 14/14); `npm run build` clean; `npm run lint`
0 errors; `check:feature-boundaries`, `check:backend-domain-boundaries`,
`check:knowledge-grounding` and `audit:secrets` pass. `format:check` fails on 91 older files outside
this wave; every file this wave touched is formatted.

**Deploy prerequisite:** apply `supabase/migrations/20261225000000_roadmap_node_progress.sql`
to Supabase.

## Known Issues

Open from the DoD:

- **T8 rubric eval and cache-hit check not run.** Both need a live provider key. Run ≥10
  node-tied prompts with and without `<roadmap_context>`, grade them, record results here, and
  compare `gen_ai.*` cache-hit rates before and after.
- **Roadmap side panels get no context.** The topic chat panel calls the chapter-chat endpoint;
  the tutor panel is not rendered anywhere.
- **Notes, proof links and checkpoint progress stay on the device.** Only status syncs.

Non-blocking findings from T9:

1. ~~Two quick status changes to one node can land out of order.~~ **Fixed:** a node's sends now go out one at a time, each carrying its latest change; different nodes still send in parallel.
2. ~~A click acknowledged while a roadmap is hydrating can briefly show the older server status.~~ **Fixed:** hydration keeps the local status for any node changed after its GET was sent.
3. ~~One invalid import entry or a persistent 500 makes the import re-send everything on every roadmap open.~~ **Fixed:** entries are validated before sending (bad ones counted as rejected); a 4xx refusal other than 401/403/408/429 closes the import with a marker; server and network failures retry once per page load.
4. ~~The import inserted one row per round trip, so 5,000 rows on serverless Postgres could time out.~~ **Fixed:** rows go in as multi-row INSERTs of 150 (34 statements for 5,000) in one transaction, so a failure leaves nothing half-imported. A worst-case 5,000-entry body (about 2.8 MB) fits the 4 MB JSON limit.
5. ~~A typed `/diagnose` saved its record on the title search's top hit, possibly another roadmap's node.~~ **Fixed:** the session marks an anchor as confirmed only for a clicked node or a lookup by exact ids, and only a confirmed anchor's verdict is saved on the map.
6. ~~`roadmapContext.ts` read only the live node id, and GET kept only the newest row whole.~~ **Fixed:** both read through `roadmapProgressView.ts`, which folds rows under old ids into the live node: status from the newest write, the /diagnose record from the newest diagnosis.
7. The model-written diagnosis gap is fed back into the tutor context (clipped, brackets
   stripped, own session only). Acceptable under F17.
8. ~~The Postgres path has no automated test.~~ **Fixed:** `roadmapNodeProgressRepository.postgres.test.ts` runs the repository through the production Postgres adapter against the shipped migration: the write guard, chunked import counts, rollback, diagnosis writes and the RLS policy. CI's `postgres-rls-rag` job runs it on Postgres 16; elsewhere it is skipped unless `TEST_POSTGRES_URL` is set.
9. ~~Hydration saved on every open.~~ **Fixed:** the merge treats a bare `todo` as no entry, as the store does, and saving happens only on a real change, so an in-sync open writes nothing and wakes no other tab. The cache-miss half was a false alarm: the prompt-cache planner never puts a breakpoint on the latest user turn, which is the only turn that carries the block, so every prefix one turn caches comes back unchanged in the next turn's history. A test in `roadmapContext.test.ts` runs two turns through the real planner and fails if a planner change ever caches the latest turn.
10. ~~Repo-wide `format:check` fails on 91 older files.~~ **Fixed** in `2047fad6`: the 91 files were formatted, so `format:check` passes repo-wide.
