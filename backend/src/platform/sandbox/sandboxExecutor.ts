import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { DEFAULT_COMMAND_TIMEOUT_MS } from "./commandLimits.js";
import { startProcess } from "./localProcess.js";
import type { SandboxPaths } from "./sandboxManager.js";
import { INNER_PROXY_PORT, OsSandboxExecutor, socketFileFor, withSkillsAt } from "./osSandbox.js";
import { proxyEnvironment, startNetworkProxy } from "./networkProxy.js";
import { REMOTE_WORKSPACE_DIR, isVercel, openSandboxFor } from "./vercelSandbox.js";

export const MAX_OUTPUT_BYTES = 1024 * 1024; // 1MB

export interface ExecutionResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut?: boolean;
}

export interface SandboxExecutionOptions {
  timeoutMs?: number;
  /** Where the command runs, relative to the workspace. */
  workdir?: string | undefined;
  /** The sites it may reach besides those for packages. The user has allowed them. */
  sites?: readonly string[] | undefined;
  signal?: AbortSignal | undefined;
}

export interface CommandEnd {
  exitCode: number;
  timedOut?: boolean;
}

/** A command that has been started and may still be running. */
export interface RunningCommand {
  /** Settles when the command has ended, for whatever reason. Never rejects. */
  ended: Promise<CommandEnd>;
  /** Types into the command, if it was started with `keepsInputOpen`. */
  write(text: string): Promise<void>;
  /** Stops the command and what it started. */
  kill(): Promise<void>;
}

export interface CommandStartOptions extends SandboxExecutionOptions {
  keepsInputOpen?: boolean;
  onOutput: (text: string, stream: "stdout" | "stderr") => void;
}

export interface SandboxExecutor {
  readonly name: string;
  isAvailable(): Promise<boolean>;
  start(
    command: string,
    paths: SandboxPaths,
    options: CommandStartOptions
  ): Promise<RunningCommand>;
}

const ABORTED = "Error: Command aborted. Process tree killed.";

/** Runs a command and waits for its end. */
export async function runCommand(
  executor: SandboxExecutor,
  command: string,
  paths: SandboxPaths,
  { timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS, workdir, sites, signal }: SandboxExecutionOptions = {}
): Promise<ExecutionResult> {
  const output = { stdout: "", stderr: "" };
  const abortedResult = () => ({ stdout: output.stdout, stderr: ABORTED, exitCode: 130 });
  if (signal?.aborted) return abortedResult();
  const running = await executor.start(command, paths, {
    timeoutMs,
    workdir,
    sites,
    signal,
    onOutput: (text, stream) => {
      const room = MAX_OUTPUT_BYTES - output[stream].length;
      if (room > 0) output[stream] += text.slice(0, room);
    },
  });
  // A command that cannot be stopped must not keep the answer waiting.
  let killSent = false;
  const sendKill = () => {
    if (killSent) return;
    killSent = true;
    void running.kill().catch(() => undefined);
  };
  let onAbort: (() => void) | undefined;
  let giveUpTimer: ReturnType<typeof setTimeout> | undefined;
  const aborted = signal
    ? new Promise<undefined>((resolve) => {
        onAbort = () => {
          sendKill();
          giveUpTimer = setTimeout(() => resolve(undefined), 150);
          giveUpTimer.unref();
        };
        if (signal.aborted) onAbort();
        else signal.addEventListener("abort", onAbort, { once: true });
      })
    : undefined;
  let end: CommandEnd | undefined;
  try {
    end = await (aborted ? Promise.race([running.ended, aborted]) : running.ended);
  } finally {
    if (giveUpTimer) clearTimeout(giveUpTimer);
    if (signal && onAbort) signal.removeEventListener("abort", onAbort);
  }
  if (!end || signal?.aborted) {
    sendKill();
    return abortedResult();
  }
  if (!end.timedOut) return { ...output, exitCode: end.exitCode };
  const said = `Error: Command timed out after ${timeoutMs / 1000} seconds. Process tree killed.`;
  return {
    stdout: output.stdout,
    stderr: [output.stderr.trim(), said].filter(Boolean).join("\n"),
    exitCode: 124,
    timedOut: true,
  };
}

/** What the `docker` program needs of this server's settings to find Docker. */
const dockerEnvironment = (): Record<string, string> =>
  Object.fromEntries(
    Object.entries(process.env).flatMap(([name, value]) =>
      value && (name === "PATH" || name === "HOME" || name.startsWith("DOCKER_"))
        ? [[name, value]]
        : []
    )
  );

