import assert from "node:assert/strict";
import test from "node:test";
import type { ChatMessage } from "../components/chatTypes";
import {
  buildClientForkConversation,
  formatForkTitle,
  mapStoredConversationToChatConversation,
} from "./conversationFork";

test("formatForkTitle trims, defaults empty titles, avoids duplicate suffix, and caps at 120 chars", () => {
  assert.equal(formatForkTitle("  Architecture Review  "), "Architecture Review (Fork)");
  assert.equal(formatForkTitle("   "), "Untitled chat (Fork)");
  assert.equal(formatForkTitle(""), "Untitled chat (Fork)");
  assert.equal(formatForkTitle("Architecture Review (Fork)"), "Architecture Review (Fork)");
  assert.equal(formatForkTitle("  Architecture Review (Fork)  "), "Architecture Review (Fork)");

  const longTitle = "x".repeat(150);
  const formattedLong = formatForkTitle(longTitle);
  assert.equal(formattedLong.length, 120);
  assert.equal(formattedLong, `${"x".repeat(113)} (Fork)`);

  const longForkTitle = `${"y".repeat(130)} (Fork)`;
  const formattedLongFork = formatForkTitle(longForkTitle);
  assert.equal(formattedLongFork.length, 120);
  assert.equal(formattedLongFork, `${"y".repeat(113)} (Fork)`);
});

test("mapStoredConversationToChatConversation maps messages, metadata, model, checkpoint, and defaults", () => {
  const createdAt1 = 1_700_000_000_000;
  const createdAt2 = 1_700_000_010_000;
  const updatedAt = 1_700_000_020_000;
  const checkpoint = {
    summary: "Summarized context",
    coveredThroughSequence: 1,
    createdAt: 1_700_000_005_000,
  };

  const mapped = mapStoredConversationToChatConversation(
    {
      id: "conv-1",
      title: "Material Specs (Fork)",
      model: "legacy-model",
      projectId: "proj-42",
      isPinned: true,
      isArchived: false,
      updatedAt,
      checkpoint,
      messages: [
        {
          id: "m1",
          role: "user",
          content: "Compare marble options",
          createdAt: createdAt1,
          sequence: 1,
          metadata: {
            attachments: [{ id: "att-1", name: "spec.pdf", size: 512 }],
          },
        },
        {
          id: "m2",
          role: "assistant",
          content: "Here is the comparison.",
          createdAt: createdAt2,
          sequence: 2,
          metadata: {
            thinkingTime: "4s",
            usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
          },
        },
      ],
    },
    (model) => (model === "legacy-model" ? "gpt-6-astra" : model)
  );

  assert.equal(mapped.id, "conv-1");
  assert.equal(mapped.title, "Material Specs (Fork)");
  assert.equal(mapped.model, "gpt-6-astra");
  assert.equal(mapped.projectId, "proj-42");
  assert.equal(mapped.lastUpdated, new Date(updatedAt).toISOString());
  assert.equal(mapped.isPinned, true);
  assert.equal(mapped.isArchived, false);
  assert.deepEqual(mapped.checkpoint, checkpoint);
  assert.equal(mapped.messages.length, 2);
  assert.deepEqual(mapped.messages[0], {
    id: "m1",
    role: "user",
    content: "Compare marble options",
    timestamp: new Date(createdAt1).toISOString(),
    sequence: 1,
    attachments: [{ id: "att-1", name: "spec.pdf", size: 512 }],
  });
  assert.deepEqual(mapped.messages[1], {
    id: "m2",
    role: "assistant",
    content: "Here is the comparison.",
    timestamp: new Date(createdAt2).toISOString(),
    sequence: 2,
    thinkingTime: "4s",
    usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
  });

  const minimal = mapStoredConversationToChatConversation(
    { id: "conv-2", title: "Empty", model: "gemini-3.8-flash" },
    (model) => model
  );
  assert.equal(minimal.isPinned, false);
  assert.equal(minimal.isArchived, false);
  assert.equal(minimal.checkpoint, null);
  assert.deepEqual(minimal.messages, []);
  assert.ok(!Number.isNaN(Date.parse(minimal.lastUpdated ?? "")));
});

