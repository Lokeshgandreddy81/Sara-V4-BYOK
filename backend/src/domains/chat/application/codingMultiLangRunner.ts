import { randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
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
import { OsSandboxExecutor, osSandboxPathDirs } from "../../../platform/sandbox/osSandbox.js";
import { runCommand } from "../../../platform/sandbox/sandboxExecutor.js";
import { extractCodingDiagnostics } from "./codingRunner.js";

const DEFAULT_MULTI_LANG_TIMEOUT_MS = 5_000;
const MAX_CASE_VALUE_CHARS = 20_000;
const MAX_CASE_ERROR_CHARS = 4_000;
const MAX_TOTAL_IO_BUDGET_MS = 30_000;

export type OsSandboxedLanguage = "python" | "cpp" | "c" | "java";

const OS_SANDBOX_LANGUAGES: readonly OsSandboxedLanguage[] = ["python", "cpp", "c", "java"];

/** Single owner for canonical coding language ids across preview and grading paths. */
export function normalizeCodingLanguage(language: string): string {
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
  return (OS_SANDBOX_LANGUAGES as readonly string[]).includes(normalizeCodingLanguage(language));
}

async function commandExists(program: string): Promise<boolean> {
  const dirs = osSandboxPathDirs();
  for (const dir of dirs) {
    const candidate = path.join(dir, program);
    try {
      const stat = await fs.stat(candidate);
      if (!stat.isFile()) continue;
      await fs.access(candidate, fsConstants.X_OK);
      return true;
    } catch {
      // Keep scanning sandbox PATH entries.
    }
  }
  return false;
}

/** Strips comments, text blocks, and string/char literals so class/package regexes ignore fake matches. */
function stripJavaCommentsAndStrings(source: string): string {
  return source.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"""(?:\\.|"(?!"")|[^"\\])*"""|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
    (match) => (match.startsWith("/") ? " " : '""')
  );
}

