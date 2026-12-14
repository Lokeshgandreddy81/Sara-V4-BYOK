import assert from "node:assert/strict";
import test from "node:test";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { TeamPresetRepository } from "./teamPresetRepository.js";

test("TeamPresetRepository creates, lists, filters, updates, and deletes owner-scoped teams", async () => {
  const db = openChatDatabase(":memory:");
  try {
    const repo = new TeamPresetRepository(db);

    const createdA = await repo.create("user-a", {
      name: "Code Review Squad",
      description: "Reads repo and verifies patches",
      projectId: "proj-1",
      members: [
        {
          id: "reader",
          name: "Reader",
          typeName: "repo-reader",
          role: "Repository Reader",
          objective: "Inspect files and cite line numbers.",
          workspaceMode: "snapshot",
        },
        {
          id: "impl",
          name: "Implementer",
          typeName: "implementer",
          role: "Patch Author",
          objective: "Apply minimal fix and run tests.",
          workspaceMode: "worktree",
          providerId: "anthropic",
          modelId: "claude-sonnet-5.5",
          handoffFrom: ["reader"],
        },
      ],
    });

    const createdLoose = await repo.create("user-a", {
      name: "Research Pair",
      description: "",
      projectId: null,
      members: [
        {
          id: "lead",
          name: "Researcher",
          typeName: "research",
          role: "Analyst",
          objective: "Compare alternatives.",
        },
      ],
    });

    const otherUserTeam = await repo.create("user-b", {
      name: "User B Private Team",
      description: "",
      projectId: "proj-1",
      members: [
        {
          id: "solo",
          name: "Solo",
          typeName: "self",
          role: "Generalist",
          objective: "Handle task.",
        },
      ],
    });

    // Owner isolation on get, list, update, delete
    assert.equal(await repo.get("user-a", otherUserTeam.id), null);
    assert.equal(await repo.get("user-b", createdA.id), null);
    assert.equal(await repo.update("user-a", otherUserTeam.id, { name: "Hijacked" }), null);
    assert.equal(await repo.delete("user-a", otherUserTeam.id), false);

    const allA = await repo.list("user-a");
    assert.deepEqual(allA.map((team) => team.id).sort(), [createdA.id, createdLoose.id].sort());

    const proj1A = await repo.list("user-a", { projectId: "proj-1" });
    assert.deepEqual(
      proj1A.map((team) => team.id),
      [createdA.id]
    );

    const unassignedA = await repo.list("user-a", { projectId: null });
    assert.deepEqual(
      unassignedA.map((team) => team.id),
      [createdLoose.id]
    );

    const updated = await repo.update("user-a", createdA.id, {
      name: "Code Review Squad v2",
      projectId: null,
    });
    assert.ok(updated);
    assert.equal(updated.name, "Code Review Squad v2");
    assert.equal(updated.projectId, null);
    assert.equal(updated.members.length, 2);
    assert.ok(updated.updatedAt > createdA.updatedAt);

    const fetched = await repo.get("user-a", createdA.id);
    assert.equal(fetched?.name, "Code Review Squad v2");
    assert.equal(fetched?.projectId, null);

    assert.equal(await repo.delete("user-a", createdA.id), true);
    assert.equal(await repo.get("user-a", createdA.id), null);
    // User B's team is untouched
    assert.equal((await repo.get("user-b", otherUserTeam.id))?.name, "User B Private Team");
  } finally {
    db.close();
  }
});
