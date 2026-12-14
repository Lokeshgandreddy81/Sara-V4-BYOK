import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import {
  buildForkTitle,
  ConversationRepository,
  escapeLikePattern,
  extractSearchSnippet,
} from "./conversationRepository.js";
import { openChatDatabase, closeChatDatabase } from "../../../platform/database/chatDatabase.js";
import { resetDatabaseClientForTests } from "../../../platform/database/databaseClient.js";

beforeEach(() => {
  resetDatabaseClientForTests();
  openChatDatabase(":memory:");
});

afterEach(() => {
  closeChatDatabase();
  resetDatabaseClientForTests();
});

test("ConversationRepository: lifecycle, CRUD, message appending, and sequential rollback", async () => {
  const repo = new ConversationRepository();
  const userId = `test-user-${Date.now()}-${Math.random()}`;
  const otherUserId = `other-user-${Date.now()}-${Math.random()}`;

  // 1. Create conversations
  const conv1 = await repo.create(userId, "Chat Session 1", "gemini-3.8-flash");
  assert.ok(conv1.id);
  assert.equal(conv1.title, "Chat Session 1");
  assert.equal(conv1.model, "gemini-3.8-flash");
  assert.equal(conv1.isPinned, false);
  assert.equal(conv1.isArchived, false);
  assert.deepEqual(conv1.messages, []);

  const conv2 = await repo.create(userId, "Chat Session 2", "gemini-3.8-flash");
  assert.ok(conv2.id);

  // 2. User isolation: other user cannot see conversations
  const otherList = await repo.list(otherUserId);
  assert.equal(otherList.length, 0);

  const otherGet = await repo.get(otherUserId, conv1.id);
  assert.equal(otherGet, null);

  // 3. List conversations for owner
  const list = await repo.list(userId);
  assert.equal(list.length, 2);

  // 4. Append messages to conversation
  const msg1 = await repo.appendMessage(userId, conv1.id, {
    role: "user",
    content: "Explain dynamic programming.",
    status: "complete",
    metadata: { source: "web" },
  });
  assert.ok(msg1);
  assert.equal(msg1?.role, "user");
  assert.equal(msg1?.content, "Explain dynamic programming.");

  const msg2 = await repo.appendMessage(userId, conv1.id, {
    role: "assistant",
    content: "Dynamic programming is an optimization technique.",
    status: "complete",
    metadata: { tokens: 42 },
  });
  assert.ok(msg2);

  const msg3 = await repo.appendMessage(userId, conv1.id, {
    role: "user",
    content: "Can you provide an example with Fibonacci?",
    status: "complete",
    metadata: {},
  });
  assert.ok(msg3);

  // 5. Get conversation with all messages in sequence
  const fetched = await repo.get(userId, conv1.id);
  assert.ok(fetched);
  assert.equal(fetched?.messages.length, 3);
  assert.equal(fetched?.messages[0]?.id, msg1?.id);
  assert.equal(fetched?.messages[1]?.id, msg2?.id);
  assert.equal(fetched?.messages[2]?.id, msg3?.id);

  // 6. Update conversation properties (pin and title change)
  const updated = await repo.update(userId, conv1.id, {
    title: "Updated DP Tutorial",
    isPinned: true,
  });
  assert.equal(updated, true);

  const updatedConv = await repo.get(userId, conv1.id);
  assert.equal(updatedConv?.title, "Updated DP Tutorial");
  assert.equal(updatedConv?.isPinned, true);

  // Pinned conversation appears first in list
  const listAfterPin = await repo.list(userId);
  assert.equal(listAfterPin[0]?.id, conv1.id);

  // 7. deleteMessagesFrom: rollback from msg2 removes msg2 and msg3
  const deletedFrom = await repo.deleteMessagesFrom(userId, conv1.id, msg2!.id);
  assert.equal(deletedFrom, true);

  const afterDeleteMessages = await repo.get(userId, conv1.id);
  assert.equal(afterDeleteMessages?.messages.length, 1);
  assert.equal(afterDeleteMessages?.messages[0]?.id, msg1?.id);

  // 8. Delete entire conversation
  await repo.delete(userId, conv1.id);
  const afterDelete = await repo.get(userId, conv1.id);
  assert.equal(afterDelete, null);
});

