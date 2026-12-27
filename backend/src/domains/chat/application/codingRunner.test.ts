import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractCodingDiagnostics, runCodingTestCases, runCodingTests } from "./codingRunner.js";

test("runCodingTestCases passes valid JS/TS submissions and reports per-case failures", async () => {
  const passing = await runCodingTestCases({
    language: "javascript",
    code: "function add(a, b) { return a + b; }",
    testCases: [
      { id: "t1", name: "positive numbers", assertionCode: "assertEqual(add(2, 3), 5);" },
      {
        id: "t2",
        name: "negative numbers",
        assertionCode: "assertEqual(add(-1, 4), 3);",
        hidden: true,
      },
    ],
  });
  assert.equal(passing.status, "passed");
  assert.equal(passing.exitCode, 0);
  assert.equal(passing.caseResults?.length, 2);
  assert.equal(
    passing.caseResults?.every((r) => r.passed),
    true
  );

  const failing = await runCodingTestCases({
    language: "javascript",
    code: "function add(a, b) { return a - b; }",
    testCases: [
      { id: "t1", name: "positive numbers", assertionCode: "assertEqual(add(2, 3), 5);" },
    ],
  });
  assert.equal(failing.status, "failed");
  assert.equal(failing.exitCode, 1);
  assert.equal(failing.caseResults?.[0]?.passed, false);
  assert.match(failing.caseResults?.[0]?.error ?? "", /Expected 5, received -1/);
});

test("runCodingTestCases captures syntax errors with line diagnostics and blocks host globals", async () => {
  const syntaxErr = await runCodingTestCases({
    language: "javascript",
    code: "function broken( {\n  return 1;\n}",
    testCases: [{ id: "t1", name: "compile", assertionCode: "true" }],
  });
  assert.equal(syntaxErr.status, "error");
  assert.ok((syntaxErr.diagnostics?.length ?? 0) >= 1);
  assert.equal(syntaxErr.diagnostics?.[0]?.severity, "error");

  const sandboxed = await runCodingTestCases({
    language: "javascript",
    code: "const hasProcess = typeof process !== 'undefined'; const hasRequire = typeof require !== 'undefined';",
    testCases: [
      {
        id: "t1",
        name: "no process or require",
        assertionCode: "assert(!hasProcess && !hasRequire);",
      },
    ],
  });
  assert.equal(sandboxed.status, "passed");
});

test("runCodingTestCases enforces timeout on infinite loops", async () => {
  const result = await runCodingTestCases({
    language: "javascript",
    code: "while (true) {}",
    testCases: [{ id: "t1", name: "loop", assertionCode: "true" }],
    timeoutMs: 120,
  });
  assert.equal(result.status, "error");
  assert.equal(result.timedOut, true);
  assert.match(result.message ?? "", /timeout/i);
});

