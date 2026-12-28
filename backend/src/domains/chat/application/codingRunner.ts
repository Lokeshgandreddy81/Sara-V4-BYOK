import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { Worker } from "node:worker_threads";
import {
  CODING_DEFAULT_TIMEOUT_MS,
  CODING_OUTPUT_LIMIT_BYTES,
  normalizeCodingLineEndings,
  type CodingDiagnostic,
  type CodingTestCase,
  type CodingTestCaseResult,
  type CodingTestResult,
  type CodingTests,
} from "@charan-interiors/contracts";

const DEFAULT_VM_TIMEOUT_MS = 5_000;

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Test run aborted", "AbortError");
  }
}

const LEARNER_PROCESS_ENV_KEYS = ["PATH", "HOME", "TMPDIR", "TEMP", "TMP", "LANG", "SYSTEMROOT"];

/** What a process with a learner's code may see: none of the server's secrets. */
export function learnerProcessEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of LEARNER_PROCESS_ENV_KEYS) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

interface StreamCapture {
  append(chunk: Buffer | string): void;
  text(): string;
  truncated(): boolean;
}

/**
 * 64 KiB byte-capped UTF-8 stream capture with multi-byte boundary trimming,
 * ported verbatim from learnharness/plugins/coding-questions/src/runner.ts.
 */
function createStreamCapture(limit = CODING_OUTPUT_LIMIT_BYTES): StreamCapture {
  const bytes = Buffer.alloc(limit);
  let length = 0;
  let truncated = false;

  return {
    append(chunk: Buffer | string) {
      const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      const remaining = limit - length;
      const count = Math.min(remaining, buf.length);
      if (count > 0) {
        buf.copy(bytes, length, 0, count);
        length += count;
      }
      if (buf.length > remaining) truncated = true;
    },
    text() {
      let end = length;
      if (truncated && end > 0) {
        // A byte cap can split a valid UTF-8 character. Trim the incomplete trailing
        // sequence instead of emitting a replacement character.
        let start = end - 1;
        while (start > 0 && ((bytes[start] ?? 0) & 0xc0) === 0x80) {
          start -= 1;
        }
        const lead = bytes[start] ?? 0;
        const width =
          lead >= 0xf0 && lead <= 0xf4
            ? 4
            : lead >= 0xe0 && lead <= 0xef
              ? 3
              : lead >= 0xc2 && lead <= 0xdf
                ? 2
                : 1;
        if (end - start < width) {
          end = start;
        }
      }
      return bytes.subarray(0, end).toString("utf8");
    },
    truncated: () => truncated,
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error !== null && typeof error === "object" && "message" in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === "string") return msg;
  }
  return String(error);
}

/**
 * Extracts structured line/column diagnostics from V8/Node errors, compiler output,
 * or stderr text (JS/TS, Python, GCC/Clang, Rust, Go).
 */
export function extractCodingDiagnostics(
  errorOrStderr: unknown,
  fallbackMessage?: string
): CodingDiagnostic[] {
  const diagnostics: CodingDiagnostic[] = [];
  const seen = new Set<string>();

  const push = (
    line: number,
    column: number,
    message: string,
    severity: "error" | "warning" = "error"
  ) => {
    const safeLine = Number.isInteger(line) && line >= 1 ? line : 1;
    const safeColumn = Number.isInteger(column) && column >= 1 ? column : 1;
    const cleanMsg = message.trim() || fallbackMessage || "Execution error";
    const key = `${safeLine}:${safeColumn}:${cleanMsg}`;
    if (seen.has(key)) return;
    seen.add(key);
    diagnostics.push({
      line: safeLine,
      column: safeColumn,
      severity,
      message: cleanMsg.slice(0, 2_000),
    });
  };

  let rawText = "";
  let primaryMessage = fallbackMessage;

  if (errorOrStderr instanceof Error) {
    primaryMessage = errorOrStderr.message || errorOrStderr.name;
    rawText = errorOrStderr.stack ?? `${errorOrStderr.name}: ${errorOrStderr.message}`;
  } else if (typeof errorOrStderr === "string") {
    rawText = errorOrStderr;
  } else if (errorOrStderr !== null && errorOrStderr !== undefined) {
    rawText = String(errorOrStderr);
  }

  if (!rawText.trim()) return diagnostics;

  // 1. V8 / Node VM stack frames pointing at answer.js / answer.ts / answer.txt
  const v8Regex = /(?:answer\.(?:js|ts|txt)|evalmachine\.<anonymous>):(\d+)(?::(\d+))?/g;
  for (const match of rawText.matchAll(v8Regex)) {
    const line = Number(match[1]);
    const col = match[2] ? Number(match[2]) : 1;
    push(line, col, primaryMessage ?? rawText.split("\n")[0] ?? "Runtime error");
  }

  // 2. Compiler-style diagnostics: file:line:col: error|warning: message
  const compilerRegex = /([^\s:]+):(\d+):(\d+):\s*(error|warning):\s*(.+)/gi;
  for (const match of rawText.matchAll(compilerRegex)) {
    const line = Number(match[2]);
    const col = Number(match[3]);
    const sev = match[4]?.toLowerCase() === "warning" ? "warning" : "error";
    const msg = match[5] ?? primaryMessage ?? "Syntax problem.";
    push(line, col, msg, sev);
  }

  // 3. Python tracebacks: File "answer.txt", line N
  const pythonRegex = /File "[^"]+", line (\d+)/g;
  for (const match of rawText.matchAll(pythonRegex)) {
    const line = Number(match[1]);
    const lines = rawText.trim().split("\n");
    const lastLine = lines[lines.length - 1] ?? primaryMessage ?? "Python error";
    push(line, 1, lastLine);
  }

  // 4. Fallback if an Error was passed with no recognizable line/col frame
  if (diagnostics.length === 0 && errorOrStderr instanceof Error) {
    push(1, 1, `${errorOrStderr.name}: ${errorOrStderr.message}`);
  }

  return diagnostics;
}

