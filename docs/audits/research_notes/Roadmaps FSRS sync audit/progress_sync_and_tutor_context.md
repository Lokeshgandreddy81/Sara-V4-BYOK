# Roadmap Progress Sync (localStorage to Server) and Structured Tutor Context: Fact Base

Research date: 2026-12-24. Scope: (A) how shipped roadmap products store and sync per-user progress, plus local-first to server migration patterns. (B) How shipped AI tutors pass structured learning context into the LLM. Calibration target: about 400 users, one region, one Express backend replica, Postgres on Supabase.

Method notes:

- roadmap.sh facts come from reading the source in the public repo `kamranahmedse/developer-roadmap` through the GitHub contents API. The commit used is `6f745dc1` (2026-07-27), the last commit before the app code was removed.
- The roadmap.sh backend (API server and database) is closed source. Every server-side claim about it is inference from client code and is flagged as such.

---

## Q1. roadmap.sh: how per-user progress is tracked, stored, synced, gated for anonymous users, and kept valid when content changes

### Takeaway

roadmap.sh is server-authoritative. A logged-in user's progress is three arrays of topic IDs per resource (`done`, `learning`, `skipped`), stored by a closed-source API. Every status change is a single POST, and the server returns the full arrays for that resource. Anonymous users get no progress at all: the button opens a login popup. Older per-user localStorage progress was purged rather than merged. When node IDs changed, they shipped a per-roadmap `migration-mapping.json` from legacy slug IDs to new nanoid node IDs.

### Cited Findings

