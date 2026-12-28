import assert from "node:assert/strict";
import { describe, it } from "node:test";
import React from "react";
Object.assign(globalThis, { React });
import { renderToStaticMarkup } from "react-dom/server";
import type { CodingGradeResult, SanitizedCodingChallenge } from "@charan-interiors/contracts";
import {
  CODING_LANGUAGE_OPTIONS,
  CodingChallengeCard,
  applyCodingEditorKey,
  getCodingEditorKeyAction,
  canRevealReferenceSolution,
  getCodingLanguageLabel,
  getCodingResultBadge,
  isCodingAnswerReady,
  normalizeCodingLanguage,
  normalizeCodingLineEndings,
  resolveDisplayedSolution,
  shouldBypassSandboxForLanguage,
} from "./CodingChallengeCard";

const BASE_CHALLENGE: SanitizedCodingChallenge = {
  id: "two-sum",
  title: "Two Sum",
  prompt: "Return indices of two numbers that add up to target.",
  language: "typescript",
  starterCode: "function twoSum(nums: number[], target: number): number[] {\n  return [];\n}",
  testCases: [
    { id: "pub-1", name: "basic pair", assertionCode: "assertEqual(twoSum([2,7], 9), [0,1]);" },
    { id: "hid-1", name: "negative pair", hidden: true },
  ],
  hiddenTestCount: 1,
  hints: ["Track seen values in a Map."],
  solutionRevealed: false,
  referenceSolution: "const SECRET_MODEL_SOLUTION = true;",
  createdAt: 1700000000000,
};

