import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import * as nodeModule from "node:module";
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
  const createNull = Object.create;
  const apply = Reflect.apply;
  const getOwnDesc = Object.getOwnPropertyDescriptor;
  const is = Object.is;
  const freeze = Object.freeze;
  const BaseError = Error;
  const BaseWeakMap = WeakMap;
  const BaseSet = Set;
  const BaseMap = Map;
  const weakGet = WeakMap.prototype.get;
  const weakSet = WeakMap.prototype.set;
  const setHas = Set.prototype.has;
  const setAdd = Set.prototype.add;
  const setDelete = Set.prototype.delete;
  const setSize = getOwnDesc(Set.prototype, "size").get;
  const setValues = Set.prototype.values;
  const mapSize = getOwnDesc(Map.prototype, "size").get;
  const mapEntries = Map.prototype.entries;
  const iterNext = Object.getPrototypeOf(new BaseSet().values()).next;
  const mapIterNext = Object.getPrototypeOf(new Map().entries()).next;
  const dateGetTime = Date.prototype.getTime;
  const regexpSource = getOwnDesc(RegExp.prototype, "source").get;
  const regexpFlags = getOwnDesc(RegExp.prototype, "flags").get;
  const numberValueOf = Number.prototype.valueOf;
  const booleanValueOf = Boolean.prototype.valueOf;
  const stringValueOf = String.prototype.valueOf;
  const arrayBufferByteLength = getOwnDesc(ArrayBuffer.prototype, "byteLength").get;
  const BaseUint8Array = Uint8Array;
  const BaseRegExpProto = RegExp.prototype;
  const errorBrandMap = new BaseMap([
    [Error.prototype, "Error"],
    [TypeError.prototype, "TypeError"],
    [RangeError.prototype, "RangeError"],
    [SyntaxError.prototype, "SyntaxError"],
    [ReferenceError.prototype, "ReferenceError"],
    [URIError.prototype, "URIError"],
    [EvalError.prototype, "EvalError"],
  ]);
  const mapSet = Map.prototype.set;
  const mapGet = Map.prototype.get;
  if (typeof AggregateError === "function") {
    apply(mapSet, errorBrandMap, [AggregateError.prototype, "AggregateError"]);
  }
  const getProto = Object.getPrototypeOf;
  const errorIsError = typeof Error.isError === "function" ? Error.isError : null;
  const typedArrayProto = getProto(Uint8Array.prototype);
  const typedArrayTag = typedArrayProto ? getOwnDesc(typedArrayProto, Symbol.toStringTag)?.get : null;
  const errorProtoName = (value) => {
    let proto = getProto(value);
    while (proto !== null) {
      const builtInName = apply(mapGet, errorBrandMap, [proto]);
      if (builtInName !== undefined) return builtInName;
      proto = getProto(proto);
    }
    return undefined;
  };
  const isErrorObj = (value) =>
    errorIsError !== null ? errorIsError(value) : errorProtoName(value) !== undefined;
  // Internal-slot brand checks resist Symbol.toStringTag and Symbol.hasInstance spoofing.
  const tryBrand = (getter, value) => {
    try {
      apply(getter, value, []);
      return true;
    } catch {
      return false;
    }
  };
  const brandOf = (value) => {
    if (isArray(value)) return "Array";
    if (tryBrand(setSize, value)) return "Set";
    if (tryBrand(mapSize, value)) return "Map";
    if (tryBrand(dateGetTime, value)) return "Date";
    if (value !== BaseRegExpProto && tryBrand(regexpSource, value)) return "RegExp";
    if (tryBrand(numberValueOf, value)) return "Number";
    if (tryBrand(booleanValueOf, value)) return "Boolean";
    if (tryBrand(stringValueOf, value)) return "String";
    if (tryBrand(arrayBufferByteLength, value)) return "ArrayBuffer";
    if (typedArrayTag) {
      const tag = apply(typedArrayTag, value, []);
      if (tag !== undefined) return "TypedArray:" + tag;
    }
    if (isErrorObj(value)) return "Error";
    return "Object";
  };
  const collectSet = (s) => {
    const items = createNull(null);
    const iter = apply(setValues, s, []);
    let len = 0;
    while (true) {
      const step = apply(iterNext, iter, []);
      if (step.done) break;
      items[len] = step.value;
      len += 1;
    }
    return { items, len };
  };
  const collectMap = (m) => {
    const entries = createNull(null);
    const iter = apply(mapEntries, m, []);
    let len = 0;
    while (true) {
      const step = apply(mapIterNext, iter, []);
      if (step.done) break;
      entries[len] = [step.value[0], step.value[1]];
      len += 1;
    }
    return { entries, len };
  };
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
  const deepEqual = (a, b, seen = new BaseWeakMap()) => {
    if (is(a, b)) return true;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
    const brandA = brandOf(a);
    const brandB = brandOf(b);
    if (brandA !== brandB) return false;
    if (brandA === "Date") {
      return is(apply(dateGetTime, a, []), apply(dateGetTime, b, []));
    }
    if (brandA === "RegExp") {
      return (
        apply(regexpSource, a, []) === apply(regexpSource, b, []) &&
        apply(regexpFlags, a, []) === apply(regexpFlags, b, [])
      );
    }
    if (brandA === "Number") {
      return is(apply(numberValueOf, a, []), apply(numberValueOf, b, []));
    }
    if (brandA === "Boolean") {
      return is(apply(booleanValueOf, a, []), apply(booleanValueOf, b, []));
    }
    if (brandA === "String") {
      return is(apply(stringValueOf, a, []), apply(stringValueOf, b, []));
    }
    if (brandA === "ArrayBuffer") {
      const len = apply(arrayBufferByteLength, a, []);
      if (len !== apply(arrayBufferByteLength, b, [])) return false;
      const viewA = new BaseUint8Array(a);
      const viewB = new BaseUint8Array(b);
      for (let i = 0; i < len; i += 1) {
        if (viewA[i] !== viewB[i]) return false;
      }
      return true;
    }
    if (brandA === "Error") {
      const nameA = apply(hasOwn, a, ["name"]) ? a.name : (errorProtoName(a) ?? "Error");
      const nameB = apply(hasOwn, b, ["name"]) ? b.name : (errorProtoName(b) ?? "Error");
      const msgA = apply(hasOwn, a, ["message"]) ? a.message : "";
      const msgB = apply(hasOwn, b, ["message"]) ? b.message : "";
      if (!is(nameA, nameB) || !is(msgA, msgB)) return false;
    }
    let bucket = apply(weakGet, seen, [a]);
    if (bucket && apply(setHas, bucket, [b])) return true;
    if (!bucket) {
      bucket = new BaseSet();
      apply(weakSet, seen, [a, bucket]);
    }
    apply(setAdd, bucket, [b]);
    try {
      if (brandA === "Set") {
        if (apply(setSize, a, []) !== apply(setSize, b, [])) return false;
        const aData = collectSet(a);
        const bData = collectSet(b);
        const used = createNull(null);
        for (let i = 0; i < aData.len; i += 1) {
          let matched = false;
          for (let j = 0; j < bData.len; j += 1) {
            if (!used[j] && deepEqual(aData.items[i], bData.items[j], seen)) {
              used[j] = true;
              matched = true;
              break;
            }
          }
          if (!matched) return false;
        }
        return true;
      }
      if (brandA === "Map") {
        if (apply(mapSize, a, []) !== apply(mapSize, b, [])) return false;
        const aData = collectMap(a);
        const bData = collectMap(b);
        const used = createNull(null);
        for (let i = 0; i < aData.len; i += 1) {
          let matched = false;
          for (let j = 0; j < bData.len; j += 1) {
            if (
              !used[j] &&
              deepEqual(aData.entries[i][0], bData.entries[j][0], seen) &&
              deepEqual(aData.entries[i][1], bData.entries[j][1], seen)
            ) {
              used[j] = true;
              matched = true;
              break;
            }
          }
          if (!matched) return false;
        }
        return true;
      }
      if (brandA === "Array" && a.length !== b.length) return false;
      const aKeys = keysOf(a);
      const bKeys = keysOf(b);
      if (aKeys.length !== bKeys.length) return false;
      for (let i = 0; i < aKeys.length; i += 1) {
        const key = aKeys[i];
        if (!apply(hasOwn, b, [key]) || !deepEqual(a[key], b[key], seen)) return false;
      }
      return true;
    } finally {
      apply(setDelete, bucket, [b]);
    }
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
  const wasmModule = await newQuickJSWASMModuleFromVariant(variant);
  const cases = [];
  for (const tc of testCases) {
    const runtime = wasmModule.newRuntime();
    runtime.setMemoryLimit(memoryBytes);
    runtime.setMaxStackSize(512 * 1024);
    let until = Infinity;
    let wasStopped = false;
    runtime.setInterruptHandler(() => (wasStopped ||= performance.now() > until));
    const context = runtime.newContext();
    const safeDispose = (handle) => {
      try { handle?.dispose?.(); } catch {}
    };
    let helpers;
    let drain;
    let readAssertion;
    let describe;
    try {
      helpers = context.unwrapResult(context.evalCode(bootstrap, "sandbox-bootstrap.js"));
      drain = context.getProp(helpers, "drain");
      readAssertion = context.getProp(helpers, "readAssertion");
      describe = context.getProp(helpers, "describe");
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
      const ask = (helper, ...args) => {
        const answer = within(1000, () => context.callFunction(helper, context.undefined, ...args));
        if (answer.error) {
          safeDispose(answer.error);
          return ["", ""];
        }
        try {
          const first = context.getProp(answer.value, "first");
          try {
            const second = context.getProp(answer.value, "second");
            try {
              return [context.getString(first), context.getString(second)];
            } finally {
              safeDispose(second);
            }
          } finally {
            safeDispose(first);
          }
        } finally {
          safeDispose(answer.value);
        }
      };

      const started = performance.now();
      const result = { out: "", err: "", passed: false, timedOut: false, error: "", stack: "", durationMs: 0, actual: undefined, expected: undefined };
      const evaluate = (source, name) => {
        const answer = within(timeoutMs, () => context.evalCode(source, name));
        if (!answer.error) return answer.value;
        result.timedOut = wasStopped;
        try {
          if (!wasStopped) {
            const [message, stack] = ask(describe, answer.error);
            result.error = message || "Execution error";
            // The engine leaves out where a syntax error is unless asked for the stack.
            result.stack = stack && message + "\\n" + stack;
          }
        } finally {
          safeDispose(answer.error);
        }
        return undefined;
      };
      let value = evaluate(code, "answer.js");
      if (value && typeof tc.assertionCode === "string" && tc.assertionCode.trim()) {
        safeDispose(value);
        value = evaluate(tc.assertionCode, "test-" + tc.id + ".js");
        if (value && context.typeof(value) === "boolean") {
          let dumped = true;
          try {
            dumped = context.dump(value) !== false;
          } catch {
            dumped = false;
          }
          if (!dumped) {
            result.error = 'Test case "' + tc.name + '" returned false.';
            safeDispose(value);
            value = undefined;
          }
        }
      }
      result.passed = value !== undefined;
      safeDispose(value);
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
    } finally {
      safeDispose(drain);
      safeDispose(readAssertion);
      safeDispose(describe);
      safeDispose(helpers);
      safeDispose(context);
      safeDispose(runtime);
    }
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
 * Strips TypeScript type syntax using Node's built-in parser (`stripTypeScriptTypes`, line-number
 * preserving in strip-only mode) so generics, unions, interfaces, and ternaries all execute cleanly.
 */
function stripTypeScriptForSandbox(code: string): string {
  const stripFn = (
    nodeModule as unknown as {
      stripTypeScriptTypes?: (src: string, options?: { mode?: "strip" }) => string;
    }
  ).stripTypeScriptTypes;
  if (typeof stripFn !== "function") {
    throw new Error("TypeScript stripping requires Node 22.6+ with stripTypeScriptTypes.");
  }
  return stripFn(code, { mode: "strip" });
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
  const stdout = createStreamCapture();
  const stderr = createStreamCapture();
  const diagnostics: CodingDiagnostic[] = [];
  const caseResults: CodingTestCaseResult[] = [];

  let executableCode = normalizedCode;
  if (langLower === "ts" || langLower === "typescript") {
    try {
      executableCode = stripTypeScriptForSandbox(normalizedCode);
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
  }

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
