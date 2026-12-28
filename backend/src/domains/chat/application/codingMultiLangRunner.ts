import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  CODING_OUTPUT_LIMIT_BYTES,
  normalizeCodingLineEndings,
  type CodingCapabilitiesResponse,
  type CodingTestCase,
  type CodingTestCaseResult,
  type CodingTestResult,
} from "@charan-interiors/contracts";
import { OsSandboxExecutor } from "../../../platform/sandbox/osSandbox.js";
import { runCommand } from "../../../platform/sandbox/sandboxExecutor.js";
import { extractCodingDiagnostics } from "./codingRunner.js";

const DEFAULT_MULTI_LANG_TIMEOUT_MS = 5_000;

export type OsSandboxedLanguage = "python" | "cpp" | "c" | "java";

const OS_SANDBOX_LANGUAGES: readonly OsSandboxedLanguage[] = ["python", "cpp", "c", "java"];

function normalizeLang(language: string): string {
  const key = language.trim().toLowerCase();
  if (key === "py" || key === "python" || key === "python3") return "python";
  if (key === "cpp" || key === "c++" || key === "cc" || key === "cxx") return "cpp";
  if (key === "c") return "c";
  if (key === "java") return "java";
  if (key === "ts" || key === "typescript") return "typescript";
  if (key === "js" || key === "javascript" || key === "node") return "javascript";
  return key;
}

export function isOsSandboxedLanguage(language: string): language is OsSandboxedLanguage {
  return (OS_SANDBOX_LANGUAGES as readonly string[]).includes(normalizeLang(language));
}

function commandExists(program: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile("which", [program], { timeout: 2_000 }, (err) => resolve(!err));
  });
}

function capOutput(
  raw: string,
  limit = CODING_OUTPUT_LIMIT_BYTES
): {
  text: string;
  truncated: boolean;
} {
  const buf = Buffer.from(raw, "utf8");
  if (buf.length <= limit) return { text: raw, truncated: false };
  let end = limit;
  while (end > 0 && ((buf[end] ?? 0) & 0xc0) === 0x80) end -= 1;
  return { text: buf.subarray(0, end).toString("utf8"), truncated: true };
}

let cachedCapabilities: { expiresAt: number; value: CodingCapabilitiesResponse } | null = null;

/** Probes kernel sandbox + installed compilers once per minute; always includes QuickJS JS/TS. */
export async function getAvailableCodingLanguages(): Promise<CodingCapabilitiesResponse> {
  if (cachedCapabilities && cachedCapabilities.expiresAt > Date.now()) {
    return cachedCapabilities.value;
  }
  const live = ["javascript", "typescript"];
  const disabled = process.env["SARA_CODING_OS_SANDBOX"]?.trim() === "disabled";
  const osSandboxAvailable = disabled ? false : await new OsSandboxExecutor().isAvailable();
  if (osSandboxAvailable) {
    const [hasPython, hasGpp, hasGcc, hasJavac, hasJava] = await Promise.all([
      commandExists("python3"),
      commandExists("g++"),
      commandExists("gcc"),
      commandExists("javac"),
      commandExists("java"),
    ]);
    if (hasPython) live.push("python");
    if (hasGpp) live.push("cpp");
    if (hasGcc) live.push("c");
    if (hasJavac && hasJava) live.push("java");
  }
  const value: CodingCapabilitiesResponse = { liveLanguages: live, osSandboxAvailable };
  cachedCapabilities = { value, expiresAt: Date.now() + 60_000 };
  return value;
}

export function clearCodingCapabilitiesCacheForTesting(): void {
  cachedCapabilities = null;
}

const PYTHON_ASSERT_PREAMBLE = `
import json as _sara_json
_sara_last = {"has": False, "actual": None, "expected": None}
def _sara_fmt(_val):
    try:
        _s = _sara_json.dumps(_val)
    except Exception:
        _s = repr(_val)
    return _s[:4000]
def assertEqual(actual, expected, message=None):
    _sara_last["has"] = True
    _sara_last["actual"] = _sara_fmt(actual)
    _sara_last["expected"] = _sara_fmt(expected)
    if actual != expected:
        raise AssertionError(message or f"Expected {expected!r}, received {actual!r}")
def assertDeepEqual(actual, expected, message=None):
    assertEqual(actual, expected, message)
def assertTrue(cond, message="Assertion failed"):
    if not cond:
        raise AssertionError(message)
`;

