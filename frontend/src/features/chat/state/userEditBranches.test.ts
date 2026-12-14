import assert from "node:assert/strict";
import test from "node:test";
import type { ChatMessage } from "../components/chatTypes";
import {
  getUserBranchMetaMap,
  recordUserEditBranch,
  selectUserEditBranch,
} from "./userEditBranches";

function msg(id: string, role: "user" | "assistant", content: string): ChatMessage {
  return { id, role, content, timestamp: "2026-12-14T17:00:00.000Z" };
}

test("recordUserEditBranch and selectUserEditBranch preserve both prompt + response tails", () => {
  const original = [msg("u1", "user", "first prompt"), msg("a1", "assistant", "first answer")];
  const groups = recordUserEditBranch([], original, 0);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]!.activeIndex, 1);
  assert.equal(groups[0]!.branches.length, 2);

  const editedLive = [msg("u2", "user", "edited prompt"), msg("a2", "assistant", "edited answer")];
  const metaOnEdited = getUserBranchMetaMap(groups, editedLive);
  assert.deepEqual(metaOnEdited, { u2: { currentIndex: 1, total: 2 } });

  const backToFirst = selectUserEditBranch(groups, editedLive, 0, 0);
  assert.ok(backToFirst);
  assert.deepEqual(
    backToFirst.nextMessages.map((m) => m.id),
    ["u1", "a1"]
  );
  assert.deepEqual(getUserBranchMetaMap(backToFirst.nextGroups, backToFirst.nextMessages), {
    u1: { currentIndex: 0, total: 2 },
  });

  const forwardToEdited = selectUserEditBranch(
    backToFirst.nextGroups,
    backToFirst.nextMessages,
    0,
    1
  );
  assert.ok(forwardToEdited);
  assert.deepEqual(
    forwardToEdited.nextMessages.map((m) => m.id),
    ["u2", "a2"]
  );
});
