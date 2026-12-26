import assert from "node:assert/strict";
import { test } from "node:test";
import { previewToolInput, previewToolOutput } from "./toolPresentation.js";

test("a call is described by what it is about", () => {
  assert.deepEqual(previewToolInput("web_search", { query: "hnsw index", maxResults: 5 }), {
    target: "hnsw index",
  });
  assert.deepEqual(previewToolInput("Bash", { command: "ls -la\npwd" }), {
    target: "ls -la pwd",
    input: "ls -la\npwd",
  });
});

test("a tool that is not listed shows nothing of its input or result", () => {
  // The model's own answer key for a question the learner has not answered yet.
  const input = { prompt: "2+2?", correctAnswer: "4" };
  for (const tool of ["quiz", "pose_coding_challenge", "mcp_mail_send", "todowrite"]) {
    assert.deepEqual(previewToolInput(tool, input), {});
    assert.equal(previewToolOutput(tool, JSON.stringify(input), false), undefined);
    assert.equal(previewToolOutput(tool, "Error: expected 4", true), undefined);
  }
});

test("search results become a list of titles and sites", () => {
  const output = [
    "1. HNSW explained\nhttps://www.example.com/a?b=1\nSome snippet",
    "2. Index tuning\nhttps://docs.example.org/x\nMore",
  ].join("\n\n");
  assert.equal(
    previewToolOutput("web_search", output, false),
    "HNSW explained — example.com\nIndex tuning — docs.example.org"
  );
});

test("results that are data are left out", () => {
  assert.equal(previewToolOutput("web_search", '{"results":[{"title":"x"}]}', false), undefined);
  assert.equal(previewToolOutput("Read", "const secret = 1;", false), undefined);
});

test("an error is reduced to its sentence", () => {
  const wrapped = 'Error: Search failed: {"error":{"code":429,"message":"Too many requests."}}';
  assert.equal(previewToolOutput("web_search", wrapped, true), "Too many requests.");
  assert.equal(previewToolOutput("Read", "Error: File not found.", true), "File not found.");
  assert.equal(previewToolOutput("Read", '{"stack":["a","b"]}', true), undefined);
});

test("long command output is cut after a whole line", () => {
  const output = Array.from({ length: 200 }, (_, line) => `line ${line}`).join("\n");
  const shown = previewToolOutput("Bash", output, false)!;
  assert.ok(shown.length <= 800);
  assert.match(shown, /\nline \d+\n…$/);
});