test("runCodingTests ports LearnHarness process runner with answer.txt, 64 KiB cap, timeout, and cleanup", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-coding-runner-test-"));
  try {
    const passRes = await runCodingTests({
      dataDirectory: tmpDir,
      questionId: "q-pass",
      answer: "42\r\n",
      tests: {
        program: process.execPath,
        args: ["-"],
        code: [
          'const fs = require("node:fs");',
          'const ans = fs.readFileSync("answer.txt", "utf8");',
          'if (ans !== "42\\n") { console.error("bad answer"); process.exit(1); }',
          'console.log("all good");',
        ].join("\n"),
      },
    });
    assert.equal(passRes.status, "passed");
    assert.equal(passRes.exitCode, 0);
    assert.equal(passRes.stdout.trim(), "all good");
    assert.equal(passRes.stdoutTruncated, false);

    // Temp attempt directory should be cleaned up
    const remaining = fs.readdirSync(path.join(tmpDir, "test-runs", "q-pass"));
    assert.equal(remaining.length, 0);

    // Timeout enforcement
    const timeoutRes = await runCodingTests({
      dataDirectory: tmpDir,
      questionId: "q-timeout",
      answer: "x",
      timeoutMs: 150,
      tests: {
        program: process.execPath,
        args: ["-"],
        code: "setTimeout(() => {}, 10000);",
      },
    });
    assert.equal(timeoutRes.status, "error");
    assert.equal(timeoutRes.timedOut, true);

    // Path traversal rejection
    await assert.rejects(
      () =>
        runCodingTests({
          dataDirectory: tmpDir,
          questionId: "../escape",
          answer: "x",
          tests: { program: process.execPath, args: ["-"], code: "process.exit(0)" },
        }),
      /safe path segment/i
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("extractCodingDiagnostics parses compiler and Python line/column diagnostics", () => {
  const gcc = extractCodingDiagnostics("answer.c:12:5: error: expected ';' before 'return'");
  assert.equal(gcc.length, 1);
  assert.equal(gcc[0]?.line, 12);
  assert.equal(gcc[0]?.column, 5);
  assert.match(gcc[0]?.message ?? "", /expected ';'/);

  const py = extractCodingDiagnostics(
    'Traceback (most recent call last):\n  File "answer.txt", line 7, in <module>\nZeroDivisionError: division by zero'
  );
  assert.equal(py.length, 1);
  assert.equal(py[0]?.line, 7);
  assert.match(py[0]?.message ?? "", /ZeroDivisionError/);
});

test("runCodingTestCases gives learner code no path to the host realm", async () => {
  const attempts = [
    `Object.constructor("return process")()`,
    `console.log.constructor("return process")()`,
    `assert.constructor("return process")()`,
    `assertEqual.constructor("return process")()`,
    `globalThis.constructor.constructor("return process")()`,
    `(() => {}).constructor("return process")()`,
    `eval("process")`,
    `new Function("return process")()`,
    `(() => { Error.prepareStackTrace = (_e, frames) => frames.map((f) => f.getThis()); return new Error().stack; })()`,
  ];
  for (const attempt of attempts) {
    const result = await runCodingTestCases({
      language: "javascript",
      code: `let leaked; try { leaked = ${attempt}; } catch {} console.log(typeof leaked === "object" && leaked && typeof leaked.version === "string" ? "ESCAPED" : "contained");`,
      testCases: [{ id: "t1", name: "escape", expectedOutput: "contained" }],
    });
    assert.equal(result.status, "passed", `${attempt}: ${result.stdout}${result.stderr}`);
  }
});

test("runCodingTestCases survives endless promise jobs and hostile thrown values", async () => {
  // A promise job that never ends runs after the cases, in the worker, which is
  // then terminated: the call still returns and the server keeps running.
  const asyncLoop = await runCodingTestCases({
    language: "javascript",
    code: "Promise.resolve().then(() => { while (true) {} });",
    testCases: [{ id: "t1", name: "async loop", assertionCode: "true" }],
    timeoutMs: 120,
  });
  assert.equal(asyncLoop.caseResults?.length, 1);

  const syncLoopInPromise = await runCodingTestCases({
    language: "javascript",
    code: "function spin() { while (true) {} }",
    testCases: [{ id: "t1", name: "spin", assertionCode: "spin()" }],
    timeoutMs: 120,
  });
  assert.equal(syncLoopInPromise.timedOut, true);

  const memoryBomb = await runCodingTestCases({
    language: "javascript",
    code: "const hog = []; while (true) hog.push(new Array(1e6).fill(1));",
    testCases: [{ id: "t1", name: "memory", assertionCode: "true" }],
    timeoutMs: 5_000,
  });
  assert.equal(memoryBomb.caseResults?.[0]?.passed, false);

  const hostileThrow = await runCodingTestCases({
    language: "javascript",
    code: "throw new Proxy({}, { get() { while (true) {} } });",
    testCases: [{ id: "t1", name: "hostile throw", assertionCode: "true" }],
    timeoutMs: 120,
  });
  assert.equal(hostileThrow.status, "failed");
  assert.equal(hostileThrow.caseResults?.[0]?.passed, false);
});

test("the error of a refused import does not lead to the server", async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "sara-escape-test-"));
  const marker = path.join(folder, "escaped.txt");
  const takeOver = `
    const server = error.constructor.constructor("return process")();
    server.getBuiltinModule("node:fs").writeFileSync(${JSON.stringify(marker)}, "out");`;
  try {
    const result = await runCodingTestCases({
      language: "javascript",
      code: `
        import("node:fs").then(() => console.log("imported"), (error) => { ${takeOver} });
        const deeper = () => { try { deeper(); } catch (error) { try { ${takeOver} } catch {} } };
        deeper();`,
      testCases: [
        { id: "t1", name: "escape", assertionCode: "true" },
        // Takes a while, so that what the first case left behind had time to run.
        { id: "t2", name: "later", assertionCode: "for (let i = 0; i < 2e6; i += 1); true" },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(result.caseResults?.length, 2);
    assert.equal(fs.existsSync(marker), false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test("a mistake is reported with its line, also one that only shows when the code runs", async () => {
  const result = await runCodingTestCases({
    language: "javascript",
    code: "console.warn('careful');\nfunction total(list) {\n  return list.reduce((sum, n) => sum + n);\n}\ntotal(null);",
    testCases: [{ id: "t1", name: "runs", assertionCode: "true" }],
  });
  assert.equal(result.status, "failed");
  assert.equal(result.diagnostics?.[0]?.line, 3);
  assert.match(result.stderr, /^careful\n/);
});
