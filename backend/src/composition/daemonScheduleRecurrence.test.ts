import assert from "node:assert/strict";
import test from "node:test";
import { computeNextCronFireMs } from "../domains/chat/application/subagentScheduleTools.js";
import { nextScheduledOccurrence } from "../domains/scheduled/application/recurrence.js";
import { exactRecurrenceFromCron, inChatCronTimezone } from "./daemonSchedulePersister.js";

// In-chat cron runs on the process clock; pin it to a zone with DST.
process.env["TZ"] = "America/New_York";

function nextTen(next: (after: number) => number | null, from: number): number[] {
  const out: number[] = [];
  let cursor = from;
  for (let index = 0; index < 10; index += 1) {
    const value = next(cursor);
    assert.ok(value !== null, "schedule stopped producing occurrences");
    out.push(value);
    cursor = value;
  }
  return out;
}

const iso = (values: number[]) => values.map((value) => new Date(value).toISOString());

for (const cron of [
  "30 9 * * *",
  "30 2 * * *",
  "0 9 * * 1-5",
  "15 8 * * 3",
  "0 6 15 * *",
  "45 23 28 * *",
]) {
  for (const [label, start] of [
    ["month end", Date.UTC(2026, 0, 27, 12)],
    ["spring forward", Date.UTC(2026, 2, 5, 12)],
    ["fall back", Date.UTC(2026, 9, 29, 12)],
  ] as const) {
    test(`persisted "${cron}" keeps the next ten occurrences across ${label}`, () => {
      assert.equal(inChatCronTimezone(), "America/New_York");
      const { dayOfWeek, dayOfMonth, ...base } = exactRecurrenceFromCron(cron);
      const recurrence = {
        ...base,
        ...(dayOfWeek !== undefined ? { dayOfWeek } : {}),
        ...(dayOfMonth !== undefined ? { dayOfMonth } : {}),
      };
      const inChat = nextTen((after) => computeNextCronFireMs(cron, after), start);
      const persisted = nextTen((after) => nextScheduledOccurrence(after, recurrence), start);
      assert.deepEqual(iso(persisted), iso(inChat));
    });
  }
}

test("cadences a recurring task cannot reproduce are rejected, not rewritten", () => {
  for (const cron of [
    "*/15 * * * *",
    "0 9,17 * * *",
    "0 9 31 * *",
    "0 9 * 1 *",
    "0 9 1 * 1",
    "0 9 * * 1,3",
  ]) {
    assert.throws(() => exactRecurrenceFromCron(cron), /cannot be saved as a recurring task/, cron);
  }
  assert.throws(() => exactRecurrenceFromCron("not a cron"), /Invalid cron/);
});
