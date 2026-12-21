import assert from "node:assert/strict";
import test from "node:test";
import { classifySidebarDateBucket, groupConversationsByDate } from "./sidebarDateGroups";

test("groupConversationsByDate buckets chats into Today, Yesterday, Previous 7 days, and Older", () => {
  const now = new Date(2026, 11, 21, 15, 0, 0).getTime(); // Dec 21, 2026 3pm local
  const iso = (daysAgo: number, hour = 10) =>
    new Date(2026, 11, 21 - daysAgo, hour, 0, 0).toISOString();

  const grouped = groupConversationsByDate(
    [
      { id: "older", lastUpdated: iso(20) },
      { id: "today-msg-only", messages: [{ timestamp: iso(0, 9) }] },
      { id: "yesterday", lastUpdated: iso(1) },
      { id: "week", lastUpdated: iso(5) },
      { id: "today", lastUpdated: iso(0, 14) },
      { id: "missing" },
    ],
    now
  );

  assert.deepEqual(
    grouped.map((g) => ({ label: g.label, ids: g.items.map((i) => i.id) })),
    [
      { label: "Today", ids: ["today-msg-only", "today"] },
      { label: "Yesterday", ids: ["yesterday"] },
      { label: "Previous 7 days", ids: ["week"] },
      { label: "Older", ids: ["older", "missing"] },
    ]
  );
  assert.equal(classifySidebarDateBucket(null, now), "Older");
});
