import assert from "node:assert/strict";
import test from "node:test";
import type { ChatSubagentNode } from "@charan-interiors/contracts";
import type { PersistedSubagentRun } from "../../../app/api/chatApi";
import {
  latestSwarmSnapshot,
  mergePersistedSubagentRuns,
  reconcileSubagentSnapshotStatus,
} from "./subagentStatusReconciliation.js";
import { mapStoredConversationToChatConversation } from "./conversationFork.js";

const snapshotAgent: ChatSubagentNode = {
  id: "reviewer",
  name: "Reviewer",
  role: "Review",
  objective: "Review the implementation",
  status: "running",
};

const persistedRun: PersistedSubagentRun = {
  id: "reviewer",
  conversationId: "conversation-1",
  parentRunId: "swarm-1",
  parentAgentId: null,
  role: "Review",
  typeName: "reviewer",
  objective: "Review the implementation",
  status: "failed",
  toolEvents: [],
  messages: [],
  summary: "The reviewer could not finish.",
  startedAt: 100,
  updatedAt: 300,
};

test("reopened agent status follows the newer persisted run", () => {
  const reconciled = reconcileSubagentSnapshotStatus(snapshotAgent, persistedRun, 200, false);
  assert.equal(reconciled.status, "failed");
  assert.equal(reconciled.summary, "The reviewer could not finish.");
});

test("snapshot wins when it is newer and live state is never replaced by persistence", () => {
  assert.equal(
    reconcileSubagentSnapshotStatus(snapshotAgent, persistedRun, 400, false),
    snapshotAgent
  );
  assert.equal(
    reconcileSubagentSnapshotStatus(snapshotAgent, persistedRun, 200, true),
    snapshotAgent
  );
});

test("mapped snapshot sequence wins out of order, and server time orders it against a durable row", () => {
  const mapped = mapStoredConversationToChatConversation(
    {
      id: "c",
      title: "Test",
      model: "test",
      messages: [2, 1].map((sequence) => ({
        id: String(sequence),
        role: "assistant" as const,
        content: "Answer",
        createdAt: sequence * 200,
        sequence,
        metadata: { swarmState: { swarmId: "s" } },
      })),
    },
    () => "gpt-6-astra"
  );
  const snapshot = latestSwarmSnapshot(mapped.messages, "s");
  assert.equal(snapshot.message?.id, "2");
  assert.equal(snapshot.updatedAt, 400);
  const done = { ...snapshotAgent, status: "completed" as const };
  assert.equal(
    reconcileSubagentSnapshotStatus(done, persistedRun, snapshot.updatedAt, false),
    done
  );
  assert.equal(
    reconcileSubagentSnapshotStatus(
      done,
      { ...persistedRun, updatedAt: 500 },
      snapshot.updatedAt,
      false
    ).status,
    "failed"
  );
});

test("reopening a linked follow-up resolves the latest transcript at the original agent", () => {
  const latest = {
    ...persistedRun,
    id: "followup-reply",
    parentAgentId: persistedRun.id,
    updatedAt: 500,
  };
  for (const rows of [
    [latest, persistedRun],
    [persistedRun, latest],
  ]) {
    assert.equal(mergePersistedSubagentRuns({}, rows)[persistedRun.id], latest);
  }
});