function buildPythonDriver(cases: readonly CodingTestCase[], markerNonce: string): string {
  const serialized = JSON.stringify(
    cases.map((tc) => ({
      id: tc.id,
      name: tc.name,
      hidden: Boolean(tc.hidden),
      assertionCode: tc.assertionCode ?? "",
      expectedOutput: tc.expectedOutput,
    }))
  );
  return `${PYTHON_ASSERT_PREAMBLE}
import contextlib as _ctx, io as _io, time as _time, traceback as _tb
_sara_assert_eq = assertEqual
_sara_assert_deep_eq = assertDeepEqual
_sara_assert_true = assertTrue
_sara_cases = _sara_json.loads(${JSON.stringify(serialized)})
_sara_results = []
for _tc in _sara_cases:
    _out = _io.StringIO()
    _err = _io.StringIO()
    _t0 = _time.perf_counter()
    _passed = True
    _error = ""
    _actual = None
    _expected = _tc.get("expectedOutput")
    _sara_last["has"] = False
    _sara_last["actual"] = None
    _sara_last["expected"] = None
    try:
        _user_ns = {}
        with _ctx.redirect_stdout(_out), _ctx.redirect_stderr(_err):
            with open("answer.py", "r", encoding="utf-8") as _f:
                _src = _f.read()
            exec(compile(_src, "answer.py", "exec"), _user_ns)
            if _tc["assertionCode"].strip():
                _assert_ns = dict(_user_ns)
                _assert_ns["assertEqual"] = _sara_assert_eq
                _assert_ns["assertDeepEqual"] = _sara_assert_deep_eq
                _assert_ns["assertTrue"] = _sara_assert_true
                exec(compile(_tc["assertionCode"], f"test-{_tc['id']}.py", "exec"), _assert_ns)
        if _sara_last["has"]:
            _actual = _sara_last["actual"]
            _expected = _sara_last["expected"]
        if not _tc["assertionCode"].strip() and _expected is not None:
            _actual_text = _out.getvalue().strip()
            _actual = _actual_text
            if _actual_text != str(_expected).strip():
                _passed = False
                _error = f"Expected output {str(_expected).strip()!r}, received {_actual_text!r}"
    except Exception as _exc:
        _passed = False
        if _sara_last["has"]:
            _actual = _sara_last["actual"]
            _expected = _sara_last["expected"]
        _tb_lines = _tb.format_exception(type(_exc), _exc, _exc.__traceback__)
        _err.write("".join(_tb_lines))
        _error = f"{type(_exc).__name__}: {_exc}"
    _ms = max(0, int(round((_time.perf_counter() - _t0) * 1000)))
    _entry = {
        "id": _tc["id"],
        "name": _tc["name"],
        "hidden": bool(_tc.get("hidden")),
        "passed": _passed,
        "durationMs": _ms,
        "stdout": _out.getvalue(),
        "stderr": _err.getvalue(),
    }
    if _error:
        _entry["error"] = _error
    if _actual is not None:
        _entry["actual"] = _actual
    if _expected is not None:
        _entry["expected"] = str(_expected)
    _sara_results.append(_entry)
print("__SARA_RESULTS_${markerNonce}__" + _sara_json.dumps(_sara_results))
`;
}

async function createTempSandboxPaths() {
  const realTmp = await fs.realpath(os.tmpdir());
  const baseDir = await fs.mkdtemp(path.join(realTmp, "sara-code-"));
  const paths = {
    baseDir,
    workspaceDir: path.join(baseDir, "workspace"),
    skillsMountDir: path.join(baseDir, "skills"),
    attachmentsDir: path.join(baseDir, "attachments"),
  };
  await Promise.all([
    fs.mkdir(paths.workspaceDir),
    fs.mkdir(paths.skillsMountDir),
    fs.mkdir(paths.attachmentsDir),
  ]);
  return paths;
}

/**
 * Executes Python 3, C++, C, or Java learner code inside Sara's OS-level sandbox
 * (`sandbox-exec` Seatbelt on macOS, `bwrap` bubblewrap on Linux) with zero network access,
 * cleared environment, ephemeral temp workspace, 5s timeout, and 64 KiB output caps.
 */
