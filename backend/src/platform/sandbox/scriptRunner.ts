import { Worker } from "node:worker_threads";

/*
 * Runs a short script from a model. The script lives in QuickJS, a JavaScript engine compiled to
 * WebAssembly, which gives it no files, no network, no clock and no settings of this server. All it
 * can do is ask for tools. It runs in a thread of its own, so one that never ends holds up nobody.
 */

export interface ScriptResult {
  /** What the script returned: text as it is, anything else as JSON. */
  value: string;
  /** What it printed. */
  log: string;
  error?: string | undefined;
}

export interface ScriptOptions {
  /** Runs one tool. What it throws, the script can catch. */
  callTool: (name: string, input: Record<string, unknown>, signal: AbortSignal) => Promise<string>;
  signal?: AbortSignal | undefined;
  /** How long the script itself may compute. Waiting for tools does not count. */
  computeMs?: number;
  /** How many tools it may ask for. */
  maxCalls?: number;
}

const DEFAULT_COMPUTE_MS = 5_000;
const DEFAULT_MAX_CALLS = 100;
const MAX_CODE_CHARS = 50_000;
const MAX_LOG_CHARS = 100_000;
const MAX_INPUT_CHARS = 1_000_000;
const MAX_VALUE_CHARS = 2_000_000;
/** For the whole server, as each script takes a thread and some memory. */
const MAX_RUNNING = 16;
let running = 0;

type FromScript =
  | { type: "call"; id: number; name: string; input: string }
  | { type: "log"; text: string }
  | { type: "end"; value: string; error?: string };

/** Defines `tools` and `console` inside the engine, and hides the two functions behind them. */
const PRELUDE = `(() => {
  const { ask, print } = globalThis;
  delete globalThis.ask;
  delete globalThis.print;
  const show = (value) => {
    if (typeof value === "string") return value;
    if (value instanceof Error) return String(value);
    try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
  };
  const log = (...values) => print(values.map(show).join(" "));
  globalThis.console = { log, info: log, warn: log, error: log, debug: log };
  globalThis.tools = new Proxy(Object.create(null), {
    get: (_, name) =>
      typeof name === "string" && name !== "then"
        ? async (input = {}) => ask(name, JSON.stringify(input))
        : undefined,
  });
})()`;

const THREAD = `
const { parentPort, workerData } = require("node:worker_threads");
const { code, prelude, computeMs, maxCalls, maxInput, maxLog, maxValue, modules } = workerData;
const send = (message) => parentPort.postMessage(message);
(async () => {
  const { newQuickJSWASMModuleFromVariant } = await import(modules.core);
  const { default: variant } = await import(modules.engine);
  const runtime = (await newQuickJSWASMModuleFromVariant(variant)).newRuntime();
  runtime.setMemoryLimit(64 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  let left = computeMs;
  let until = Infinity;
  runtime.setInterruptHandler(() => performance.now() > until);
  const vm = runtime.newContext();
  const compute = (work) => {
    const start = performance.now();
    until = start + left;
    try {
      return work();
    } finally {
      left -= performance.now() - start;
    }
  };
  // Reading an error can run code of the script too.
  const describe = (handle) => {
    if (left <= 0) return "The script computed for too long and was stopped.";
    const error = compute(() => vm.dump(handle));
    const { name, message, stack } = Object(error);
    const line = /script\\.js:(\\d+)/.exec(stack ?? "")?.[1];
    return (name ? name + ": " + message : String(error)) + (line ? " (line " + line + ")" : "");
  };

  // The limits hold in here, so that a script cannot flood the server with messages.
  const waiting = new Map();
  let asked = 0;
  let logged = 0;
  const define = (name, run) => {
    const handle = vm.newFunction(name, run);
    vm.setProp(vm.global, name, handle);
    handle.dispose();
  };
  define("ask", (nameHandle, inputHandle) => {
    if (asked >= maxCalls) throw new Error("A script may call " + maxCalls + " tools at most.");
    const [name, input] = [vm.getString(nameHandle), vm.getString(inputHandle)];
    if (name.length + input.length > maxInput) throw new Error("The arguments are too long.");
    const promise = vm.newPromise();
    const id = ++asked;
    waiting.set(id, promise);
    send({ type: "call", id, name, input });
    return promise.handle;
  });
  define("print", (handle) => {
    if (logged >= maxLog) return;
    const text = vm.getString(handle).slice(0, maxLog - logged - 1);
    logged += text.length + 1;
    send({ type: "log", text });
  });
  vm.unwrapResult(vm.evalCode(prelude)).dispose();

  const end = (value, error) => send({ type: "end", value, error });
  let isOver = false;
  /** Lets the script go on as far as it can, and finds out when it cannot. */
  const proceed = () => {
    const jobs = compute(() => runtime.executePendingJobs());
    if (isOver) return;
    // What a script throws ends in its promise. This is the engine giving up.
    if (jobs.error) return end("", describe(jobs.error));
    // Ends that have just been reached are reported a moment later.
    setImmediate(() => {
      if (!isOver && waiting.size === 0) {
        end("", "The script waits for something that will never happen.");
      }
    });
  };
  parentPort.on("message", ({ id, text, error }) => {
    const promise = waiting.get(id);
    waiting.delete(id);
    const handle = error === undefined ? vm.newString(text) : vm.newError(error);
    if (error === undefined) promise.resolve(handle);
    else promise.reject(handle);
    handle.dispose();
    proceed();
  });

  const wrapped =
    "(async () => { const value = await (async () => {" + code + "\\n})(); " +
    "return typeof value === 'string' ? value : (JSON.stringify(value, null, 1) ?? ''); })()";
  const started = compute(() => vm.evalCode(wrapped, "script.js"));
  if (started.error) return end("", describe(started.error));
  vm.resolvePromise(started.value).then((result) => {
    isOver = true;
    if (result.error) return end("", describe(result.error));
    const value = vm.getString(result.value);
    if (value.length <= maxValue) end(value);
    else end("", "The script returned " + value.length + " characters. Return less.");
  });
  proceed();
})().catch((error) => send({ type: "end", value: "", error: "The script could not run: " + error }));
`;