async function observeProcess(
  cwd: string,
  tests: CodingTests,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<CodingTestResult> {
  checkAbort(signal);
  const startedAt = Date.now();
  const stdout = createStreamCapture();
  const stderr = createStreamCapture();

  const buildResult = (
    status: CodingTestResult["status"],
    exitCode: number | null,
    message?: string,
    timedOut?: boolean
  ): CodingTestResult => {
    const stderrText = stderr.text();
    const diagnostics = status === "passed" ? [] : extractCodingDiagnostics(stderrText, message);
    return {
      status,
      exitCode,
      stdout: stdout.text(),
      stderr: stderrText,
      stdoutTruncated: stdout.truncated(),
      stderrTruncated: stderr.truncated(),
      durationMs: Math.max(0, Date.now() - startedAt),
      ...(timedOut ? { timedOut: true } : {}),
      ...(diagnostics.length > 0 ? { diagnostics } : {}),
      ...(message === undefined ? {} : { message }),
    };
  };

  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(tests.program, tests.args, {
      cwd,
      shell: false,
      windowsHide: true,
      // Separate POSIX process group lets us kill descendants even when the
      // driver exits first and descendants still hold stdout/stderr pipes.
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"],
      // Learner code must not inherit server secrets (API keys, database URL).
      env: learnerProcessEnvironment(),
    });
  } catch (error) {
    checkAbort(signal);
    return buildResult("error", null, `Could not launch test process: ${errorMessage(error)}`);
  }

  return new Promise<CodingTestResult>((resolve, reject) => {
    let timedOut = false;
    let launchError: Error | undefined;
    let rootExited = false;
    let pipesClosed = false;
    let finishing = false;
    let exitCode: number | null = null;
    let exitSignal: NodeJS.Signals | null = null;
    let termination: Promise<void> | undefined;

    const terminate = (): Promise<void> => {
      if (termination) return termination;
      if (child.pid === undefined) return Promise.resolve();
      if (process.platform !== "win32") {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // Process group may already have exited.
        }
        if (!rootExited) child.kill("SIGKILL");
        termination = Promise.resolve();
      } else {
        termination = new Promise<void>((done) => {
          const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
            stdio: "ignore",
            windowsHide: true,
            shell: false,
          });
          killer.on("error", () => {
            child.kill("SIGKILL");
          });
          killer.on("close", () => {
            child.kill("SIGKILL");
            done();
          });
        });
      }
      return termination;
    };

    const finalize = () => {
      if (finishing || !rootExited || (!pipesClosed && !timedOut && !signal?.aborted)) return;
      finishing = true;
      clearTimeout(timer);
      void (async () => {
        try {
          await terminate();
          checkAbort(signal);
          if (timedOut) {
            const seconds = Math.max(1, Math.round(timeoutMs / 1000));
            resolve(
              buildResult(
                "error",
                exitCode,
                `Test process exceeded the ${seconds} second timeout`,
                true
              )
            );
          } else if (launchError) {
            resolve(
              buildResult("error", null, `Could not launch test process: ${launchError.message}`)
            );
          } else if (exitSignal !== null) {
            resolve(
              buildResult("error", exitCode, `Test process terminated by signal ${exitSignal}`)
            );
          } else if (exitCode === null) {
            resolve(buildResult("error", null, "Test process exited without an exit code"));
          } else {
            resolve(buildResult(exitCode === 0 ? "passed" : "failed", exitCode));
          }
        } catch (error) {
          reject(error);
        } finally {
          signal?.removeEventListener("abort", onAbort);
        }
      })();
    };

    const stop = () => {
      void terminate();
      child.stdin?.destroy();
      child.stdout?.destroy();
      child.stderr?.destroy();
      finalize();
    };

    const onAbort = () => {
      stop();
    };

    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);

    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout.append(chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr.append(chunk);
    });
    // Drivers may exit early without draining stdin; ignore EPIPE.
    child.stdin?.on("error", () => {});

    child.on("error", (error) => {
      launchError = error;
      if (child.pid === undefined) rootExited = true;
      void terminate();
      finalize();
    });
    child.on("exit", (code, observedSignal) => {
      rootExited = true;
      exitCode = code;
      exitSignal = observedSignal;
      void terminate();
      finalize();
    });
    child.on("close", (code, observedSignal) => {
      if (!rootExited) {
        rootExited = true;
        exitCode = code;
        exitSignal = observedSignal;
      }
      pipesClosed = true;
      finalize();
    });

    child.stdin?.end(tests.code, "utf8");
    if (signal?.aborted) onAbort();
  });
}