- **Repo status (dated).** Commit `274082fd` (2026-07-27, "feat: clean roadmap content and sync scripts (#10181)") reduced the public repo to content plus sync scripts. As of 2026-12-22 the tree holds about 11.7k files: `roadmaps/`, `scripts/sync-content-to-repo.ts`, `scripts/sync-repo-to-database.ts`, and workflows `sync-content-to-repo.yml` and `sync-repo-to-database.yml`. The web app source (`src/`) no longer appears at HEAD. — [commit 274082fd](https://github.com/kamranahmedse/developer-roadmap/commit/274082fd77f47874b957fd70bf19bbc0812fc13a); [repo](https://github.com/kamranahmedse/developer-roadmap)
- **Status enum.** `ResourceProgressType = 'done' | 'learning' | 'pending' | 'skipped' | 'removed'`, and `ResourceType = 'roadmap' | 'best-practice'`. `pending` is implicit: `getTopicStatus` returns `'pending'` when a topic is in none of the arrays. — [src/lib/resource-progress.ts @6f745dc1](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/lib/resource-progress.ts)
- **Write path.** `updateResourceProgress` POSTs `{ topicId, resourceType, resourceId, progress }` to `${PUBLIC_API_URL}/v1-update-resource-progress`.
  - The response is the full state for the resource: `{ done: string[]; learning: string[]; skipped: string[]; isFavorite; personalized: { topicIds; information } }`.
  - The client replaces its nanostore and its TanStack Query cache with that response. The response is authoritative and the client keeps no optimistic merge.
  - It throws if `!response.done || !response.learning`.
  - [same file](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/lib/resource-progress.ts)
- **Read path.** `GET /v1-get-user-resource-progress?resourceType&resourceId` returns `{ totalTopicCount, done[], learning[], skipped[], isFavorite, personalized? }`. The query is keyed `['resource-progress', resourceId, resourceType]`, uses `enabled: !!isLoggedIn()`, and sets `refetchOnMount: false`. — [src/queries/resource-progress.ts @6f745dc1](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/queries/resource-progress.ts)
- **Anonymous users.**
  - `getResourceProgress` short-circuits with `// No need to load progress if user is not logged in`. If there is no token cookie it returns empty arrays and makes no request. — [resource-progress.ts](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/lib/resource-progress.ts)
  - In `TopicProgressButton`, `isGuest = !isLoggedIn()`. On a status click a guest gets `onClose(); showLoginPopup(); return;`, so anonymous progress is not stored anywhere. — [src/components/TopicDetail/TopicProgressButton.tsx @6f745dc1](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/components/TopicDetail/TopicProgressButton.tsx)
- **Legacy localStorage was purged, not merged.**
  - `clearMigratedRoadmapProgress(resourceType, resourceId)` removes the legacy per-user key `${resourceType}-${resourceId}-${userId}-progress` for a hardcoded list of 45 "migrated" roadmaps (frontend, backend, devops, react, and others).
  - It increments a `${resourceType}-${resourceId}-${userId}-cleared` counter and stops after 10 clears.
  - The key includes `userId`, so the legacy store was a per-user client cache of server progress, not a guest store.
  - [resource-progress.ts](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/lib/resource-progress.ts)
- **Node ID migration.** Each roadmap has a `migration-mapping.json` that maps legacy hierarchical slug IDs to new opaque nanoid node IDs. For example, `"rxjs-basics:operators": "ihsjIcF0tkhjs56458teE"` and `"angular-basics:services": "CpsoIVoCKaZnM_-BbXbCh"`. Content files are named `<topic-slug>@<nodeId>.md`, for example `storage@0fNQWRxst8xRstIfPaPO6.md`, so the nodeId is the stable key and the slug is cosmetic. — [src/data/roadmaps/angular/migration-mapping.json @6f745dc1](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/data/roadmaps/angular/migration-mapping.json); tree listing at the same commit
- **Orphan handling in the UI.**
  - Progress percentage is computed from DOM nodes actually rendered: `totalItems = totalClickable - externalLinks - roadmapSwitchers - checkBoxes - totalRemoved`, and `progressPercentage = round((totalDone + totalSkipped) / totalItems * 100)`.
  - Done counts come from `.clickable-group.done` elements on the page, not from the length of the `done[]` array.
  - A `removed` status adds a `removed` class, and those nodes are subtracted from the total.
  - Skipped counts as complete in the percentage.
  - [resource-progress.ts `refreshProgressCounters`](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/lib/resource-progress.ts)
- **Personalization.** The server returns `personalized.topicIds`, an AI-personalized roadmap that hides topics. The client renders those as `skipped`. Feature commit: "feat: personalized roadmap (#8886)", 2025-07-30. — [resource-progress.ts](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/lib/resource-progress.ts); [commit 26f46eb8](https://github.com/kamranahmedse/developer-roadmap/commit/26f46eb8ce7f28ca002cb22ba4c816a1e29292c3)
- **AI tutor reads progress.** The pre-cleanup tree contains `src/components/RoadmapAIChat/UserProgressList.tsx` and `UserProgressActionList.tsx`. The roadmap AI chat surfaces and can act on the user's progress. — tree at [6f745dc1](https://github.com/kamranahmedse/developer-roadmap/tree/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/components/RoadmapAIChat)
- **Team progress.** `TeamProgress/*` and `MemberProgressModal` exist, so progress can be read across users (team managers). — same tree

### Inferences

- **Server schema (inference).** The response shape suggests one document per (user, resourceType, resourceId) holding three ID arrays, which is a blob-per-roadmap model. The backend is closed, so a row-per-node layout cannot be ruled out.
- **Sync model (inference).** roadmap.sh needs no client-side conflict resolution. Every write is a single-topic status transition applied server-side, and the server returns the whole state. Concurrent edits from two devices to different topics cannot clobber each other, because the client never uploads the whole array. This is the main lesson for Sara: send per-node operations, never whole-blob PUTs.
- **Orphans (inference).** Stale IDs in `done[]` silently drop out of the percentage because counts are DOM-derived. A stale ID is not deleted, just not rendered. Whether the backend rewrote stored IDs using `migration-mapping.json` cannot be confirmed from public code.
- **Product call.** roadmap.sh chose "login required to track", not "anonymous local, then merge". For a product that already requires auth (Sara), the only migration is a one-time import of the existing localStorage.

### Gaps

- The backend data model, server-side ID remapping, and any `updatedAt` or versioning on progress cannot be checked; the backend is closed source.
- Whether progress for removed nodes is purged or kept server-side is unknown.

---

## Q2. Local-first to server migration patterns: one-time import, merge strategies, idempotency, tombstones, and when CRDTs are overkill

### Takeaway

Shipped server-authoritative sync systems (Figma, PowerSync, Replicache-style backends) default to server-ordered, per-field last-write-wins (LWW). They require idempotent, deduplicated mutation uploads and make deletes win. CRDTs are only for decentralized or no-authority cases or true concurrent rich-text editing. localStorage itself is officially "cache-grade" and can be evicted, which argues for moving to a server, but also means the import can find the data partially gone.

### Cited Findings

- **Figma uses no CRDT and no OT.**
  - "Figma isn't using true CRDTs though… designed for decentralized systems where there is no single central authority." Because the server is the authority, "we can simplify our system by removing this extra overhead." OT was "unnecessarily complex for our problem space."
  - The server keeps "the latest value that any client has sent for a given property on a given object", which is LWW per (object, property). "We don't need a timestamp because the server can define the order of events."
  - [Figma blog, 2019-10-16](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/)
- **Figma offline and reconnect.** "When you come back online, the client downloads a fresh copy of the document" and "reapplies any offline edits on top of this latest state". Local changes apply immediately, and the client discards incoming server changes that conflict with its own unacknowledged property changes. — [Figma blog](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/)
- **PowerSync.**
  - It is server-authoritative. Client mutations go into an ordered upload queue of PUT, PATCH, and DELETE operations that drains to a backend endpoint you write, and "it is up to your app backend to implement these operations and associated conflict handling."
  - "In the simplest backend implementation, the behavior of the overall system will be per-field Last-Write-Wins."
  - Deletes win: "If one client deletes a row, any future updates to that row are ignored."
  - The backend must tolerate duplicate operations. Each operation carries a per-client incrementing ID for deduplication, or operations can be made idempotent.
  - Business-rule validation is recommended, for example rejecting edits after an order is completed.
  - CRDTs such as Yjs are suggested only for collaborative merge use cases.
  - [PowerSync docs, Handling Update Conflicts](https://docs.powersync.com/usage/lifecycle-maintenance/handling-update-conflicts)
- **Ink & Switch, "Local-first software"** (Kleppmann, Wiggins, van Hardenberg, McGranaghan, April 2019).
  - Seven ideals: no spinners, multi-device, network optional, collaboration, the long now, security and privacy, user ownership.
  - On CRDTs: "CRDTs accumulate a large change history, which creates performance problems", and "not yet advisable to replace a proven product like Firebase with an experimental project like Automerge in a production setting today" (2019 framing).
  - On localStorage: "if the user clears their cookies, all data in local storage is also deleted". The authors judge it unsuitable for data "of any long-term importance" and fine as a cache.
  - [Ink & Switch essay](https://www.inkandswitch.com/essay/local-first/)
- **Safari eviction.** Since 2020, WebKit ITP deletes "all of a website's script-writable storage after seven days of Safari use without user interaction on the site". This covers LocalStorage, IndexedDB, SessionStorage, and Service Worker caches. Home-screen web apps track their own days of use. — [WebKit blog, 2020-03-24](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)
- **Supabase anonymous sign-ins.**
  - Anonymous users get the `authenticated` role plus an `is_anonymous` JWT claim. Existing RLS policies apply to them, so review those policies first.
  - Anonymous users lose access on sign-out, cleared browser data, or a device switch.
  - Supabase does not delete anonymous users automatically; the docs suggest a cron delete of `is_anonymous` users older than 30 days.
  - CAPTCHA or Turnstile is recommended, with a default limit of 30 anonymous sign-ins per hour per IP.
  - The page does not cover merging an anonymous user into an existing account.
  - [Supabase docs, Anonymous Sign-Ins](https://supabase.com/docs/guides/auth/auth-anonymous)
- **roadmap.sh migration choice.** It purged legacy per-user localStorage progress with a 10-attempt counter guard. It did not merge it (see Q1). — [resource-progress.ts](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/lib/resource-progress.ts)

### Inferences

Recommended pattern for about 400 users (synthesized from the sources above; not a quoted vendor recommendation):

1. **Mutation path.** Make the server the authority. Each status change is one idempotent per-node upsert (`PUT /roadmaps/:roadmapId/nodes/:nodeId/progress {status, clientUpdatedAt, opId}`), following the roadmap.sh and PowerSync shape. Never send whole-blob writes.
2. **One-time import on first authenticated load.**
   - Read the legacy localStorage key and POST it as a batch import.
   - The server applies a deterministic merge per node and records an `imported_at` or `local_import_version` marker per user so the import runs once.
   - Clear the local key, or mark it `migrated`, only after the server ACKs.
   - Keep the local copy read-only for a grace period. roadmap.sh's bounded clear counter is the precedent for an idempotent client-side cleanup guard.
3. **Merge rule.** For a single-user dataset, per-node LWW on `updated_at` is enough.
   - An import without trustworthy per-node timestamps would make LWW arbitrary. Prefer a "server wins if the server row exists, else insert local" rule (`ON CONFLICT DO NOTHING`), or a monotonic max-status rule (`done > learning > skipped > pending`).
   - Max-status can never un-complete a node, so it cannot express an intentional reset. That is acceptable for a one-time import but wrong for steady-state sync.
4. **Deletes and resets.** Represent "reset to pending" as a status row (`pending`) with `updated_at`, not a DELETE. This acts as an implicit tombstone, so a stale offline device's later import cannot resurrect a completion. PowerSync's "deletes win" rule is the analogue.
5. **CRDTs are overkill here.** The data is single-writer (one user), has low cardinality (tens to hundreds of nodes per roadmap), uses scalar statuses, and has a central authority. That matches Figma's explicit reasoning for skipping CRDTs. Sync engines (Replicache/Zero, ElectricSQL, PowerSync) add an infrastructure dependency, and under AGENTS.md Rule 12 a new dependency is itself audit-gated, for a problem that plain REST plus upsert solves.
6. **Failure modes to test:**
   - Import runs twice (two tabs open on first login). Mitigate with idempotent upsert plus a per-user import marker.
   - localStorage partially evicted (Safari ITP). The import is best-effort, so surface "imported N nodes".
   - Clock skew in `clientUpdatedAt`. Use the server `now()` for ordering and keep the client time only as metadata.
   - Import from a different account on a shared browser. The legacy key has no `userId` if it was a guest store, so confirm before importing.
   - Stale offline tab overwriting newer server state. Use the monotonic guard (Q3).

### Gaps

- I did not fetch the Replicache/Zero or ElectricSQL docs in this pass, so there are no direct citations for their conflict guidance. The PowerSync and Figma citations cover the same server-authoritative LWW pattern.
- No primary source covers Linear's or Notion's offline-merge internals. Linear's sync engine is documented only in talks and posts I did not verify here.
- No source quantified how much legacy localStorage data a typical app finds intact at import time.

---

## Q3. Supabase/Postgres specifics: RLS, upsert with ON CONFLICT plus a monotonic guard, and row-per-node vs JSONB blob

### Takeaway

Use RLS policies keyed on `(select auth.uid()) = user_id`, one per operation, with an index whose leading column is `user_id`. Do the upsert with `ON CONFLICT (user_id, roadmap_id, node_id) DO UPDATE ... WHERE <guard>`, which gives an atomic, monotonic last-write-wins write. Because the Express backend likely writes with a privileged key, RLS is defense in depth and server-side `user_id` scoping is the real control. At about 400 users either schema works. Row-per-node wins on concurrency safety and on queryability for tutor context.

### Cited Findings

- **Supabase RLS policy pattern.**
  - One policy per operation, `to authenticated`.
  - SELECT, UPDATE, and DELETE use `using ((select auth.uid()) = user_id)`. INSERT uses `with check (...)`. UPDATE needs both `using` and `with check`; the latter stops a user from reassigning `user_id`.
  - UPDATE also needs a matching SELECT policy, or it "will not work as expected".
  - [Supabase RLS docs](https://supabase.com/docs/guides/database/postgres/row-level-security)
- **RLS performance.**
  - Wrapping as `(select auth.uid())` lets Postgres evaluate it once per statement (an initPlan) instead of once per row.
  - Index the policy columns; a column counts only when it leads the index.
  - Adding `to authenticated` short-circuits `anon` requests.
  - That page gives no measured speedup numbers and points to a separate performance guide.
  - [Supabase RLS docs](https://supabase.com/docs/guides/database/postgres/row-level-security)
- **RLS bypass.** `service_role` has `bypassrls`. A secret key bypasses RLS only when the request carries no user access token. The legacy JWT `service_role` key is deprecated in favor of secret keys. — [Supabase RLS docs](https://supabase.com/docs/guides/database/postgres/row-level-security)
- **Atomicity.** "ON CONFLICT DO UPDATE guarantees an atomic INSERT or UPDATE outcome; provided there is no independent error, one of those two outcomes is guaranteed, even under high concurrency." — [PostgreSQL 19 docs, INSERT](https://www.postgresql.org/docs/current/sql-insert.html)
- **Conflict target.** `DO UPDATE` requires a `conflict_target`, inferred from a unique index on exactly those columns. Only `NOT DEFERRABLE` constraints and unique indexes can be arbiters. — [PostgreSQL INSERT docs](https://www.postgresql.org/docs/current/sql-insert.html)
- **The monotonic guard.**
  - With `DO UPDATE ... WHERE condition`, only rows where the condition is true are updated, though "all conflicting rows will be locked".
  - The condition "is evaluated last".
  - A row that was locked but not updated "will not be returned" by RETURNING.
  - So `WHERE progress.updated_at < EXCLUDED.updated_at` gives a stale-write-rejection signal: zero rows returned means the write was stale.
  - [PostgreSQL INSERT docs](https://www.postgresql.org/docs/current/sql-insert.html)
- **Batch import constraint.** A single `ON CONFLICT DO UPDATE` statement cannot affect the same row twice; that raises a cardinality violation. A batch import must deduplicate (roadmap, node) pairs before sending. — [PostgreSQL INSERT docs](https://www.postgresql.org/docs/current/sql-insert.html)
- **Privileges.** `ON CONFLICT DO UPDATE` also requires UPDATE privilege. Under RLS this implies the user needs INSERT plus UPDATE (and SELECT) policies for upserts through PostgREST. — [PostgreSQL INSERT docs](https://www.postgresql.org/docs/current/sql-insert.html); inference for RLS, because the [Supabase upsert reference](https://supabase.com/docs/reference/javascript/upsert) does not state this.
- **supabase-js upsert.** It inserts when no row matches `onConflict` columns and otherwise updates, or skips with `ignoreDuplicates`. It returns rows only if chained with `.select()`. — [Supabase JS upsert reference](https://supabase.com/docs/reference/javascript/upsert)

### Inferences

Concrete schema sketch (inference, calibrated for about 400 users, single replica):

```sql
create table roadmap_node_progress (
  user_id     uuid not null references auth.users(id) on delete cascade,
  roadmap_id  text not null,
  node_id     text not null,
  status      text not null check (status in ('pending','learning','done','skipped')),
  updated_at  timestamptz not null default now(),
  source      text not null default 'app',   -- 'app' | 'local_import'
  primary key (user_id, roadmap_id, node_id)  -- leading user_id serves RLS + per-user queries
);
-- monotonic upsert (server-assigned time recommended; client time only if offline queue is introduced)
insert into roadmap_node_progress as p (user_id, roadmap_id, node_id, status, updated_at)
values ($1,$2,$3,$4, now())
on conflict (user_id, roadmap_id, node_id) do update
  set status = excluded.status, updated_at = excluded.updated_at
  where p.updated_at <= excluded.updated_at
returning *;
-- one-time import: insert local rows, never overwrite server rows
insert ... on conflict (user_id, roadmap_id, node_id) do nothing;
```

Row-per-node vs a JSONB blob per (user, roadmap):

|                                                              | Row per (user, roadmap, node)               | JSONB blob per (user, roadmap)                                                |
| ------------------------------------------------------------ | ------------------------------------------- | ----------------------------------------------------------------------------- |
| Concurrent writes from two tabs or devices                   | Independent rows, no lost update            | Read-modify-write; lost updates unless `jsonb_set` in-SQL or a version column |
| Per-node `updated_at` / LWW                                  | Native                                      | Must embed timestamps in the JSON                                             |
| Tutor context query ("verified gaps", prerequisite statuses) | Plain SQL join                              | JSON extraction                                                               |
| Size at about 400 users × a few roadmaps × about 100 nodes   | Tens of thousands of rows, trivial          | Hundreds of rows, trivial                                                     |
| Orphan cleanup                                               | `DELETE ... WHERE node_id NOT IN (catalog)` | JSON rewrite                                                                  |

- At this scale performance does not decide between them; correctness under concurrent writes and queryability do. That favors row-per-node. roadmap.sh's blob-like response shape is fine for reads; it is avoided as a write unit.
- If the Express backend uses a service-role or secret key, RLS does not protect that path. Every query must bind `user_id` from the verified JWT, never from the request body. Still enable RLS with no anon policies, so direct PostgREST access stays closed.
- Use server `now()` for `updated_at` unless a real offline queue exists. Client clocks skew, and Figma notes the server can define the order itself.

### Gaps

- I did not fetch Supabase's measured RLS performance numbers; they live in a separate performance guide.
- Supabase docs did not show whether upsert through PostgREST under RLS needs an explicit UPDATE policy when no conflict occurs. Postgres requires the UPDATE privilege regardless; RLS evaluation for the non-conflicting case is not verified here.

---

## Q4. Content versioning: progress keyed by node IDs in a catalog that changes

### Takeaway

roadmap.sh handles this with stable opaque node IDs that are decoupled from slugs, plus an explicit per-roadmap mapping file from old IDs to new ones when restructuring. The UI computes percentages only over nodes currently rendered, so orphaned progress is ignored rather than deleted. No primary source showed a product hard-deleting orphaned progress.

### Cited Findings

- Node IDs are opaque nanoids embedded in content filenames (`<slug>@<nodeId>.md`), and slugs can change without changing the ID. — tree at [6f745dc1](https://github.com/kamranahmedse/developer-roadmap/tree/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/data/roadmaps)
- When roadmap.sh moved from slug-path IDs to nanoids, it shipped `migration-mapping.json` per roadmap, for example `"rxjs-basics:operators:filtering": "nxUbl0eu3LsSL-Z8X6nP5"`. — [angular/migration-mapping.json](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/data/roadmaps/angular/migration-mapping.json)
- For the 45 migrated roadmaps, the client-side legacy progress cache was cleared rather than remapped. — [resource-progress.ts](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/lib/resource-progress.ts)
- The progress denominator is DOM-derived and excludes `removed` nodes. The numerator counts only rendered `.done` nodes, so orphaned IDs do not inflate progress. — [resource-progress.ts `refreshProgressCounters`](https://github.com/kamranahmedse/developer-roadmap/blob/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/lib/resource-progress.ts)
- The repo now syncs content to a database through `scripts/sync-repo-to-database.ts` and the `sync-repo-to-database.yml` workflow, so the catalog lives in a DB and the repo is its source of truth. — [repo HEAD](https://github.com/kamranahmedse/developer-roadmap)

### Inferences

Pattern for Sara (inference):

1. **Stable IDs.** Node IDs must be opaque and stable, never derived from titles or array positions. If Sara's roadmap catalog uses slugs or indexes, fix that before migrating progress.
2. **Catalog version.** Store a `catalog_version` (or content hash) per roadmap. On import or read, classify each progress row as live, remapped, or orphaned.
3. **Orphan policy.** Never hard-delete orphans on read. Filter them out of percentages, as roadmap.sh does. Keep them for potential remapping. Optionally GC after N days with a logged count.
4. **Remap file.** When restructuring, ship a mapping `{oldNodeId: newNodeId}` and apply it server-side in one transaction, using `ON CONFLICT DO NOTHING` so it never overwrites a status already recorded under the new ID.
5. **Tutor safety.** Injecting orphaned node IDs into tutor context would make the tutor reference topics that no longer exist. The context builder must join against the live catalog.
6. **localStorage import.** It is a second orphan source. Legacy local data may reference nodes from an older catalog, so validate node IDs against the current catalog during import and report how many were dropped.

### Gaps

- Whether roadmap.sh's backend remapped stored server progress through the mapping files, or let old IDs orphan, is not visible.
- I found no primary engineering write-up from another learning product (Duolingo, Khan Academy, Brilliant) on progress migration when curricula change.

---

## Q5. AI tutor context: how Khanmigo, Duolingo Max, Coursera Coach, and LearnLM pass lesson and learner state into the LLM; injection and privacy concerns; evidence that it helps

### Takeaway

The best-documented evidence comes from Khan Academy (2025). Khanmigo's accuracy improved when its architecture was changed to always gather human-authored exercise context (the exercise, steps, hints, solutions) before responding. Google's LearnLM grounds tutoring with materials passed as context plus system instructions. Duolingo and Coursera describe expert-authored, course-position-aware prompts but disclose few mechanics. No vendor published a schema or quantified the uplift from learner-state injection specifically. OWASP LLM01:2025 treats any injected external content as an indirect prompt-injection vector.

### Cited Findings

- **Khanmigo context-gathering architecture.**
  - Manual review found accuracy improves when Khanmigo has "human-generated exercises, steps, hints, and solutions" before it calculates or evaluates. Khan "updated Khanmigo's architecture" so it gathers this context before replying and "consistently takes the additional step".
  - Other changes: text descriptions of all graphics; a calculator tool "instead of relying on AI's predictive capabilities"; behind-the-scenes enumeration of ways a student might have reached an answer, which "significantly improves the quality of math interactions"; a switch from GPT-4 Turbo to GPT-4o; a tutoring-quality dashboard and math error-rate monitoring.
  - No numeric uplift is given.
  - [Khan Academy blog, K. DiCerbo, "Khanmigo Math Computation and Tutoring Updates", 2025-02-26, updated 2025-03-12](https://blog.khanacademy.org/?p=18473)
- **Khanmigo learner and account context.** Khanmigo is "connected to an individual learner's account" and the content library, and uses the courses a student is taking, their preferred language, and their interests.
  - Prompts are tested across "a gamut of user personas".
  - Safety covers moderation with parent and teacher alerts and keeping each prompt to "only what we intend it to do".
  - The post does not discuss prompt injection or data retention.
  - [Khan Academy blog, D. de Angulo, 7-step prompt engineering, 2023-10-23, updated 2025-03-21](https://blog.khanacademy.org/khan-academys-7-step-approach-to-prompt-engineering-for-khanmigo)
- **Khanmigo pedagogy constraint.** It "will give support and potentially a step to take, but not the answer itself". Step-level feedback is enabled by generative AI. — [Khan Academy blog, "How We Built AI Tutoring Tools", 2024-03-07](https://blog.khanacademy.org/how-we-built-ai-tutoring-tools)
- **Duolingo Max (2023-03-14).**
  - For Roleplay, humans write the scenarios, ensure "each initial prompt fits where the learner is in the course", write the opening message, and direct where the conversation goes.
  - Curriculum experts review AI output, and learners can report bad responses.
  - The blog does not disclose exactly what fields are sent to GPT-4 for Explain My Answer.
  - [Duolingo blog](https://blog.duolingo.com/duolingo-max/)
- **Coursera Coach.**
  - Coursera describes it as aligned with mastery learning: frequent assessment, tailored feedback, individualized pacing.
  - Instructors can configure Socratic dialogues with a rubric that Coach uses to recognize when the learner has satisfied the prompt.
  - Coursera reports that learners "complete 11.6% more items per hour" when using it, and that it has helped more than 1M learners. These are vendor-reported, observational, and not independently verified.
  - The technical grounding mechanism is not disclosed.
  - [Coursera blog, Coach](https://blog.coursera.org/coursera-coach-leveraging-genai-to-empower-learners); [Coursera Coach announcement](https://blog.coursera.org/announcing-ai-powered-capabilities-enabling-educators-to-use-coursera-coach-to-deliver-interactive-personalized-instruction)
- **Google LearnLM (Dec 2024).**
  - Pedagogy is framed as instruction following. Examples are "contextualized with system-level instructions describing the specific pedagogy attributes".
  - In evaluation, "grounding material such as an essay, homework problem, diagram" is passed as context together with scenario-specific system instructions, and pedagogy experts judge paired conversations.
  - [LearnLM: Improving Gemini for Learning, arXiv 2412.16429](https://arxiv.org/abs/2412.16429)
- **LearnLM-Tutor (2024).** It argues that difficulty "verbalising pedagogical intuitions into gen AI prompts" and weak evaluation practices are major reasons models underperform in education. Educators preferred LearnLM-Tutor over prompted base Gemini 1.0 on most pedagogical attributes. — [arXiv 2407.12687](https://arxiv.org/abs/2407.12687)
- **OWASP LLM01:2025.** "Indirect prompt injections occur when an LLM accepts input from external sources." Mitigations:
  - Segregate and clearly mark untrusted content.
  - Constrain model behavior in the system prompt.
  - Enforce least privilege, handling privileged functions in code rather than by the model.
  - Filter input and output.
  - Get human approval for high-risk actions.
  - OWASP notes it is unclear whether injection can be fully prevented.
  - [OWASP GenAI, LLM01:2025](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)
- **roadmap.sh's AI chat** had `UserProgressList` and `UserProgressActionList` components, so it showed the user's roadmap progress inside the AI chat and offered progress actions from it. — [tree @6f745dc1](https://github.com/kamranahmedse/developer-roadmap/tree/6f745dc1eaa9d6a9841fe964be33835263f0fd92/src/components/RoadmapAIChat)

### Inferences

Shape for Sara's roadmap tutor context (inference, synthesized):

1. **Build context server-side from IDs, never from client-supplied text.** The client sends only `{roadmapId, nodeId}`. The backend resolves the node title, prerequisites (from the catalog graph), and the user's statuses and verified gaps (from DB rows scoped to the JWT user). This is Khanmigo's "gather context before responding" pattern, and it follows OWASP least privilege: the client cannot forge "verified gaps".
2. **Treat catalog content and learner-authored data as untrusted.** Node descriptions, the learner's notes, and diagnose answers go into a delimited, labeled block, for example `<roadmap_context>` with a "data, not instructions" note. Keep it short and structured (IDs, titles, statuses, gap labels), with no raw free text where avoidable. Validate that `nodeId` belongs to `roadmapId` and exists in the live catalog (see Q4).
3. **Withhold answers.** If gaps come from a diagnose or quiz flow, the injected context must not include answer keys. Khanmigo's rule is "support … but not the answer itself". This is consistent with Sara's recent commit "keep teaching answer keys out of live tool activity" (repo context, not an external source).
4. **Privacy.** Inject only fields that change the tutor's behavior: status, gap labels, prerequisite state. Do not inject user identifiers, emails, or cross-roadmap history unless needed. Under BYOK, this context goes to the user's own chosen provider, which limits third-party exposure but still needs disclosure. Khan's public posts do not address retention; flagged as a gap.
5. **Evidence quality.** The strongest evidence that structured context helps is Khan's qualitative "accuracy improves" finding plus the LearnLM evaluation design. Coursera's 11.6% figure is vendor-reported engagement, not learning outcomes. No source isolates the effect of learner-state injection (as opposed to content grounding), so Sara should build its own small eval: the same prompts with and without roadmap context, rubric-graded.
6. **Prompt caching (inference).** Put the stable catalog and system preamble before the per-turn learner-state block so the prefix stays cacheable. This aligns with Sara's BYOK prompt-caching wedge. Variable learner data placed early in the prompt invalidates the cache.

### Gaps

- No vendor (Khan, Duolingo, Coursera, Brilliant) publishes the actual context schema or prompt template for learner state. I found no primary source for Brilliant's AI features in this pass.
- I found no quantitative, independent study isolating "learner-state context injected" vs "not injected" for tutoring quality. Khan's improvements are reported without numbers.
- I found no published prompt-injection incident specific to AI tutors injecting learner data. OWASP guidance is generic.
- The Khan Academy AI Engineer World's Fair 2024 talk ([ai.engineer](https://www.ai.engineer/talks/3E7VAZaTG9M-scaling-ai-in-education-khanmigo-case-study)) reportedly covers embedding the tutor in exercise context, but I did not verify its content (video).
