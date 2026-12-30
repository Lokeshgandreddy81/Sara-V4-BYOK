import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import type { CommandEnd, CommandStartOptions, RunningCommand } from "./sandboxExecutor.js";

/** How long a command that has ended has to hand over what it printed last. */
const OUTPUT_GRACE_MS = 300;
const LEFT_RUNNING =
  "\n[This command left programs running, which were stopped. Use background: true to keep one running.]";

/** Runs a command in a process group of its own, so that all of it can be stopped. */
export function startProcess(
  file: string,
  args: string[],
  opts: Pick<CommandStartOptions, "signal" | "keepsInputOpen" | "onOutput"> & {
    timeoutMs: number;
    cwd: string;
    env: Record<string, string>;
    onKill?: () => void;
  }
): RunningCommand {
  const { timeoutMs, signal, onOutput } = opts;
  const child = spawn(file, args, {
    cwd: opts.cwd,
    env: opts.env,
    detached: true,
    stdio: [opts.keepsInputOpen ? "pipe" : "ignore", "pipe", "pipe"],
  });
  let hasEnded = false;
  const killGroup = () => {
    try {
      // A negative ID means the whole group.
      if (child.pid) process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  };
  const kill = async () => {
    if (hasEnded) return;
    opts.onKill?.();
    killGroup();
  };
  for (const stream of ["stdout", "stderr"] as const) {
    // A character may arrive in two halves.
    const decoder = new StringDecoder("utf8");
    child[stream]!.on("data", (chunk: Buffer) => onOutput(decoder.write(chunk), stream));
    child[stream]!.on("end", () => {
      const tail = decoder.end();
      if (tail) onOutput(tail, stream);
    });
  }
  child.stdin?.on("error", () => undefined);

  const ended = new Promise<CommandEnd>((resolve) => {
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      void kill();
    }, timeoutMs);
    const end = (exitCode: number) => {
      if (hasEnded) return;
      hasEnded = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", kill);
      resolve(timedOut ? { exitCode: 124, timedOut } : { exitCode });
    };
    child.on("error", (error) => {
      onOutput(`Failed to execute: ${error.message}`, "stderr");
      end(1);
    });
    child.on("close", (code) => end(code ?? (timedOut ? 124 : 1)));
    child.on("exit", (code) => {
      setTimeout(() => {
        if (hasEnded) return;
        // Something it started still holds on to its output.
        killGroup();
        if (!timedOut && !signal?.aborted) onOutput(LEFT_RUNNING, "stderr");
        end(code ?? 1);
      }, OUTPUT_GRACE_MS);
    });
    signal?.addEventListener("abort", kill, { once: true });
    if (signal?.aborted) void kill();
  });
  return {
    ended,
    write: (text) =>
      new Promise((resolve, reject) => {
        if (!child.stdin || hasEnded) reject(new Error("The command takes no input any more."));
        else child.stdin.write(text, (error) => (error ? reject(error) : resolve()));
      }),
    kill,
  };
}
