import assert from "node:assert/strict";
import test from "node:test";
import { completeStreamingInlineMarkdown, withoutBareMarker } from "./streamingMarkdown";

const check = (cases: Record<string, string>) => {
  for (const [arrived, shown] of Object.entries(cases)) {
    assert.equal(completeStreamingInlineMarkdown(arrived), shown, arrived);
  }
};

test("open emphasis and code are closed", () => {
  check({
    "Answer **bold": "Answer **bold**",
    "Answer *italic": "Answer *italic*",
    "Answer _italic": "Answer _italic_",
    "Answer ~~removed": "Answer ~~removed~~",
    "Answer ***both": "Answer ***both***",
    "Answer `code": "Answer `code`",
    "Answer ``a ` b": "Answer ``a ` b``",
    "foo**bar": "foo**bar**",
    "Answer **bold ": "Answer **bold**",
    "**bold *italic": "**bold *italic***",
    "**bold *italic* on": "**bold *italic* on**",
    "Already **bold**": "Already **bold**",
  });
});

test("half a marker is left out until the rest arrives", () => {
  check({
    "Answer *": "Answer ",
    "Answer **": "Answer ",
    "Answer **bold*": "Answer **bold**",
    "Answer ~~removed~": "Answer ~~removed~~",
    "Answer `": "Answer ",
    "Answer ``code`": "Answer ``code``",
    "Costs $": "Costs ",
  });
});

test("an unfinished link reads as its label", () => {
  check({
    "See [the do": "See the do",
    "See [the docs]": "See the docs",
    "See [the docs](https://example.com/**pa": "See the docs",
    "See [the **do": "See the **do**",
    "See [docs](https://example.com) and **more": "See [docs](https://example.com) and **more**",
    "A citation [1": "A citation ",
    "An array items[0": "An array items[0",
  });
});

test("marks that mean nothing stay as they are", () => {
  check({
    "Use 2 * 3, snake_case_name and 2*3 here": "Use 2 * 3, snake_case_name and 2*3 here",
    "Use \\*literal\\* marks": "Use \\*literal\\* marks",
    "Code `**literal**": "Code `**literal**`",
    "Code `a[0": "Code `a[0`",
    "Open https://example.com/a_b*c now": "Open https://example.com/a_b*c now",
  });
});

test("a last line with only a marker waits for its text, except inside code", () => {
  for (const marker of ["#", "- ", "*", "1.", "> ", "|", "--", "- [", "- [x]"]) {
    assert.deepEqual(withoutBareMarker(["Text", marker]), ["Text"], marker);
  }
  for (const line of ["- a", "1. a", "# a", "- [x] a", ""]) {
    assert.deepEqual(withoutBareMarker(["Text", line]), ["Text", line], line);
  }
  assert.deepEqual(withoutBareMarker(["```", "- "]), ["```", "- "]);
});