function resolveJavaTarget(source: string): {
  packageName?: string;
  className: string;
  fqcn: string;
} {
  const stripped = stripJavaCommentsAndStrings(source);
  const pkgMatch = stripped.match(/\bpackage\s+([A-Za-z_][A-Za-z0-9_.]*)\s*;/);
  const packageName = pkgMatch?.[1];
  const classMatches = [
    ...stripped.matchAll(
      /(?:(\bpublic)\s+(?:(?:final|abstract|sealed|non-sealed)\s+)?)?\bclass\s+([A-Za-z_][A-Za-z0-9_]*)/g
    ),
  ];
  let depth = 0;
  const topLevel: Array<{ name: string; isPublic: boolean; start: number; end: number }> = [];
  let current: { name: string; isPublic: boolean; start: number; openDepth: number } | null = null;
  let matchIdx = 0;
  for (let i = 0; i < stripped.length; i += 1) {
    while (matchIdx < classMatches.length && (classMatches[matchIdx]?.index ?? -1) < i) {
      matchIdx += 1;
    }
    const candidate = classMatches[matchIdx];
    if (candidate && candidate.index === i && depth === 0) {
      const name = candidate[2] ?? "Main";
      const isPublic = Boolean(candidate[1]);
      current = { name, isPublic, start: i, openDepth: 0 };
    }
    const ch = stripped[i];
    if (ch === "{") {
      depth += 1;
      if (current && current.openDepth === 0) current.openDepth = depth;
    } else if (ch === "}") {
      if (current && depth === current.openDepth) {
        topLevel.push({
          name: current.name,
          isPublic: current.isPublic,
          start: current.start,
          end: i,
        });
        current = null;
      }
      depth = Math.max(0, depth - 1);
    }
  }
  const publicTopLevel = topLevel.find((cls) => cls.isPublic);
  let className = publicTopLevel?.name ?? topLevel.at(-1)?.name ?? classMatches[0]?.[2] ?? "Main";
  if (!publicTopLevel) {
    for (const cls of topLevel) {
      if (/\bstatic\s+void\s+main\s*\(/.test(stripped.slice(cls.start, cls.end))) {
        className = cls.name;
        break;
      }
    }
  }
  return {
    ...(packageName ? { packageName } : {}),
    className,
    fqcn: packageName ? `${packageName}.${className}` : className,
  };
}

function capField(text: string, maxChars: number): string {
  return text.length > maxChars ? text.slice(0, maxChars) : text;
}

function totalIoBudgetMs(perCaseTimeoutMs: number): number {
  return Math.min(MAX_TOTAL_IO_BUDGET_MS, Math.max(perCaseTimeoutMs * 2, 15_000));
}

function describeExitFailure(exitCode: number, stderr: string): string {
  const trimmed = stderr.trim();
  if (trimmed) return trimmed;
  if (exitCode === 134) return "Terminated by signal SIGABRT (exit code 134).";
  if (exitCode === 136) return "Terminated by signal SIGFPE (exit code 136).";
  if (exitCode === 139) return "Terminated by signal SIGSEGV (exit code 139).";
  if (exitCode === 137) return "Terminated by signal SIGKILL (exit code 137).";
  return `Exited with code ${exitCode}.`;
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

// Runs a single Python assertion case in an isolated process and workspace.
// Note: In assertion mode, user code and assertions share one CPython interpreter;
// hard adversarial isolation against CPython reflection requires I/O mode (expectedOutput).
const PYTHON_ASSERT_RUNNER_SOURCE = `
import json as _json, os as _os, sys as _sys, tempfile as _tf, time as _time, traceback as _tb

def _sara_main():
    cfg_path = _sys.argv[1]
    with open(cfg_path, "r", encoding="utf-8") as _cf:
        cfg = _json.load(_cf)
    _os.unlink(cfg_path)
    _sys.argv = ["answer.py"]
    nonce = cfg["nonce"]
    case_id = cfg["caseId"]
    assertion = cfg["assertionCode"]
    real_out_fd = _os.dup(1)
    real_stdout = _sys.stdout
    real_stderr = _sys.stderr
    real_dunder_stdout = _sys.__stdout__
    real_dunder_stderr = _sys.__stderr__
    out_fd, out_path = _tf.mkstemp(prefix=".sara_o_")
    err_fd, err_path = _tf.mkstemp(prefix=".sara_e_")
    _os.unlink(out_path)
    _os.unlink(err_path)
    out_fh = _os.fdopen(out_fd, "w+", encoding="utf-8", errors="replace", closefd=False)
    err_fh = _os.fdopen(err_fd, "w+", encoding="utf-8", errors="replace", closefd=False)
    _os.dup2(out_fd, 1)
    _os.dup2(err_fd, 2)
    _sys.stdout = out_fh
    _sys.__stdout__ = out_fh
    _sys.stderr = err_fh
    _sys.__stderr__ = err_fh
    last = {"has": False, "actual": None, "expected": None}
    # Capture module/builtin callables before executing user code so monkey-patches cannot spoof output.
    _json_dumps = _json.dumps
    _os_lseek, _os_read, _os_write, _os_close = _os.lseek, _os.read, _os.write, _os.close
    _seek_set = _os.SEEK_SET
    _perf_counter = _time.perf_counter
    _tb_fmt = _tb.format_exception
    _b_open, _b_compile, _b_exec, _b_dict = open, compile, exec, dict
    _b_len, _b_str, _b_repr, _b_int, _b_round, _b_max, _b_type = len, str, repr, int, round, max, type
    _b_memview, _str_encode = memoryview, str.encode
    _decode = bytes.decode
    _join = "".join
    def _fmt(val):
        try:
            s = _json_dumps(val)
        except Exception:
            s = _b_repr(val)
        return s[:4000]
    def assertEqual(actual, expected, message=None):
        last["has"] = True
        last["actual"] = _fmt(actual)
        last["expected"] = _fmt(expected)
        if actual != expected:
            raise AssertionError(message or f"Expected {expected!r}, received {actual!r}")
    def assertDeepEqual(actual, expected, message=None):
        assertEqual(actual, expected, message)
    def assertTrue(cond, message="Assertion failed"):
        if not cond:
            raise AssertionError(message)
    sara_eq, sara_deq, sara_true = assertEqual, assertDeepEqual, assertTrue
    passed = False
    ran_assertions = False
    error = ""
    t0 = _perf_counter()
    try:
        user_ns = {"__name__": "__main__"}
        with _b_open("answer.py", "r", encoding="utf-8") as _f:
            src = _f.read()
        _b_exec(_b_compile(src, "answer.py", "exec"), user_ns)
        assert_ns = _b_dict(user_ns)
        assert_ns["assertEqual"] = sara_eq
        assert_ns["assertDeepEqual"] = sara_deq
        assert_ns["assertTrue"] = sara_true
        _b_exec(_b_compile(assertion, f"test-{case_id}.py", "exec"), assert_ns)
        ran_assertions = True
        passed = True
    except SystemExit as se:
        passed = False
        error = f"Exited before assertions ran (SystemExit: {se.code})" if not ran_assertions else f"SystemExit: {se.code}"
    except Exception as exc:
        passed = False
        try:
            err_fh.write(_join(_tb_fmt(_b_type(exc), exc, exc.__traceback__)))
        except Exception:
            pass
        error = f"{_b_type(exc).__name__}: {exc}"
    finally:
        try:
            out_fh.flush()
            err_fh.flush()
        except Exception:
            pass
        _sys.stdout = real_stdout
        _sys.stderr = real_stderr
        _sys.__stdout__ = real_dunder_stdout
        _sys.__stderr__ = real_dunder_stderr
    def _read_capped(fd):
        try:
            _os_lseek(fd, 0, _seek_set)
            raw = _os_read(fd, 65537)
            return _decode(raw[:65536], "utf-8", "replace"), _b_len(raw) > 65536
        except Exception:
            return "", False
        finally:
            try:
                _os_close(fd)
            except Exception:
                pass
    out_text, out_trunc = _read_capped(out_fd)
    err_text, err_trunc = _read_capped(err_fd)
    entry = {
        "passed": passed,
        "durationMs": _b_max(0, _b_int(_b_round((_perf_counter() - t0) * 1000))),
        "stdout": out_text[:65536],
        "stderr": err_text[:65536],
        "stdoutTruncated": out_trunc,
        "stderrTruncated": err_trunc,
    }
    if error:
        entry["error"] = error[:4000]
    if last["has"]:
        entry["actual"] = _b_str(last["actual"])[:20000]
        entry["expected"] = _b_str(last["expected"])[:20000]
    payload = _str_encode(nonce + _json_dumps(entry) + "\\n", "utf-8")
    view = _b_memview(payload)
    written = 0
    while written < _b_len(view):
        written += _os_write(real_out_fd, view[written:])
    _os_close(real_out_fd)

_sara_main()
`;

function appendBounded(
  current: { text: string; truncated: boolean },
  chunk: string,
  limitBytes: number,
  chunkTruncated = false
): { text: string; truncated: boolean } {
  if (!chunk) {
    return chunkTruncated ? { text: current.text, truncated: true } : current;
  }
  const currentBytes = Buffer.byteLength(current.text, "utf8");
  if (currentBytes >= limitBytes) {
    return { text: current.text, truncated: true };
  }
  const remaining = limitBytes - currentBytes;
  const chunkBuf = Buffer.from(chunk, "utf8");
  if (chunkBuf.length <= remaining) {
    return { text: current.text + chunk, truncated: current.truncated || chunkTruncated };
  }
  let end = remaining;
  while (end > 0 && ((chunkBuf[end] ?? 0) & 0xc0) === 0x80) end -= 1;
  return { text: current.text + chunkBuf.subarray(0, end).toString("utf8"), truncated: true };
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
  const lang = normalizeCodingLanguage(language);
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
      if (testCases.length === 0) {
        await fs.writeFile(path.join(paths.workspaceDir, "answer.py"), normalizedCode, "utf8");
        const res = await runCommand(executor, "python3 -I answer.py", paths, {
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

      if (testCases.some((tc) => !tc.assertionCode?.trim() && tc.expectedOutput === undefined)) {
        return {
          status: "error",
          exitCode: 1,
          stdout: "",
          stderr: "",
          stdoutTruncated: false,
          stderrTruncated: false,
          durationMs: Math.max(0, Date.now() - startedAt),
          message:
            "Automated Python tests require assertionCode or expectedOutput for every test case.",
          caseResults: testCases.map((tc) => ({
            id: tc.id,
            name: tc.name,
            passed: false,
            hidden: Boolean(tc.hidden),
            error:
              !tc.assertionCode?.trim() && tc.expectedOutput === undefined
                ? "This test case lacks both assertionCode and expectedOutput."
                : "Skipped because another test case lacks both assertionCode and expectedOutput.",
          })),
        };
      }

      // Execute every case in Node with its own fresh temp workspace so cases cannot leak
      // state across the filesystem and stdout/stderr stay bounded by Node's stream cap.
      const caseResults: CodingTestCaseResult[] = [];
      let stdoutBuf = { text: "", truncated: false };
      let stderrBuf = { text: "", truncated: false };
      let anyTimedOut = false;
      const deadline = Date.now() + totalIoBudgetMs(timeoutMs);
      for (let i = 0; i < testCases.length; i += 1) {
        const tc = testCases[i]!;
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) {
          anyTimedOut = true;
          caseResults.push({
            id: tc.id,
            name: tc.name,
            passed: false,
            hidden: Boolean(tc.hidden),
            durationMs: 0,
            error: "Total test suite time budget exceeded.",
          });
          continue;
        }
        const caseTimeoutMs = Math.max(100, Math.min(timeoutMs, remainingMs));
        const casePaths = await createTempSandboxPaths();
        const caseStart = Date.now();
        try {
          await fs.writeFile(
            path.join(casePaths.workspaceDir, "answer.py"),
            normalizedCode,
            "utf8"
          );
          const stdinFile =
            tc.input !== undefined ? `_sara_in_${randomBytes(6).toString("hex")}.txt` : undefined;
          if (stdinFile !== undefined) {
            await fs.writeFile(
              path.join(casePaths.workspaceDir, stdinFile),
              normalizeCodingLineEndings(tc.input!),
              "utf8"
            );
          }
          const assertion = (tc.assertionCode ?? "").trim();
          if (!assertion) {
            const cmd = stdinFile ? `python3 -I answer.py < ${stdinFile}` : "python3 -I answer.py";
            const res = await runCommand(executor, cmd, casePaths, {
              timeoutMs: caseTimeoutMs,
              sites: [],
            });
            const caseDuration = Math.max(0, Date.now() - caseStart);
            stdoutBuf = appendBounded(stdoutBuf, res.stdout, CODING_OUTPUT_LIMIT_BYTES);
            stderrBuf = appendBounded(stderrBuf, res.stderr, CODING_OUTPUT_LIMIT_BYTES);
            if (res.timedOut) {
              anyTimedOut = true;
              caseResults.push({
                id: tc.id,
                name: tc.name,
                passed: false,
                hidden: Boolean(tc.hidden),
                durationMs: caseDuration,
                error: `Execution exceeded the ${Math.round(caseTimeoutMs / 1000)}s timeout`,
              });
              continue;
            }
            if (res.exitCode !== 0) {
              caseResults.push({
                id: tc.id,
                name: tc.name,
                passed: false,
                hidden: Boolean(tc.hidden),
                durationMs: caseDuration,
                error: capField(
                  describeExitFailure(res.exitCode, res.stderr),
                  MAX_CASE_ERROR_CHARS
                ),
              });
              continue;
            }
            if (tc.expectedOutput !== undefined) {
              const actualOut = normalizeCodingLineEndings(res.stdout).trim();
              const expectedOut = normalizeCodingLineEndings(tc.expectedOutput).trim();
              const matched = actualOut === expectedOut;
              caseResults.push({
                id: tc.id,
                name: tc.name,
                passed: matched,
                hidden: Boolean(tc.hidden),
                actual: capField(actualOut, MAX_CASE_VALUE_CHARS),
                expected: capField(expectedOut, MAX_CASE_VALUE_CHARS),
                durationMs: caseDuration,
                ...(!matched
                  ? {
                      error: capField(
                        `Expected output "${expectedOut}", received "${actualOut}"`,
                        MAX_CASE_ERROR_CHARS
                      ),
                    }
                  : {}),
              });
            } else {
              caseResults.push({
                id: tc.id,
                name: tc.name,
                passed: false,
                hidden: Boolean(tc.hidden),
                durationMs: caseDuration,
                error: "This test case lacks both assertionCode and expectedOutput.",
              });
            }
            continue;
          }

          const caseNonce = `__SARA_CASE_${randomBytes(16).toString("hex")}__`;
          const randTag = randomBytes(8).toString("hex");
          const runnerFile = `_sara_run_${randTag}.py`;
          const cfgFile = `_sara_cfg_${randTag}.json`;
          await fs.writeFile(
            path.join(casePaths.workspaceDir, runnerFile),
            PYTHON_ASSERT_RUNNER_SOURCE,
            "utf8"
          );
          await fs.writeFile(
            path.join(casePaths.workspaceDir, cfgFile),
            JSON.stringify({ nonce: caseNonce, caseId: tc.id, assertionCode: assertion }),
            "utf8"
          );
          const bootstrap =
            `python3 -I -c 'import os,sys;p=sys.argv[1];c=sys.argv[2];s=open(p,"r",encoding="utf-8").read();os.unlink(p);sys.argv=[p,c];exec(compile(s,p,"exec"),{"__name__":"__main__"})' ${runnerFile} ${cfgFile}` +
            (stdinFile ? ` < ${stdinFile}` : "");
          const res = await runCommand(executor, bootstrap, casePaths, {
            timeoutMs: caseTimeoutMs,
            sites: [],
          });
          const caseDuration = Math.max(0, Date.now() - caseStart);
          if (res.timedOut) {
            anyTimedOut = true;
            stderrBuf = appendBounded(stderrBuf, res.stderr, CODING_OUTPUT_LIMIT_BYTES);
            caseResults.push({
              id: tc.id,
              name: tc.name,
              passed: false,
              hidden: Boolean(tc.hidden),
              durationMs: caseDuration,
              error: `Execution exceeded the ${Math.round(caseTimeoutMs / 1000)}s timeout`,
            });
            continue;
          }
          const markerIdx = res.stdout.indexOf(caseNonce);
          const duplicateMarker =
            markerIdx !== -1 && res.stdout.indexOf(caseNonce, markerIdx + caseNonce.length) !== -1;
          type ParsedPythonCase = {
            passed?: unknown;
            durationMs?: unknown;
            stdout?: unknown;
            stderr?: unknown;
            stdoutTruncated?: unknown;
            stderrTruncated?: unknown;
            actual?: unknown;
            expected?: unknown;
            error?: unknown;
          };
          let parsed: ParsedPythonCase | null = null;
          if (res.exitCode === 0 && markerIdx !== -1 && !duplicateMarker) {
            try {
              const raw = JSON.parse(res.stdout.slice(markerIdx + caseNonce.length)) as unknown;
              if (raw && typeof raw === "object" && !Array.isArray(raw)) {
                parsed = raw as ParsedPythonCase;
              }
            } catch {
              parsed = null;
            }
          }
          if (!parsed) {
            stdoutBuf = appendBounded(stdoutBuf, res.stdout, CODING_OUTPUT_LIMIT_BYTES);
            stderrBuf = appendBounded(stderrBuf, res.stderr, CODING_OUTPUT_LIMIT_BYTES);
            caseResults.push({
              id: tc.id,
              name: tc.name,
              passed: false,
              hidden: Boolean(tc.hidden),
              durationMs: caseDuration,
              error: capField(
                res.stderr.trim() ||
                  (res.exitCode === 0
                    ? "Execution exited before assertions completed."
                    : describeExitFailure(res.exitCode, res.stderr)),
                MAX_CASE_ERROR_CHARS
              ),
            });
            continue;
          }
          stdoutBuf = appendBounded(
            stdoutBuf,
            typeof parsed.stdout === "string" ? parsed.stdout : "",
            CODING_OUTPUT_LIMIT_BYTES,
            parsed.stdoutTruncated === true
          );
          stderrBuf = appendBounded(
            stderrBuf,
            [res.stderr, typeof parsed.stderr === "string" ? parsed.stderr : ""]
              .filter(Boolean)
              .join("\n"),
            CODING_OUTPUT_LIMIT_BYTES,
            parsed.stderrTruncated === true
          );
          caseResults.push({
            id: tc.id,
            name: tc.name,
            passed: Boolean(parsed.passed),
            hidden: Boolean(tc.hidden),
            durationMs:
              typeof parsed.durationMs === "number" && Number.isFinite(parsed.durationMs)
                ? Math.max(0, Math.round(parsed.durationMs))
                : caseDuration,
            ...(typeof parsed.actual === "string"
              ? { actual: capField(parsed.actual, MAX_CASE_VALUE_CHARS) }
              : {}),
            ...(typeof parsed.expected === "string"
              ? { expected: capField(parsed.expected, MAX_CASE_VALUE_CHARS) }
              : {}),
            ...(typeof parsed.error === "string"
              ? { error: capField(parsed.error, MAX_CASE_ERROR_CHARS) }
              : {}),
          });
        } finally {
          await fs.rm(casePaths.baseDir, { recursive: true, force: true }).catch(() => {});
        }
      }
      const allPassed = caseResults.length > 0 && caseResults.every((r) => r.passed);
      return {
        status: anyTimedOut ? "error" : allPassed ? "passed" : "failed",
        exitCode: allPassed ? 0 : 1,
        stdout: stdoutBuf.text,
        stderr: stderrBuf.text,
        stdoutTruncated: stdoutBuf.truncated,
        stderrTruncated: stderrBuf.truncated,
        durationMs: Math.max(0, Date.now() - startedAt),
        ...(anyTimedOut
          ? {
              timedOut: true,
              message: `Execution exceeded the ${Math.round(timeoutMs / 1000)}s timeout`,
            }
          : {}),
        caseResults,
        diagnostics: allPassed ? [] : extractCodingDiagnostics(stderrBuf.text),
      };
    }

    // Compiled languages: C++, C, Java
    let compileCmd = "";
    let runCmd = "";
    let label = lang.toUpperCase();
    const javaOutDir = "_sara_out";
    if (lang === "cpp") {
      await fs.writeFile(path.join(paths.workspaceDir, "answer.cpp"), normalizedCode, "utf8");
      compileCmd = "g++ -std=c++17 -O1 answer.cpp -o main";
      runCmd = "./main";
      label = "C++ run";
    } else if (lang === "c") {
      await fs.writeFile(path.join(paths.workspaceDir, "answer.c"), normalizedCode, "utf8");
      compileCmd = "gcc -std=c11 -O1 answer.c -o main -lm";
      runCmd = "./main";
      label = "C run";
    } else if (lang === "java") {
      const target = resolveJavaTarget(normalizedCode);
      await fs.writeFile(
        path.join(paths.workspaceDir, `${target.className}.java`),
        normalizedCode,
        "utf8"
      );
      await fs.mkdir(path.join(paths.workspaceDir, javaOutDir), { recursive: true });
      compileCmd = `javac -d ${javaOutDir} ${target.className}.java`;
      runCmd = `java -Xmx128m -cp ${javaOutDir} ${target.fqcn}`;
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

    if (testCases.length > 0) {
      const unsupported = testCases.filter((tc) => tc.expectedOutput === undefined);
      if (unsupported.length > 0) {
        return {
          status: "error",
          exitCode: 1,
          stdout: "",
          stderr: "",
          stdoutTruncated: false,
          stderrTruncated: false,
          durationMs: Math.max(0, Date.now() - startedAt),
          message: `Automated ${label} tests require expectedOutput for every test case.`,
          caseResults: testCases.map((tc) => ({
            id: tc.id,
            name: tc.name,
            passed: false,
            hidden: Boolean(tc.hidden),
            error:
              tc.expectedOutput === undefined
                ? "This test case lacks expectedOutput and cannot be graded in compiled mode."
                : "Skipped because another test case lacks expectedOutput.",
          })),
        };
      }
      const caseResults: CodingTestCaseResult[] = [];
      let stdoutBuf = { text: "", truncated: false };
      let stderrBuf = { text: "", truncated: false };
      let anyTimedOut = false;
      const deadline = Date.now() + totalIoBudgetMs(timeoutMs);
      for (let i = 0; i < testCases.length; i += 1) {
        const tc = testCases[i]!;
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) {
          anyTimedOut = true;
          caseResults.push({
            id: tc.id,
            name: tc.name,
            passed: false,
            hidden: Boolean(tc.hidden),
            durationMs: 0,
            error: "Total test suite time budget exceeded.",
          });
          continue;
        }
        const caseTimeoutMs = Math.max(100, Math.min(timeoutMs, remainingMs));
        // Copy only compiled artifacts into a fresh per-case workspace so hidden cases
        // cannot write files that later visible cases read back.
        const casePaths = await createTempSandboxPaths();
        const caseStart = Date.now();
        let res;
        try {
          if (lang === "java") {
            await fs.cp(
              path.join(paths.workspaceDir, javaOutDir),
              path.join(casePaths.workspaceDir, javaOutDir),
              { recursive: true }
            );
          } else {
            const binaryDst = path.join(casePaths.workspaceDir, "main");
            await fs.copyFile(path.join(paths.workspaceDir, "main"), binaryDst);
            await fs.chmod(binaryDst, 0o755);
          }
          if (tc.input !== undefined) {
            const stdinFile = `_sara_stdin_${i}_${randomBytes(4).toString("hex")}.txt`;
            await fs.writeFile(
              path.join(casePaths.workspaceDir, stdinFile),
              normalizeCodingLineEndings(tc.input),
              "utf8"
            );
            res = await runCommand(executor, `${runCmd} < ${stdinFile}`, casePaths, {
              timeoutMs: caseTimeoutMs,
              sites: [],
            });
          } else {
            res = await runCommand(executor, runCmd, casePaths, {
              timeoutMs: caseTimeoutMs,
              sites: [],
            });
          }
        } finally {
          await fs.rm(casePaths.baseDir, { recursive: true, force: true }).catch(() => {});
        }
        const caseDuration = Math.max(0, Date.now() - caseStart);
        stdoutBuf = appendBounded(stdoutBuf, res.stdout, CODING_OUTPUT_LIMIT_BYTES);
        stderrBuf = appendBounded(stderrBuf, res.stderr, CODING_OUTPUT_LIMIT_BYTES);
        if (res.timedOut) {
          anyTimedOut = true;
          caseResults.push({
            id: tc.id,
            name: tc.name,
            passed: false,
            hidden: Boolean(tc.hidden),
            durationMs: caseDuration,
            error: `Execution exceeded the ${Math.round(caseTimeoutMs / 1000)}s timeout`,
          });
          continue;
        }
        if (res.exitCode !== 0) {
          caseResults.push({
            id: tc.id,
            name: tc.name,
            passed: false,
            hidden: Boolean(tc.hidden),
            durationMs: caseDuration,
            error: capField(describeExitFailure(res.exitCode, res.stderr), MAX_CASE_ERROR_CHARS),
          });
          continue;
        }
        const actualOut = normalizeCodingLineEndings(res.stdout).trim();
        const expectedOut = normalizeCodingLineEndings(tc.expectedOutput!).trim();
        const matched = actualOut === expectedOut;
        caseResults.push({
          id: tc.id,
          name: tc.name,
          passed: matched,
          hidden: Boolean(tc.hidden),
          actual: capField(actualOut, MAX_CASE_VALUE_CHARS),
          expected: capField(expectedOut, MAX_CASE_VALUE_CHARS),
          durationMs: caseDuration,
          ...(!matched
            ? {
                error: capField(
                  `Expected output "${expectedOut}", received "${actualOut}"`,
                  MAX_CASE_ERROR_CHARS
                ),
              }
            : {}),
        });
      }
      const allPassed = caseResults.every((c) => c.passed);
      return {
        status: anyTimedOut ? "error" : allPassed ? "passed" : "failed",
        exitCode: allPassed ? 0 : 1,
        stdout: stdoutBuf.text,
        stderr: stderrBuf.text,
        stdoutTruncated: stdoutBuf.truncated,
        stderrTruncated: stderrBuf.truncated,
        durationMs: Math.max(0, Date.now() - startedAt),
        ...(anyTimedOut
          ? {
              timedOut: true,
              message: `Execution exceeded the ${Math.round(timeoutMs / 1000)}s timeout`,
            }
          : {}),
        diagnostics: allPassed ? [] : extractCodingDiagnostics(stderrBuf.text),
        caseResults,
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
                  : describeExitFailure(res.exitCode, err.text),
              }
            : {}),
        },
      ],
    };
  } finally {
    await fs.rm(paths.baseDir, { recursive: true, force: true }).catch(() => {});
  }
}
