/**
 * The roadmap progress repository against a real Postgres, through the production adapter
 * (placeholder rewriting, rowCount, transactions) and the shipped migration, RLS policy included.
 *
 * Runs only when TEST_POSTGRES_URL points at a disposable database (CI's `postgres-rls-rag` job sets
 * it); it drops and recreates the table. Everywhere else it is skipped, and the SQLite suite in
 * roadmapNodeProgressRepository.test.ts covers the same behaviour.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { after, before, beforeEach, describe, test } from "node:test";
import pg from "pg";
import { createPostgresDatabaseClient } from "../../../platform/database/databaseClient.js";
import {
  IMPORT_ROWS_PER_STATEMENT,
  RoadmapNodeProgressRepository,
  type RoadmapProgressImportEntry,
} from "./roadmapNodeProgressRepository.js";

const url = process.env["TEST_POSTGRES_URL"]?.trim();
const MIGRATION = fileURLToPath(
  new URL(
    "../../../../../supabase/migrations/20261225000000_roadmap_node_progress.sql",
    import.meta.url
  )
);
// auth.uid() is a uuid in Supabase, so RLS can only be exercised with uuid user ids.
const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

/** The parts of Supabase the migration relies on, created only where missing. */
const SUPABASE_STUB = `
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $$;
  DO $$
  DECLARE role_name text;
  BEGIN
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
        EXECUTE format('CREATE ROLE %I NOLOGIN', role_name);
      END IF;
    END LOOP;
  END $$;
  GRANT USAGE ON SCHEMA public, auth TO authenticated;
`;