export interface RunCodingTestsOptions {
  dataDirectory?: string | undefined;
  questionId: string;
  answer: string;
  tests: CodingTests;
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}

/**
 * Port of `learnharness/plugins/coding-questions/src/runner.ts#runTests`.
 * Writes learner code to `answer.txt` in an isolated temp workspace, executes the
 * teacher's process recipe verbatim without a shell, enforces timeout + 64 KiB output
 * caps, and removes temporary files afterward.
 */
export async function runCodingTests({
  dataDirectory = path.join(os.tmpdir(), "sara-coding-runs"),
  questionId,
  answer,
  tests,
  timeoutMs = CODING_DEFAULT_TIMEOUT_MS,
  signal,
}: RunCodingTestsOptions): Promise<CodingTestResult> {
  checkAbort(signal);
  if (
    !questionId ||
    questionId === "." ||
    questionId === ".." ||
    /[/\\\0]/u.test(questionId) ||
    path.isAbsolute(questionId)
  ) {
    throw new Error("questionId must be a single safe path segment");
  }

  const runsDirectory = path.resolve(dataDirectory, "test-runs");
  const questionDirectory = path.resolve(runsDirectory, questionId);
  if (path.dirname(questionDirectory) !== runsDirectory) {
    throw new Error("questionId must be a single safe path segment");
  }

  let workspace: string | undefined;
  try {
    await mkdir(questionDirectory, { recursive: true });
    checkAbort(signal);
    workspace = await mkdtemp(path.join(questionDirectory, "attempt-"));
    checkAbort(signal);
    await writeFile(path.join(workspace, "answer.txt"), normalizeCodingLineEndings(answer), "utf8");
    checkAbort(signal);
    return await observeProcess(workspace, tests, timeoutMs, signal);
  } finally {
    if (workspace !== undefined) {
      try {
        await rm(workspace, { recursive: true, force: true });
      } catch {
        // Best-effort cleanup of temp workspace.
      }
    }
  }
}

/**
 * Defines what an exercise can use inside the engine, and returns the two functions with which the
 * outside reads what was printed and what was thrown. Everything they need is taken before learner
 * code can replace it.
 */
