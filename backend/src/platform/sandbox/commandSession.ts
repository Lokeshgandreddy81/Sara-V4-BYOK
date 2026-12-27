import { MAX_COMMAND_TIMEOUT_MS } from "./commandLimits.js";
import type { RunningCommand } from "./sandboxExecutor.js";

type Start = (onOutput: (text: string) => void, timeoutMs: number) => Promise<RunningCommand>;

interface BackgroundCommand {
  command: string;
  startedAt: number;
  running: RunningCommand;
  /** What it has printed since the model last looked. */
  unread: string;
  /** How much of that was dropped, because there was too much. */
  dropped: number;
  end?: { exitCode: number; timedOut?: boolean | undefined; at: number };
}

const MAX_RUNNING = 8;
const MAX_UNREAD_CHARS = 200_000;
/** Long enough to see a command fail right away. */
const FIRST_LOOK_MS = 1_500;
const DEFAULT_WAIT_SECONDS = 5;
const MAX_WAIT_SECONDS = 120;

export interface LookResult {
  content: string;
  isError?: boolean;
}

/** The commands that an answer has left running. They end with the answer at the latest. */
export class CommandSession {
  private readonly commands = new Map<string, BackgroundCommand>();
  private count = 0;
  private isOver = false;

  async start(
    command: string,
    start: Start,
    {
      timeoutMs = MAX_COMMAND_TIMEOUT_MS,
      signal,
      onEnd,
    }: {
      timeoutMs?: number | undefined;
      signal?: AbortSignal | undefined;
      onEnd?: ((durationMs: number) => void) | undefined;
    } = {}
  ): Promise<LookResult> {
    const running = [...this.commands.values()].filter(({ end }) => !end);
    if (running.length >= MAX_RUNNING) {
      return {
        content: `Error: ${MAX_RUNNING} commands are running already. Stop one with BashSession first.`,
        isError: true,
      };
    }
    const entry: Omit<BackgroundCommand, "running"> & { running?: RunningCommand } = {
      command,
      startedAt: Date.now(),
      unread: "",
      dropped: 0,
    };
    entry.running = await start((text) => {
      entry.unread += text;
      const excess = entry.unread.length - MAX_UNREAD_CHARS;
      if (excess <= 0) return;
      entry.unread = entry.unread.slice(excess);
      entry.dropped += excess;
    }, timeoutMs);
    void entry.running.ended.then(({ exitCode, timedOut }) => {
      entry.end = { exitCode, timedOut, at: Date.now() };
      onEnd?.(entry.end.at - entry.startedAt);
    });
    // The answer may have ended while the command was being started.
    if (this.isOver) await entry.running.kill();
    this.count += 1;
    const id = `cmd-${this.count}`;
    this.commands.set(id, entry as BackgroundCommand);
    await this.wait(entry as BackgroundCommand, FIRST_LOOK_MS, signal);
    return this.report(id, entry as BackgroundCommand);
  }

  /** Types into a command, waits for it or stops it, and returns what it has printed since. */
  async look(
    input: Record<string, unknown>,
    signal?: AbortSignal | undefined
  ): Promise<LookResult> {
    const id = String(input["id"] ?? "").trim();
    const entry = this.commands.get(id);
    if (!entry) {
      const known = [...this.commands.keys()].join(", ");
      return {
        content: `Error: There is no command '${id}' in this answer.${known ? ` There are: ${known}.` : " Start one with Bash and background: true."}`,
        isError: true,
      };
    }
    const typed = typeof input["input"] === "string" ? input["input"] : "";
    if (typed) {
      if (entry.end) {
        return {
          content: `Error: ${this.stateOf(id, entry)} It takes no input any more.`,
          isError: true,
        };
      }
      await entry.running.write(typed);
    }
    if (input["stop"] === true && !entry.end) {
      await entry.running.kill();
      await this.wait(entry, 3_000, signal);
    } else {
      const asked = Number(input["waitSeconds"] ?? DEFAULT_WAIT_SECONDS);
      const seconds = Number.isFinite(asked) ? asked : DEFAULT_WAIT_SECONDS;
      await this.wait(entry, Math.min(MAX_WAIT_SECONDS, Math.max(0, seconds)) * 1_000, signal);
    }
    return this.report(id, entry);
  }

  /** Stops whatever is still running. */
  async dispose(): Promise<void> {
    this.isOver = true;
    await Promise.allSettled(
      [...this.commands.values()].filter(({ end }) => !end).map(({ running }) => running.kill())
    );
  }

  private async wait(entry: BackgroundCommand, ms: number, signal?: AbortSignal): Promise<void> {
    if (entry.end || ms <= 0 || signal?.aborted) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop: (() => void) | undefined;
    const enough = new Promise<void>((resolve) => {
      stop = resolve;
      timer = setTimeout(resolve, ms);
      signal?.addEventListener("abort", stop, { once: true });
    });
    await Promise.race([entry.running.ended, enough]);
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop!);
  }

  private stateOf(id: string, { end, startedAt }: BackgroundCommand): string {
    const seconds = Math.round(((end?.at ?? Date.now()) - startedAt) / 1_000);
    if (!end) return `${id} is running (${seconds} s so far).`;
    if (end.timedOut) return `${id} ran out of time after ${seconds} s and was stopped.`;
    return `${id} ended with exit code ${end.exitCode} after ${seconds} s.`;
  }

  private report(id: string, entry: BackgroundCommand): LookResult {
    const output = entry.unread.trim();
    const skipped = entry.dropped ? `[${entry.dropped} earlier characters are left out]\n` : "";
    entry.unread = "";
    entry.dropped = 0;
    return {
      content: `[${this.stateOf(id, entry)}]\n${output ? skipped + output : "(No new output)"}`,
      ...(entry.end && entry.end.exitCode !== 0 ? { isError: true } : {}),
    };
  }
}
