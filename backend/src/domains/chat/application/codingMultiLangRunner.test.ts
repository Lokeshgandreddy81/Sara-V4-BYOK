import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { OsSandboxExecutor } from "../../../platform/sandbox/osSandbox.js";
import {
  clearCodingCapabilitiesCacheForTesting,
  getAvailableCodingLanguages,
  runOsSandboxedPreview,
} from "./codingMultiLangRunner.js";

const hasWalls = await new OsSandboxExecutor().isAvailable();
const walls = { skip: hasWalls ? false : "OS sandbox is not available on this host." };

test("getAvailableCodingLanguages always reports JS/TS and detects OS-sandboxed runtimes", async () => {
  clearCodingCapabilitiesCacheForTesting();
  const caps = await getAvailableCodingLanguages();
  assert.ok(caps.liveLanguages.includes("javascript"));
  assert.ok(caps.liveLanguages.includes("typescript"));
  if (hasWalls) {
    assert.equal(caps.osSandboxAvailable, true);
    assert.ok(caps.liveLanguages.includes("python"));
  }
});

test(
  "runOsSandboxedPreview executes Python 3 tests, stdout, and line diagnostics safely",
  walls,
  async () => {
    const passed = await runOsSandboxedPreview({
      language: "python",
      code: "def two_sum(nums, target):\n    seen = {}\n    for i, v in enumerate(nums):\n        if target - v in seen:\n            return [seen[target - v], i]\n        seen[v] = i\n    return []\n",
      testCases: [
        { id: "c1", name: "basic pair", assertionCode: "assertEqual(two_sum([2, 7], 9), [0, 1])" },
        { id: "c2", name: "dup pair", assertionCode: "assert two_sum([3, 3], 6) == [0, 1]" },
      ],
    });
    assert.equal(passed.status, "passed");
    assert.equal(passed.caseResults?.length, 2);
    assert.equal(
      passed.caseResults?.every((c) => c.passed),
      true
    );

    const failed = await runOsSandboxedPreview({
      language: "python",
      code: "def add(a, b):\n    return a - b\n",
      testCases: [{ id: "c1", name: "sum", assertionCode: "assertEqual(add(2, 3), 5)" }],
    });
    assert.equal(failed.status, "failed");
    assert.match(failed.caseResults?.[0]?.error ?? "", /Expected 5, received -1/);

    const printed = await runOsSandboxedPreview({
      language: "python",
      code: "print('hello from pyodide-free seatbelt')",
      testCases: [],
    });
    assert.equal(printed.status, "passed");
    assert.match(printed.stdout, /hello from pyodide-free seatbelt/);

    const syntaxErr = await runOsSandboxedPreview({
      language: "python",
      code: "def broken(:\n    pass\n",
      testCases: [],
    });
    assert.equal(syntaxErr.status, "error");
    assert.ok((syntaxErr.diagnostics?.length ?? 0) >= 1);
  }
);

test(
  "runOsSandboxedPreview blocks host secrets and files outside the workspace",
  walls,
  async () => {
    const secretPath = path.join(
      await fs.realpath(os.tmpdir()),
      `sara-ml-secret-${Date.now()}.txt`
    );
    await fs.writeFile(secretPath, "TOP_SECRET_VALUE", "utf8");
    const prevSecret = process.env["SARA_MULTILANG_SECRET"];
    process.env["SARA_MULTILANG_SECRET"] = "SECRET_ENV_VALUE";
    try {
      const res = await runOsSandboxedPreview({
        language: "python",
        code: [
          "import os",
          "print('ENV=' + os.environ.get('SARA_MULTILANG_SECRET', 'MISSING'))",
          `try:\n    print(open(${JSON.stringify(secretPath)}).read())\nexcept Exception as e:\n    print('BLOCKED:' + type(e).__name__)`,
        ].join("\n"),
        testCases: [],
      });
      assert.match(res.stdout, /ENV=MISSING/);
      assert.match(res.stdout, /BLOCKED:/);
      assert.doesNotMatch(res.stdout, /TOP_SECRET_VALUE|SECRET_ENV_VALUE/);
    } finally {
      if (prevSecret === undefined) delete process.env["SARA_MULTILANG_SECRET"];
      else process.env["SARA_MULTILANG_SECRET"] = prevSecret;
      await fs.rm(secretPath, { force: true });
    }
  }
);

test("runOsSandboxedPreview enforces timeout on Python infinite loops", walls, async () => {
  const res = await runOsSandboxedPreview({
    language: "python",
    code: "while True:\n    pass\n",
    testCases: [],
    timeoutMs: 1_000,
  });
  assert.equal(res.status, "error");
  assert.equal(res.timedOut, true);
});

test(
  "runOsSandboxedPreview compiles and runs C++ cleanly and reports compile errors",
  walls,
  async () => {
    const caps = await getAvailableCodingLanguages();
    if (!caps.liveLanguages.includes("cpp")) return;
    const ok = await runOsSandboxedPreview({
      language: "cpp",
      code: '#include <iostream>\nint main() { std::cout << "CPP_OK\\n"; return 0; }\n',
      testCases: [],
    });
    assert.equal(ok.status, "passed");
    assert.match(ok.stdout, /CPP_OK/);

    const bad = await runOsSandboxedPreview({
      language: "cpp",
      code: "int main() { return nope; }\n",
      testCases: [],
    });
    assert.equal(bad.status, "error");
    assert.ok((bad.diagnostics?.length ?? 0) >= 1);
  }
);
