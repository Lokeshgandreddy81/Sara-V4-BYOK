import assert from "node:assert/strict";
import test from "node:test";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { DocumentChunkRepository } from "../../../platform/rag/documentChunkRepository.js";
import {
  UserMemoryRepository,
  cosineSimilarity,
  embedTextToVector,
  rankByBm25,
  rankHybridRrf,
  tokenizeForBm25,
} from "./userMemoryRepository.js";
import {
  executeMemoryDelete,
  executeMemorySave,
  executeMemorySearch,
  executeSearchProjectKnowledge,
} from "../application/memoryTools.js";
import {
  captureAutoMemoriesForTurn,
  extractDurableMemoriesFromMessage,
} from "../application/autoMemoryExtractor.js";

test("tokenizeForBm25 normalizes tokens and removes stopwords", () => {
  const tokens = tokenizeForBm25("The TypeScript 5.8 compiler with strict-mode is fast!");
  assert.ok(tokens.includes("typescript"));
  assert.ok(tokens.includes("5.8"));
  assert.ok(tokens.includes("compiler"));
  assert.ok(tokens.includes("strict-mode"));
  assert.ok(!tokens.includes("the"));
  assert.ok(!tokens.includes("is"));
});

test("UserMemoryRepository supports owner-scoped CRUD, dedup, and BM25 search", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new UserMemoryRepository(db);

    const savedA = await repo.save("user-alice", {
      category: "preference",
      content: "Always use pnpm and strict TypeScript in backend repositories.",
      tags: ["typescript", "pnpm"],
      sourceConversationId: "conv-1",
    });
    assert.ok(savedA.id.startsWith("mem_"));
    assert.equal(savedA.category, "preference");

    // Case-insensitive dedup merges tags instead of creating a duplicate row
    const deduped = await repo.save("user-alice", {
      category: "workflow",
      content: "always use pnpm and strict typescript in backend repositories.",
      tags: ["backend"],
    });
    assert.equal(deduped.id, savedA.id);
    assert.equal(deduped.category, "workflow");
    assert.deepEqual(deduped.tags.sort(), ["backend", "pnpm", "typescript"]);

    await repo.save("user-alice", {
      category: "project",
      content: "Sara v4 uses SQLite WAL mode with per-user tenant isolation.",
      tags: ["sara", "sqlite"],
    });

    // Another user's memory must never leak into Alice's list, search, or delete
    const bobMem = await repo.save("user-bob", {
      category: "fact",
      content: "Bob uses PostgreSQL with TypeScript and pnpm.",
      tags: ["postgres"],
    });

    assert.equal((await repo.list("user-alice")).length, 2);
    assert.equal((await repo.list("user-bob")).length, 1);

    const hits = await repo.search("user-alice", "SQLite tenant isolation");
    assert.equal(hits.length, 1);
    assert.match(hits[0]!.content, /SQLite WAL mode/);
    assert.ok(hits[0]!.score > 0);

    // Owner isolation on delete (IDOR check)
    assert.equal(await repo.delete("user-alice", bobMem.id), false);
    assert.equal((await repo.list("user-bob")).length, 1);
    assert.equal(await repo.delete("user-alice", savedA.id), true);
    assert.equal((await repo.list("user-alice")).length, 1);
  } finally {
    db.close();
  }
});