test("conversation checkpoints are owner-scoped and only advance without changing transcript", async () => {
  const repo = new ConversationRepository();
  const owner = `checkpoint-owner-${Math.random()}`;
  const conversation = await repo.create(owner, "Checkpoint", "gemini-3.8-flash");
  await repo.appendMessage(owner, conversation.id, {
    role: "user",
    content: "Keep this transcript",
    status: "complete",
    metadata: {},
  });
  assert.equal(
    await repo.saveCheckpoint(owner, conversation.id, "Current goal: preserve context", 0),
    true
  );
  assert.equal(await repo.saveCheckpoint(owner, conversation.id, "Older checkpoint", -1), false);
  assert.equal(await repo.getCheckpoint("another-user", conversation.id), null);
  assert.equal(
    (await repo.get(owner, conversation.id))?.messages[0]?.content,
    "Keep this transcript"
  );
  assert.deepEqual(await repo.getCheckpoint(owner, conversation.id), {
    summary: "Current goal: preserve context",
    coveredThroughSequence: 0,
    createdAt: (await repo.getCheckpoint(owner, conversation.id))?.createdAt,
  });
});

test("deleteMessagesFrom invalidates a checkpoint that covers deleted turns", async () => {
  const repo = new ConversationRepository();
  const owner = `checkpoint-delete-${Math.random()}`;
  const conversation = await repo.create(owner, "Checkpoint rewind", "gemini-3.8-flash");
  const messages = [];
  for (let index = 0; index < 4; index += 1) {
    messages.push(
      await repo.appendMessage(owner, conversation.id, {
        role: index % 2 ? ("assistant" as const) : ("user" as const),
        content: `turn-${index}`,
        status: "complete",
        metadata: {},
      })
    );
  }
  await repo.saveCheckpoint(owner, conversation.id, "summarized through turn 2", 2);
  assert.equal(await repo.deleteMessagesFrom(owner, conversation.id, messages[2]!.id), true);
  assert.equal(await repo.getCheckpoint(owner, conversation.id), null);
});

test("ConversationRepository: project skill inheritance runs inside conversation creation transaction", async () => {
  let inheritedInput:
    | {
        conversationId: string;
        projectId: string;
        userId: string;
        orgId?: string | null | undefined;
      }
    | undefined;
  const repo = new ConversationRepository(undefined, {
    async inheritProjectSkills(transaction, input) {
      const inserted = await transaction.get<{ id: string }>(
        "SELECT id FROM conversations WHERE id = ? AND user_id = ?",
        [input.conversationId, input.userId]
      );
      assert.ok(inserted, "conversation row is visible before project skills are inherited");
      inheritedInput = input;
    },
  });

  const conversation = await repo.create(
    "project-owner",
    "Project chat",
    "model-a",
    "project-a",
    "org-a"
  );

  assert.deepEqual(inheritedInput, {
    conversationId: conversation.id,
    projectId: "project-a",
    userId: "project-owner",
    orgId: "org-a",
  });
  assert.ok(await repo.get("project-owner", conversation.id));
});

test("ConversationRepository: rolls back creation when project skill inheritance fails", async () => {
  const userId = "project-owner-rollback";
  const repo = new ConversationRepository(undefined, {
    async inheritProjectSkills(transaction, input) {
      const inserted = await transaction.get<{ id: string }>(
        "SELECT id FROM conversations WHERE id = ? AND user_id = ?",
        [input.conversationId, input.userId]
      );
      assert.ok(inserted, "conversation insert and skill inheritance share the transaction");
      throw new Error("skill inheritance failed");
    },
  });

  await assert.rejects(
    repo.create(userId, "Project chat", "model-a", "project-a"),
    /skill inheritance failed/
  );
  assert.deepEqual(await new ConversationRepository().list(userId), []);
});

test("ConversationRepository: refuses project creation when the skill contract is not wired", async () => {
  const userId = "project-owner-unwired";
  const repo = new ConversationRepository();

  await assert.rejects(
    repo.create(userId, "Project chat", "model-a", "project-a"),
    /Project skill inheritance is not configured/
  );
  assert.deepEqual(await repo.list(userId), []);
});