describe(
  "roadmap progress on Postgres",
  { skip: url ? false : "set TEST_POSTGRES_URL to run against a disposable Postgres" },
  () => {
    let pool: pg.Pool;
    let repo: RoadmapNodeProgressRepository;

    before(async () => {
      // A local, disposable test database: no TLS, unlike the production pool.
      pool = new pg.Pool({ connectionString: url, max: 4 });
      await pool.query(SUPABASE_STUB);
      await pool.query("DROP TABLE IF EXISTS public.roadmap_node_progress");
      await pool.query(readFileSync(MIGRATION, "utf8"));
      // Applying the migration twice must be harmless (IF NOT EXISTS / DROP POLICY IF EXISTS).
      await pool.query(readFileSync(MIGRATION, "utf8"));
      repo = new RoadmapNodeProgressRepository(createPostgresDatabaseClient(pool), "postgres");
    });

    beforeEach(async () => {
      await pool.query("TRUNCATE public.roadmap_node_progress");
    });

    after(async () => {
      await pool?.end();
    });

    test("a stale status write reports stale and changes nothing", async () => {
      await repo.setStatus(USER_A, "frontend", "git", "completed", { nowMs: 2_000 });

      const stale = await repo.setStatus(USER_A, "frontend", "git", "todo", { nowMs: 1_000 });
      assert.equal(stale.result, "stale");
      assert.equal(stale.node.status, "completed");
      assert.equal(stale.node.updatedAt, 2_000, "BIGINT comes back as a number");

      const fresh = await repo.setStatus(USER_A, "frontend", "git", "todo", {
        nowMs: 3_000,
        clientUpdatedAt: 2_900,
      });
      assert.equal(fresh.result, "applied");
      assert.equal(fresh.node.status, "todo");
      assert.equal(fresh.node.updatedAt, 3_000);
    });

    test("an equal-time write still applies, so a retry of the same change is not lost", async () => {
      await repo.setStatus(USER_A, "frontend", "git", "in_progress", { nowMs: 5_000 });
      const retry = await repo.setStatus(USER_A, "frontend", "git", "completed", { nowMs: 5_000 });
      assert.equal(retry.result, "applied");
      assert.equal(retry.node.status, "completed");
    });

    test("a large import inserts in chunks, keeps server rows and counts exactly", async () => {
      await repo.setStatus(USER_A, "frontend", "node-7", "todo", { nowMs: 1_000 });
      await repo.setStatus(USER_A, "frontend", "node-400", "completed", { nowMs: 1_000 });

      const total = IMPORT_ROWS_PER_STATEMENT * 3 + 10;
      const entries: RoadmapProgressImportEntry[] = Array.from({ length: total }, (_, index) => ({
        roadmapId: "frontend",
        nodeId: `node-${index}`,
        status: index === 3 ? "completed" : "in_progress",
        clientUpdatedAt: 10,
      }));
      // A later copy of node-3 with a newer client time wins over the first.
      entries.push({
        roadmapId: "frontend",
        nodeId: "node-3",
        status: "skipped",
        clientUpdatedAt: 20,
      });

      const result = await repo.importStatuses(USER_A, entries, 9_000);
      assert.equal(result.imported, total - 2, "only rows actually inserted are counted");
      assert.equal(result.skipped, entries.length - result.imported);

      const rows = await repo.list(USER_A, "frontend");
      assert.equal(rows.length, total);
      const byId = new Map(rows.map((row) => [row.nodeId, row]));
      assert.equal(byId.get("node-7")?.status, "todo", "an existing reset is kept");
      assert.equal(byId.get("node-400")?.status, "completed", "an existing row is kept");
      assert.equal(byId.get("node-3")?.status, "skipped", "the newer duplicate won");
      assert.equal(byId.get(`node-${total - 1}`)?.updatedAt, 9_000);
    });

    test("an import that fails partway leaves nothing behind", async () => {
      const entries = Array.from({ length: IMPORT_ROWS_PER_STATEMENT + 5 }, (_, index) => ({
        roadmapId: "frontend",
        nodeId: `node-${index}`,
        status: "completed" as const,
      }));
      // The second statement violates the status CHECK constraint.
      entries[IMPORT_ROWS_PER_STATEMENT + 2] = {
        ...entries[IMPORT_ROWS_PER_STATEMENT + 2]!,
        status: "finished" as unknown as "completed",
      };

      await assert.rejects(repo.importStatuses(USER_A, entries, 9_000));
      assert.deepEqual(await repo.list(USER_A, "frontend"), []);

      // The pool connection is clean again after the rollback.
      const retry = await repo.importStatuses(USER_A, entries.slice(0, 3), 9_500);
      assert.equal(retry.imported, 3);
    });

    test("a diagnosis never changes status or the write guard", async () => {
      await repo.setStatus(USER_A, "frontend", "git", "completed", { nowMs: 4_000 });
      const node = await repo.recordDiagnosis(
        USER_A,
        "frontend",
        "git",
        { gap: "rebasing", nextStep: "practise interactive rebase" },
        8_000
      );
      assert.equal(node.status, "completed");
      assert.equal(node.updatedAt, 4_000);
      assert.equal(node.diagnosedAt, 8_000);
      assert.equal(node.diagnosisGap, "rebasing");

      const fresh = await repo.recordDiagnosis(USER_A, "frontend", "css", { gap: "grid" }, 8_000);
      assert.equal(fresh.status, "todo", "a diagnosis on an untouched node creates a todo row");
      assert.equal(fresh.diagnosisNextStep, undefined);
    });

    test("row-level security limits a signed-in role to its own rows", async () => {
      await repo.setStatus(USER_A, "frontend", "git", "completed", { nowMs: 1_000 });
      await repo.setStatus(USER_B, "frontend", "git", "in_progress", { nowMs: 1_000 });

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        // The migration revokes direct access; grant it here only to prove the policy alone holds.
        await client.query(
          "GRANT SELECT, INSERT, UPDATE ON public.roadmap_node_progress TO authenticated"
        );
        await client.query("SET LOCAL ROLE authenticated");
        await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [USER_A]);

        const visible = await client.query<{ user_id: string }>(
          "SELECT user_id FROM public.roadmap_node_progress"
        );
        assert.deepEqual(
          visible.rows.map((row) => row.user_id),
          [USER_A]
        );

        await assert.rejects(
          client.query(
            `INSERT INTO public.roadmap_node_progress (user_id, roadmap_id, node_id, status, updated_at)
             VALUES ($1, 'frontend', 'css', 'completed', 1)`,
            [USER_B]
          ),
          /row-level security/
        );
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    });

    test("without the test grant, anon and authenticated cannot read the table at all", async () => {
      for (const role of ["anon", "authenticated"]) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query(`SET LOCAL ROLE ${role}`);
          await assert.rejects(
            client.query("SELECT 1 FROM public.roadmap_node_progress"),
            /permission denied/
          );
        } finally {
          await client.query("ROLLBACK");
          client.release();
        }
      }
    });
  }
);