test("UserMemoryRepository.searchProjectAndChatKnowledge retrieves across memories, projects, and past chats with tenant isolation", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new UserMemoryRepository(db);
    const now = Date.now();

    await repo.save("user-1", {
      category: "project",
      content: "Use Okapi BM25 ranking for cross-conversation retrieval in Sara.",
      tags: ["bm25", "rag"],
    });

    // Seed project snapshot for user-1 and user-2
    db.prepare(
      `INSERT INTO project_snapshots (user_id, project_id, payload_json, updated_at)
       VALUES (?, ?, ?, ?)`
    ).run(
      "user-1",
      "proj-alpha",
      JSON.stringify({
        name: "Sara Architecture",
        description: "Multi-agent BYOK workspace",
        instructions: "Keep domain boundaries clean.",
        files: [
          {
            id: "f1",
            name: "retrieval-spec.md",
            content:
              "Okapi BM25 scores documents with k1=1.5 and b=0.75 across project files and conversation history.",
          },
        ],
      }),
      now
    );

    db.prepare(
      `INSERT INTO project_snapshots (user_id, project_id, payload_json, updated_at)
       VALUES (?, ?, ?, ?)`
    ).run(
      "user-2",
      "proj-secret",
      JSON.stringify({
        name: "Secret Project",
        files: [{ id: "f2", name: "secret.md", content: "Okapi BM25 confidential user-2 data" }],
      }),
      now
    );

    // Seed past conversation and current conversation for user-1
    db.prepare(
      `INSERT INTO conversations (id, user_id, title, model, is_archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`
    ).run("conv-past", "user-1", "Retrieval Design", "claude-opus-5.5", now - 10_000, now - 10_000);
    db.prepare(
      `INSERT INTO chat_messages (id, conversation_id, user_id, sequence, role, content, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      "msg-1",
      "conv-past",
      "user-1",
      0,
      "assistant",
      "We decided to rank project_snapshots and chat_messages using Okapi BM25.",
      now - 9_000
    );

    db.prepare(
      `INSERT INTO conversations (id, user_id, title, model, is_archived, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`
    ).run("conv-current", "user-1", "Current Chat", "claude-opus-5.5", now, now);
    db.prepare(
      `INSERT INTO chat_messages (id, conversation_id, user_id, sequence, role, content, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      "msg-current",
      "conv-current",
      "user-1",
      0,
      "user",
      "Okapi BM25 current turn text that should be excluded.",
      now
    );

    const hits = await repo.searchProjectAndChatKnowledge("user-1", "Okapi BM25 project files", {
      excludeConversationId: "conv-current",
      limit: 10,
    });

    const sourceTypes = new Set(hits.map((h) => h.sourceType));
    assert.ok(sourceTypes.has("memory"), "expected memory hit");
    assert.ok(sourceTypes.has("project_file"), "expected project_file hit");
    assert.ok(sourceTypes.has("past_chat"), "expected past_chat hit");
    assert.ok(
      hits.every((h) => h.conversationId !== "conv-current"),
      "current conversation should be excluded"
    );
    assert.ok(
      hits.every((h) => !h.snippet.includes("confidential user-2")),
      "other user's project files must never leak"
    );
  } finally {
    db.close();
  }
});

test("a book in a project leaves room for memories and past chats", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new UserMemoryRepository(db);
    await repo.save("user-1", {
      category: "preference",
      content: "The exam about price elasticity is on 14 May.",
      tags: ["exam"],
    });
    await new DocumentChunkRepository(db).upsertDocumentChunks("user-1", {
      documentId: "book",
      documentTitle: "Economics.pdf",
      projectId: "economics",
      chunks: Array.from({ length: 30 }, (_, i) => ({
        chunkIndex: i,
        pageNumber: i + 1,
        content: `Price elasticity, part ${i + 1}: what the exam expects about elasticity of demand.`,
      })),
    });
    const hits = await repo.searchProjectAndChatKnowledge("user-1", "exam about price elasticity", {
      limit: 5,
    });
    assert.deepEqual(
      new Set(hits.map(({ sourceType }) => sourceType)),
      new Set(["memory", "project_file"])
    );
  } finally {
    db.close();
  }
});

test("memoryTools executors round-trip save, search, project knowledge search, and delete", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repository = new UserMemoryRepository(db);
    const ctx = { userId: "user-tools", conversationId: "conv-live", repository };

    const saveRes = await executeMemorySave(
      { content: "Prefer concise bullet summaries for daily briefings.", category: "preference" },
      ctx
    );
    assert.equal(saveRes.isError, undefined);
    const savedParsed = JSON.parse(saveRes.content) as { saved: boolean; id: string };
    assert.equal(savedParsed.saved, true);
    assert.ok(savedParsed.id);

    const searchRes = await executeMemorySearch({ query: "daily briefings" }, ctx);
    assert.equal(searchRes.isError, undefined);
    const searchParsed = JSON.parse(searchRes.content) as { count: number };
    assert.equal(searchParsed.count, 1);

    const knowledgeRes = await executeSearchProjectKnowledge(
      { query: "concise bullet summaries" },
      ctx
    );
    assert.equal(knowledgeRes.isError, undefined);
    const knowledgeParsed = JSON.parse(knowledgeRes.content) as { count: number };
    assert.equal(knowledgeParsed.count, 1);

    const deleteRes = await executeMemoryDelete({ id: savedParsed.id }, ctx);
    assert.equal(deleteRes.isError, undefined);
    const deleteParsed = JSON.parse(deleteRes.content) as { deleted: boolean };
    assert.equal(deleteParsed.deleted, true);

    // Unauthenticated call fails cleanly
    const anonRes = await executeMemorySave(
      { content: "should fail" },
      { userId: null, repository }
    );
    assert.equal(anonRes.isError, true);
  } finally {
    db.close();
  }
});