test("ConversationRepository: edge cases and error handling", async () => {
  const repo = new ConversationRepository();
  const userId = "test-user-789";

  // Non-existent conversation operations
  const nonExistent = await repo.get(userId, "00000000-0000-0000-0000-000000000000");
  assert.equal(nonExistent, null);

  const updateNonExistent = await repo.update(userId, "00000000-0000-0000-0000-000000000000", {
    title: "Ghost",
  });
  assert.equal(updateNonExistent, false);

  const appendToNonExistent = await repo.appendMessage(
    userId,
    "00000000-0000-0000-0000-000000000000",
    {
      role: "user",
      content: "Hello?",
      status: "complete",
      metadata: {},
    }
  );
  assert.equal(appendToNonExistent, null);

  const deleteFromNonExistent = await repo.deleteMessagesFrom(
    userId,
    "00000000-0000-0000-0000-000000000000",
    "non-existent-msg"
  );
  assert.equal(deleteFromNonExistent, false);
});

test("ConversationRepository: appending a retried client message returns the original row", async () => {
  const repo = new ConversationRepository();
  const userId = "test-user-idempotent-append";
  const conversation = await repo.create(userId, "Retry-safe chat", "gemini-3.8-flash");
  const request = {
    id: `client-message-${crypto.randomUUID()}`,
    role: "user" as const,
    content: "Keep this message exactly once.",
    status: "complete" as const,
    metadata: {},
  };

  const first = await repo.appendMessage(userId, conversation.id, request);
  const retry = await repo.appendMessage(userId, conversation.id, request);
  const persisted = await repo.get(userId, conversation.id);

  assert.ok(first);
  assert.deepEqual(retry, first);
  assert.deepEqual(persisted?.messages, [first]);
  assert.equal(persisted?.messages[0]?.content, "Keep this message exactly once.");
});

test("ConversationRepository: same-user concurrent message appends stay conversation-scoped", async () => {
  const repo = new ConversationRepository();
  const userId = "test-user-concurrent-conversations";
  const [conversationA, conversationB] = await Promise.all([
    repo.create(userId, "Chat A", "gemini-3.8-flash"),
    repo.create(userId, "Chat B", "gemini-3.8-flash"),
  ]);
  const messagesA = ["A: first", "A: second", "A: third"];
  const messagesB = ["B: first", "B: second", "B: third"];

  await Promise.all(
    [
      { conversationId: conversationA.id, contents: messagesA },
      { conversationId: conversationB.id, contents: messagesB },
    ].map(async ({ conversationId, contents }) => {
      for (const content of contents) {
        const saved = await repo.appendMessage(userId, conversationId, {
          role: "user",
          content,
          status: "complete",
          metadata: {},
        });
        assert.ok(saved);
      }
    })
  );

  const [savedA, savedB] = await Promise.all([
    repo.get(userId, conversationA.id),
    repo.get(userId, conversationB.id),
  ]);
  assert.deepEqual(
    savedA?.messages.map((message) => message.content),
    messagesA
  );
  assert.deepEqual(
    savedB?.messages.map((message) => message.content),
    messagesB
  );
  assert.ok(savedA?.messages.every((message) => message.role === "user"));
  assert.ok(savedB?.messages.every((message) => message.role === "user"));
});

