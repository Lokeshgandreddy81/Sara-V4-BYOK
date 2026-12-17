import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { resolveTeachingPracticeTurn } from "../application/slashCommands.js";
import {
  loadTeachingPracticeState,
  saveTeachingPracticeState,
} from "../application/teachingPracticePersistence.js";
import { teachingPracticeSessionStore } from "../application/teachingPracticeState.js";
import { executeTeachingPracticeTool } from "../application/teachingPracticeTools.js";
import { TeachingPracticeStateRepository } from "./teachingPracticeStateRepository.js";

describe("TeachingPracticeStateRepository", () => {
  it("keeps phase, plan and the open question with its answer across a restart", async () => {
    const repository = new TeachingPracticeStateRepository(openChatDatabase(":memory:"));
    const conversationId = "conv-persist";
    teachingPracticeSessionStore.delete(conversationId);

    resolveTeachingPracticeTurn({ conversationId, latestUserMessage: "/teaching stacks" });
    executeTeachingPracticeTool({
      conversationId,
      toolName: "probe",
      input: {
        question: "Which structure is LIFO?",
        options: [{ label: "Stack" }, { label: "Queue" }],
        explanation: "Push and pop at the top.",
        correctAnswer: "Stack",
      },
    });
    await saveTeachingPracticeState("user-1", conversationId, repository);

    teachingPracticeSessionStore.delete(conversationId); // simulated restart
    await loadTeachingPracticeState("user-1", conversationId, repository);
    const restored = teachingPracticeSessionStore.get(conversationId);
    assert.equal(restored?.mode, "teaching");
    assert.equal(restored?.topic, "stacks");
    assert.equal(restored?.hasOpenQuestion, true);
    assert.equal(restored?.openQuestion?.correctAnswer, "Stack");

    assert.equal(await repository.get("user-2", conversationId), null, "owner-scoped");
    teachingPracticeSessionStore.delete(conversationId);
  });

  it("confirms an explicit exit with default-mode metadata", () => {
    const conversationId = "conv-exit";
    resolveTeachingPracticeTurn({ conversationId, latestUserMessage: "/teaching stacks" });
    const exited = resolveTeachingPracticeTurn({
      conversationId,
      latestUserMessage: "thanks",
      requestedMode: "default",
    });
    assert.equal(exited.active, false);
    assert.equal(exited.metadata?.mode, "default");
    teachingPracticeSessionStore.delete(conversationId);
  });
});
