import test from "node:test";
import assert from "node:assert/strict";
import { parsePresentationBody } from "./presentationBodyMarkdown";

test("presentation bodies split prose, bullet lists and a trailing paragraph", () => {
  const body =
    "Layout is under pressure.\n- **Pane Collision:** no stack trigger.\n- **Focus Corruption:** resets.\n\n**Failure Mode:** The phantom tab.";
  assert.deepEqual(parsePresentationBody(body), [
    { kind: "paragraph", text: "Layout is under pressure." },
    {
      kind: "list",
      ordered: false,
      items: ["**Pane Collision:** no stack trigger.", "**Focus Corruption:** resets."],
    },
    { kind: "paragraph", text: "**Failure Mode:** The phantom tab." },
  ]);
});

test("presentation bodies keep ordered lists and headings distinct", () => {
  assert.deepEqual(parsePresentationBody("### Plan\n1. First\n2) Second\n- aside"), [
    { kind: "heading", text: "Plan" },
    { kind: "list", ordered: true, items: ["First", "Second"] },
    { kind: "list", ordered: false, items: ["aside"] },
  ]);
});

test("plain single-paragraph bodies stay one paragraph", () => {
  assert.deepEqual(parsePresentationBody("Just text."), [
    { kind: "paragraph", text: "Just text." },
  ]);
});