const INNER_SOCKET_FILE = "/run/sandbox-proxy";
/**
 * Runs in a container without a network. Passes on what programs send to the proxy's port to the
 * proxy's socket file, starts the command, and ends as the command ends.
 */
const PYTHON_BRIDGE = `
import os, socket, subprocess, sys, threading

def pump(source, target):
    try:
        while data := source.recv(65536):
            target.sendall(data)
    except OSError:
        pass
    try:
        target.shutdown(socket.SHUT_WR)
    except OSError:
        pass

def serve(server, path):
    while True:
        client, _ = server.accept()
        proxy = socket.socket(socket.AF_UNIX)
        try:
            proxy.connect(path)
        except OSError:
            client.close()
            continue
        for ends in ((client, proxy), (proxy, client)):
            threading.Thread(target=pump, args=ends, daemon=True).start()

path, port, command = sys.argv[1:4]
server = socket.create_server(("127.0.0.1", int(port)))
threading.Thread(target=serve, args=(server, path), daemon=True).start()
code = subprocess.call(["sh", "-c", command])
sys.stdout.flush()
sys.stderr.flush()
os._exit(code if code >= 0 else 128 - code)
`;
/** An image without Python still runs commands, but these reach no site. */
const WITH_BRIDGE =
  'if command -v python3 >/dev/null 2>&1; then exec python3 -c "$1" "$2" "$3" "$4"; else exec sh -c "$4"; fi';

/**
 * Runs each command in a container of its own: with the workspace as its only writable folder, no
 * settings of this server, no network, and limits on memory, processor and processes.
 */
export class DockerSandboxExecutor implements SandboxExecutor {
  public readonly name = "docker";
  private image: string;
  /** In a rootless Docker, root is the unprivileged user that Docker itself runs as. */
  private user = "1000:1000";

  constructor(image = process.env["SANDBOX_DOCKER_IMAGE"] || "python:3.11-slim") {
    this.image = image;
  }

  /** Whether Docker answers. Having the program alone is not enough. */
  async isAvailable(): Promise<boolean> {
    return new Promise((resolve) => {
      execFile(
        "docker",
        ["info", "--format", "{{.ServerVersion}} {{json .SecurityOptions}}"],
        { env: dockerEnvironment(), timeout: 10_000 },
        (error, stdout) => {
          if (stdout.includes("name=rootless")) this.user = "0:0";
          resolve(!error && /^\d/.test(stdout));
        }
      );
    });
  }

  async start(
    command: string,
    paths: SandboxPaths,
    options: CommandStartOptions
  ): Promise<RunningCommand> {
    const { timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS, workdir = "", sites = [] } = options;
    // An operator can put containers into a network of theirs, which then sets the rules.
    const network = process.env["SANDBOX_NETWORK_ALLOW"] || "none";
    const socketFile = network === "none" ? socketFileFor(paths) : undefined;
    const proxy = socketFile ? await startNetworkProxy(sites, { socketFile }) : undefined;
    const containerName = `sara-${randomUUID()}`;
    const env = {
      HOME: "/work",
      TMPDIR: "/tmp",
      LANG: "en_US.UTF-8",
      PYTHONUNBUFFERED: "1",
      PYTHONPATH: "/mnt/skills:/work",
      ...(proxy ? proxyEnvironment(INNER_PROXY_PORT) : {}),
    };
    const dockerArgs = [
      "run",
      "--rm",
      "--init",
      "-i",
      `--name=${containerName}`,
      `--network=${network}`,
      "--read-only",
      `--user=${this.user}`,
      "--security-opt=no-new-privileges",
      "--cap-drop=ALL",
      "--pids-limit=100",
      "--memory=256m",
      "--cpus=1.0",
      "-v",
      `${path.resolve(paths.workspaceDir)}:/work:rw`,
      "-v",
      `${path.resolve(paths.skillsMountDir)}:/mnt/skills:ro`,
      ...(socketFile ? ["-v", `${socketFile}:${INNER_SOCKET_FILE}:ro`] : []),
      "--tmpfs",
      "/tmp:rw,noexec,nosuid,size=64m",
      "-w",
      path.posix.join("/work", workdir),
      ...Object.entries(env).flatMap(([name, value]) => ["-e", `${name}=${value}`]),
      this.image,
      "sh",
      "-c",
      ...(proxy
        ? [WITH_BRIDGE, "sh", PYTHON_BRIDGE, INNER_SOCKET_FILE, String(INNER_PROXY_PORT), command]
        : [command]),
    ];
    const running = startProcess("docker", dockerArgs, {
      ...options,
      timeoutMs,
      cwd: paths.workspaceDir,
      env: dockerEnvironment(),
      // Without this the container would go on after the program that started it has gone.
      onKill: () => {
        spawn("docker", ["kill", containerName], {
          env: dockerEnvironment(),
          stdio: "ignore",
        }).on("error", () => undefined);
      },
    });
    void running.ended.then(() => proxy?.close());
    return running;
  }
}

