import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  autoIndentCode,
  buildCustomAssertionTemplate,
  extractBufferIdentifiers,
  generateLanguageStarterCode,
  getEditorIndentSize,
  getEditorIndentUnit,
  getEditorTabLabel,
  getLanguageCompletions,
  parseAssertionExample,
  transpileSimpleAssertionToPython,
} from "./codingEditorLanguages";
import { parseCodingReferenceSolutions } from "@charan-interiors/contracts";

describe("codingEditorLanguages", () => {
  it("uses LeetCode-standard indentation widths per language", () => {
    for (const lang of ["python", "java", "cpp", "c"]) {
      assert.equal(getEditorIndentSize(lang), 4);
      assert.equal(getEditorIndentUnit(lang), "    ");
      assert.equal(getEditorTabLabel(lang), "4 spaces");
    }
    for (const lang of ["javascript", "typescript", "html", "css"]) {
      assert.equal(getEditorIndentSize(lang), 2);
      assert.equal(getEditorIndentUnit(lang), "  ");
      assert.equal(getEditorTabLabel(lang), "2 spaces");
    }
  });

  it("provides keyword, stdlib, and snippet completions for coding languages", () => {
    const pyLabels = new Set(getLanguageCompletions("python").map((item) => item.label));
    assert.ok(pyLabels.has("def"));
    assert.ok(pyLabels.has("enumerate"));
    assert.ok(pyLabels.has("defaultdict"));
    assert.ok(pyLabels.has("for range"));

    const jsLabels = new Set(getLanguageCompletions("javascript").map((item) => item.label));
    assert.ok(jsLabels.has("Map"));
    assert.ok(jsLabels.has("const"));
    assert.ok(jsLabels.has("fori"));

    const tsLabels = new Set(getLanguageCompletions("typescript").map((item) => item.label));
    assert.ok(tsLabels.has("interface"));
    assert.ok(tsLabels.has("Record"));

    const cppLabels = new Set(getLanguageCompletions("cpp").map((item) => item.label));
    assert.ok(cppLabels.has("unordered_map"));
    assert.ok(cppLabels.has("push_back"));

    const javaLabels = new Set(getLanguageCompletions("java").map((item) => item.label));
    assert.ok(javaLabels.has("HashMap"));
    assert.ok(javaLabels.has("getOrDefault"));

    assert.deepEqual(getLanguageCompletions("html"), []);
    assert.deepEqual(getLanguageCompletions("css"), []);
  });

  it("extracts unique local identifiers while excluding the word currently being typed", () => {
    const doc = `def twoSum(nums, target):
    seen = {}
    for idx, value in enumerate(nums):
        complement = target - value
        if complement in seen:
            return [seen[complement], idx]`;
    const ids = extractBufferIdentifiers(doc, "comp");
    assert.ok(ids.includes("twoSum"));
    assert.ok(ids.includes("nums"));
    assert.ok(ids.includes("complement"));
    assert.ok(ids.includes("seen"));
    assert.ok(!ids.includes("comp"));
    assert.equal(ids.filter((id) => id === "seen").length, 1);
  });

  it("generates idiomatic LeetCode starter stubs when switching languages", () => {
    const jsStarter = "function twoSum(nums, target) {\n  // Your code here\n}";
    assert.equal(
      generateLanguageStarterCode("javascript", "javascript", jsStarter, "Two Sum"),
      jsStarter
    );
    assert.match(
      generateLanguageStarterCode("python", "javascript", jsStarter, "Two Sum"),
      /def twoSum\(nums, target\):\n {4}# Your code here\n {4}pass/
    );
    assert.match(
      generateLanguageStarterCode("java", "javascript", jsStarter, "Two Sum"),
      /class Solution \{\n {4}public Object twoSum\(Object nums, Object target\)/
    );
    assert.match(
      generateLanguageStarterCode("cpp", "javascript", jsStarter, "Two Sum"),
      /class Solution \{\npublic:\n {4}void twoSum/
    );
    assert.match(
      generateLanguageStarterCode("typescript", "javascript", jsStarter, "Two Sum"),
      /function twoSum\(nums: unknown, target: unknown\): unknown/
    );
    assert.match(
      generateLanguageStarterCode("html", "javascript", jsStarter, "Two Sum"),
      /<!doctype html>/
    );
    assert.match(
      generateLanguageStarterCode("css", "javascript", jsStarter, "Two Sum"),
      /\.container \{/
    );
  });

  it("parses assertEqual examples into language-agnostic Input/Output parts", () => {
    const jsStarter = "function twoSum(nums, target) {\n  return [];\n}";
    assert.deepEqual(parseAssertionExample("assertEqual(twoSum([2, 7], 9), [0, 1]);", jsStarter), {
      fnName: "twoSum",
      args: [
        { name: "nums", value: "[2, 7]" },
        { name: "target", value: "9" },
      ],
      expected: "[0, 1]",
    });
    assert.equal(parseAssertionExample("const x = 1; assert(x === 1);", jsStarter), null);
    assert.equal(parseAssertionExample("assertEqual(sum([1, 2]), 3)", undefined)?.fnName, "sum");
  });

  it("transpiles pure JSON-literal assertions to Python and rejects arbitrary JS", () => {
    const jsStarter = "function contains(arr, val) { return false; }";
    assert.equal(
      transpileSimpleAssertionToPython(
        'assertEqual(contains([1, null, "a,b"], true), false);',
        jsStarter
      ),
      'assertEqual(contains([1, None, "a,b"], True), False)'
    );
    assert.equal(
      transpileSimpleAssertionToPython("assertEqual(contains(new Set([1]), 1), true);", jsStarter),
      null
    );
    assert.equal(
      buildCustomAssertionTemplate("python", "function sumArr(nums) { return 0; }"),
      "assertEqual(sumArr(nums), None)"
    );
    assert.equal(
      buildCustomAssertionTemplate("javascript", "function sumArr(nums) { return 0; }"),
      "assertEqual(sumArr(nums), /* expected */);"
    );
  });

  it("auto-indents brace, Python, and HTML code respecting explicit Tab size", () => {
    assert.equal(
      autoIndentCode("function f() {\nreturn [1,\n2];\n}", "javascript"),
      "function f() {\n  return [1,\n    2];\n}"
    );
    assert.equal(
      autoIndentCode("function f(){return 1;}", "javascript", 4),
      "function f() {\n    return 1;\n}"
    );
    assert.equal(
      autoIndentCode("def f():\n  if True:\n    return 1\n\n\n  return 0", "python", 4),
      "def f():\n    if True:\n        return 1\n\n    return 0"
    );
    assert.equal(autoIndentCode("def f():\n    return 1", "python", 2), "def f():\n  return 1");
    assert.equal(
      autoIndentCode("<div>\n<p>hi</p>\n<br>\n</div>", "html", 2),
      "<div>\n  <p>hi</p>\n  <br>\n</div>"
    );
    assert.equal(
      autoIndentCode("class Solution {\npublic:\nvoid f() {\nreturn;\n}\n};", "cpp"),
      "class Solution {\npublic:\n    void f() {\n        return;\n    }\n};"
    );
    assert.equal(autoIndentCode("def f():\n\treturn 1  ", "python"), "def f():\n    return 1");
  });

  it("extracts explanation markdown and per-language solution snippets cleanly", () => {
    const parsed = parseCodingReferenceSolutions(
      "### Solution Explanation\n\nUse **two pointers** for $O(n)$.\n\n### JavaScript Solution:\n\n```js\nfunction f() { return 1; }\n```",
      {
        py: "def f():\n    return 1",
        "c++": "int f() { return 1; }",
      },
      "javascript"
    );

    assert.equal(
      parsed.explanationMarkdown,
      "### Solution Explanation\n\nUse **two pointers** for $O(n)$."
    );
    assert.deepEqual(
      { ...parsed.codeByLanguage },
      {
        javascript: "function f() { return 1; }",
        python: "def f():\n    return 1",
        cpp: "int f() { return 1; }",
      }
    );
  });

  it("parses multi-line assertDeepEqual and assert Expected harness assertions", () => {
    const threeSum = parseAssertionExample(
      "const res = threeSum([-1, 0, 1, 2, -1, -4]);\nconst normalized = res.map(t => t.sort((a,b)=>a-b));\nassertDeepEqual(normalized, [[-1, -1, 2], [-1, 0, 1]].map(t => t.sort((a,b)=>a-b)));",
      "def threeSum(nums):"
    );
    assert.deepEqual(threeSum, {
      fnName: "threeSum",
      args: [{ name: "nums", value: "[-1, 0, 1, 2, -1, -4]" }],
      expected: "[[-1, -1, 2], [-1, 0, 1]]",
    });

    const twoSum = parseAssertionExample(
      'const result = twoSum([2, 7, 11, 15], 9);\nassert(Array.isArray(result) && result[0] === 1 && result[1] === 2, "Expected [1, 2]");',
      "function twoSum(nums, target) {}"
    );
    assert.deepEqual(twoSum, {
      fnName: "twoSum",
      args: [
        { name: "nums", value: "[2, 7, 11, 15]" },
        { name: "target", value: "9" },
      ],
      expected: "[1, 2]",
    });
  });

  it("handles ReDoS, deeply nested arrays, and __proto__ keys safely", () => {
    const start = Date.now();
    const redos = parseCodingReferenceSolutions(
      `# ${" ".repeat(50_000)}x`,
      { __proto__: "evil", constructor: "evil", python: "return 1" },
      "__proto__"
    );
    assert.ok(Date.now() - start < 250);
    assert.equal(Object.hasOwn(redos.codeByLanguage, "__proto__"), false);
    assert.equal(Object.hasOwn(redos.codeByLanguage, "constructor"), false);
    assert.equal(redos.codeByLanguage.python, "return 1");

    const deeplyNested = `assertEqual(f(${"[".repeat(1000)}1${"]".repeat(1000)}), 1);`;
    assert.equal(transpileSimpleAssertionToPython(deeplyNested, "def f(x):"), null);
  });
});