const SANDBOX_BOOTSTRAP = `"use strict";
(() => {
  const stringify = JSON.stringify;
  const toStr = String;
  const isArray = Array.isArray;
  const keysOf = Object.keys;
  const hasOwn = Object.prototype.hasOwnProperty;
  const apply = Reflect.apply;
  const is = Object.is;
  const freeze = Object.freeze;
  const BaseError = Error;
  let out = "";
  let err = "";
  const format = (value) => {
    if (typeof value === "string") return value;
    try {
      const text = stringify(value);
      return text === undefined ? toStr(value) : text;
    } catch {
      return toStr(value);
    }
  };
  const line = (args) => {
    let text = "";
    for (let i = 0; i < args.length; i += 1) text += (i === 0 ? "" : " ") + format(args[i]);
    return text + "\\n";
  };
  const deepEqual = (a, b) => {
    if (is(a, b)) return true;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
    if (isArray(a) !== isArray(b)) return false;
    const aKeys = keysOf(a);
    const bKeys = keysOf(b);
    if (aKeys.length !== bKeys.length) return false;
    for (const key of aKeys) {
      if (!apply(hasOwn, b, [key]) || !deepEqual(a[key], b[key])) return false;
    }
    return true;
  };
  const assertionError = (message) => {
    const error = new BaseError(message);
    error.name = "AssertionError";
    return error;
  };
  let hasAssertion = false;
  let lastActual = "";
  let lastExpected = "";
  const capVal = (text) => (text.length > 4000 ? text.slice(0, 4000) : text);
  const assertEqual = (actual, expected, message) => {
    hasAssertion = true;
    lastActual = capVal(format(actual));
    lastExpected = capVal(format(expected));
    if (!deepEqual(actual, expected)) {
      throw assertionError(message ?? "Expected " + format(expected) + ", received " + format(actual));
    }
  };
  globalThis.console = freeze({
    log: (...args) => { out += line(args); },
    info: (...args) => { out += line(args); },
    warn: (...args) => { err += line(args); },
    error: (...args) => { err += line(args); },
  });
  Object.defineProperty(globalThis, "assert", {
    value: (condition, message = "Assertion failed") => {
      if (!condition) throw assertionError(message);
    },
    writable: false,
    configurable: false,
  });
  Object.defineProperty(globalThis, "assertEqual", {
    value: assertEqual,
    writable: false,
    configurable: false,
  });
  Object.defineProperty(globalThis, "assertDeepEqual", {
    value: assertEqual,
    writable: false,
    configurable: false,
  });
  const drain = () => ({ first: out, second: err });
  const readAssertion = () => ({
    first: hasAssertion ? lastActual : "__SARA_NO_ASSERT__",
    second: hasAssertion ? lastExpected : "__SARA_NO_ASSERT__",
  });
  const describe = (error) => {
    if (error === null || (typeof error !== "object" && typeof error !== "function")) {
      return { first: toStr(error), second: "" };
    }
    let message = "";
    let stack = "";
    try { const m = error.message; message = typeof m === "string" ? m : toStr(error); } catch {}
    try { const s = error.stack; stack = typeof s === "string" ? s : ""; } catch {}
    return { first: message, second: stack };
  };
  return { drain, readAssertion, describe };
})()`;

/**
 * Learner code runs in QuickJS, a JavaScript engine compiled to WebAssembly. `node:vm` is no
 * security boundary: an error of the server that reaches the code hands over the server with it.
 * Here there is no object of the server to reach. Each case gets an engine of its own.
 */
const SANDBOX_WORKER_SOURCE = `"use strict";
const { parentPort, workerData } = require("node:worker_threads");
const { code, testCases, timeoutMs, bootstrap, memoryBytes, modules } = workerData;
(async () => {
  const { newQuickJSWASMModuleFromVariant } = await import(modules.core);
  const { default: variant } = await import(modules.engine);
  const cases = [];
  for (const tc of testCases) {
    const runtime = (await newQuickJSWASMModuleFromVariant(variant)).newRuntime();
    runtime.setMemoryLimit(memoryBytes);
    runtime.setMaxStackSize(512 * 1024);
    let until = Infinity;
    let wasStopped = false;
    runtime.setInterruptHandler(() => (wasStopped ||= performance.now() > until));
    const context = runtime.newContext();
    /** Calls into the engine, where learner code may run, for a limited time. */
    const within = (limitMs, work) => {
      wasStopped = false;
      until = performance.now() + limitMs;
      try {
        return work();
      } finally {
        until = Infinity;
      }
    };
    const helpers = context.unwrapResult(context.evalCode(bootstrap, "sandbox-bootstrap.js"));
    const drain = context.getProp(helpers, "drain");
    const readAssertion = context.getProp(helpers, "readAssertion");
    const describe = context.getProp(helpers, "describe");
    const ask = (helper, ...args) => {
      const answer = within(1000, () => context.callFunction(helper, context.undefined, ...args));
      if (answer.error) return ["", ""];
      return ["first", "second"].map((key) => context.getString(context.getProp(answer.value, key)));
    };

    const started = performance.now();
    const result = { out: "", err: "", passed: false, timedOut: false, error: "", stack: "", durationMs: 0, actual: undefined, expected: undefined };
    const evaluate = (source, name) => {
      const answer = within(timeoutMs, () => context.evalCode(source, name));
      if (!answer.error) return answer.value;
      result.timedOut = wasStopped;
      if (!wasStopped) {
        const [message, stack] = ask(describe, answer.error);
        result.error = message || "Execution error";
        // The engine leaves out where a syntax error is unless asked for the stack.
        result.stack = stack && message + "\\n" + stack;
      }
      return undefined;
    };
    let value = evaluate(code, "answer.js");
    if (value && typeof tc.assertionCode === "string" && tc.assertionCode.trim()) {
      value = evaluate(tc.assertionCode, "test-" + tc.id + ".js");
      if (value && context.typeof(value) === "boolean" && context.dump(value) === false) {
        result.error = 'Test case "' + tc.name + '" returned false.';
        value = undefined;
      }
    }
    result.passed = value !== undefined;
    [result.out, result.err] = ask(drain);
    const [rawActual, rawExpected] = ask(readAssertion);
    if (rawActual !== "__SARA_NO_ASSERT__" && rawActual !== "") {
      result.actual = rawActual;
    }
    if (rawExpected !== "__SARA_NO_ASSERT__" && rawExpected !== "") {
      result.expected = rawExpected;
    }
    result.durationMs = Math.round(performance.now() - started);
    cases.push(result);
  }
  parentPort.postMessage(cases);
})();
`;