test("ConversationRepository: message attachment references survive reload and are retained by cleanup", async () => {
  const repo = new ConversationRepository();
  const userId = `attachment-user-${crypto.randomUUID()}`;
  const conversation = await repo.create(userId, "Image history", "gemini-3.8-flash");
  const message = await repo.appendMessage(userId, conversation.id, {
    role: "user",
    content: "What is in this picture?",
    status: "complete",
    metadata: { attachments: [{ name: "photo.png", size: 120, type: "image/png" }] },
  });
  assert.ok(message);

  const updated = await repo.updateMessageAttachments(userId, conversation.id, message.id, [
    {
      id: "image-1",
      name: "photo.png",
      size: 120,
      type: "image/png",
      mimeType: "image/png",
      storagePath: `${userId}/image/00000000-0000-4000-8000-000000000001.png`,
    },
  ]);
  const reloaded = await repo.get(userId, conversation.id);
  const storedAttachments = reloaded?.messages[0]?.metadata["attachments"];

  assert.equal(updated, true);
  assert.deepEqual(storedAttachments, [
    {
      id: "image-1",
      name: "photo.png",
      size: 120,
      type: "image/png",
      mimeType: "image/png",
      storagePath: `${userId}/image/00000000-0000-4000-8000-000000000001.png`,
    },
  ]);
  assert.equal(
    (await repo.getReferencedUploadPaths()).has(
      `${userId}/image/00000000-0000-4000-8000-000000000001.png`
    ),
    true
  );
});

test("buildForkTitle: generates bounded default and custom fork titles", () => {
  assert.equal(buildForkTitle("Architecture Review"), "Architecture Review (Fork)");
  assert.equal(buildForkTitle("Architecture Review (Fork)"), "Architecture Review (Fork)");
  assert.equal(buildForkTitle("   "), "New chat (Fork)");
  assert.equal(buildForkTitle("Architecture Review", "  Alt Path  "), "Alt Path");
  assert.equal(buildForkTitle("Architecture Review", "   "), "Architecture Review (Fork)");
  assert.equal(buildForkTitle("Architecture Review", "x".repeat(150)).length, 120);

  const longTitle = "a".repeat(150);
  const longForkTitle = buildForkTitle(longTitle);
  assert.equal(longForkTitle.length, 120);
  assert.equal(longForkTitle.endsWith(" (Fork)"), true);

  const longExistingFork = `${"b".repeat(130)} (Fork)`;
  const truncatedExistingFork = buildForkTitle(longExistingFork);
  assert.equal(truncatedExistingFork.length, 120);
  assert.equal(truncatedExistingFork.endsWith(" (Fork)"), true);
});