describe("CodingChallengeCard & LearnHarness UI invariants", () => {
  it("normalizes CRLF/CR line endings and gates submission on non-whitespace input", () => {
    assert.equal(normalizeCodingLineEndings("a\r\nb\rc"), "a\nb\nc");
    assert.equal(isCodingAnswerReady(""), false);
    assert.equal(isCodingAnswerReady("   \n\t  "), false);
    assert.equal(isCodingAnswerReady("  return 1; "), true);
  });

  it("maps test result statuses to exact LearnHarness badge labels", () => {
    assert.deepEqual(getCodingResultBadge({ status: "passed" }), {
      label: "Tests passed",
      tone: "pass",
    });
    assert.deepEqual(getCodingResultBadge({ status: "failed" }), {
      label: "Tests failed",
      tone: "fail",
    });
    assert.deepEqual(getCodingResultBadge({ status: "error" }), {
      label: "Could not run tests",
      tone: "error",
    });
  });

  it("never leaks referenceSolution in rendered markup before pass or explicit reveal", () => {
    assert.equal(canRevealReferenceSolution(BASE_CHALLENGE, null), false);
    assert.equal(resolveDisplayedSolution(BASE_CHALLENGE, null), undefined);

    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeCard, {
        challenge: BASE_CHALLENGE,
        onRequestRevealSolution: () => undefined,
      })
    );

    assert.ok(html.includes("Two Sum"));
    assert.ok(html.includes('data-testid="coding-card-language"'));
    assert.ok(html.includes("typescript"));
    assert.ok(html.includes("+1 hidden"));
    assert.ok(html.includes('data-testid="coding-reveal-request"'));
    assert.ok(!html.includes("SECRET_MODEL_SOLUTION"));
    assert.ok(!html.includes('data-testid="coding-solution-body"'));
  });

  it("keeps the default inline presentation order and header wrapper", () => {
    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeCard, { challenge: BASE_CHALLENGE })
    );

    assert.ok(html.indexOf("Two Sum") < html.indexOf("Return indices of two numbers"));
    assert.ok(
      html.indexOf("Return indices of two numbers") <
        html.indexOf('data-testid="coding-editor-textarea"')
    );
    assert.equal(
      html.split('class="flex flex-wrap items-center justify-between gap-2 border-b').length - 1,
      1
    );
  });

  it("provides all four presentation regions to a custom renderer", () => {
    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeCard, {
        challenge: BASE_CHALLENGE,
        renderSections: ({ problemHeader, codeHeader, problemContent, codeContent }) =>
          React.createElement(
            "div",
            null,
            React.createElement("header", { "data-region": "problem-header" }, problemHeader),
            React.createElement("header", { "data-region": "code-header" }, codeHeader),
            React.createElement("section", { "data-region": "problem-content" }, problemContent),
            React.createElement("section", { "data-region": "code-content" }, codeContent)
          ),
      })
    );

    for (const region of ["problem-header", "code-header", "problem-content", "code-content"]) {
      assert.ok(html.includes(`data-region="${region}"`));
    }
    assert.ok(html.includes("Two Sum"));
    assert.ok(html.includes('data-testid="coding-card-language"'));
    assert.ok(html.includes("Return indices of two numbers"));
    assert.ok(html.includes('data-testid="coding-editor-textarea"'));
  });

  it("renders test results, truncation notice, diagnostics, and unlocks model solution on pass", () => {
    const passedGrade: CodingGradeResult = {
      challengeId: "two-sum",
      passed: true,
      passedCount: 2,
      totalCount: 2,
      caseResults: [
        { id: "pub-1", name: "basic pair", passed: true, hidden: false },
        { id: "hid-1", name: "negative pair", passed: true, hidden: true },
      ],
      testResult: {
        status: "passed",
        exitCode: 0,
        stdout: "All tests ok",
        stderr: "",
        stdoutTruncated: true,
        stderrTruncated: false,
      },
      diagnostics: [],
      attemptNumber: 1,
      solutionRevealed: true,
      referenceSolution: "function twoSum(nums, target) { /* map solution */ }",
    };

    assert.equal(canRevealReferenceSolution(BASE_CHALLENGE, passedGrade), true);
    assert.equal(
      resolveDisplayedSolution(BASE_CHALLENGE, passedGrade),
      passedGrade.referenceSolution
    );

    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeCard, {
        challenge: BASE_CHALLENGE,
        grade: passedGrade,
        initialOutputOpen: true,
        initialSolutionOpen: true,
      })
    );

    assert.ok(html.includes("Tests passed"));
    assert.ok(html.includes("2/2 passed"));
    assert.ok(html.includes("Stdout truncated at 64 KiB."));
    assert.ok(html.includes("Model solution"));
    assert.ok(html.includes("/* map solution */"));
  });

  it("exposes sharp language dropdown options and bypasses JS sandbox for switched non-JS languages", () => {
    assert.deepEqual(
      CODING_LANGUAGE_OPTIONS.map((opt) => opt.id),
      ["python", "cpp", "c", "java", "javascript", "html", "css"]
    );
    assert.equal(normalizeCodingLanguage("js"), "javascript");
    assert.equal(normalizeCodingLanguage("c++"), "cpp");
    assert.equal(normalizeCodingLanguage("py"), "python");
    assert.equal(getCodingLanguageLabel("cpp"), "C++");
    assert.equal(getCodingLanguageLabel("html"), "HTML");
    assert.equal(getCodingLanguageLabel("css"), "CSS");

    // Staying on JS/TS or the challenge's own native language uses the runner; switching a JS
    // challenge to Python/C++/C/Java/HTML/CSS routes straight to Sara review instead of crashing.
    assert.equal(shouldBypassSandboxForLanguage("javascript", "javascript"), false);
    assert.equal(shouldBypassSandboxForLanguage("javascript", "typescript"), false);
    assert.equal(shouldBypassSandboxForLanguage("python", "python"), false);
    for (const lang of ["python", "cpp", "c", "java", "html", "css"]) {
      assert.equal(shouldBypassSandboxForLanguage("javascript", lang), true);
    }

    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeCard, {
        challenge: { ...BASE_CHALLENGE, language: "javascript" },
      })
    );
    assert.match(html, /data-testid="coding-card-language"[^>]*data-language="javascript"/);
    assert.match(html, /rounded-\[4px\]/);
    assert.match(html, /aria-haspopup="listbox"/);
    assert.match(html, /JavaScript/);
  });

  it("supports caret indentation, block indent/outdent, and carried indentation on Enter", () => {
    assert.deepEqual(applyCodingEditorKey("abc", 1, 1, "Tab"), {
      value: "a  bc",
      selectionStart: 3,
      selectionEnd: 3,
    });

    const value = "if {\n  one();\n  two();\n}";
    const selectionStart = value.indexOf("one();");
    const selectionEnd = value.indexOf("\n}");
    const indented = applyCodingEditorKey(value, selectionStart, selectionEnd, "Tab");
    assert.deepEqual(indented, {
      value: "if {\n    one();\n    two();\n}",
      selectionStart: selectionStart + 2,
      selectionEnd: selectionEnd + 4,
    });

    assert.deepEqual(
      applyCodingEditorKey(
        indented!.value,
        indented!.selectionStart,
        indented!.selectionEnd,
        "Tab",
        true
      ),
      {
        value,
        selectionStart,
        selectionEnd,
      }
    );

    assert.deepEqual(applyCodingEditorKey("  return 3;", 11, 11, "Enter"), {
      value: "  return 3;\n  ",
      selectionStart: 14,
      selectionEnd: 14,
    });
    assert.equal(applyCodingEditorKey("abc", 1, 1, "ArrowLeft"), null);
  });

  it("renders an explicit hint for the editor's indentation shortcuts", () => {
    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeCard, { challenge: BASE_CHALLENGE })
    );

    assert.ok(html.includes("Tab indents, Shift+Tab outdents, Enter keeps indent"));
    assert.ok(html.includes("Press Escape for focus navigation."));
    assert.ok(html.includes('role="status" aria-live="polite" aria-atomic="true"'));
    assert.ok(html.includes('data-testid="coding-editor-mode-toggle"'));
    assert.ok(html.includes('aria-label="Switch to focus navigation mode"'));
  });

  it("keeps workspace helper copy compact while retaining the editor's accessible label", () => {
    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeCard, {
        challenge: BASE_CHALLENGE,
        workspacePresentation: true,
      })
    );

    assert.ok(html.includes('aria-label="Select language: TypeScript"'));
    assert.ok(html.includes("Code editor (TypeScript)"));
    assert.ok(html.includes("Tab indents · Shift+Tab outdents"));
    assert.ok(html.includes('data-testid="coding-problem-tab-description"'));
    assert.ok(html.includes('data-testid="coding-problem-tab-solution"'));
    assert.ok(html.includes('data-testid="coding-problem-tab-submissions"'));
    assert.ok(html.includes("Input:"));
    assert.ok(html.includes("Output:"));
    assert.ok(!html.includes('data-testid="coding-tray-tab-solution"'));
    assert.ok(!html.includes("Sandboxed execution · 30s timeout"));
    assert.ok(!html.includes("Model solution unlocks after passing all tests"));
  });

  it("preserves native Tab focus navigation when indentation mode is toggled off", () => {
    assert.equal(getCodingEditorKeyAction("indentation", "Tab"), "indent");
    assert.equal(getCodingEditorKeyAction("indentation", "Tab", true), "outdent");
    assert.equal(getCodingEditorKeyAction("focus-navigation", "Tab"), "native");
    assert.equal(getCodingEditorKeyAction("focus-navigation", "Tab", true), "native");
    assert.equal(getCodingEditorKeyAction("focus-navigation", "Escape"), "toggle-mode");
    assert.equal(getCodingEditorKeyAction("indentation", "Escape"), "toggle-mode");
  });

  it("renders rich Markdown explanation and per-language solution tabs cleanly", () => {
    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeCard, {
        challenge: {
          ...BASE_CHALLENGE,
          language: "python",
          solutionRevealed: true,
          referenceSolution:
            "### Solution Explanation\n\nUse a **hash map** for $O(n)$ lookup.\n\n- Store seen values\n- Return pair indices\n\n```javascript\nfunction addOne(n) { return n + 1; }\n```",
          referenceSolutions: {
            python: "def addOne(n):\n    return n + 1",
            javascript: "function addOne(n) {\n  return n + 1;\n}",
          },
        },
        initialSolutionOpen: true,
      })
    );

    assert.ok(html.includes('data-testid="coding-solution-explanation"'));
    assert.ok(html.includes("<strong>hash map</strong>"));
    assert.ok(!html.includes("### Solution Explanation"));
    assert.ok(!html.includes("**hash map**"));
    assert.ok(html.includes('data-testid="coding-solution-lang-python"'));
    assert.ok(html.includes('data-testid="coding-solution-lang-cpp"'));
    assert.ok(html.includes("def addOne(n):"));
    assert.ok(!html.includes("function addOne(n)"));
  });

  it("shows an honest fallback notice and Ask Sara button when selected language solution is missing", () => {
    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeCard, {
        challenge: {
          ...BASE_CHALLENGE,
          language: "javascript",
          solutionRevealed: true,
          referenceSolution: "### Explanation\nSimple return.\n\n```javascript\nreturn 1;\n```",
        },
        draft: {
          language: "python",
          code: "def solve():\n    pass",
        },
        onRequestLanguageSolution: () => {},
        initialSolutionOpen: true,
      })
    );

    assert.ok(html.includes('data-testid="coding-solution-fallback-notice"'));
    assert.ok(html.includes("No Python solution bundled"));
    assert.ok(html.includes('data-testid="coding-solution-ask-lang"'));
    assert.ok(html.includes("Ask Sara for Python"));
  });

  it("renders problem statement in LeetCode order with rich Markdown, borderless samples, and stacked hints", () => {
    const html = renderToStaticMarkup(
      React.createElement(CodingChallengeCard, {
        challenge: {
          ...BASE_CHALLENGE,
          prompt:
            "Given `nums`, find pair.\n\n### Example 1:\n```js\ntwoSum([2, 7], 9); // returns [0, 1]\n```\n\n### Constraints:\n- `2 <= nums.length <= 10^4`",
          hints: ["Use a hash map.", "Check complement first."],
        },
        workspacePresentation: true,
      })
    );

    assert.ok(!html.includes("### Example 1:"));
    assert.ok(!html.includes("### Constraints:"));
    assert.ok(html.includes("Sample Case 1:"));
    assert.ok(html.includes("coding-problem-example-block"));
    assert.ok(html.includes("Hint 1"));
    assert.ok(html.includes("Hint 2"));
    assert.ok(html.indexOf("Sample Case 1:") < html.indexOf("Constraints:"));
    assert.ok(html.indexOf("Constraints:") < html.indexOf("Hint 1"));
  });
});