/** How long a command that was asked to end has before it is stopped by force. */
const STOP_GRACE_MS = 2_000;

/** Isolated persistent workspace backed by Vercel's Firecracker sandbox. */
export class VercelSandboxExecutor implements SandboxExecutor {
  public readonly name = "vercel-sandbox";

  async isAvailable(): Promise<boolean> {
    return process.env["VERCEL"] === "1";
  }

  async start(
    command: string,
    paths: SandboxPaths,
    {
      timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS,
      workdir,
      sites = [],
      signal,
      keepsInputOpen,
      onOutput,
    }: CommandStartOptions
  ): Promise<RunningCommand> {
    const { sandbox, close } = await openSandboxFor(path.basename(paths.baseDir), sites);
    // The sandbox itself stops after a while, also in the middle of a command.
    const leftMs = (sandbox.expiresAt?.getTime() ?? Infinity) - Date.now();
    const missingMs = timeoutMs + 30_000 - leftMs;
    if (missingMs > 0) await sandbox.extendTimeout(missingMs).catch(() => undefined);
    const startedAt = Date.now();
    const run = () =>
      sandbox.runCommand({
        cmd: "bash",
        args: ["-lc", command],
        cwd: path.posix.join(REMOTE_WORKSPACE_DIR, workdir ?? ""),
        timeoutMs,
        detached: true,
        ...(keepsInputOpen ? { stdin: true } : {}),
      });
    const running = await run()
      .catch(async () => {
        // A sandbox from before may not have the folder yet.
        await sandbox.fs.mkdir(REMOTE_WORKSPACE_DIR, { recursive: true });
        return run();
      })
      .catch(async (error: unknown) => {
        await close();
        throw error;
      });
    let hasEnded = false;
    const kill = async () => {
      if (hasEnded) return;
      // A program gets the chance to stop what it has started itself.
      await running.kill("SIGTERM").catch(() => undefined);
      setTimeout(() => {
        if (!hasEnded) running.kill("SIGKILL").catch(() => undefined);
      }, STOP_GRACE_MS).unref();
    };
    const follow = async (): Promise<CommandEnd> => {
      try {
        for await (const { stream, data } of running.logs()) onOutput(data, stream);
        const { exitCode } = await running.wait();
        const timedOut =
          exitCode === null || (exitCode === 137 && Date.now() - startedAt >= timeoutMs);
        return { exitCode: exitCode ?? 1, ...(timedOut ? { timedOut } : {}) };
      } catch {
        onOutput(
          "The connection to the sandbox was lost, so the command may have stopped.",
          "stderr"
        );
        return { exitCode: 1 };
      }
    };
    signal?.addEventListener("abort", kill, { once: true });
    if (signal?.aborted) void kill();
    const ended = follow().finally(() => {
      hasEnded = true;
      signal?.removeEventListener("abort", kill);
      void close();
    });
    return { ended, write: (text) => running.writeStdin(text), kill };
  }
}

/**
 * UnsafeLocalSandboxExecutor
 * Clearly-labelled UNSAFE local implementation that ONLY runs when:
 * SANDBOX_MODE=unsafe-local AND (NODE_ENV=development OR NODE_ENV=test).
 * In production or without explicit configuration, it strictly throws.
 */
export class UnsafeLocalSandboxExecutor implements SandboxExecutor {
  public readonly name = "unsafe-local";

  constructor() {
    this.assertAllowed();
  }

  private assertAllowed(): void {
    const sandboxMode = process.env["SANDBOX_MODE"];
    const nodeEnv = process.env["NODE_ENV"];
    const isDevOrTest = nodeEnv === "development" || nodeEnv === "test";

    if (sandboxMode !== "unsafe-local" || !isDevOrTest) {
      throw new Error(
        "CRITICAL SECURITY ERROR: UnsafeLocalSandboxExecutor is prohibited. " +
          "It can only run when SANDBOX_MODE=unsafe-local AND NODE_ENV is development or test."
      );
    }
  }