test("ConversationRepository.fork: copies prefix messages, metadata, sequence, skills, and leaves source untouched", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new ConversationRepository(db);
    const owner = `fork-owner-${crypto.randomUUID()}`;
    const source = await repo.create(owner, "Design Thread", "gemini-3.8-flash");

    const m0 = await repo.appendMessage(owner, source.id, {
      role: "user",
      content: "First question",
      status: "complete",
      metadata: { source: "web", attachments: [{ name: "spec.png", size: 42 }] },
    });
    await repo.update(owner, source.id, {
      title: "Design Thread",
      isPinned: true,
      isArchived: true,
    });
    const m1 = await repo.appendMessage(owner, source.id, {
      role: "assistant",
      content: "First answer",
      status: "complete",
      metadata: { usage: { totalTokens: 100 } },
    });
    const m2 = await repo.appendMessage(owner, source.id, {
      role: "user",
      content: "Second question (excluded from fork)",
      status: "complete",
      metadata: {},
    });
    const m3 = await repo.appendMessage(owner, source.id, {
      role: "assistant",
      content: "Second answer (excluded from fork)",
      status: "interrupted",
      metadata: {},
    });
    assert.ok(m0 && m1 && m2 && m3);

    const now = Date.now();
    db.prepare(
      `INSERT INTO skills (id, name, description, scope, owner_id, org_id, storage_path, version, is_active, created_at, updated_at)
       VALUES (?, ?, ?, 'user', ?, NULL, ?, 1, 1, ?, ?)`
    ).run("skill-1", "Skill One", "First skill", owner, "skills/1", now, now);
    db.prepare(
      `INSERT INTO skills (id, name, description, scope, owner_id, org_id, storage_path, version, is_active, created_at, updated_at)
       VALUES (?, ?, ?, 'builtin', NULL, NULL, ?, 1, 1, ?, ?)`
    ).run("skill-2", "Skill Two", "Second skill", "skills/2", now, now);

    db.prepare(
      `INSERT INTO conversation_skills (conversation_id, skill_id, enabled_at, enabled_by, explicitly_selected, preloaded_at, source)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(source.id, "skill-1", now - 100, owner, 1, now - 50, "direct");
    db.prepare(
      `INSERT INTO conversation_skills (conversation_id, skill_id, enabled_at, enabled_by, explicitly_selected, preloaded_at, source)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(source.id, "skill-2", now - 90, owner, 0, null, "project");

    const forked = await repo.fork(owner, source.id, m1.id);
    assert.ok(forked);
    assert.notEqual(forked.id, source.id);
    assert.equal(forked.title, "Design Thread (Fork)");
    assert.equal(forked.model, "gemini-3.8-flash");
    assert.equal(forked.isPinned, false);
    assert.equal(forked.isArchived, false);
    assert.equal(forked.checkpoint, null);
    assert.equal(forked.messages.length, 2);

    assert.notEqual(forked.messages[0]!.id, m0.id);
    assert.notEqual(forked.messages[1]!.id, m1.id);
    assert.equal(forked.messages[0]!.role, "user");
    assert.equal(forked.messages[0]!.content, "First question");
    assert.equal(forked.messages[0]!.status, "complete");
    assert.deepEqual(forked.messages[0]!.metadata, {
      source: "web",
      attachments: [{ name: "spec.png", size: 42 }],
    });
    assert.equal(forked.messages[0]!.sequence, m0.sequence);
    assert.equal(forked.messages[0]!.createdAt, m0.createdAt);

    assert.equal(forked.messages[1]!.role, "assistant");
    assert.equal(forked.messages[1]!.content, "First answer");
    assert.deepEqual(forked.messages[1]!.metadata, { usage: { totalTokens: 100 } });
    assert.equal(forked.messages[1]!.sequence, m1.sequence);
    assert.equal(forked.messages[1]!.createdAt, m1.createdAt);

    // Reload from DB to verify persistence
    const reloadedFork = await repo.get(owner, forked.id);
    assert.ok(reloadedFork);
    assert.deepEqual(reloadedFork, forked);

    // Verify conversation_skills copied with exact metadata
    const copiedSkills = db
      .prepare(
        `SELECT skill_id, enabled_at, enabled_by, explicitly_selected, preloaded_at, source
         FROM conversation_skills WHERE conversation_id = ? ORDER BY skill_id ASC`
      )
      .all(forked.id) as Array<Record<string, unknown>>;
    assert.deepEqual(copiedSkills, [
      {
        skill_id: "skill-1",
        enabled_at: now - 100,
        enabled_by: owner,
        explicitly_selected: 1,
        preloaded_at: now - 50,
        source: "direct",
      },
      {
        skill_id: "skill-2",
        enabled_at: now - 90,
        enabled_by: owner,
        explicitly_selected: 0,
        preloaded_at: null,
        source: "project",
      },
    ]);

    // Verify appending to forked conversation continues sequence cleanly without touching source
    const appendedToFork = await repo.appendMessage(owner, forked.id, {
      role: "user",
      content: "Branch follow-up",
      status: "complete",
      metadata: {},
    });
    assert.equal(appendedToFork?.sequence, 2);

    const reloadedSource = await repo.get(owner, source.id);
    assert.ok(reloadedSource);
    assert.equal(reloadedSource.title, "Design Thread");
    assert.equal(reloadedSource.isPinned, true);
    assert.equal(reloadedSource.isArchived, true);
    assert.equal(reloadedSource.messages.length, 4);
    assert.deepEqual(
      reloadedSource.messages.map((m) => m.id),
      [m0.id, m1.id, m2.id, m3.id]
    );
  } finally {
    db.close();
  }
});

