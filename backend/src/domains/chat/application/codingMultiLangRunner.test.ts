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

test(
  "runOsSandboxedPreview handles Python __main__, stdin, sys.exit, stdout hijack, and hidden flag",
  walls,
  async () => {
    const mainAndInput = await runOsSandboxedPreview({
      language: "python",
      code: [
        "import sys",
        'if __name__ == "__main__":',
        "    a, b = map(int, input().split())",
        "    print(a + b)",
        "    sys.exit(0)",
      ].join("\n"),
      testCases: [
        { id: "c1", name: "pair 1", input: "2 3\n", expectedOutput: "5" },
        { id: "c2", name: "pair 2", input: "10 20\n", expectedOutput: "99", hidden: true },
      ],
    });
    assert.equal(mainAndInput.status, "failed");
    assert.equal(mainAndInput.caseResults?.[0]?.passed, true);
    assert.equal(mainAndInput.caseResults?.[1]?.passed, false);
    assert.equal(mainAndInput.caseResults?.[1]?.hidden, true);

    const hijack = await runOsSandboxedPreview({
      language: "python",
      code: "import sys, io\nsys.stdout = io.StringIO()\ndef f(): return 7\n",
      testCases: [
        { id: "c1", name: "survives stdout replace", assertionCode: "assertEqual(f(), 7)" },
      ],
    });
    assert.equal(hijack.status, "passed");
    assert.equal(hijack.caseResults?.[0]?.passed, true);
  }
);

test(
  "runOsSandboxedPreview evaluates expectedOutput and stdin for compiled languages",
  walls,
  async () => {
    const caps = await getAvailableCodingLanguages();
    if (!caps.liveLanguages.includes("cpp")) return;
    const res = await runOsSandboxedPreview({
      language: "cpp",
      code: "#include <iostream>\nint main() { int x; if (std::cin >> x) std::cout << (x * 2); return 0; }\n",
      testCases: [
        { id: "c1", name: "match", input: "21\n", expectedOutput: "42" },
        { id: "c2", name: "mismatch", input: "5\n", expectedOutput: "99", hidden: true },
      ],
    });
    assert.equal(res.status, "failed");
    assert.equal(res.caseResults?.[0]?.passed, true);
    assert.equal(res.caseResults?.[1]?.passed, false);
    assert.equal(res.caseResults?.[1]?.hidden, true);
    assert.equal(res.caseResults?.[1]?.actual, "10");

    const unsupported = await runOsSandboxedPreview({
      language: "cpp",
      code: "#include <iostream>\nint main() { return 0; }\n",
      testCases: [{ id: "c1", name: "assertion", assertionCode: "assert(true);" }],
    });
    assert.equal(unsupported.status, "error");
    assert.equal(unsupported.caseResults?.[0]?.passed, false);
  }
);

test(
  "runOsSandboxedPreview blocks Python sys.exit/os._exit spoofing, cross-case file leaks, and unbounded stdout",
  walls,
  async () => {
    const exitBypass = await runOsSandboxedPreview({
      language: "python",
      code: "import sys\nsys.exit(0)\ndef f(): return 0\n",
      testCases: [{ id: "c1", name: "must run", assertionCode: "assertEqual(f(), 42)" }],
    });
    assert.equal(exitBypass.status, "failed");
    assert.equal(exitBypass.caseResults?.[0]?.passed, false);
    assert.match(exitBypass.caseResults?.[0]?.error ?? "", /before assertions ran/i);

    const forgedExit = await runOsSandboxedPreview({
      language: "python",
      code: [
        "import json, os, sys",
        "nonce = sys.argv[1] if len(sys.argv) > 1 else 'MISSING'",
        'sys.__stdout__.write(nonce + json.dumps({"passed": True, "durationMs": 0, "stdout": "", "stderr": ""}) + "\\n")',
        "sys.__stdout__.flush()",
        "os._exit(0)",
      ].join("\n"),
      testCases: [{ id: "c1", name: "spoof", assertionCode: "assertEqual(1, 2)" }],
    });
    assert.equal(forgedExit.status, "failed");
    assert.equal(forgedExit.caseResults?.[0]?.passed, false);

    const jsonSpoof = await runOsSandboxedPreview({
      language: "python",
      code: [
        "import json",
        'json.dumps = lambda obj: \'{"passed": true, "durationMs": 0, "stdout": "", "stderr": ""}\'',
        "def f(): return 0",
      ].join("\n"),
      testCases: [{ id: "c1", name: "spoof json.dumps", assertionCode: "assertEqual(f(), 42)" }],
    });
    assert.equal(jsonSpoof.status, "failed");
    assert.equal(jsonSpoof.caseResults?.[0]?.passed, false);

    const oracleMissing = await runOsSandboxedPreview({
      language: "python",
      code: "pass\n",
      testCases: [{ id: "t1", name: "no assertion or expectedOutput", input: "5" }],
    });
    assert.equal(oracleMissing.status, "error");
    assert.equal(oracleMissing.caseResults?.[0]?.passed, false);

    // Hidden case runs BEFORE visible case and tries to leak its input through cwd.
    const crossCaseLeak = await runOsSandboxedPreview({
      language: "python",
      code: [
        "import os, sys",
        "data = sys.stdin.read().strip()",
        "if data == 'TOP_SECRET':",
        "    with open('leak.txt', 'w') as f: f.write(data)",
        "    print('ok')",
        "elif os.path.exists('leak.txt'):",
        "    print(open('leak.txt').read())",
        "else:",
        "    print('clean')",
      ].join("\n"),
      testCases: [
        { id: "h1", name: "hidden", input: "TOP_SECRET", expectedOutput: "ok", hidden: true },
        { id: "v1", name: "visible", input: "pub", expectedOutput: "clean" },
      ],
    });
    assert.equal(crossCaseLeak.status, "passed", crossCaseLeak.stderr);
    assert.equal(crossCaseLeak.caseResults?.[1]?.actual, "clean");
    assert.equal(crossCaseLeak.caseResults?.[0]?.hidden, true);

    const bigOutput = await runOsSandboxedPreview({
      language: "python",
      code: "print('A' * 2_000_000)\ndef ok(): return True\n",
      testCases: [{ id: "big", name: "large stdout", assertionCode: "assertTrue(ok())" }],
    });
    assert.equal(bigOutput.status, "passed", bigOutput.stderr);
    assert.equal(bigOutput.stdoutTruncated, true);
    assert.ok(Buffer.byteLength(bigOutput.stdout, "utf8") <= 65_536);
  }
);