interface SandboxCaseResult {
  out: string;
  err: string;
  passed: boolean;
  timedOut: boolean;
  error: string;
  stack: string;
  durationMs: number;
  actual?: string | undefined;
  expected?: string | undefined;
}

const SANDBOX_MEMORY_BYTES = 64 * 1024 * 1024;
const SANDBOX_DEADLINE_SLACK_MS = 2_000;

function runCasesInWorker(
  code: string,
  testCases: readonly CodingTestCase[],
  timeoutMs: number
): Promise<SandboxCaseResult[] | "timeout" | "crashed"> {
  return new Promise((resolve) => {
    const worker = new Worker(SANDBOX_WORKER_SOURCE, {
      eval: true,
      env: {},
      workerData: {
        code,
        testCases: testCases.map((tc) => ({
          id: tc.id,
          name: tc.name,
          ...(tc.assertionCode !== undefined ? { assertionCode: tc.assertionCode } : {}),
        })),
        timeoutMs,
        bootstrap: SANDBOX_BOOTSTRAP,
        memoryBytes: SANDBOX_MEMORY_BYTES,
        modules: {
          core: import.meta.resolve("quickjs-emscripten-core"),
          engine: import.meta.resolve("@jitl/quickjs-wasmfile-release-sync"),
        },
      },
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 128 },
      stdout: true,
      stderr: true,
    });
    let settled = false;
    const finish = (value: SandboxCaseResult[] | "timeout" | "crashed") => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      void worker.terminate();
      resolve(value);
    };
    const deadline = setTimeout(
      () => finish("timeout"),
      timeoutMs * (testCases.length + 1) + SANDBOX_DEADLINE_SLACK_MS
    );
    worker.once("message", (cases: SandboxCaseResult[]) => finish(cases));
    worker.once("error", () => finish("crashed"));
    worker.once("exit", () => finish("crashed"));
  });
}

/**
 * Strips common TypeScript type annotations so learners can write light TS
 * directly inside the sandbox without needing external compilers.
 */
function stripLightweightTypeScript(code: string): string {
  // Note: for full TS/other languages, use `runCodingTests` with a process recipe.
  // This keeps JS code untouched while allowing simple parameter/return annotations.
  return code
    .replace(
      /:\s*(?:number|string|boolean|void|unknown|any|never|null|undefined)(?:\[\])?(?=\s*[,)=;{])/g,
      ""
    )
    .replace(/\s+as\s+(?:number|string|boolean|unknown|any|const)\b/g, "");
}

export interface RunCodingTestCasesOptions {
  code: string;
  language: string;
  testCases: readonly CodingTestCase[];
  timeoutMs?: number | undefined;
}

/**
 * Executes JS/TS learner code against structured `CodingTestCase[]` in a worker
 * thread, each case in a QuickJS engine of its own, with per-case and wall-clock
 * timeouts, and captures stdout/stderr + diagnostics.
 */