test("ConversationRepository.fork: copies checkpoint only when coveredThroughSequence <= targetSequence", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new ConversationRepository(db);
    const owner = `fork-checkpoint-${crypto.randomUUID()}`;
    const source = await repo.create(owner, "Checkpoint Branching", "gemini-3.8-flash");

    const msgs = [];
    for (let i = 0; i < 4; i += 1) {
      const m = await repo.appendMessage(owner, source.id, {
        role: i % 2 === 0 ? "user" : "assistant",
        content: `turn-${i}`,
        status: "complete",
        metadata: {},
      });
      assert.ok(m);
      msgs.push(m);
    }

    await repo.saveCheckpoint(owner, source.id, "Summary through sequence 2", 2);

    // Fork at sequence 1 (< coveredThroughSequence 2): checkpoint MUST be omitted
    const earlyFork = await repo.fork(owner, source.id, msgs[1]!.id, "Early Branch");
    assert.ok(earlyFork);
    assert.equal(earlyFork.title, "Early Branch");
    assert.equal(earlyFork.messages.length, 2);
    assert.equal(earlyFork.checkpoint, null);
    assert.equal(await repo.getCheckpoint(owner, earlyFork.id), null);

    // Fork at sequence 2 (=== coveredThroughSequence 2): checkpoint MUST be copied
    const exactFork = await repo.fork(owner, source.id, msgs[2]!.id, "Exact Branch");
    assert.ok(exactFork);
    assert.equal(exactFork.messages.length, 3);
    assert.equal(exactFork.checkpoint?.summary, "Summary through sequence 2");
    assert.equal(exactFork.checkpoint?.coveredThroughSequence, 2);
    assert.deepEqual(await repo.getCheckpoint(owner, exactFork.id), exactFork.checkpoint);

    // Fork at sequence 3 (> coveredThroughSequence 2): checkpoint MUST be copied
    const laterFork = await repo.fork(owner, source.id, msgs[3]!.id, "Later Branch");
    assert.ok(laterFork);
    assert.equal(laterFork.messages.length, 4);
    assert.equal(laterFork.checkpoint?.summary, "Summary through sequence 2");
    assert.equal(laterFork.checkpoint?.coveredThroughSequence, 2);
  } finally {
    db.close();
  }
});

test("ConversationRepository.fork: enforces owner isolation and rejects missing or cross-conversation messages", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new ConversationRepository(db);
    const owner = `fork-iso-owner-${crypto.randomUUID()}`;
    const otherUser = `fork-iso-other-${crypto.randomUUID()}`;

    const convA = await repo.create(owner, "Owner Chat A", "gemini-3.8-flash");
    const convB = await repo.create(owner, "Owner Chat B", "gemini-3.8-flash");
    const msgA = await repo.appendMessage(owner, convA.id, {
      role: "user",
      content: "Hello A",
      status: "complete",
      metadata: {},
    });
    const msgB = await repo.appendMessage(owner, convB.id, {
      role: "user",
      content: "Hello B",
      status: "complete",
      metadata: {},
    });
    assert.ok(msgA && msgB);

    // Other user cannot fork owner's conversation
    assert.equal(await repo.fork(otherUser, convA.id, msgA.id), null);
    assert.equal((await repo.list(otherUser)).length, 0);

    // Non-existent conversation returns null
    assert.equal(await repo.fork(owner, "00000000-0000-0000-0000-000000000000", msgA.id), null);

    // Non-existent message returns null
    assert.equal(await repo.fork(owner, convA.id, "missing-message-id"), null);

    // Message belonging to another conversation of the same user returns null
    assert.equal(await repo.fork(owner, convA.id, msgB.id), null);

    // No extra conversations were created
    assert.equal((await repo.list(owner)).length, 2);
  } finally {
    db.close();
  }
});

test("escapeLikePattern & extractSearchSnippet: escapes LIKE wildcards and centers snippets cleanly", () => {
  assert.equal(escapeLikePattern("100%_!alpha"), "100!%!_!!alpha");

  assert.equal(extractSearchSnippet("  hello\n\tworld  ", "WORLD"), "hello world");

  const centeredText = `${"alpha ".repeat(20)}CRITICAL_MARKER${" beta".repeat(20)}`;
  const centeredSnippet = extractSearchSnippet(centeredText, "critical_marker", 45);
  assert.equal(centeredSnippet.startsWith("…"), true);
  assert.equal(centeredSnippet.endsWith("…"), true);
  assert.equal(centeredSnippet.includes("CRITICAL_MARKER"), true);
  assert.equal(centeredSnippet.length <= 47, true);

  const leadingText = `START_TOKEN${" padding".repeat(25)}`;
  const leadingSnippet = extractSearchSnippet(leadingText, "start_token", 40);
  assert.equal(leadingSnippet.startsWith("START_TOKEN"), true);
  assert.equal(leadingSnippet.endsWith("…"), true);

  const noMatchText = `${"word ".repeat(30)}`;
  const fallbackSnippet = extractSearchSnippet(noMatchText, "absent", 30);
  assert.equal(fallbackSnippet.endsWith("…"), true);
  assert.equal(fallbackSnippet.length <= 31, true);
});

