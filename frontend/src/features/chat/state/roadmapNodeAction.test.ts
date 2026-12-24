import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildRoadmapNodeActionMessage } from "./roadmapNodeAction";

const devopsGit = {
  roadmapId: "devops",
  roadmapTitle: "DevOps",
  nodeId: "git",
  nodeTitle: "Git",
  stageContext: "Version control",
};

describe("roadmap node actions", () => {
  it("send the clicked node's catalog ids with every action, not only its title", () => {
    for (const action of ["explain", "diagnose", "practice", "flashcards"] as const) {
      const message = buildRoadmapNodeActionMessage(action, devopsGit);
      assert.deepEqual(message.roadmapAnchor, { roadmapId: "devops", nodeId: "git" });
    }
  });

  it("keep the learner-facing text the server parses as a slash command", () => {
    assert.equal(buildRoadmapNodeActionMessage("diagnose", devopsGit).text, "/diagnose Git");
    assert.equal(buildRoadmapNodeActionMessage("practice", devopsGit).text, "/practice Git");
    assert.equal(
      buildRoadmapNodeActionMessage("explain", devopsGit).text,
      'Explain "Git" from the DevOps roadmap'
    );
  });
});