export async function runCodingTestCases({
  code,
  language,
  testCases,
  timeoutMs = DEFAULT_VM_TIMEOUT_MS,
}: RunCodingTestCasesOptions): Promise<CodingTestResult> {
  const startedAt = Date.now();
  const normalizedCode = normalizeCodingLineEndings(code);
  const langLower = language.trim().toLowerCase();
  const executableCode =
    langLower === "ts" || langLower === "typescript"
      ? stripLightweightTypeScript(normalizedCode)
      : normalizedCode;

  const stdout = createStreamCapture();
  const stderr = createStreamCapture();
  const diagnostics: CodingDiagnostic[] = [];
  const caseResults: CodingTestCaseResult[] = [];

  // Compiled here but never run: V8 says best where a syntax error is.
  try {
    void new vm.Script(executableCode, { filename: "answer.js" });
  } catch (error) {
    const message = errorMessage(error);
    stderr.append(`${message}\n`);
    diagnostics.push(...extractCodingDiagnostics(error, message));
    return {
      status: "error",
      exitCode: 1,
      stdout: stdout.text(),
      stderr: stderr.text(),
      stdoutTruncated: stdout.truncated(),
      stderrTruncated: stderr.truncated(),
      message,
      durationMs: Math.max(0, Date.now() - startedAt),
      caseResults: testCases.map((tc) => ({
        id: tc.id,
        name: tc.name,
        passed: false,
        ...(tc.hidden ? { hidden: true } : {}),
        error: message,
      })),
      diagnostics,
    };
  }

  let anyTimedOut = false;
  const outcome = await runCasesInWorker(executableCode, testCases, timeoutMs);

  testCases.forEach((tc, index) => {
    const ran = Array.isArray(outcome) ? outcome[index] : undefined;
    const base = { id: tc.id, name: tc.name, ...(tc.hidden ? { hidden: true } : {}) };
    if (!ran) {
      const msg =
        outcome === "timeout"
          ? `Test case "${tc.name}" exceeded the ${timeoutMs}ms timeout`
          : "The sandbox stopped before this test ran (it may have run out of memory).";
      if (outcome === "timeout") anyTimedOut = true;
      stderr.append(`${msg}\n`);
      caseResults.push({ ...base, passed: false, error: msg });
      return;
    }
    if (ran.out) stdout.append(ran.out);
    if (ran.err) stderr.append(ran.err);
    const durationMs = Math.max(0, ran.durationMs);
    if (ran.timedOut || !ran.passed) {
      if (ran.timedOut) anyTimedOut = true;
      const msg = ran.timedOut
        ? `Test case "${tc.name}" exceeded the ${timeoutMs}ms timeout`
        : ran.error || "Execution error";
      stderr.append(`${msg}\n`);
      diagnostics.push(...extractCodingDiagnostics(ran.stack || msg, msg));
      caseResults.push({
        ...base,
        passed: false,
        error: msg,
        durationMs,
        ...(ran.actual !== undefined ? { actual: ran.actual } : {}),
        ...(ran.expected !== undefined ? { expected: ran.expected } : {}),
      });
      return;
    }
    if (!tc.assertionCode?.trim() && tc.expectedOutput !== undefined) {
      const actualOut = ran.out.trim();
      const expectedOut = tc.expectedOutput.trim();
      if (actualOut !== expectedOut) {
        caseResults.push({
          ...base,
          passed: false,
          actual: actualOut,
          expected: expectedOut,
          error: `Expected output "${expectedOut}", received "${actualOut}"`,
          durationMs,
        });
        return;
      }
      caseResults.push({
        ...base,
        passed: true,
        actual: actualOut,
        expected: expectedOut,
        durationMs,
      });
      return;
    }
    caseResults.push({
      ...base,
      passed: true,
      durationMs,
      ...(ran.actual !== undefined ? { actual: ran.actual } : {}),
      ...(ran.expected !== undefined ? { expected: ran.expected } : {}),
    });
  });

  const allPassed = caseResults.length > 0 && caseResults.every((r) => r.passed);
  const status: CodingTestResult["status"] = anyTimedOut
    ? "error"
    : allPassed
      ? "passed"
      : "failed";

  return {
    status,
    exitCode: allPassed ? 0 : 1,
    stdout: stdout.text(),
    stderr: stderr.text(),
    stdoutTruncated: stdout.truncated(),
    stderrTruncated: stderr.truncated(),
    ...(anyTimedOut
      ? { timedOut: true, message: `Execution exceeded the ${timeoutMs}ms timeout` }
      : {}),
    durationMs: Math.max(0, Date.now() - startedAt),
    caseResults,
    diagnostics,
  };
}
