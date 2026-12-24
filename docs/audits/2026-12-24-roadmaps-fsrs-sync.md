# Sync roadmap progress, defer decay badges

**Verdict: build part (1), the plumbing for part (3), and only a provisional diagnosis record from part (2). Do not ship FSRS-derived mastery or "due for review" badges on roadmap nodes yet.** Moving roadmap progress from browser `localStorage` to Postgres fixes a real defect. Today progress lives only in the browser, can be evicted, and never reaches the server or the tutor. Sara also has a recently approved precedent for this kind of sync. The other two parts rest on data and links that do not exist. FSRS cards have no roadmap or node field. Production FSRS usage was **1 session from 1 user** at the last measurement. The /diagnose verdict comes from 2–3 model-judged questions. Roadmap node buttons throw away `roadmapId` and `nodeId` before chat sees them. The shipped products point the same way. Duolingo showed per-skill decay for about a decade and then removed it. Its own experiments recorded meter-chasing and distrust when decay was noisy. Math Academy and ALEKS do give credit across a knowledge graph, but they use purpose-built edge weights and diagnostics of 15–30 items. Sara has neither. The minimal first wave has six steps: fix the dropped ids, freeze node ids, add a row-per-node progress table with per-node writes, record /diagnose results on the anchor node only as provisional evidence, link new flashcards to a node, and inject a short server-built roadmap context into chat turns that are tied to a node. Per-node decay badges are scale-gated, and composite mastery scores and graph propagation are rejected. Findings F1–F22 below are written to be pasted into a `choices.md` triage.

## Sara already has roadmap ids and an FSRS engine, but nothing connects them

Sara has all the parts this plan needs except the links between them. All evidence below comes from the read-only investigation of `main` at `a9d5c144`.

**Roadmap progress.** Progress is stored only in the browser, in two incompatible `localStorage` stores.

- The catalog store keys one value per user and roadmap as `roadmap_node_progress_v1:<userId|"anonymous">:<roadmapKey>`. Statuses are `todo | in_progress | completed | skipped`, and each node carries its own client `updatedAt` (`frontend/src/features/roadmaps/services/roadmapProgressStore.ts:1-10, 43, 69-72, 161`).
- The second store is for roadmaps generated from PDF chapters. It uses `roadmap_progress_<docKey>`, is **not scoped to a user**, and has no timestamps (`frontend/src/features/roadmaps/services/roadmapEngine.ts:1058-1131`).
- Writes read the whole map, change it, and write it back (`roadmapProgressStore.ts:145-166`). There is no `storage` event listener, so a second open tab never sees changes (`roadmapProgressStore.ts:117-143`).
- No Supabase migration mentions roadmaps. A grep of `backend/src` and `packages/contracts/src` finds no progress route or repository.
- The roadmap-learning-plan spec deliberately left cross-device sync to "a later slice" (`specs/roadmap-learning-plan/README.md:23, 51-52`).

**Node identity.** Node ids work today but nothing protects them.

- Ids are computed at runtime as `slug(title)` in 94 page-data files (`frontend/src/features/roadmaps/pages/catalog/roles/frontendRoadmapData.ts:31-40`).
- A static `roadmapConceptIndex.json` is copied byte-for-byte to the backend. No generator for it exists in the repo (`scripts/sync-knowledge-grounding-data.ts:1-7, 115-150`).
- A measurement script run during the investigation found **95 roadmaps and 13,881 nodes**, no duplicate ids within any roadmap, and every page-tree id present in the index. The exceptions are synthetic `checkpoint:*` ids, which are not in the index.
- No test enforces that the index and the page trees agree (`frontend/src/features/roadmaps/services/roadmapConceptSearch.test.ts:12-26`).

**FSRS-6.** The scheduler is real, but it has no link to roadmaps.

- The scheduler ports ts-fsrs 5.2.3 with 21 weights (`backend/src/domains/chat/application/flashcardsScheduler.ts:15-22`).
- State is stored as one opaque JSON blob per `(user_id, conversation_id)` in `flashcards_sessions` (`supabase/migrations/20261217020000_flashcards_sessions.sql:1-13`).
- The card contract has no `roadmapId` or `nodeId`, only free-text tags written by the LLM (`packages/contracts/src/types/flashcards.ts:58-86`; `backend/src/domains/chat/application/flashcardsTools.ts:231-235`).
- `fsrsMasteryEngine.ts` says in its header that it serves "LearnHarness & Roadmaps". In fact its only consumer is a mastery panel inside the flashcard deck summary (`backend/src/domains/chat/application/fsrsMasteryEngine.ts:1-7`; `backend/src/domains/chat/http/chat.controller.ts:3865-3934`). No spec or audit references it.

**/diagnose.** The anchor ids are trustworthy; the verdict is free text.

- The anchor's `roadmapId` and `nodeId` come from the catalog tool's own JSON, "never the model" (`backend/src/domains/chat/application/diagnoseSession.ts:47-93`).
- The verdict is free text: `verified[]`, `gap`, and `nextStep` (`backend/src/domains/chat/application/teachingPracticeTools.ts:510-536`).
- The verdict lives inside a per-conversation blob that is wiped when the user enters another mode (`backend/src/domains/chat/application/teachingPracticeState.ts:268-300`). It is shown once as a read-only card and never written back to progress or FSRS.

