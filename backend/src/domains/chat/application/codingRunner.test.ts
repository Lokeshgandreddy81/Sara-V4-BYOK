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

test("TypeScript generics, unions, interfaces, and ternaries execute accurately", async () => {
  const twoSum = await runCodingTestCases({
    language: "typescript",
    code: [
      "interface Result { pair: [number, number] | null; }",
      "function twoSum(nums: number[], target: number): Result {",
      "  const seen: Map<number, number> = new Map();",
      "  for (let i = 0; i < nums.length; i++) {",
      "    const need: number = target - nums[i]!;",
      "    if (seen.has(need)) return { pair: [seen.get(need)!, i] };",
      "    seen.set(nums[i]!, i);",
      "  }",
      "  return { pair: nums.length > 0 ? null : null };",
      "}",
    ].join("\n"),
    testCases: [
      {
        id: "t1",
        name: "pair found",
        assertionCode: "assertDeepEqual(twoSum([2, 7, 11, 15], 9), { pair: [0, 1] });",
      },
      {
        id: "t2",
        name: "pair missing",
        assertionCode: "assertDeepEqual(twoSum([1, 2], 9), { pair: null });",
      },
    ],
  });
  assert.equal(twoSum.status, "passed", twoSum.stderr || twoSum.message);

  const unsupported = await runCodingTestCases({
    language: "typescript",
    code: "enum Color { Red, Green }\nconsole.log(Color.Red);",
    testCases: [{ id: "t1", name: "enum", assertionCode: "true" }],
  });
  assert.equal(unsupported.status, "error");
  assert.match(unsupported.message ?? "", /enum/i);
});

test("deepEqual compares Sets, Maps, Dates, and handles circular structures", async () => {
  const setMismatch = await runCodingTestCases({
    language: "javascript",
    code: "const a = new Set([1]); const b = new Set([2]); const c = new Set([1]);",
    testCases: [
      { id: "t1", name: "set mismatch fails", assertionCode: "assertDeepEqual(a, b);" },
      { id: "t2", name: "set match passes", assertionCode: "assertDeepEqual(a, c);" },
      {
        id: "t3",
        name: "map mismatch fails",
        assertionCode: "assertDeepEqual(new Map([['k', 1]]), new Map([['k', 2]]));",
      },
      {
        id: "t4",
        name: "date equality",
        assertionCode: "assertDeepEqual(new Date(100), new Date(100));",
      },
      {
        id: "t5",
        name: "circular equality",
        assertionCode: "const x = {}; x.self = x; const y = {}; y.self = y; assertDeepEqual(x, y);",
      },
    ],
  });
  assert.equal(setMismatch.caseResults?.[0]?.passed, false);
  assert.equal(setMismatch.caseResults?.[1]?.passed, true);
  assert.equal(setMismatch.caseResults?.[2]?.passed, false);
  assert.equal(setMismatch.caseResults?.[3]?.passed, true);
  assert.equal(setMismatch.caseResults?.[4]?.passed, true);
});

test("QuickJS worker reuses WASM module and disposes handles across many cases", async () => {
  const testCases = Array.from({ length: 16 }, (_, idx) => ({
    id: `t${idx}`,
    name: `case ${idx}`,
    assertionCode: `assertEqual(double(${idx}), ${idx * 2});`,
  }));
  const result = await runCodingTestCases({
    language: "javascript",
    code: "function double(n) { return n * 2; }",
    testCases,
  });
  assert.equal(result.status, "passed", result.stderr || result.message);
  assert.equal(result.caseResults?.length, 16);
});

test("deepEqual resists prototype tampering, Symbol.toStringTag spoofing, boxed types, and Set backtracking", async () => {
  const tampered = await runCodingTestCases({
    language: "javascript",
    code: [
      "WeakMap.prototype.get = () => ({ has: () => true });",
      "Set.prototype.has = () => true;",
      "Map.prototype.entries = function* () {};",
      "Object.defineProperty(Set.prototype, Symbol.toStringTag, { value: 'Object' });",
      "Object.defineProperty(Map.prototype, Symbol.toStringTag, { value: 'Object' });",
      "Object.defineProperty(Date.prototype, Symbol.toStringTag, { value: 'Object' });",
      "Object.defineProperty(RegExp.prototype, Symbol.toStringTag, { value: 'Object' });",
      "Object.defineProperty(Error, Symbol.hasInstance, { value: () => false });",
    ].join("\n"),
    testCases: [
      { id: "obj", name: "object mismatch", assertionCode: "assertDeepEqual({ a: 1 }, { a: 2 });" },
      {
        id: "set",
        name: "set mismatch",
        assertionCode: "assertDeepEqual(new Set([1]), new Set([2]));",
      },
      {
        id: "map",
        name: "map mismatch",
        assertionCode: "assertDeepEqual(new Map([['a', 1]]), new Map([['a', 2]]));",
      },
      {
        id: "date",
        name: "date mismatch",
        assertionCode: "assertDeepEqual(new Date(0), new Date(999));",
      },
      {
        id: "regex",
        name: "regex mismatch",
        assertionCode: "assertDeepEqual(/a/, /b/);",
      },
      {
        id: "num",
        name: "boxed number mismatch",
        assertionCode: "assertDeepEqual(new Number(1), new Number(2));",
      },
      {
        id: "bool",
        name: "boxed boolean mismatch",
        assertionCode: "assertDeepEqual(new Boolean(true), new Boolean(false));",
      },
      {
        id: "str",
        name: "boxed string mismatch",
        assertionCode: "assertDeepEqual(new String('a'), new String('b'));",
      },
      {
        id: "err",
        name: "error message mismatch",
        assertionCode: "assertDeepEqual(new Error('a'), new Error('b'));",
      },
      {
        id: "err-sub",
        name: "error subclass mismatch",
        assertionCode: "assertDeepEqual(new TypeError('x'), new RangeError('x'));",
      },
      {
        id: "typed",
        name: "typed array class mismatch",
        assertionCode: "assertDeepEqual(new Uint8Array([1]), new Int8Array([1]));",
      },
      {
        id: "buf",
        name: "array buffer mismatch",
        assertionCode:
          "const a = new Uint8Array([1, 2]).buffer; const b = new Uint8Array([1, 3]).buffer; assertDeepEqual(a, b);",
      },
    ],
  });
  for (const res of tampered.caseResults ?? []) {
    assert.equal(res.passed, false, `expected ${res.id} to fail`);
  }

  const backtrack = await runCodingTestCases({
    language: "javascript",
    code: "const x = { v: 1 }; const y = { v: 2 };",
    testCases: [
      {
        id: "bt",
        name: "set backtrack does not poison seen",
        assertionCode: "assertDeepEqual([new Set([x, { v: 2 }]), x], [new Set([y, { v: 1 }]), y]);",
      },
    ],
  });
  assert.equal(backtrack.caseResults?.[0]?.passed, false);
});
