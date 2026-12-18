# LearnHarness Next — Architectural Choices

## 1. Strict Learner-Safe Contracts (`.strict()` Zod Schemas)

All three new modes follow the same server-side projection pattern established by `/teaching`, `/practice`, `/flashcards`, and `/coding`:

- Full server records (`DebugLabChallenge`, `TeachbackSessionState`, `SqlChallenge`) are stored server-side and never serialized into SSE `done` events or persisted message metadata.
- Learner-facing schemas (`SanitizedDebugLabChallengeSchema`, `LearnerTeachbackStateSchema`, `SanitizedSqlChallengeSchema`) use `.strict()` so accidental leakage of `referenceFix`, `rootCause`, `rubric`, `plantedMisconception`, `referenceSql`, or `expectedResult` fails schema validation immediately.

## 2. `/debug` Reuses `codingRunner.ts` & `coding_challenge_sessions`

- `debugLabTools.ts` delegates execution of learner patches and hidden regression tests to `codingRunner.ts` (avoiding duplicate sandbox execution logic).
- Persistence reuses `coding_challenge_sessions` (via `codingChallengePersistence.ts` or namespaced conversation keys like `debug:<conversationId>`) so no new database migration is required while keeping `/coding` and `/debug` sessions cleanly separated.
- `lookup_roadmap_node` from `knowledgeGroundingTools.ts` is exposed alongside the debug lab tools so challenges can ground themselves in roadmap concepts.

## 3. `/teachback` Models `teachingPractice` + 3-Turn Probe Cap

- `teachbackTools.ts` maintains per-conversation server-held state (`TeachbackSessionStore`) with a generated rubric (3–4 invariants + 1 planted misconception).
- The model plays a curious junior engineer holding the planted misconception and probes up to `TEACHBACK_MAX_TURNS = 3` turns before emitting a structured `TeachbackVerdict` via `emit_teachback_verdict`.
- `lookup_roadmap_node` is included in the `/teachback` toolset for concept grounding.

## 4. `/sql` Sandboxed In-Memory SQLite Runner

- `sqlRunner.ts` creates a fresh in-memory `better-sqlite3` database per execution, seeds it with the challenge's `schemaSql`, switches to read-only mode (`PRAGMA query_only = ON`), and runs the learner's query with:
  - Multi-statement rejection (strips comments/string literals before checking for `;` separating multiple statements).
  - Read-only statement allowlist (`SELECT`, `WITH`, `EXPLAIN`, `VALUES`), blocking DDL/DML/PRAGMA/ATTACH/DETACH/VACUUM.
  - Row cap (`SQL_LAB_MAX_ROWS = 200`, fetching `maxRows + 1` to detect truncation accurately).
  - Statement timeout guard (`SQL_LAB_DEFAULT_TIMEOUT_MS = 2000` via wall-clock deadline + row iteration check / `better-sqlite3` timeout).
- Result-set grading compares column names (case-insensitive) and normalized row values against the server-held expected result computed from `referenceSql`, supporting both order-sensitive and order-insensitive comparison.

## 5. Parallel Isolated Git Worktrees + Single Integration Pass

- `T2` (`/debug`), `T3` (`/teachback`), and `T4` (`/sql`) execute simultaneously in separate git worktrees branched from Phase 0 (`T1`), with strictly disjoint write scopes and zero edits to shared hotspots.
- `T5` merges the three branches into `main`, removes the temporary worktrees, and wires all shared backend and frontend hotspots in a single sequential pass.