test("rankByBm25 ranks more relevant documents higher", () => {
  const ranked = rankByBm25("kubernetes ingress tls", [
    { item: "unrelated", tokens: tokenizeForBm25("python pandas dataframe"), recency: 100 },
    { item: "partial", tokens: tokenizeForBm25("kubernetes pod logs"), recency: 200 },
    {
      item: "exact",
      tokens: tokenizeForBm25("kubernetes ingress controller with tls certificates"),
      recency: 50,
    },
  ]);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0]!.item, "exact");
  assert.equal(ranked[1]!.item, "partial");
});

test("rankHybridRrf retrieves conceptual paraphrases via dense vector similarity even with zero exact keyword overlap", () => {
  const vecA = embedTextToVector("monthly spending cap and billing quota");
  const vecB = embedTextToVector("USD budget limit for API costs");
  const vecC = embedTextToVector("gardening tomatoes in spring soil");
  assert.ok(
    cosineSimilarity(vecA, vecB) > cosineSimilarity(vecA, vecC),
    "semantically related concepts should have higher cosine similarity"
  );

  const ranked = rankHybridRrf("monthly spending cap", [
    {
      item: "unrelated",
      text: "gardening tomatoes in spring soil",
      tokens: tokenizeForBm25("gardening tomatoes in spring soil"),
      recency: 200,
    },
    {
      item: "paraphrase",
      text: "Configure USD budget limit for API billing",
      tokens: tokenizeForBm25("Configure USD budget limit for API billing"),
      recency: 100,
    },
  ]);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0]!.item, "paraphrase");
  assert.equal(ranked[0]!.bm25Score, 0);
  assert.ok(ranked[0]!.semanticScore > 0.22);
  assert.ok(ranked[0]!.score > 0);
});

test("UserMemoryRepository supports pinned memory ordering, search boost, and auto-capture settings", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new UserMemoryRepository(db);
    assert.equal((await repo.getSettings("user-pin")).autoCaptureEnabled, true);
    const disabled = await repo.setSettings("user-pin", { autoCaptureEnabled: false });
    assert.equal(disabled.autoCaptureEnabled, false);
    assert.equal((await repo.getSettings("user-pin")).autoCaptureEnabled, false);

    const first = await repo.save("user-pin", {
      category: "preference",
      content: "Prefer concise TypeScript code reviews.",
      tags: ["typescript"],
    });
    const second = await repo.save("user-pin", {
      category: "preference",
      content: "Prefer concise TypeScript code formatting.",
      tags: ["typescript"],
    });

    const pinned = await repo.togglePin("user-pin", first.id, true);
    assert.equal(pinned?.isPinned, true);
    const listed = await repo.list("user-pin");
    assert.equal(listed[0]?.id, first.id);
    assert.equal(listed[0]?.isPinned, true);
    assert.equal(listed[1]?.id, second.id);
  } finally {
    db.close();
  }
});

test("autoMemoryExtractor captures durable user preferences, skips secrets/questions, and respects opt-out", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new UserMemoryRepository(db);

    assert.equal(extractDurableMemoriesFromMessage("Do I prefer pnpm or npm?").length, 0);
    assert.equal(
      extractDurableMemoriesFromMessage("My API key is sk-proj-1234567890abcdefghij123456").length,
      0
    );

    const saved = await captureAutoMemoriesForTurn(
      "user-auto",
      "Please always use TypeScript strict mode in our Sara-V4-BYOK repo. I'm working on the Wave 5 memory engine.",
      "conv-auto",
      repo
    );
    assert.ok(saved.length >= 1);
    assert.equal(saved[0]?.source, "auto");

    await repo.setSettings("user-auto", { autoCaptureEnabled: false });
    const skipped = await captureAutoMemoriesForTurn(
      "user-auto",
      "I prefer dark mode and concise bullet lists for all architecture briefs.",
      "conv-auto-2",
      repo
    );
    assert.equal(skipped.length, 0);
  } finally {
    db.close();
  }
});

