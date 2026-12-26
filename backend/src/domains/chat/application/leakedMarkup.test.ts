import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createLeakedMarkupFilter,
  parseWrittenToolCalls,
  takeOutLeakedMarkup,
} from "./leakedMarkup.js";

/** Runs the text through in pieces of every size, because a tag can be split anywhere. */
function inPieces(raw: string) {
  const whole = takeOutLeakedMarkup(raw);
  for (let size = 1; size <= raw.length; size += 1) {
    const seen = { text: "", thinking: "", toolMarkup: [] as string[] };
    const filter = createLeakedMarkupFilter({
      onText: (text) => (seen.text += text),
      onThinking: (text) => (seen.thinking += text),
      onToolMarkup: (body) => seen.toolMarkup.push(body),
    });
    for (let at = 0; at < raw.length; at += size) filter.push(raw.slice(at, at + size));
    filter.finish();
    assert.deepEqual(seen, whole, `in pieces of ${size}`);
  }
  return whole;
}

test("reasoning written into the answer is moved out of it", () => {
  const { text, thinking } = inPieces("<think>\nTwo plus two.\n</think>\n\nIt is 4.");
  assert.equal(text.trim(), "It is 4.");
  assert.equal(thinking.trim(), "Two plus two.");
});

for (const [form, markup] of [
  ["Hermes", '<tool_call>\n{"name": "web_search", "arguments": {"query": "x"}}\n</tool_call>'],
  ["Llama", '<function=web_search>{"query": "x"}</function>'],
  ["Anthropic-style", '<invoke name="web_search"><parameter name="query">x</parameter></invoke>'],
  [
    "DeepSeek",
    "<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>function<｜tool▁sep｜>web_search<｜tool▁calls▁end｜>",
  ],
  ["Kimi", '<|tool_calls_section_begin|>web_search:0{"query":"x"}<|tool_calls_section_end|>'],
] as const) {
  test(`a ${form} tool call written as text never reaches the reader`, () => {
    const { text, toolMarkup } = inPieces(`I will look.\n${markup}\nDone.`);
    assert.equal(text.replace(/\n+/g, "\n"), "I will look.\nDone.");
    assert.equal(toolMarkup.length, 1);
  });
}

test("a Mistral tool call runs to the end of the turn", () => {
  const { text, toolMarkup } = inPieces('Looking.\n[TOOL_CALLS][{"name":"a","arguments":{}}]');
  assert.equal(text, "Looking.\n");
  assert.deepEqual(toolMarkup, ['[{"name":"a","arguments":{}}]']);
});

test("a thought or tool call that was cut off stays out of the answer", () => {
  assert.equal(inPieces("<think>still going").text, "");
  assert.equal(inPieces('Hi\n<tool_call>{"name":').text, "Hi\n");
});

test("end-of-turn marks are dropped", () => {
  assert.equal(inPieces("All done.<|im_end|>").text, "All done.");
  assert.equal(inPieces("</think>Answer").text, "Answer");
});

for (const answer of [
  "Use `<think>` to mark reasoning, and `<|im_end|>` ends a turn.",
  "Models write <think> before the answer.",
  "```xml\n<tool_call>\n{}\n</tool_call>\n<|im_end|>\n```\nThat is the format.",
  "a < b and b <= c\n<table>\n[TOOLS] are listed below",
  "<thinker> is not a tag we know\n<",
]) {
  test(`left alone: ${JSON.stringify(answer.slice(0, 40))}`, () => {
    assert.equal(inPieces(answer).text, answer);
  });
}

test("a written tool call is read only when that tool was offered", () => {
  const offered = new Set(["web_search"]);
  const call = '{"name": "web_search", "arguments": {"query": "x"}}';
  assert.deepEqual(parseWrittenToolCalls(call, offered), [
    { name: "web_search", input: { query: "x" } },
  ]);
  assert.deepEqual(parseWrittenToolCalls(`[${call}]`, offered).length, 1);
  assert.deepEqual(parseWrittenToolCalls(call.replace("web_search", "rm"), offered), []);
  assert.deepEqual(parseWrittenToolCalls('{"name": "web_search", "arg', offered), []);
});