export async function runOsSandboxedPreview({
  language,
  code,
  testCases,
  timeoutMs = DEFAULT_MULTI_LANG_TIMEOUT_MS,
}: {
  language: string;
  code: string;
  testCases: readonly CodingTestCase[];
  timeoutMs?: number | undefined;
}): Promise<CodingTestResult> {
  const lang = normalizeLang(language);
  const executor = new OsSandboxExecutor();
  if (
    process.env["SARA_CODING_OS_SANDBOX"]?.trim() === "disabled" ||
    !(await executor.isAvailable())
  ) {
    return {
      status: "error",
      exitCode: null,
      stdout: "",
      stderr: "",
      stdoutTruncated: false,
      stderrTruncated: false,
      message: "Live OS-sandboxed execution is not available on this host.",
    };
  }

  const normalizedCode = normalizeCodingLineEndings(code);
  const paths = await createTempSandboxPaths();
  const startedAt = Date.now();

  try {
    if (lang === "python") {
      await fs.writeFile(path.join(paths.workspaceDir, "answer.py"), normalizedCode, "utf8");
      if (testCases.length === 0) {
        const res = await runCommand(executor, "python3 answer.py", paths, {
          timeoutMs,
          sites: [],
        });
        const out = capOutput(res.stdout);
        const err = capOutput(res.stderr);
        const diagnostics = res.exitCode === 0 ? [] : extractCodingDiagnostics(err.text);
        const status: CodingTestResult["status"] = res.timedOut
          ? "error"
          : res.exitCode === 0
            ? "passed"
            : "error";
        return {
          status,
          exitCode: res.exitCode,
          stdout: out.text,
          stderr: err.text,
          stdoutTruncated: out.truncated,
          stderrTruncated: err.truncated,
          durationMs: Math.max(0, Date.now() - startedAt),
          ...(res.timedOut
            ? {
                timedOut: true,
                message: `Execution exceeded the ${Math.round(timeoutMs / 1000)}s timeout`,
              }
            : {}),
          caseResults: [
            {
              id: "run-stdout",
              name: "Python run",
              passed: res.exitCode === 0 && !res.timedOut,
              hidden: false,
              durationMs: Math.max(0, Date.now() - startedAt),
              ...(res.exitCode !== 0
                ? {
                    error: res.timedOut
                      ? `Execution exceeded the ${Math.round(timeoutMs / 1000)}s timeout`
                      : err.text.trim() || "Execution failed.",
                  }
                : {}),
            },
          ],
          diagnostics,
        };
      }

      const markerNonce = randomBytes(16).toString("hex");
      const resultMarker = `__SARA_RESULTS_${markerNonce}__`;
      const driverPath = path.join(paths.workspaceDir, `_sara_driver_${markerNonce}.py`);
      await fs.writeFile(driverPath, buildPythonDriver(testCases, markerNonce), "utf8");
      const res = await runCommand(
        executor,
        `python3 -c 'import os,sys;p=sys.argv[1];s=open(p,"r",encoding="utf-8").read();os.unlink(p);exec(compile(s,p,"exec"),{"__name__":"__main__"})' _sara_driver_${markerNonce}.py`,
        paths,
        {
          timeoutMs,
          sites: [],
        }
      );
      if (res.timedOut) {
        const err = capOutput(res.stderr);
        return {
          status: "error",
          exitCode: res.exitCode,
          stdout: "",
          stderr: err.text,
          stdoutTruncated: false,
          stderrTruncated: err.truncated,
          timedOut: true,
          message: `Execution exceeded the ${Math.round(timeoutMs / 1000)}s timeout`,
          durationMs: Math.max(0, Date.now() - startedAt),
          caseResults: testCases.map((tc) => ({
            id: tc.id,
            name: tc.name,
            passed: false,
            hidden: false,
            error: `Exceeded ${Math.round(timeoutMs / 1000)}s timeout`,
          })),
        };
      }
      const markerIdx = res.stdout.lastIndexOf(resultMarker);
      if (markerIdx === -1) {
        const out = capOutput(res.stdout);
        const err = capOutput(res.stderr);
        return {
          status: "error",
          exitCode: res.exitCode || 1,
          stdout: out.text,
          stderr: err.text,
          stdoutTruncated: out.truncated,
          stderrTruncated: err.truncated,
          message: err.text.trim() || "Python execution stopped unexpectedly.",
          durationMs: Math.max(0, Date.now() - startedAt),
          diagnostics: extractCodingDiagnostics(err.text),
          caseResults: testCases.map((tc) => ({
            id: tc.id,
            name: tc.name,
            passed: false,
            hidden: false,
            error: err.text.trim() || "Execution error",
          })),
        };
      }

      const rawResults = JSON.parse(res.stdout.slice(markerIdx + resultMarker.length)) as Array<
        CodingTestCaseResult & { stdout?: string; stderr?: string }
      >;
      const combinedOut = capOutput(rawResults.map((r) => r.stdout ?? "").join(""));
      const combinedErr = capOutput(
        [res.stderr, ...rawResults.map((r) => r.stderr ?? "")].filter(Boolean).join("\n")
      );
      const caseResults: CodingTestCaseResult[] = rawResults.map((r) => ({
        id: r.id,
        name: r.name,
        passed: Boolean(r.passed),
        hidden: Boolean(r.hidden),
        ...(r.durationMs !== undefined ? { durationMs: r.durationMs } : {}),
        ...(r.actual !== undefined ? { actual: r.actual } : {}),
        ...(r.expected !== undefined ? { expected: r.expected } : {}),
        ...(r.error !== undefined ? { error: r.error } : {}),
      }));
      const allPassed = caseResults.length > 0 && caseResults.every((r) => r.passed);
      return {
        status: allPassed ? "passed" : "failed",
        exitCode: allPassed ? 0 : 1,
        stdout: combinedOut.text,
        stderr: combinedErr.text,
        stdoutTruncated: combinedOut.truncated,
        stderrTruncated: combinedErr.truncated,
        durationMs: Math.max(0, Date.now() - startedAt),
        caseResults,
        diagnostics: allPassed ? [] : extractCodingDiagnostics(combinedErr.text),
      };
    }

    // Compiled languages: C++, C, Java
    let compileCmd = "";
    let runCmd = "";
    let label = lang.toUpperCase();
    if (lang === "cpp") {
      await fs.writeFile(path.join(paths.workspaceDir, "answer.cpp"), normalizedCode, "utf8");
      compileCmd = "g++ -std=c++17 -O1 answer.cpp -o main";
      runCmd = "./main";
      label = "C++ run";
    } else if (lang === "c") {
      await fs.writeFile(path.join(paths.workspaceDir, "answer.c"), normalizedCode, "utf8");
      compileCmd = "gcc -std=c11 -O1 answer.c -o main";
      runCmd = "./main";
      label = "C run";
    } else if (lang === "java") {
      const classMatch = normalizedCode.match(/public\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/);
      const className = classMatch?.[1] ?? "Main";
      await fs.writeFile(
        path.join(paths.workspaceDir, `${className}.java`),
        normalizedCode,
        "utf8"
      );
      compileCmd = `javac ${className}.java`;
      runCmd = `java -Xmx128m ${className}`;
      label = "Java run";
    } else {
      return {
        status: "error",
        exitCode: null,
        stdout: "",
        stderr: "",
        stdoutTruncated: false,
        stderrTruncated: false,
        message: `Unsupported OS-sandboxed language: ${language}`,
      };
    }

    const compiled = await runCommand(executor, compileCmd, paths, {
      timeoutMs: Math.max(timeoutMs, 8_000),
      sites: [],
    });
    if (compiled.exitCode !== 0 || compiled.timedOut) {
      const err = capOutput(compiled.stderr || compiled.stdout);
      const message = compiled.timedOut
        ? "Compilation timed out."
        : err.text.trim() || "Compilation failed.";
      return {
        status: "error",
        exitCode: compiled.exitCode,
        stdout: "",
        stderr: err.text,
        stdoutTruncated: false,
        stderrTruncated: err.truncated,
        ...(compiled.timedOut ? { timedOut: true } : {}),
        message,
        durationMs: Math.max(0, Date.now() - startedAt),
        diagnostics: extractCodingDiagnostics(err.text, message),
        caseResults: [
          {
            id: "compile-error",
            name: `${label} (compile)`,
            passed: false,
            hidden: false,
            error: message,
            durationMs: Math.max(0, Date.now() - startedAt),
          },
        ],
      };
    }

    const runStart = Date.now();
    const res = await runCommand(executor, runCmd, paths, { timeoutMs, sites: [] });
    const out = capOutput(res.stdout);
    const err = capOutput(res.stderr);
    const durationMs = Math.max(0, Date.now() - runStart);
    const passed = res.exitCode === 0 && !res.timedOut;
    return {
      status: passed ? "passed" : "error",
      exitCode: res.exitCode,
      stdout: out.text,
      stderr: err.text,
      stdoutTruncated: out.truncated,
      stderrTruncated: err.truncated,
      durationMs: Math.max(0, Date.now() - startedAt),
      ...(res.timedOut
        ? {
            timedOut: true,
            message: `Execution exceeded the ${Math.round(timeoutMs / 1000)}s timeout`,
          }
        : {}),
      diagnostics: passed ? [] : extractCodingDiagnostics(err.text),
      caseResults: [
        {
          id: "run-stdout",
          name: label,
          passed,
          hidden: false,
          durationMs,
          ...(!passed
            ? {
                error: res.timedOut
                  ? `Execution exceeded the ${Math.round(timeoutMs / 1000)}s timeout`
                  : err.text.trim() || `Exited with code ${res.exitCode}.`,
              }
            : {}),
        },
      ],
    };
  } finally {
    await fs.rm(paths.baseDir, { recursive: true, force: true }).catch(() => {});
  }
}