test("ConversationRepository.search: searches messages and titles with deduplication, wildcard safety, archive filtering, and user isolation", async () => {
  const repo = new ConversationRepository();
  const owner = `search-owner-${crypto.randomUUID()}`;
  const otherUser = `search-other-${crypto.randomUUID()}`;

  // Empty or whitespace-only queries return []
  assert.deepEqual(await repo.search(owner, "   "), []);

  // 1. Conversation matching BOTH title and multiple messages (should prefer newest matching message)
  const bothConv = await repo.create(owner, "Q3 Architecture Budget", "gemini-3.8-flash");
  await repo.appendMessage(owner, bothConv.id, {
    role: "user",
    content: "First message mentioning budget allocation.",
    status: "complete",
    metadata: {},
  });
  await repo.update(owner, bothConv.id, { title: "Q3 Architecture Budget" });
  const latestMatchingMsg = await repo.appendMessage(owner, bothConv.id, {
    role: "assistant",
    content: "Updated message detailing the final budget target and timeline.",
    status: "complete",
    metadata: {},
  });
  assert.ok(latestMatchingMsg);

  // 2. Pinned conversation matching title only (case-insensitive)
  const pinnedTitleConv = await repo.create(owner, "Annual BUDGET Forecast", "gemini-3.8-flash");
  await repo.appendMessage(owner, pinnedTitleConv.id, {
    role: "user",
    content: "Unrelated transcript content here.",
    status: "complete",
    metadata: {},
  });
  await repo.update(owner, pinnedTitleConv.id, {
    title: "Annual BUDGET Forecast",
    isPinned: true,
  });

  // 3. Archived conversation matching message (excluded by default)
  const archivedConv = await repo.create(owner, "Archived Budget Thread", "gemini-3.8-flash");
  await repo.appendMessage(owner, archivedConv.id, {
    role: "user",
    content: "Historical budget figures from last year.",
    status: "complete",
    metadata: {},
  });
  await repo.update(owner, archivedConv.id, { isArchived: true });

  // 4. Other user's conversation matching same term (must never leak)
  const otherConv = await repo.create(otherUser, "Secret Budget", "gemini-3.8-flash");
  await repo.appendMessage(otherUser, otherConv.id, {
    role: "user",
    content: "Confidential budget numbers for another tenant.",
    status: "complete",
    metadata: {},
  });

  // 5. Conversations for LIKE wildcard escaping tests
  const literalPctConv = await repo.create(owner, "Discount Rules", "gemini-3.8-flash");
  await repo.appendMessage(owner, literalPctConv.id, {
    role: "user",
    content: "Apply 50% discount on snake_case_item!now.",
    status: "complete",
    metadata: {},
  });
  const nonWildcardConv = await repo.create(owner, "Other Numbers", "gemini-3.8-flash");
  await repo.appendMessage(owner, nonWildcardConv.id, {
    role: "user",
    content: "Apply 500 discount on snakexcasexitem.",
    status: "complete",
    metadata: {},
  });

  // Search "budget" -> pinned title match first, then unpinned message match (deduped to latest message)
  const budgetResults = await repo.search(owner, "budget");
  assert.equal(budgetResults.length, 2);

  assert.equal(budgetResults[0]?.conversationId, pinnedTitleConv.id);
  assert.equal(budgetResults[0]?.isPinned, true);
  assert.equal(budgetResults[0]?.isArchived, false);
  assert.equal(budgetResults[0]?.matchType, "title");
  assert.equal(budgetResults[0]?.messageId, undefined);
  assert.equal(budgetResults[0]?.messageRole, undefined);
  assert.equal(budgetResults[0]?.snippet, "Annual BUDGET Forecast");

  assert.equal(budgetResults[1]?.conversationId, bothConv.id);
  assert.equal(budgetResults[1]?.isPinned, false);
  assert.equal(budgetResults[1]?.matchType, "message");
  assert.equal(budgetResults[1]?.messageId, latestMatchingMsg.id);
  assert.equal(budgetResults[1]?.messageRole, "assistant");
  assert.equal(budgetResults[1]?.snippet.includes("final budget target"), true);

  // includeArchived: true includes archived hit
  const withArchived = await repo.search(owner, "budget", { includeArchived: true });
  assert.equal(withArchived.length, 3);
  assert.equal(
    withArchived.some((hit) => hit.conversationId === archivedConv.id && hit.isArchived === true),
    true
  );

  // Limit cap respected
  const limited = await repo.search(owner, "budget", { limit: 1 });
  assert.equal(limited.length, 1);
  assert.equal(limited[0]?.conversationId, pinnedTitleConv.id);

  // Wildcard characters %, _, ! match literally
  const pctResults = await repo.search(owner, "50%");
  assert.deepEqual(
    pctResults.map((hit) => hit.conversationId),
    [literalPctConv.id]
  );
  const underscoreResults = await repo.search(owner, "snake_case_item!now");
  assert.deepEqual(
    underscoreResults.map((hit) => hit.conversationId),
    [literalPctConv.id]
  );

  // Cross-user isolation
  const otherResults = await repo.search(otherUser, "budget");
  assert.equal(otherResults.length, 1);
  assert.equal(otherResults[0]?.conversationId, otherConv.id);
});