export async function runScript(code: string, options: ScriptOptions): Promise<ScriptResult> {
  const { callTool, signal, maxCalls = DEFAULT_MAX_CALLS } = options;
  signal?.throwIfAborted();
  if (code.length > MAX_CODE_CHARS) {
    return { value: "", log: "", error: "The script is too long." };
  }
  if (running >= MAX_RUNNING) {
    return { value: "", log: "", error: "Too many scripts are running. Try again in a moment." };
  }
  running += 1;
  // What the script leaves unfinished ends with it.
  const unfinished = new AbortController();
  const callSignal = signal ? AbortSignal.any([signal, unfinished.signal]) : unfinished.signal;
  const thread = new Worker(THREAD, {
    eval: true,
    // Nothing of this server is within reach, even if the engine had a hole.
    env: {},
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 128 },
    workerData: {
      code,
      prelude: PRELUDE,
      computeMs: options.computeMs ?? DEFAULT_COMPUTE_MS,
      maxCalls,
      maxInput: MAX_INPUT_CHARS,
      maxLog: MAX_LOG_CHARS,
      maxValue: MAX_VALUE_CHARS,
      modules: {
        core: import.meta.resolve("quickjs-emscripten-core"),
        engine: import.meta.resolve("@jitl/quickjs-wasmfile-release-sync"),
      },
    },
  });
  let log = "";
  const pending = new Set<Promise<void>>();

  const answer = async (id: number, name: string, input: string) => {
    let reply: { id: number; text?: string; error?: string };
    try {
      const parsed = JSON.parse(input) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Tools take one object with their arguments.");
      }
      reply = { id, text: await callTool(name, parsed as Record<string, unknown>, callSignal) };
    } catch (error) {
      reply = { id, error: error instanceof Error ? error.message : String(error) };
    }
    if (!callSignal.aborted) thread.postMessage(reply);
  };

  try {
    return await new Promise<ScriptResult>((resolve, reject) => {
      const fail = (error: string) => resolve({ value: "", log, error });
      signal?.addEventListener("abort", () => reject(signal.reason), {
        once: true,
        signal: unfinished.signal,
      });
      thread.on("error", (error: NodeJS.ErrnoException) =>
        fail(
          error.code === "ERR_WORKER_OUT_OF_MEMORY"
            ? "The script used too much memory and was stopped."
            : `The script could not go on: ${error.message}`
        )
      );
      thread.on("exit", () => fail("The script ended early."));
      thread.on("message", (message: FromScript) => {
        if (message.type === "log") {
          log += `${message.text}\n`;
        } else if (message.type === "end") {
          resolve({ value: message.value, log, error: message.error });
        } else {
          const work = answer(message.id, message.name, message.input);
          pending.add(work);
          void work.finally(() => pending.delete(work));
        }
      });
    });
  } finally {
    unfinished.abort(new Error("The script has ended."));
    running -= 1;
    await thread.terminate();
    await Promise.allSettled(pending);
  }
}