test("buildClientForkConversation returns null when target message id is missing", () => {
  const result = buildClientForkConversation({
    sourceTitle: "Kitchen Layout",
    model: "gpt-6-astra",
    messages: [{ id: "m1", role: "user", content: "Hi", sequence: 1 }],
    checkpoint: null,
    throughMessageId: "non-existent",
    newId: "fork-1",
  });
  assert.equal(result, null);
});

test("buildClientForkConversation slices prefix, handles checkpoint boundaries, and clones attachments without mutating source", () => {
  const sourceMessages: ChatMessage[] = [
    {
      id: "m1",
      role: "user",
      content: "First prompt",
      sequence: 1,
      attachments: [{ id: "a1", name: "floorplan.png", size: 2048 }],
    },
    {
      id: "m2",
      role: "assistant",
      content: "First answer",
      sequence: 2,
    },
    {
      id: "m3",
      role: "user",
      content: "Second prompt",
      sequence: 3,
    },
    {
      id: "m4",
      role: "assistant",
      content: "Second answer",
      sequence: 4,
    },
  ];
  const checkpoint = {
    summary: "Covered first turn",
    coveredThroughSequence: 2,
    createdAt: 1_700_000_000_000,
  };

  // Target sequence == checkpoint.coveredThroughSequence -> preserves checkpoint
  const forkedAtBoundary = buildClientForkConversation(
    {
      sourceTitle: "Kitchen Layout",
      model: "gpt-6-astra",
      projectId: "proj-42",
      messages: sourceMessages,
      checkpoint,
      throughMessageId: "m2",
      newId: "fork-boundary",
    },
    (index) => `det-fork-${index}`
  );

  assert.ok(forkedAtBoundary);
  assert.equal(forkedAtBoundary.id, "fork-boundary");
  assert.equal(forkedAtBoundary.title, "Kitchen Layout (Fork)");
  assert.equal(forkedAtBoundary.model, "gpt-6-astra");
  assert.equal(forkedAtBoundary.projectId, "proj-42");
  assert.equal(forkedAtBoundary.isPinned, false);
  assert.equal(forkedAtBoundary.isArchived, false);
  assert.deepEqual(forkedAtBoundary.checkpoint, checkpoint);
  assert.deepEqual(
    forkedAtBoundary.messages.map((m) => [m.id, m.content]),
    [
      ["det-fork-0", "First prompt"],
      ["det-fork-1", "First answer"],
    ]
  );

  // Mutating forked attachment does not mutate source attachment
  forkedAtBoundary.messages[0]!.attachments![0]!.name = "mutated.png";
  forkedAtBoundary.messages[0]!.attachments!.push({ id: "a2", name: "extra.pdf", size: 100 });
  assert.equal(sourceMessages[0]!.attachments!.length, 1);
  assert.equal(sourceMessages[0]!.attachments![0]!.name, "floorplan.png");

  // Target sequence < checkpoint.coveredThroughSequence -> omits checkpoint
  const forkedBeforeCheckpoint = buildClientForkConversation(
    {
      sourceTitle: "Kitchen Layout",
      model: "gpt-6-astra",
      messages: sourceMessages,
      checkpoint,
      throughMessageId: "m1",
      newId: "fork-before",
    },
    (index) => `det-before-${index}`
  );
  assert.ok(forkedBeforeCheckpoint);
  assert.equal(forkedBeforeCheckpoint.checkpoint, null);
  assert.equal(forkedBeforeCheckpoint.messages.length, 1);

  // Target missing sequence -> omits checkpoint even if checkpoint is present
  const forkedWithoutSequence = buildClientForkConversation({
    sourceTitle: "Draft Chat",
    model: "gpt-6-astra",
    messages: [
      { id: "c1", role: "user", content: "Local draft" },
      { id: "c2", role: "assistant", content: "Local reply" },
    ],
    checkpoint,
    throughMessageId: "c2",
    newId: "fork-no-seq",
  });
  assert.ok(forkedWithoutSequence);
  assert.equal(forkedWithoutSequence.checkpoint, null);
  assert.equal(forkedWithoutSequence.messages.length, 2);
  assert.match(forkedWithoutSequence.messages[0]!.id, /^msg-fork-0-/);
  assert.match(forkedWithoutSequence.messages[1]!.id, /^msg-fork-1-/);
});
