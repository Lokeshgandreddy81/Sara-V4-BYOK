import assert from "node:assert/strict";
import test from "node:test";
import { runScriptedChat } from "../../../testSupport/scriptedChat.js";
import { checkToolCall, parseSwarmToolArguments, repairToolCall } from "./toolCallRepair.js";

const TOOLS = [
  {
    name: "search_notes",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: { type: "integer" },
        archived: { anyOf: [{ type: "boolean" }, { type: "null" }] },
        tags: { type: "array", items: { type: "string" } },
        order: { type: "string", enum: ["newest", "oldest"] },
        filter: { type: "object", properties: { created_after: { type: "number" } } },
      },
      required: ["query"],
    },
  },
  { name: "Read", inputSchema: { type: "object", properties: { path: { type: "string" } } } },
];
const call = (name: string, input: Record<string, unknown> = {}) => ({ id: "call", name, input });
const repaired = (input: Record<string, unknown>) =>
  repairToolCall(call("search_notes", input), TOOLS).input;

test("arguments that can only mean one thing are read", () => {
  const read = (text: string) => parseSwarmToolArguments(text).input;
  assert.deepEqual(read('{"query": "a", "tags": ["b", ], }'), { query: "a", tags: ["b"] });
  assert.deepEqual(read('```json\n{"query": "a"}\n```'), { query: "a" });
  assert.deepEqual(read('"{\\"query\\": \\"a\\"}"'), { query: "a" }, "encoded twice");
  assert.deepEqual(read('{"query": "first\nsecond\tline"}'), { query: "first\nsecond\tline" });
  assert.deepEqual(read('{"query": "\\d+\\s\\(it\\\'s\\)"}'), { query: "\\d+\\s\\(it's\\)" });
  assert.deepEqual(read('{"query": "a, }", "n": 1,}'), { query: "a, }", n: 1 }, "text is kept");
});

test("a call that was cut off is never completed", () => {
  const whole = '{"query": "a, \\d", "tags": ["b", "c"],}';
  assert.equal(parseSwarmToolArguments(whole).inputError, undefined);
  for (let length = 1; length < whole.length; length += 1) {
    const { inputError } = parseSwarmToolArguments(whole.slice(0, length));
    assert.equal(inputError, "invalid_arguments", whole.slice(0, length));
  }
});

test("a tool asked for in another spelling is found, a similar one is only suggested", () => {
  const nameFor = (name: string) => repairToolCall(call(name), TOOLS).name;
  for (const name of ["searchNotes", "SEARCH-NOTES", "functions.search_notes"]) {
    assert.equal(nameFor(name), "search_notes");
  }
  assert.equal(nameFor("search_note"), "search_note");
  assert.deepEqual(checkToolCall(call("search_note"), TOOLS), {
    refusal: 'Not run: there is no tool called "search_note". Did you mean search_notes?',
  });
  assert.deepEqual(checkToolCall(call("send_email"), TOOLS), {
    refusal: 'Not run: there is no tool called "send_email".',
  });
  assert.deepEqual(checkToolCall(call("Bash"), TOOLS), {}, "known, only not offered here");

  const ambiguous = [...TOOLS, { name: "searchNotes", inputSchema: {} }];
  assert.equal(repairToolCall(call("SearchNotes"), ambiguous).name, "SearchNotes");
});

test("arguments are fitted to what the tool takes", () => {
  assert.deepEqual(
    repaired({
      Query: "a",
      limit: "5",
      archived: "True",
      tags: "work",
      order: "Newest",
      filter: '{"createdAfter": "2024"}',
    }),
    {
      query: "a",
      limit: 5,
      archived: true,
      tags: ["work"],
      order: "newest",
      filter: { created_after: 2024 },
    }
  );
  assert.deepEqual(repaired({ query: "5", tags: '["a","b"]' }), { query: "5", tags: ["a", "b"] });
});

test("nothing is changed that could mean something else", () => {
  const input = { query: 1.1, limit: "a few", archived: null, order: "random", other: "5" };
  assert.deepEqual(repaired(input), input);
  assert.deepEqual(repaired({ query: "a", Query: "b" }), { query: "a", Query: "b" });
});

test("a call without a required argument does not run, and the model hears what is missing", () => {
  const { refusal } = checkToolCall(call("search_notes", { limit: 5 }), TOOLS);
  assert.match(refusal!, /^Not run: "query" is missing\. search_notes takes \{ query: string, /);
  assert.match(refusal!, /order\?: "newest" \| "oldest"/);

  const broken = { ...call("search_notes"), inputError: "invalid_arguments" as const };
  assert.match(checkToolCall(broken, TOOLS).refusal!, /not a valid JSON object\. search_notes/);
});

test("the tool decides about an argument it may know under another name", () => {
  const check = checkToolCall(call("search_notes", { text: "a" }), TOOLS);
  assert.equal(check.refusal, undefined);
  assert.match(
    check.advice!,
    /^"query" is missing\. "text" is not an argument\. search_notes takes/
  );
  const mistyped = checkToolCall(call("search_notes", { query: "a", limit: "a few" }), TOOLS);
  assert.equal(mistyped.refusal, undefined);
  assert.match(mistyped.advice!, /^"limit" must be integer, not string\./);
  assert.deepEqual(checkToolCall(call("search_notes", { query: "a" }), TOOLS), {});
});

test("in a chat, a near miss runs and a call that cannot work does not", async (context) => {
  const { requests } = await runScriptedChat(context, {
    payload: { swarmMode: "off" },
    files: { "notes.txt": "The launch is on Monday." },
    reply: ({ turn }) =>
      turn === 0
        ? {
            calls: [
              { name: "read", input: { Path: "notes.txt", limit: "1" } },
              { name: "Read", input: {} },
              { name: "Reads", input: { path: "notes.txt" } },
            ],
          }
        : { text: "On Monday." },
  });
  const [read, empty, unknown] = requests[1]!.toolResults;
  assert.match(read!, /The launch is on Monday\./);
  assert.match(empty!, /^Error: Not run: "path" is missing\. Read takes \{ path: string, /);
  assert.match(unknown!, /^Error: Not run: there is no tool called "Reads"\. Did you mean Read\?$/);
});
