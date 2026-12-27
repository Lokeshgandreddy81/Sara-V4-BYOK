import assert from "node:assert/strict";
import test from "node:test";
import { rejoinLines } from "./thoughtLines";

const PIECES = [
  "The subagents",
  " are running in",
  " the background. I",
  " need to wait for",
  " their results. The",
  " system says I",
  " will be notified",
  " automatically when",
  " they finish",
  ". Since this is",
  " a single-turn",
  " environment, I",
  " might need to",
  " check? Actually",
  " the",
  " note says don't",
  " poll",
  ". But I",
  " can appro",
  "ximate. Hmm",
  " —",
  " in this",
  " interface",
  ", I",
  " wait.",
];
const WHOLE = PIECES.join("");

test("reasoning with a line break after every piece reads as sentences again", () => {
  assert.equal(rejoinLines(PIECES.map((piece) => `${piece}\n`).join("")), WHOLE);
  // The same with the break in front, and from a provider that also drops the spaces.
  assert.equal(rejoinLines(PIECES.join("\n")), WHOLE);
  const trimmed = PIECES.filter((piece) => !/appro|ximate/.test(piece)).map((p) => p.trim());
  assert.equal(rejoinLines(trimmed.join("\n")), WHOLE.replace(" can approximate. Hmm", ""));
});

test("while such reasoning arrives, what was shown stays and more is added", () => {
  let shown = "";
  let corrections = 0;
  for (let count = 1; count <= PIECES.length; count += 1) {
    const next = rejoinLines(
      PIECES.slice(0, count)
        .map((piece) => `${piece}\n`)
        .join("")
    );
    if (!next.startsWith(shown)) corrections += 1;
    shown = next;
  }
  // Once, when the pattern becomes clear.
  assert.equal(corrections, 1);
});

test("paragraphs, titles, lists and code in such reasoning stay apart", () => {
  const code = "```js\nconst a = 1;\nfor (const b of c)\nrun(b)\n```";
  assert.equal(
    rejoinLines(
      `**Checking the\noptions**\n\n# Plan\nI look at the\nfirst file and\nthe second\n.\n\n- read the\nconfig\n- run it\n${code}\nThen I\nstop`
    ),
    `**Checking the options**\n\n# Plan\nI look at the first file and the second.\n\n- read the config\n- run it\n${code}\nThen I stop`
  );
});

test("line breaks that look intended are left alone", () => {
  for (const text of [
    "Step 1: read the file\nStep 2: change it\nStep 3: run the tests",
    "Files to change:\nsrc/app.ts\nsrc/main.ts\n./src/index.ts\nsrc/server.ts\n.env",
    "First I read it.\nthen I change it.\nthen I test it.",
    "One line only",
    "",
    "Trailing break\n",
  ]) {
    assert.equal(rejoinLines(text), text);
  }
});