**Chat.** Roadmap node actions send only prose, such as `/diagnose ${node.nodeTitle}`. They drop the ids (`frontend/src/features/chat/components/ChatWindow.tsx:6942-6957, 7488-7509`), and the backend has no request field for roadmap context.

| Capability       | Sara has                                                       | Sara lacks                                                         |
| ---------------- | -------------------------------------------------------------- | ------------------------------------------------------------------ |
| Progress storage | Per-user, per-roadmap `localStorage` with per-node `updatedAt` | Any server table, route, import path, or cross-tab sync            |
| Node identity    | 13,881 index ids that currently match page trees               | Stable opaque ids, an invariant test, a rename/alias policy        |
| FSRS → node      | Card-level R/S/D and a tag-bucketed mastery function           | Any card-to-node link, real usage (1 user), a validated aggregator |
| /diagnose → node | Catalog-validated anchor `(roadmapId, nodeId)`                 | Persistence beyond the conversation, any write-back                |
| Roadmap → chat   | `lookup_roadmap_node` tool, node action buttons                | Ids in the request, server-built learner context                   |
| Sync precedent   | `chapter_chat_threads` blob + GET/PUT + debounced client       | Per-node merge (the precedent overwrites the whole blob)           |

## Server-backed progress is overdue, but writes must be per node on frozen ids

### F1. localStorage progress can be evicted and never leaves the browser

Evidence:

- WebKit has deleted "all of a website's script-writable storage after seven days of Safari use without user interaction on the site" since 2020 ([WebKit](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)).
- Ink & Switch call `localStorage` unsuitable for data "of any long-term importance" ([Ink & Switch](https://www.inkandswitch.com/essay/local-first/)).
- Sara's roadmap progress exists only there (`roadmapProgressStore.ts:43, 69-72`).

Failure scenario: a learner marks 40 nodes on a laptop, opens Sara on a phone, and sees zero. Alternatively, a Safari user who is away for a week loses everything. Because the data never reaches the server, the tutor cannot use it either.

Recommendation: add server-backed progress for **catalog roadmaps only**, keeping `localStorage` as an offline cache. This is the same shape as the Chapter Chat sync that `specs/main-chat-hybrid-rag/choices.md:10-12` approved as F4 ACT NOW. That approval required that zero existing data be lost and that the local fallback be kept.

Proposed verdict: **ACT NOW (P1).**

### F2. Copying the whole-blob precedent would silently lose edits

Evidence:

- The Chapter Chat repository does a blind `INSERT ... ON CONFLICT DO UPDATE` that overwrites the entire blob with server `Date.now()` (`backend/src/domains/chat/repositories/chapterChatThreadRepository.ts:1-99`). Sara's roadmap client already does whole-map read-modify-write.
- roadmap.sh, the closest shipped roadmap product, POSTs one `{topicId, progress}` change per status click. The server replies with the authoritative arrays, and the client never uploads the whole set ([roadmap.sh resource-progress.ts](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/lib/resource-progress.ts)).
- PowerSync describes per-field last-write-wins as the baseline for server-authoritative sync, with "deletes win" and idempotent operations ([PowerSync](https://docs.powersync.com/usage/lifecycle-maintenance/handling-update-conflicts)).
- Figma keeps "the latest value that any client has sent for a given property" and needs no timestamp, "because the server can define the order of events" ([Figma](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/)).

Failure scenario: a phone marks node A done while a laptop tab marks node B done. With blob upload, whichever request arrives second erases the other.

Recommendation: use a row per `(user_id, roadmap_id, node_id)` and a single-node endpoint that upserts with `ON CONFLICT ... DO UPDATE ... WHERE p.updated_at <= excluded.updated_at`. Postgres guarantees this is atomic "even under high concurrency". When the guard rejects a write, it returns zero rows, which is a free signal that the write was stale ([PostgreSQL INSERT](https://www.postgresql.org/docs/current/sql-insert.html)).

Implementation details:

- Use server `now()` for ordering and keep the client time only as metadata.
- Represent a reset as a `todo` row, not a DELETE, so a stale device cannot bring back a completion.
- Add the missing `storage` listener so other tabs refresh.
- Follow Sara's existing security pattern (`supabase/migrations/20261224000000_chapter_chat_threads.sql:1-18`): RLS on, privileges revoked from `anon` and `authenticated`, a `service_role` grant, and `user_id` always bound from the verified JWT and never from the request body. Supabase's `service_role` bypasses RLS ([Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)).

Steelman for the blob: it matches every existing learning-state table in Sara. It still needs a server-side per-node merge or a version column to be safe, though, and a row per node also makes the joins needed later for F14 and F17 plain SQL.

Proposed verdict: **ACT NOW (P1)**, as a binding design constraint on F1.

### F3. Node ids come from titles, so a title edit orphans progress

Evidence:

- Ids are `slug(title)` in 94 files (`frontendRoadmapData.ts:31-40`).
- The concept index has no generator, and no test asserts that index ids equal page-tree ids (`roadmapConceptSearch.test.ts:12-26`).
- `checkpoint:*` ids are synthetic and absent from the index (`roadmapProgressStore.ts:310-312, 376-385`).
- roadmap.sh made opaque nanoids the stable key, with the slug only cosmetic (`storage@0fNQWRxst8xRstIfPaPO6.md`). When it restructured, it shipped a per-roadmap `migration-mapping.json` from old ids to new ones ([roadmap.sh angular migration-mapping.json](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/data/roadmaps/angular/migration-mapping.json)).

Failure scenarios:

- Someone fixes a typo in a node title. The node's id changes, and every server row for it becomes an orphan.
- Backend validation against the index rejects every checkpoint toggle.

Recommendation: before any server row exists:

1. Add a CI invariant test: every page-tree id must appear in the concept index, and checkpoint ids must be explicitly allowed.
2. Declare current ids frozen, and require any rename to add an `{oldId: newId}` alias entry that the server applies with `ON CONFLICT DO NOTHING`.
3. Validate writes against the live index.
4. Filter orphans out of percentages and tutor context, but never hard-delete them. This is roadmap.sh's DOM-derived counting approach.

A full nanoid migration of 13,881 nodes is not justified today, because the measured ids have no duplicates and match exactly.

Proposed verdict: **ACT NOW (P0)**. This is a hard precondition for F1. The nanoid rewrite itself is REJECT for now.

### F4. A one-time import can attribute progress to the wrong user or run twice

Evidence:

- The catalog store falls back to an `"anonymous"` scope (`roadmapProgressStore.ts:70`).
- `RoadmapCanvas` reads notes under the anonymous scope even for signed-in users (`frontend/src/features/roadmaps/components/RoadmapCanvas.tsx:383-388`).
- The chapter-roadmap store is not scoped to a user at all.
- Sara has no precedent for importing anonymous data into an account.
- Postgres raises a cardinality violation if one `ON CONFLICT DO UPDATE` statement touches the same row twice, so batch imports must be deduplicated first ([PostgreSQL INSERT](https://www.postgresql.org/docs/current/sql-insert.html)).
- roadmap.sh purged its legacy local cache rather than merging it, using a bounded clear counter ([roadmap.sh](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/lib/resource-progress.ts)).

Failure scenarios:

- On a shared family laptop, a sibling's anonymous progress is imported into whoever signs in first.
- Two tabs open on first login and both run the import.
- Safari has already evicted half the data, and the user is never told.

Recommendation:

- Import only keys that are scoped to the signed-in user's own uid.
- Use `ON CONFLICT DO NOTHING`, so an existing server row always wins over local data.
- Record a per-user import marker.
- Keep the local copy read-only until the server acknowledges the import.
- Report "imported N nodes, skipped M unknown ids".
- Never import anonymous-scope or chapter-roadmap keys automatically.

Proposed verdict: **ACT NOW (P1)**, shipped with F1.

### F5. Chapter-generated roadmaps use a separate, user-less id space

Evidence:

- `roadmap_progress_<docKey>` uses per-document ids with no `skipped` status, no `updatedAt`, and no user scope (`roadmapEngine.ts:6, 855-981, 1058-1131`).
- The learning-plan spec warns, "Do not merge node IDs or write a second progress system" (`specs/roadmap-learning-plan/README.md:51-52`).

Failure scenario: syncing these alongside catalog nodes doubles the schema surface. Any merge is lossy because there are no timestamps. Ownership cannot be established either, which is the same misattribution risk as F4.

Recommendation: leave chapter roadmaps local in wave 1. During import, count chapter keys but do not upload them, so the trigger below can actually be measured.

Proposed verdict: **SCALE-GATED (DEFER)**. Proposed trigger: at least 25 distinct users report chapter-roadmap keys during import, or 3 or more user reports of lost chapter-roadmap progress.

### F6. Server-side progress for anonymous users would add auth surface for no gain

Evidence:

- roadmap.sh guests get `showLoginPopup()` instead of stored progress ([TopicProgressButton.tsx](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/components/TopicDetail/TopicProgressButton.tsx)).
- Supabase anonymous sign-ins come with obligations. Anonymous users receive the `authenticated` role, so existing policies must be re-reviewed. They need cron cleanup and CAPTCHA. The docs do not cover merging an anonymous user into an existing account ([Supabase anonymous sign-ins](https://supabase.com/docs/guides/auth/auth-anonymous)).

Failure scenario: an anonymous-merge path becomes the weakest point in Sara's row-level security model, and its only benefit is to users who have not signed in to an app that already requires auth for chat.

Recommendation: guests keep `localStorage` only.

Proposed verdict: **REJECT / KILL.**

### F7. CRDTs, sync engines and real-time multi-device sync are overkill here

Evidence:

- Figma dropped CRDTs because they are "designed for decentralized systems where there is no single central authority" ([Figma](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/)).
- PowerSync reserves CRDTs for collaborative-merge cases ([PowerSync](https://docs.powersync.com/usage/lifecycle-maintenance/handling-update-conflicts)).
- Roadmap progress has a single writer and scalar statuses, and Sara's server is the authority.
- Sara already gates CRDT sync at `>2,000` active multi-device users (`specs/main-chat-hybrid-rag/choices.md:10-12`).
- Under Rule 12, adopting a sync-engine dependency is itself audit-gated.

Recommendation: plain REST plus guarded upserts.

Proposed verdict: **SCALE-GATED (DEFER)**, using the existing trigger of `>2,000` active multi-device users.

## Every shipped product that showed decay on a map later retreated from it

### F8. The FSRS signal is too sparse to fill roadmap badges

Evidence:

- At the last production measurement, `flashcards_sessions` held **1 session from 1 user**, and the 2026-12-22 audit called the loop "effectively dead in production" (`docs/audits/2026-12-22-fsrs-loop-brutal-audit.md:12-15`). Current counts after that wave are unknown.
- Even at Anki scale, optimized FSRS-6 parameters beat the defaults only **84.3%** of the time. The misses concentrate where data is low ([Expertium benchmark](https://expertium.github.io/Benchmark.html)).
- Anki's manual says poor optimization is commonly caused by having "less than a few hundred" reviews ([Anki deck options](https://docs.ankiweb.net/deck-options.html)). Sara's R values are therefore population defaults, not estimates of the individual student.

Failure scenario: 13,881 nodes get a badge system that is blank for about 399 of 400 users. It ships UI and schema for a signal that does not exist, which is exactly the sprawl Rule 13 freezes.

Recommendation: do not build node decay UI now. The F9 link should start collecting the data that could justify it later. If the gate opens, follow Duolingo's last tree-era design. Its crack marker appeared only on fully completed skills and "will not reduce the number of crowns earned" ([Duolingo blog](https://blog.duolingo.com/how-we-learn-how-you-learn)). The marker should be quiet, appear on completed nodes only, and never take completion away.

Proposed verdict: **SCALE-GATED (DEFER)**. Proposed trigger: at least 100 users who each have 10 or more node-linked cards reviewed in the trailing 30 days, and measured true retention within ±5 points of desired retention. That second condition shows the default curve is calibrated for Sara's cohort.

### F9. Flashcards cannot be attributed to a node today

Evidence:

- The card contract has no node field (`packages/contracts/src/types/flashcards.ts:58-86`). Tags are optional free text from the model (`flashcardsTools.ts:231-235`).
- The `/flashcards` prompt already tells the model to call `lookup_roadmap_node` "to anchor the concept", but the result is thrown away (`flashcardsTools.ts:159-161`).
- `computeConceptMasterySummary` buckets cards by lower-cased tag (`fsrsMasteryEngine.ts:91-192`), so any node mapping would be fuzzy string matching across 95 roadmaps.
- The 2026-12-22 audit credited RemNote's success to cards staying "anchored to their source outline node" (`docs/audits/2026-12-22-fsrs-loop-brutal-audit.md:41-43`).

Failure scenario: tagging "Git" maps to the wrong roadmap's Git node, and any later badge inherits the error.

Recommendation: add optional `roadmapId` and `nodeId` to cards, in the same additive style as the F2 provenance fields from the FSRS study-loop triage. Populate them only from the catalog tool's own JSON, as /diagnose already does (`diagnoseSession.ts:47-93`). When a deck is created from a node action, carry the clicked node's ids. Validate them against the index. No migration is needed, because cards live inside a JSON blob.

Proposed verdict: **ACT NOW (P1)**. It is cheap, and it is the only way F8's trigger can ever be met.

### F10. The existing composite "masteryScore" is an unvalidated heuristic that misreads new cards

Evidence:

- The score is `0.55·avgR + 0.3·stabilityFactor + 0.15·coverage − lapse penalty`, scaled to 0–100 with fixed bands. It averages S. R is defined as 0 for new cards (`fsrsMasteryEngine.ts:79-192`). No source or eval for the weights exists in the repo.
- Anki aggregates differently. It takes a plain arithmetic mean of current R over cards and multiplies by the number of cards "reviewed at least once" to get estimated total knowledge ([Anki statistics](https://docs.ankiweb.net/stats.html); [Expertium Retention](https://expertium.github.io/Retention.html)).
- That mean sits _above_ desired retention: about 94.7% at a desired retention of 90%. Expertium notes, "If FSRS is inaccurate, this number will also be inaccurate" ([Expertium Retention](https://expertium.github.io/Retention.html)).
- Averaging S has no source support. R is a convex power law in t/S, so the mean of S does not translate into the mean of R.

Failure scenarios:

- A node whose cards are all new reads as "fragile, 0", when the truth is "not started".
- A node with one well-known card out of 20 reads as proficient.
- A "mastered at R ≥ 0.9" threshold lights up almost every maintained node.

Recommendation: do not surface `masteryScore` on roadmaps. If F8's gate opens, the node signal should be mean R over reviewed cards plus explicit coverage (reviewed out of linked). Nodes with only new cards should show "unknown". Rewrite the engine's header claim about Roadmaps so it matches reality (see F22).

Proposed verdict: **REJECT / KILL** as a roadmap signal.

### F11. The FSRS model version is easy to drift

Evidence:

- The scheduler ports ts-fsrs 5.2.3 with FSRS-6 weights (`flashcardsScheduler.ts:15-22`).
- The mastery engine hard-codes `DECAY = −0.1542`, the default w20 (`fsrsMasteryEngine.ts:14-15`), and arrived in a commit labelled "FSRS-7" (`e67c24c9`).
- The current ts-fsrs v6 "defaults to FSRS-7". FSRS-7 has 34 parameters and two stabilities ([ts-fsrs README](https://github.com/open-spaced-repetition/ts-fsrs/blob/main/packages/fsrs/README.md); [awesome-fsrs wiki](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm)).
- FSRS-6 made w20 trainable ([awesome-fsrs wiki](https://github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm)). Any future per-user weights (FSRS triage F7) would therefore make the hard-coded decay wrong.
- Commit `a9d5c144` made the FSRS-6 parity test skippable when learnharness is not checked out.

Failure scenario: a later "upgrade to the ts-fsrs library" silently switches models under the stored S and D values, and every node signal shifts.

Recommendation: pin the model version in one constant. Read decay from the active weights rather than a literal. Ensure the parity test runs in CI even when it is skipped locally.

Proposed verdict: **ACT NOW (P1)**. This is low-cost hygiene, and it is a precondition for trusting any future R-based signal.

### F12. Decay badges on the map invite meter-chasing, distrust and visible loss of progress

Evidence:

- Duolingo's HLR experiment (about 1M students) cut practice sessions by **7.3%**. Learners had practiced "just to keep the tree gold," but those sessions "did not review what they thought they needed most" ([Settles & Meeder 2016](https://aclanthology.org/P16-1174.pdf)).
- When decay was noisy, "skills would decay rapidly, regardless of how often they practiced". Fixing that noise, by making decay _less_ aggressive, raised daily retention by **12%** ([Settles & Meeder 2016](https://aclanthology.org/P16-1174.pdf)).
- Duolingo then removed cracked skills entirely in the Nov 1, 2022 path: "Practice is built into your path (so you won't have to worry about … going back to 'cracked' skills)" ([Duolingo blog](https://blog.duolingo.com/new-duolingo-home-screen-design/)).
- ALEKS found that frontier content "decays at a faster rate than content that is 'deeper'" ([ALEKS Innovations](https://www.mheducation.com/content/dam/mhe/highered/documents/aleks/innovation-shorter-smarter-knowledge-checks.pdf); [Matayoshi et al. EDM 2018](https://jmatayoshi.github.io/publications/EDM2018_forgetting.pdf)). McGraw-Hill concedes that students who lose topics "will get frustrated" ([McGraw-Hill guide](https://www.mheducation.com/unitas/highered/support/alekshowtotalktoyourstudentaboutknowledgechecks.pdf)).
- Khan Academy's newest experience counts skills at Proficient or higher per unit and drops Course Mastery ([Khan help](https://support.khanacademy.org/hc/en-us/articles/47216131257997-Why-don-t-I-see-Course-Mastery-in-the-reimagined-Khan-Academy-experience)). Those Khan pages were read through search excerpts only.
- No source in the research showed that per-node decay indicators improve learning.

Failure scenarios:

- FSRS targets about 90% retention per card, so a "due if any card is due" rule keeps active nodes lit almost permanently.
- Badges concentrate on the most recently completed nodes, which is exactly where a learner looks for progress.

Recommendation: no decay colours, no mastery percentages, and no demotion of completed nodes on the map. Review stays in the single existing queue, the quiet `Due (N)` pill from FSRS triage F5, which is hidden when nothing is due.

Proposed verdict: **REJECT / KILL**. The crack-style exception is covered under F8.

### F13. Spreading credit or decay along roadmap edges produces wrong credit

Evidence:

- Math Academy spreads review credit only along a _separate_, expert-authored "encompassing" graph with fractional weights. Its designer warns that prerequisites are not necessarily _activated_, so treating prerequisite edges as encompassings produces incorrect credit.
- Topics where the learner is slow (speed < 1) "discard all incoming implicit credit" ([Skycak, HSRS/FIRe](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures/)).
- Sara's catalog does not even have prerequisite edges. The index tuple is `[nodeId, nodeTitle, stageContext]` (`backend/src/domains/chat/application/knowledgeGroundingTools.ts:27`), and the anchor carries only previous and next node _titles_ (`packages/contracts/src/types/teachingPractice.ts:120-159`).
- Hand-weighting 13,881 nodes is infeasible. Duolingo's per-word weights overfit even on millions of traces ([Settles & Meeder 2016](https://aclanthology.org/P16-1174.pdf)).

Failure scenario: reviewing "React hooks" auto-credits "JavaScript closures", which masks a real gap.

Recommendation: each node's state comes only from evidence linked directly to it.

Proposed verdict: **REJECT / KILL.**

### F14. A /diagnose verdict is routing evidence, not mastery

Evidence:

- ALEKS places students with about **15–29** adaptive items and caps its Initial Knowledge Check at 25, down from 30. Fatigue rises with length ([Matayoshi et al. EDM 2018](https://jmatayoshi.github.io/publications/EDM2018_forgetting.pdf); [ALEKS Innovations](https://www.mheducation.com/content/dam/mhe/highered/documents/aleks/innovation-shorter-smarter-knowledge-checks.pdf)).
- Math Academy's diagnostic marks narrow passes "conditionally completed" and revisits them when the student struggles ([Math Academy, How Our AI Works](https://www.mathacademy.com/how-our-ai-works)).
- Sara's verdict needs only 2 or more answered checks (`teachingPracticeState.ts:683-724`).
- Its `verified[]` items are free text that cannot be mapped to node ids (`teachingPracticeTools.ts:510-536`). It is erased by the next mode switch (`teachingPracticeState.ts:268-300`).

Failure scenarios:

- Writing "verified" items as completions marks prerequisites known on roughly a tenth of the evidence shipped diagnostics use.
- Writing nothing means the tutor can never recall "last time you struggled with X".

Recommendation: when `recordReadinessVerdict` fires, the server writes a **provisional diagnosis record on the anchor node only**. Use nullable `diagnosed_at`, `diagnosis_gap` and `diagnosis_next_step` on the progress row, written only by the backend and never by the client endpoint.

- Never change `status`.
- Never credit the neighbouring nodes.
- Show it as "checked [date], gap: …" on the node, not as mastery.

Proposed verdict: **ACT NOW (P1)**, strictly limited to the anchor node and to provisional data.

### F15. Feeding chat quiz or diagnose results into FSRS card state corrupts the model

Evidence:

- FSRS-6 handles same-day reviews only through a short-term formula its explainer calls "a heuristic, not a full model of short-term memory" ([Expertium Algorithm](https://expertium.github.io/Algorithm.html)).
- Same-day reviews are excluded from benchmark evaluation ([Expertium benchmark](https://expertium.github.io/Benchmark.html)).
- Anki keeps "Manual" entries separate from reviews and offers "Ignore cards reviewed before" for cases where rating semantics changed ([Anki deck options](https://docs.ankiweb.net/deck-options.html)).
- No maintainer source endorses logging external quiz outcomes as FSRS reviews.

Failure scenario: a correct /diagnose answer counts as "Good" on every card for that node. Stability inflates, the cards disappear from the queue, and any future optimizer (FSRS triage F7) trains on a corrupted rating distribution.

Recommendation: keep diagnose and quiz evidence in its own record (F14). FSRS state changes only through real card reviews.

Proposed verdict: **REJECT / KILL.**

## Chat context must be built on the server from ids, not described by the client

### F16. Node actions drop the ids, so /diagnose can anchor to the wrong roadmap

Evidence:

- Every roadmap node action builds a prose prompt such as `/diagnose ${node.nodeTitle}`. The node-select handler explicitly ignores `_roadmapId` and `_nodeId` (`ChatWindow.tsx:6942-6957, 7488-7509`).
- The diagnoser then re-resolves the title through `lookup_roadmap_node` and keeps only `matchedNodes[0]` (`diagnoseSession.ts:47-93`). Titles like "Git" or "Testing" recur across 95 roadmaps.

Failure scenario: a learner clicks "Diagnose" on the DevOps roadmap's Git node, but the anchor, and any F14 record, lands on the Frontend roadmap's Git node.

Recommendation: send `{roadmapId, nodeId}` as structured request fields alongside the slash command. The backend validates them against the index and seeds the anchor directly, falling back to lookup only when no ids are present. This is a confirmed bug fix, so it takes the Rule 12 fast path.

Proposed verdict: **ACT NOW (P0)**. It is a precondition for F14 and F17.

### F17. Roadmap context must be built on the server, delimited, and free of answer keys

Evidence:

- Khan Academy reports that Khanmigo's accuracy improved after its architecture was changed to always gather "human-generated exercises, steps, hints, and solutions" before responding ([Khan Academy blog, 2025](https://blog.khanacademy.org/?p=18473)).
- LearnLM evaluates tutoring with grounding material passed as context under system instructions ([arXiv 2412.16429](https://arxiv.org/abs/2412.16429)).
- OWASP LLM01:2025 treats external content as an indirect-injection vector. Its mitigations are to segregate and mark untrusted content and to enforce least privilege ([OWASP LLM01](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)).
- Sara recently fixed answer keys leaking into live tool activity (`57976597`).

Failure scenario: if the client sends "verified gaps" as text, a user, or a pasted note, can forge learner state or inject instructions. If the context builder includes diagnose questions with their expected answers, the tutor leaks them.

Recommendation: the client sends only ids. The backend builds a short `<roadmap_context>` block marked as data, not instructions, containing:

- roadmap and node titles
- stage context
- titles of the earlier and later nodes in the sequence
- this node's status and `updated_at`
- this node's provisional diagnosis gap from F14

Join against the live index so orphaned nodes never appear (F3). Include no learner free-text notes, and no answer keys.

Proposed verdict: **ACT NOW (P1).**

### F18. Putting learner state in the system prompt would break prompt caching

Evidence: prompt caching is named in the Rule 13 core wedge. Learner data placed early in the prompt invalidates the cached prefix. This is a design inference from how prefix caching works, flagged in the research and not measured on Sara.

Failure scenario: every status toggle changes the system prompt, and every BYOK user pays full input price on every turn.

Recommendation: attach the F17 block to the current user turn, after the stable system prefix and tools. Verify cache-hit rates with the existing `gen_ai.*` telemetry before and after the change.

Proposed verdict: **ACT NOW (P1)**, as a constraint on F17.

### F19. "Prerequisites" do not exist in Sara's catalog, so do not invent them

Evidence:

- The catalog encodes stage order and adjacent titles, not a prerequisite graph (`knowledgeGroundingTools.ts:27`; `teachingPractice.ts:120-159`).
- Math Academy's prerequisite and encompassing graphs are hand-built by experts ([Skycak](https://www.justinmath.com/individualized-spaced-repetition-in-hierarchical-knowledge-structures/)).
- McGraw-Hill warns that removing ALEKS topics "may remove prerequisites that students need" ([ALEKS support](https://www.mheducation.com/support/aleks-support-center/knowledge/what-happens-to-the-aleks-pie-if-topics-are-removed-from-my-course.html)). Prerequisite errors cost learners directly.

Failure scenario: an LLM-generated prerequisite map for 13,881 nodes becomes a maintenance liability that is plausible-looking and wrong, and every downstream recommendation inherits it.

Recommendation: pass "earlier nodes in this roadmap's sequence" and label it exactly that way.

Proposed verdict: **REJECT / KILL** for building or generating a prerequisite graph.

### F20. Roadmap completion is self-reported, so never call it "verified"

Evidence: the roadmap tutor's "Mastery check" is a `roadmap-quiz` block whose `correctIndex` is delivered to the client. Finishing it reveals a "Mark completed" button (`frontend/src/features/roadmaps/services/roadmapTutorService.ts:70-80, 153-175`; `frontend/src/features/roadmaps/components/RoadmapTopicTutorPanel.tsx:363-366`).

Failure scenario: once progress becomes server data that feeds the tutor, a client-gradable quiz gets treated as verified mastery. ALEKS distinguishes "learned" from "mastered" for exactly this reason ([ALEKS FAQ](https://www.mheducation.com/support/aleks-support-center/knowledge/aleks-what-is-the-difference-between-mastered-and-learned-topics.html)).

Recommendation: the server stores and the tutor reads `status` as learner-declared. Only server-held evidence (F14 records, FSRS reviews) may ever be called checked or verified.

Proposed verdict: **ACT NOW (P1)**, as an invariant. It needs no code beyond naming.

### F21. Do not inject full progress into every turn without evidence it helps

Evidence:

- No vendor publishes a learner-state schema or a measured uplift from injecting learner state, as distinct from content grounding.
- Coursera's "11.6% more items per hour" is vendor-reported engagement, not a learning outcome ([Coursera blog](https://blog.coursera.org/coursera-coach-leveraging-genai-to-empower-learners)).
- roadmap.sh's AI chat surfaces progress as a UI list with actions, not as a hidden prompt dump ([roadmap.sh RoadmapAIChat](https://github.com/kamranahmedse/developer-roadmap/tree/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/components/RoadmapAIChat)).

Failure scenario: every chat carries cross-roadmap history to the user's chosen provider. Tokens and privacy exposure grow with nothing measured in return.

Recommendation: inject F17 context only on turns tied to a node: node actions, roadmap panels, and /diagnose. Make a small rubric-graded evaluation part of F17's Definition of Done, running the same prompts with and without context.

Proposed verdict: **REJECT / KILL** for always-on injection.

### F22. Demand is unmeasured, and the mastery engine has no audit trail

Evidence:

- The repo contains no telemetry on how many users mark roadmap nodes or start /diagnose from them.
- `fsrsMasteryEngine.ts` claims Roadmaps use it, but no spec or audit references it, and it arrived through commit `e67c24c9`.
- Rule 13 lists "LearnHarness + FSRS-6" in the wedge. Roadmaps appear only in the 2026-12-20 audit's wedge sentence (`docs/audits/2026-12-20-sara-v4-brutal-audit.md:145`), and that audit's "1,601 node guides / 8 roadmaps" figures are now stale.
- The audit's P2 recommendation of a BKT/Elo `user_node_mastery` graph (`:175-176`) has never been triaged.

Recommendation: treat F1's table as the instrument. Rows per user and per day, and F14 records per week, become the measured inputs for the F5 and F8 triggers. Record in `choices.md` that the BKT/Elo graph is superseded by F8, F10 and F13. Correct the engine's header so it says the engine serves the flashcard mastery panel only.

Proposed verdict: **ACT NOW (P1)**. This is documentation and counts, not features.

## Triage summary and recommended first wave

| ID  | Finding                                                                      | Proposed verdict                                                                               |
| --- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| F1  | localStorage progress can be evicted and stays in one browser                | ACT NOW (P1)                                                                                   |
| F2  | Whole-blob writes lose concurrent edits; use row-per-node guarded upsert     | ACT NOW (P1)                                                                                   |
| F3  | Title-derived ids orphan progress; add invariant test, freeze ids, alias map | ACT NOW (P0)                                                                                   |
| F4  | Import can misattribute or double-run; user-scoped, DO NOTHING, marker       | ACT NOW (P1)                                                                                   |
| F5  | Chapter-roadmap store is user-less and timestamp-less                        | SCALE-GATED: ≥25 users with chapter keys or ≥3 loss reports                                    |
| F6  | Anonymous server progress and anon-to-account merge                          | REJECT                                                                                         |
| F7  | CRDT / sync engine / real-time                                               | SCALE-GATED: >2,000 active multi-device users                                                  |
| F8  | FSRS node badges have almost no data                                         | SCALE-GATED: ≥100 users with ≥10 node-linked reviewed cards (30 days) and calibrated retention |
| F9  | Cards lack a node link                                                       | ACT NOW (P1)                                                                                   |
| F10 | Composite `masteryScore` as a roadmap signal                                 | REJECT                                                                                         |
| F11 | FSRS version/decay drift                                                     | ACT NOW (P1)                                                                                   |
| F12 | Decay colours, percentages, demotion on the map                              | REJECT                                                                                         |
| F13 | Credit or decay spread along edges                                           | REJECT                                                                                         |
| F14 | Provisional diagnosis record, anchor node only                               | ACT NOW (P1)                                                                                   |
| F15 | Quiz or diagnose outcomes written into FSRS state                            | REJECT                                                                                         |
| F16 | Node actions drop ids, so /diagnose can land on the wrong roadmap            | ACT NOW (P0), fast path                                                                        |
| F17 | Server-built, delimited roadmap context with no answer keys                  | ACT NOW (P1)                                                                                   |
| F18 | Context goes in the user turn, not the system prefix                         | ACT NOW (P1)                                                                                   |
| F19 | Building or LLM-generating a prerequisite graph                              | REJECT                                                                                         |
| F20 | Completion stays labeled self-reported                                       | ACT NOW (P1)                                                                                   |
| F21 | Always-on progress injection                                                 | REJECT                                                                                         |
| F22 | Use table counts as trigger instruments; fix the engine's trail              | ACT NOW (P1)                                                                                   |

Build the first wave in dependency order, with a verification gate between steps:

| Order | Build                                                                                                                                                                                                                      | Resolves             | Gate before next                                                     |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------- |
| 1     | Pass `{roadmapId, nodeId}` from node actions and validate them into the /diagnose anchor                                                                                                                                   | F16                  | Clicking DevOps → Git anchors on the DevOps node in a test           |
| 2     | CI invariant (page-tree ids ⊆ concept index, checkpoint allow-list) + documented id freeze and alias map                                                                                                                   | F3                   | Test fails on a simulated title rename                               |
| 3     | `roadmap_node_progress` row-per-node table (TEXT `user_id`, RLS on, service-role only), single-node guarded upsert, GET per roadmap, client hydration with local fallback, `storage` listener, one-time user-scoped import | F1, F2, F4, F20, F22 | Two-device concurrent toggle test and a double-import test both pass |
| 4     | Server-written provisional diagnosis columns on the anchor row                                                                                                                                                             | F14                  | Verdict persists across conversations; status unchanged              |
| 5     | Optional `roadmapId`/`nodeId` on new cards from catalog tool output or the clicked node; pin the FSRS model version                                                                                                        | F9, F11              | Contract tests; parity test runs in CI                               |
| 6     | `<roadmap_context>` user-turn block for anchored turns, plus a with/without rubric eval                                                                                                                                    | F17, F18, F21        | Eval shows no regression; cache-hit rate unchanged                   |

Explicitly do not build:

- any "due for review" or decay badge, mastery percentage, or colour gradient on roadmap nodes (F8, F12)
- the composite `masteryScore` on roadmaps (F10)
- any credit propagation across nodes or generated prerequisite graph (F13, F19)
- FSRS ratings from chat, quiz or diagnose outcomes (F15)
- BKT/Elo `user_node_mastery` models
- anonymous server progress (F6)
- CRDTs or sync-engine dependencies (F7)
- chapter-roadmap sync (F5)
- a nanoid id migration
- always-on progress injection (F21)

## Conclusion

The question was framed as one plan with three parts. The evidence splits it into two plans with very different risk. The storage and context parts fix defects that are already happening: progress that can be evicted, tutor prompts with no ids, and /diagnose anchors that can land on the wrong roadmap. Mature, boring patterns solve them: per-node guarded upserts, server-resolved ids, and a delimited context block. The mastery part is an attempt to _display_ a model's beliefs about memory. Every shipped product with real data, from Duolingo's tree to Khan's missions, has moved away from displaying exactly that kind of signal, and Sara currently has the data of one user. The decisive point is not that FSRS is wrong. It is that a correct per-card model, averaged onto hand-authored roadmap nodes and painted on a map, measures card prompts and not understanding of a topic, and learners respond to it by chasing the meter.

The useful reframing for the team is that wave 1 is also how mastery becomes testable. F9's node links and F14's diagnosis records accumulate the exact evidence that F8's trigger needs. The table counts from F22 then turn "should we show decay?" from a matter of taste into a threshold someone can check. If the gate ever opens, the precedent to copy is Duolingo's quiet crack on completed skills, fed by a single review queue, not ALEKS's shrinking pie. Two things remain unknown: how much roadmap progress currently sits in users' browsers, and how many FSRS users exist after the 2026-12-22 study-loop wave. The import report from step 3 will answer the first in its first week of production.