test("UserMemoryRepository detects conflicting memories and bulk-clears only unpinned auto-captured memories", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new UserMemoryRepository(db);

    const prefA = await repo.save("user-hygiene", {
      category: "preference",
      content: "Always use pnpm package manager for TypeScript monorepos.",
      tags: ["pnpm"],
      source: "manual",
    });
    const prefB = await repo.save("user-hygiene", {
      category: "preference",
      content: "Never use pnpm package manager for TypeScript monorepos.",
      tags: ["pnpm"],
      source: "auto",
    });
    const pinnedAuto = await repo.save("user-hygiene", {
      category: "project",
      content: "Sara-V4-BYOK keeps strict backend domain boundaries.",
      source: "auto",
      isPinned: true,
    });

    const conflicts = await repo.findConflicts("user-hygiene");
    assert.equal(conflicts.length, 1);
    const pairIds = new Set([conflicts[0]?.memoryAId, conflicts[0]?.memoryBId]);
    assert.ok(pairIds.has(prefA.id));
    assert.ok(pairIds.has(prefB.id));

    const deletedCount = await repo.clearAutoCapturedUnpinned("user-hygiene");
    assert.equal(deletedCount, 1);

    const remainingIds = new Set((await repo.list("user-hygiene")).map((m) => m.id));
    assert.ok(remainingIds.has(prefA.id), "manual memory must remain");
    assert.ok(remainingIds.has(pinnedAuto.id), "pinned auto memory must remain");
    assert.ok(!remainingIds.has(prefB.id), "unpinned auto memory should be cleared");
    assert.equal((await repo.findConflicts("user-hygiene")).length, 0);

    // Verify bulkAction("delete") archives into user_memory_trash for restore/undo parity
    const bulkRes = await repo.bulkAction("user-hygiene", [prefA.id], "delete");
    assert.equal(bulkRes.affected, 1);
    const trash = await repo.listTrash("user-hygiene");
    assert.equal(trash.length, 1);
    assert.equal(trash[0]?.id, prefA.id);
    const restored = await repo.restore("user-hygiene", prefA.id);
    assert.equal(restored?.id, prefA.id);
    assert.equal((await repo.listTrash("user-hygiene")).length, 0);
  } finally {
    db.close();
  }
});

test("UserMemoryRepository coerces Postgres string BIGINT/integer columns to numbers and booleans", async () => {
  const createdAt = "1700000000000";
  const updatedAt = "1700000005000";
  const deletedAt = "1700000010000";
  const pgDouble = {
    prepare: (sql: string) => ({
      all: async () => {
        if (sql.includes("FROM user_memory_trash")) {
          return [
            {
              id: "mem_pg_2",
              user_id: "u-pg",
              category: "fact",
              content: "Trashed memory",
              tags_json: '["pg"]',
              is_pinned: "0",
              source: "manual",
              source_conversation_id: null,
              created_at: createdAt,
              updated_at: updatedAt,
              deleted_at: deletedAt,
            },
          ];
        }
        return [
          {
            id: "mem_pg_1",
            user_id: "u-pg",
            category: "preference",
            content: "Pinned postgres memory",
            tags_json: '["postgres"]',
            is_pinned: "1",
            source: "manual",
            source_conversation_id: null,
            created_at: createdAt,
            updated_at: updatedAt,
          },
        ];
      },
      get: async () => undefined,
      run: async () => ({ changes: 1 }),
    }),
    all: async () => [],
    get: async () => undefined,
    run: async () => ({ changes: 1 }),
    transaction: (op: unknown) => Object.assign(async () => op, { immediate: async () => op }),
  } as unknown as import("../../../platform/database/databaseClient.js").DatabaseClient;

  // Use client.all directly via wrapper matching DatabaseClient
  const client = {
    ...pgDouble,
    all: async (sql: string) => pgDouble.prepare(sql).all(),
  } as unknown as import("../../../platform/database/databaseClient.js").DatabaseClient;

  const repo = new UserMemoryRepository(client);
  const memories = await repo.list("u-pg");
  assert.equal(memories[0]?.isPinned, true);
  assert.equal(memories[0]?.createdAt, 1700000000000);
  assert.equal(typeof memories[0]?.createdAt, "number");

  const trash = await repo.listTrash("u-pg");
  assert.equal(trash[0]?.isPinned, false);
  assert.equal(trash[0]?.deletedAt, 1700000010000);
  assert.equal(typeof trash[0]?.deletedAt, "number");
});
