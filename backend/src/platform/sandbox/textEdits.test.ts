import assert from "node:assert/strict";
import test from "node:test";
import { applyHunks, parsePatch } from "./patchFormat.js";
import { applyEdits } from "./textEdits.js";

const edited = (text: string, oldString: string, newString: string, replaceAll = false) => {
  const result = applyEdits("a.ts", text, [{ oldString, newString, replaceAll }]);
  return "error" in result ? result.error : result.text;
};

test("an edit forgives spacing and quotes that a model got slightly wrong", () => {
  const text = "function a() {\n    return “x”;  \n}\n";
  assert.equal(
    edited(text, 'function a() {\n  return "x";\n}', "function a() {\n  return 1;\n}"),
    "function a() {\n    return 1;\n}\n"
  );
  assert.equal(edited("a\r\nb\r\nc\r\n", "a\nb", "x\ny"), "x\r\ny\r\nc\r\n");
  assert.equal(edited("one $& two", "$&", "$1"), "one $1 two");
});

test("an exact match goes before a similar one, and two similar ones are refused", () => {
  assert.equal(edited("  x = 1\nx = 1;\n", "x = 1;", "x = 2;"), "  x = 1\nx = 2;\n");
  assert.match(edited("\tx = 1\n\t\tx = 1\n", "  x = 1\n", "  x = 2\n"), /2 times/);
});

test("several edits are made in order, and all or none", () => {
  const text = "a\nb\nc\n";
  const all = applyEdits("a.txt", text, [
    { oldString: "a", newString: "b2" },
    { oldString: "b2\nb", newString: "x" },
  ]);
  assert.equal("text" in all && all.text, "x\nc\n");
  const none = applyEdits("a.txt", text, [
    { oldString: "a", newString: "z" },
    { oldString: "missing", newString: "y" },
  ]);
  assert.match("error" in none ? none.error : "", /oldString not found/);
});

test("a patch changes the places it describes", () => {
  const patch = [
    "*** Begin Patch",
    "*** Update File: a.py",
    "@@ def second():",
    "-    return 1",
    "+    return 2",
    "*** End Patch",
  ].join("\n");
  const [step] = parsePatch(patch);
  assert.ok(step?.kind === "update");
  const text = "def first():\n    return 1\n\ndef second():\n    return 1\n";
  assert.equal(
    applyHunks("a.py", text, step.hunks).text,
    "def first():\n    return 1\n\ndef second():\n    return 2\n"
  );
  assert.throws(() => applyHunks("a.py", "def second():\n    return 3\n", step.hunks), /a\.py/);
});

test("a patch that is not one is refused with a reason", () => {
  assert.throws(() => parsePatch("just text"), /Begin Patch/);
  assert.throws(
    () => parsePatch("*** Begin Patch\n*** Update File: a\n*** End Patch"),
    /no change for a/
  );
});