test("Item 20 P3 / Invariant 4: double submit, two tabs, and retry/reconnect persist exactly one terminal assistant message per run", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new ConversationRepository(db);
    const owner = "user-p3-inv4";
    const otherUser = "user-p3-other";

    const conv = await repo.create(owner, "Concurrency & Dedupe", "claude-sonnet-5.5");
    const runId = "run-dedupe-001";
    const finalMessageId = `assistant-${runId}`;

    // User prompt persisted once.
    const userMsg = await repo.appendMessage(owner, conv.id, {
      id: `user-${runId}`,
      role: "user",
      content: "Summarize the deployment risks.",
      status: "complete",
      metadata: { runId },
    });
    assert.ok(userMsg);

    // Simulate concurrent double-submit + Tab A + Tab B + reconnect replay all attempting
    // to persist the terminal assistant message for the same runId.
    const attempts = await Promise.all([
      repo.appendMessage(owner, conv.id, {
        id: finalMessageId,
        role: "assistant",
        content: "Primary verified synthesis.",
        status: "complete",
        metadata: { runId, tab: "tab-a" },
      }),
      repo.appendMessage(owner, conv.id, {
        id: finalMessageId,
        role: "assistant",
        content: "Duplicate tab-b write must be ignored.",
        status: "complete",
        metadata: { runId, tab: "tab-b" },
      }),
      repo.appendMessage(owner, conv.id, {
        id: finalMessageId,
        role: "assistant",
        content: "Retry reconnect write must be ignored.",
        status: "complete",
        metadata: { runId, tab: "reconnect" },
      }),
    ]);

    assert.equal(attempts.length, 3);
    for (const saved of attempts) {
      assert.ok(saved);
      assert.equal(saved.id, finalMessageId);
      assert.equal(saved.content, "Primary verified synthesis.");
    }

    // Cross-user write with the same run-keyed message ID must be rejected (null).
    const crossUser = await repo.appendMessage(otherUser, conv.id, {
      id: finalMessageId,
      role: "assistant",
      content: "Cross-user injection must never persist.",
      status: "complete",
      metadata: { runId },
    });
    assert.equal(crossUser, null);

    // Exactly one user message and one terminal assistant message exist for this run.
    const loaded = await repo.get(owner, conv.id);
    assert.ok(loaded);
    const assistantMessages = loaded.messages.filter((m) => m.role === "assistant");
    assert.equal(assistantMessages.length, 1);
    assert.equal(assistantMessages[0]?.id, finalMessageId);
    assert.equal(assistantMessages[0]?.content, "Primary verified synthesis.");
  } finally {
    db.close();
  }
});
