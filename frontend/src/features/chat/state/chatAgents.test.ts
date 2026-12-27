import assert from "node:assert/strict";
import test from "node:test";
import type { ChatSwarmState } from "@charan-interiors/contracts";
import type { ChatMessage } from "../components/chatTypes.js";
import { listChatAgents } from "./chatAgents.js";

const swarm = (swarmId: string, agents: Array<[id: string, name: string]>): ChatSwarmState => ({
  swarmId,
  goal: "",
  phase: "completed",
  agents: agents.map(([id, name]) => ({ id, name, role: "", objective: "", status: "completed" })),
  messages: [],
  toolEvents: [],
});
const answer = (id: string, swarmState?: ChatSwarmState): ChatMessage => ({
  id,
  role: "assistant",
  content: "",
  ...(swarmState ? { swarmState } : {}),
});

test("a chat's agents come newest first, and a reused name means the newest one", () => {
  const agents = listChatAgents(
    [
      answer(
        "m1",
        swarm("s1", [
          ["a", "Reader"],
          ["b", "Planner"],
        ])
      ),
      answer("m2"),
      answer("m3", swarm("s2", [["c", "Reader"]])),
    ],
    swarm("s3", [["d", "Checker"]])
  );
  assert.deepEqual(
    agents.map(({ agent, swarmId }) => [agent.id, swarmId]),
    [
      ["d", "s3"],
      ["c", "s2"],
      ["b", "s1"],
    ]
  );
});
