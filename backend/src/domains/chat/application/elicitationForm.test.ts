import assert from "node:assert/strict";
import test from "node:test";
import { parseElicitationSchema, validateElicitationValues } from "./elicitationForm.js";

const SCHEMA = {
  type: "object",
  required: ["email", "seats"],
  properties: {
    email: { type: "string", format: "email", title: "Work email" },
    seats: { type: "integer", minimum: 1, maximum: 50, title: "Seats" },
    plan: { type: "string", enum: ["team", "pro"], enumNames: ["Team", "Pro"] },
    region: {
      type: "string",
      oneOf: [
        { const: "eu", title: "Europe" },
        { const: "us", title: "United States" },
      ],
    },
    tags: { type: "array", items: { type: "string", enum: ["a", "b", "c"] }, maxItems: 2 },
    notify: { type: "boolean", default: true },
  },
};

test("every primitive field the MCP spec allows becomes a form field", () => {
  const fields = parseElicitationSchema(SCHEMA);
  assert.ok(fields);
  assert.deepEqual(
    fields.map((field) => [field.name, field.kind, field.required]),
    [
      ["email", "text", true],
      ["seats", "number", true],
      ["plan", "choice", false],
      ["region", "choice", false],
      ["tags", "choice", false],
      ["notify", "boolean", false],
    ]
  );
  const region = fields.find((field) => field.name === "region");
  assert.deepEqual(region?.kind === "choice" && region.options, [
    { value: "eu", label: "Europe" },
    { value: "us", label: "United States" },
  ]);
  const tags = fields.find((field) => field.name === "tags");
  assert.equal(tags?.kind === "choice" && tags.multiple, true);
});

test("forms Sara can't show faithfully are refused, not guessed at", () => {
  for (const schema of [
    { type: "object", properties: { nested: { type: "object", properties: {} } } },
    { type: "object", properties: { file: { type: "string", format: "binary" } } },
    { type: "object", properties: {} },
    { type: "array" },
    null,
  ]) {
    assert.equal(parseElicitationSchema(schema), null, JSON.stringify(schema));
  }
});

test("answers are checked against the form, and only its fields go back", () => {
  const fields = parseElicitationSchema(SCHEMA)!;
  assert.deepEqual(
    validateElicitationValues(fields, {
      email: "dana@example.com",
      seats: 3,
      tags: ["a", "a", "b"],
      sneaky: "not in the form",
    }),
    { ok: true, content: { email: "dana@example.com", seats: 3, tags: ["a", "b"] } }
  );
  const bad: Array<[Record<string, unknown>, RegExp]> = [
    [{ seats: 3 }, /Work email is required/],
    [{ email: "nope", seats: 3 }, /email address/],
    [{ email: "d@e.co", seats: 0 }, /at least 1/],
    [{ email: "d@e.co", seats: 2.5 }, /whole number/],
    [{ email: "d@e.co", seats: 2, plan: "enterprise" }, /isn't offered/],
    [{ email: "d@e.co", seats: 2, tags: ["a", "b", "c"] }, /at most 2/],
    [{ email: "d@e.co", seats: 2, notify: "yes" }, /yes or no/],
  ];
  for (const [values, error] of bad) {
    const result = validateElicitationValues(fields, values);
    assert.equal(result.ok, false, JSON.stringify(values));
    assert.match(!result.ok ? result.error : "", error);
  }
});
