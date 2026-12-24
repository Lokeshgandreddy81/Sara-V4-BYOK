# Choices — Roadmaps × FSRS-6 Sync (Rule 12 Triage)

Linked audit: [2026-12-24-roadmaps-fsrs-sync.md](../../docs/audits/2026-12-24-roadmaps-fsrs-sync.md)
(raw notes: [research_notes/Roadmaps FSRS sync audit/](../../docs/audits/research_notes/Roadmaps%20FSRS%20sync%20audit/)).

Owner for every entry: coordinator. Date: 2026-12-24.

The headline call: **sync progress and pass node ids; do not ship FSRS mastery or decay badges on
the map.** Internal proof: roadmap progress is browser-only in two incompatible stores, node actions
drop `roadmapId`/`nodeId`, cards have no node link, and prod FSRS usage was 1 session / 1 user on
2026-12-22. External proof: Duolingo removed visible skill decay in 2022 after measuring
meter-chasing; ALEKS/Math Academy credit across graphs only with purpose-built weights and 15–30 item
diagnostics, which Sara does not have.

## Triage

| ID  | Finding                                                                     | Verdict                     | Rationale & evidence                                                                                                                                                                                                                                                                                                                                               |
| --- | --------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| F1  | Progress is `localStorage`-only: evicted by Safari after 7 days, one device | **ACT NOW (P1)**            | Real data-loss defect (WebKit 7-day eviction; `roadmapProgressStore.ts:43,69-72`). Catalog roadmaps only; local copy stays as offline cache. Same shape as the approved Chapter Chat sync (`specs/main-chat-hybrid-rag/choices.md` F4).                                                                                                                            |
| F2  | Whole-blob upload loses concurrent edits                                    | **ACT NOW (P1)**            | Binding constraint on F1: one row per `(user_id, roadmap_id, node_id)`, per-node guarded upsert (`WHERE updated_at <= excluded.updated_at`), server clock, resets stored as `todo` rows. roadmap.sh, Figma and PowerSync all use per-item server-authoritative last-write-wins. Deliberately **does not** copy the Chapter Chat blob repository.                   |
| F3  | Title-derived node ids orphan progress on a rename                          | **ACT NOW (P0)**            | Hard precondition for any server row. CI invariant test (page-tree ids ⊆ concept index, explicit `checkpoint:*` allowlist), ids declared frozen, a checked-in alias map applied on rename. The nanoid rewrite of 13,881 nodes is **REJECT** for now: measured ids have zero duplicates and match exactly.                                                          |
| F4  | One-time import can misattribute or double-run                              | **ACT NOW (P1)**            | Ships with F1. Import only keys scoped to the signed-in uid, `ON CONFLICT DO NOTHING` (server wins), de-duplicate before the batch (Postgres cardinality error), per-user marker, local copy kept until the server acks, report imported/skipped counts. Never auto-import `anonymous` or chapter keys.                                                            |
| F5  | Chapter-PDF roadmaps use a user-less, timestamp-less store                  | **SCALE-GATED (DEFER)**     | Trigger: **≥25 distinct users** report chapter-roadmap keys during import, **or ≥3** user reports of lost chapter-roadmap progress. The import counts these keys (never uploads them) so the trigger is measurable. Respects `specs/roadmap-learning-plan` "no second progress system".                                                                            |
| F6  | Server progress for anonymous users / anon→account merge                    | **REJECT / KILL**           | Adds an RLS weak point (Supabase anon users get the `authenticated` role) for users of an app that already requires sign-in for chat. roadmap.sh shows guests a login prompt instead.                                                                                                                                                                              |
| F7  | CRDT / sync engine / real-time multi-device                                 | **SCALE-GATED (DEFER)**     | Single writer, scalar statuses, server authority: REST + guarded upsert suffices (Figma rejected CRDTs for this shape). Reuses Sara's existing trigger: **>2,000 active multi-device users**. A sync-engine dependency would need its own audit.                                                                                                                   |
| F8  | FSRS-derived node badges                                                    | **SCALE-GATED (DEFER)**     | No signal to show (1 prod FSRS user; defaults beat optimized only where data is thin). Trigger: **≥100 users each with ≥10 node-linked cards reviewed in the trailing 30 days**, **and** measured true retention within ±5 points of desired retention. If it opens: a quiet marker on completed nodes only, never removing completion (Duolingo crack semantics). |
| F9  | Cards cannot be attributed to a node                                        | **ACT NOW (P1)**            | Only path to ever meeting F8. Optional `roadmapId`/`nodeId` on cards, populated only from the catalog tool's own JSON or the clicked node action, validated against the index. No migration (cards live in `state_json`).                                                                                                                                          |
| F10 | Composite `masteryScore` as a roadmap signal                                | **REJECT / KILL**           | Unsourced weights, averages S, scores new cards as 0 (`fsrsMasteryEngine.ts:79-192`); Anki's own mean-R sits ~94.7% at 90% DR, so a 0.9 bar lights everything. Stays a flashcard-panel heuristic only.                                                                                                                                                             |
| F11 | FSRS model version can drift                                                | **ACT NOW (P1), amended**   | Pin the model in one constant; derive decay from the active weights, not the `-0.1542` literal. **Amendment:** the audit's "run the parity test in CI" is not achievable — CI has no `learnharness` checkout either (that is why `a9d5c144` made it skippable). Instead, commit a golden `rate()` fixture so a drift check runs everywhere (C5).                   |
| F12 | Decay colours, mastery %, demotion on the map                               | **REJECT / KILL**           | Duolingo HLR: practice −7.3% from gold-keeping, distrust of noisy decay, then removal of cracks (2022). ALEKS concedes lost-topic frustration. No source shows per-node decay badges help learning. Review stays in the single `Due (N)` pill (FSRS triage F5).                                                                                                    |
| F13 | Credit/decay propagated along roadmap edges                                 | **REJECT / KILL**           | Math Academy propagates only along a separate expert-weighted encompassing graph and warns prerequisites ≠ encompassings. Sara has no such graph. Node state comes only from evidence linked to that node.                                                                                                                                                         |
| F14 | /diagnose verdict is routing evidence, not mastery                          | **ACT NOW (P1)**            | 2 checks vs ALEKS 15–29 and Math Academy's "conditionally completed". Server-only provisional record on the **anchor node only** (`diagnosed_at`, `diagnosis_gap`, `diagnosis_next_step`); never changes `status`, never credits neighbours, shown as "checked {date} · gap: …".                                                                                   |
| F15 | Quiz / diagnose outcomes written into FSRS card state                       | **REJECT / KILL**           | Corrupts S/D and any future optimizer (FSRS triage F7). Anki logs manual entries separately. FSRS state changes only through real card reviews.                                                                                                                                                                                                                    |
| F16 | Node actions drop ids; /diagnose can anchor to the wrong roadmap            | **ACT NOW (P0), fast path** | Confirmed bug (`ChatWindow.tsx:6942-6957, 7488-7509` send `/diagnose ${nodeTitle}`; diagnoser keeps `matchedNodes[0]` of a title search across 95 roadmaps). Rule 12 fast path: bug fix. Precondition for F14 and F17.                                                                                                                                             |
| F17 | Roadmap context must be server-built, delimited, key-free                   | **ACT NOW (P1)**            | Client sends ids only; server builds a `<roadmap_context>` data block (titles, stage, earlier/later node titles, this node's status + provisional gap), joined against the live index, no learner notes, no answer keys (OWASP LLM01; the `57976597` leak). Khanmigo reports accuracy gains from always gathering exercise context.                                |
| F18 | Learner state in the system prompt breaks prompt caching                    | **ACT NOW (P1)**            | Constraint on F17: the block rides the current user turn after the stable system prefix and tools. Verify cache-hit rate with existing `gen_ai.*` telemetry before/after.                                                                                                                                                                                          |
| F19 | Building or LLM-generating a prerequisite graph                             | **REJECT / KILL**           | The catalog has stage order only (`knowledgeGroundingTools.ts:27`). A generated graph over 13,881 nodes is a plausible-looking liability. Context says "earlier nodes in this roadmap", labelled exactly so.                                                                                                                                                       |
| F20 | Completion is self-reported                                                 | **ACT NOW (P1)**            | Invariant, naming only: `status` is learner-declared (the tutor quiz's `correctIndex` reaches the client). Only server-held evidence (F14 records, FSRS reviews) may be called checked/verified.                                                                                                                                                                   |
| F21 | Always-on progress injection into chat                                      | **REJECT / KILL**           | No measured uplift anywhere; grows tokens and provider exposure. F17 context only on node-tied turns (node actions, roadmap panels, /diagnose), with a with/without rubric eval in its DoD.                                                                                                                                                                        |
| F22 | Demand unmeasured; mastery engine has no audit trail                        | **ACT NOW (P1)**            | The F1 table is the instrument for F5/F8 triggers (documented count queries). Correct `fsrsMasteryEngine.ts` header to "flashcard mastery panel only". Records that the 2026-12-20 audit's untriaged P2 BKT/Elo `user_node_mastery` is **superseded** by F8, F10, F13.                                                                                             |

## Design decisions

### C1 — Progress storage lives in the chat domain, next to Chapter Chat

**Decision:** `RoadmapNodeProgressRepository` sits in `backend/src/domains/chat/repositories/`, with
routes in `chat.routes.ts` under `/chat/roadmaps/...`.

**Why:** validation needs the concept index (`chat/application/knowledgeGroundingSnapshot`), and the
F14 write happens inside the chat domain's /diagnose verdict path. A new `roadmaps` domain would
add two cross-domain edges that `check:backend-domain-boundaries` would flag, for no isolation gain.

**Rejected:** a new `backend/src/domains/roadmaps/` domain — revisit only if roadmap features grow
beyond progress + diagnosis.

### C2 — Row per node, server clock, `todo` rows instead of deletes (F2)

**Decision:** table `roadmap_node_progress (user_id TEXT, roadmap_id TEXT, node_id TEXT, status
TEXT CHECK in (todo,in_progress,completed,skipped), updated_at BIGINT, client_updated_at BIGINT NULL,
diagnosed_at BIGINT NULL, diagnosis_gap TEXT NULL, diagnosis_next_step TEXT NULL, PRIMARY KEY
(user_id, roadmap_id, node_id))`. Writes: `ON CONFLICT DO UPDATE ... WHERE
roadmap_node_progress.updated_at <= excluded.updated_at`, with `updated_at` from the server clock.
RLS, grants and policy copy `20261224000000_chapter_chat_threads.sql`; `user_id` always from the
verified token.

**Why:** per-node atomic writes are the shipped pattern (roadmap.sh, Figma, PowerSync); the guard
returns zero rows on a stale write; `todo` rows stop a stale device resurrecting a completion. BIGINT
ms matches the Chapter Chat table.

### C3 — The client endpoint can never write diagnosis columns (F14, F20)

**Decision:** `PUT /chat/roadmaps/:roadmapId/nodes/:nodeId` accepts `status` only. The diagnosis
columns are written solely by the backend when `recordReadinessVerdict` succeeds, upserting a `todo`
row if none exists and leaving an existing `status` untouched.

**Why:** keeps the only "checked" evidence server-held, so F20's naming invariant is enforceable.

### C4 — Ids travel as a structured request field (F16)

**Decision:** `ChatRequest` gains optional `roadmapAnchor: { roadmapId, nodeId }`. Node actions send
it with the slash command; the backend validates it against the index and seeds the /diagnose anchor
directly, falling back to `lookup_roadmap_node` only when absent or invalid. The same field later
selects F17 context.

**Why:** one validated field serves F16 and F17; ids never travel inside prompt text the model could
paraphrase.

### C5 — Golden vectors instead of a sibling-repo dependency (F11 amendment)

**Decision:** commit a JSON fixture of FSRS-6 `rate()` outputs (all 4 ratings × all states, fixed
timestamps) and assert the scheduler against it in every run. The fixture is generated from Sara's
own scheduler at the pinned version — which the live-reference test proved bit-identical to
`learnharness/plugins/flashcards/src/scheduler.cjs` while that checkout existed — and is
regenerated against learnharness whenever a checkout is available. The live-reference test stays
as that optional cross-check.

**Why:** the only way a drift check runs in CI and fresh clones. Honest limit: on a machine without
learnharness the fixture locks current behaviour (a regression guard), it does not re-prove parity.