  async isAvailable(): Promise<boolean> {
    try {
      this.assertAllowed();
      return true;
    } catch {
      return false;
    }
  }

  async start(
    command: string,
    paths: SandboxPaths,
    options: CommandStartOptions
  ): Promise<RunningCommand> {
    this.assertAllowed();

    // Adversarial command checks
    const FORBIDDEN_COMMANDS = [
      /\b(curl|wget|nc|netcat|ncat|telnet|ftp|ssh|scp|rsync|ping)\b/i,
      /\b(sudo|su|chown|systemctl|service)\b/i,
      /\bchmod\s+[+]?s\b/i,
      /\/etc\/(passwd|shadow|hosts|sudoers)/i,
      /\.(ssh|aws|gnupg|bash_history|zsh_history)/i,
    ];

    const refuse = (reason: string): RunningCommand => {
      options.onOutput(`Security Policy Violation: Error: ${reason}`, "stderr");
      const nothing = async () => undefined;
      return { ended: Promise.resolve({ exitCode: 1 }), write: nothing, kill: nothing };
    };
    if (FORBIDDEN_COMMANDS.some((pat) => pat.test(command))) {
      return refuse("Command rejected due to security policy.");
    }

    // Check for attempts to access host app .env or parent directories escaping workspace
    if (/\.env\b/i.test(command) || /\.\.\/\.\.\//.test(command)) {
      // Check if command explicitly references reading outside workspace
      return refuse(
        "Command rejected due to security policy: Access to host environment files or directory traversal is blocked."
      );
    }

    // STRIP ALL SERVER ENVIRONMENT VARIABLES:
    // Zero access to process.env, secrets, database urls, tokens.
    const minimalEnv: Record<string, string> = {
      PATH: process.env["PATH"] || "/usr/bin:/bin:/usr/local/bin",
      HOME: paths.workspaceDir,
      LANG: "en_US.UTF-8",
      PYTHONUNBUFFERED: "1",
      PYTHONPATH: `${paths.skillsMountDir}:${paths.workspaceDir}`,
    };

    return startProcess("sh", ["-c", withSkillsAt(command, paths.skillsMountDir)], {
      ...options,
      timeoutMs: options.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS,
      cwd: path.join(paths.workspaceDir, options.workdir ?? ""),
      env: minimalEnv,
    });
  }
}

/** How long to remember that a sandbox was missing. It may be started any time. */
const RETRY_MS = 10_000;
const found = new Map<string, Promise<SandboxExecutor | undefined>>();

export const forgetSandboxesForTesting = (): void => found.clear();

function findExecutor(executor: SandboxExecutor): Promise<SandboxExecutor | undefined> {
  const { name } = executor;
  const known = found.get(name);
  if (known) return known;
  const search = executor.isAvailable().then((isAvailable) => {
    if (isAvailable) return executor;
    setTimeout(() => found.delete(name), RETRY_MS).unref();
    return undefined;
  });
  found.set(name, search);
  return search;
}

/**
 * The walls behind which commands run here. Throws when there are none, as nothing may run without
 * them. In production that is Docker, unless the operator chooses the operating system's own.
 */
export async function chooseSandboxExecutor(): Promise<SandboxExecutor> {
  if (isVercel()) return new VercelSandboxExecutor();
  const mode = process.env["SANDBOX_MODE"]?.trim() ?? "";
  const nodeEnv = process.env["NODE_ENV"];
  const isDevOrTest = nodeEnv === "development" || nodeEnv === "test" || !nodeEnv;
  if (mode === "unsafe-local" && isDevOrTest) return new UnsafeLocalSandboxExecutor();

  const isOpenToAll = isDevOrTest && mode !== "docker";
  const candidates = [
    ...(mode === "os" || isOpenToAll ? [new OsSandboxExecutor()] : []),
    ...(mode !== "os" ? [new DockerSandboxExecutor()] : []),
  ];
  for (const candidate of candidates) {
    const executor = await findExecutor(candidate);
    if (executor) return executor;
  }
  throw new Error(
    mode === "os"
      ? "Commands cannot run on this server, because its operating system offers no sandbox. On Linux, install bubblewrap."
      : "Commands cannot run on this server, because Docker does not answer. DEPLOY.md says how to set it up."
  );
}
