import assert from "node:assert/strict";
import test from "node:test";
import type { ChatElicitationField } from "@charan-interiors/contracts";
import {
  elicitationProblem,
  elicitationSubmission,
  initialElicitationValues,
} from "./elicitationValues";

const fields: ChatElicitationField[] = [
  { name: "email", kind: "text", format: "email", required: true, title: "Work email" },
  { name: "when", kind: "text", format: "date-time", required: false },
  { name: "seats", kind: "number", integer: true, minimum: 1, required: false },
  {
    name: "tags",
    kind: "choice",
    multiple: true,
    maxItems: 1,
    required: false,
    options: [
      { value: "a", label: "A" },
      { value: "b", label: "B" },
    ],
  },
  { name: "notify", kind: "boolean", required: false },
];

test("answers start from defaults and are checked before sending", () => {
  const values = initialElicitationValues(fields);
  assert.deepEqual(values, { notify: false });
  assert.equal(elicitationProblem(fields, values), "Work email is required.");
  assert.equal(
    elicitationProblem(fields, { email: "d@e.co", seats: 0 }),
    "seats must be at least 1."
  );
  assert.equal(
    elicitationProblem(fields, { email: "d@e.co", tags: ["a", "b"] }),
    "Pick at most 1 for tags."
  );
  assert.equal(elicitationProblem(fields, { email: "d@e.co", seats: 2 }), null);
});

test("empty optional answers are left out and local times become timestamps", () => {
  const out = elicitationSubmission(fields, {
    email: "d@e.co",
    when: "2026-12-18T09:30",
    seats: undefined,
    tags: [],
    notify: false,
  });
  assert.deepEqual(Object.keys(out), ["email", "when", "notify"]);
  assert.equal(out["when"], new Date("2026-12-18T09:30").toISOString());
});
