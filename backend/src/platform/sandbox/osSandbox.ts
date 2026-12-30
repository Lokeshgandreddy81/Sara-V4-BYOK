import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startProcess } from "./localProcess.js";
import { proxyEnvironment, startNetworkProxy } from "./networkProxy.js";
import { DEFAULT_COMMAND_TIMEOUT_MS } from "./commandLimits.js";
import type { CommandStartOptions, RunningCommand, SandboxExecutor } from "./sandboxExecutor.js";
import type { SandboxPaths } from "./sandboxManager.js";

/*
 * Runs commands behind walls that the operating system itself keeps up: Seatbelt on macOS, and
 * namespaces through bubblewrap on Linux and WSL2. Programs that a command starts are behind the
 * same walls. A command can write to its workspace and its temporary folder, read those, the
 * chat's skills and the programs of this computer, and connect to nothing but its proxy.
 *
 * What may be read is listed, rather than what may not: on a server, the rest includes other chats
 * and the settings with its keys.
 */

const SEATBELT = "/usr/bin/sandbox-exec";
/** Where the proxy listens inside a network namespace, which has all ports to itself. */
export const INNER_PROXY_PORT = 3128;

/** The folders of one command, without links on the way. */
interface Folders {
  workspace: string;
  skills: string;
  temporary: string;
}

/** The folders of the Node.js that runs this server, which commands can use too. */
function nodeFolders(): string[] {
  const bin = path.dirname(fs.realpathSync(process.execPath));
  const root = path.dirname(bin);
  return [bin, path.join(root, "lib", "node_modules"), path.join(root, "include", "node")];
}

const MAC_PROGRAMS = [
  "/System",
  "/bin",
  "/sbin",
  "/usr",
  "/opt/homebrew",
  "/opt/local",
  "/Library/Apple",
  "/Library/Developer",
  "/Library/Frameworks",
  "/Applications/Xcode.app",
  "/private/etc",
  "/private/var/db/dyld",
  "/private/var/db/timezone",
  "/private/var/db/xcode_select_link",
  "/private/var/select",
];
/** Data and settings of programs from Homebrew, such as databases. Only certificates are needed. */
const MAC_PRIVATE = ["/opt/homebrew", "/usr/local"].flatMap((root) => [
  `${root}/var`,
  `${root}/etc`,
]);
const MAC_CERTIFICATES = ["/opt/homebrew", "/usr/local"].flatMap((root) => [
  `${root}/etc/ca-certificates`,
  `${root}/etc/openssl@3`,
]);
const MAC_DEVICES = ["null", "zero", "random", "urandom", "tty", "dtracehelper"];

/** Every folder on the way to these. */
function parentsOf(folders: readonly string[]): string[] {
  const parents = new Set<string>();
  for (const folder of folders) {
    for (let at = path.dirname(folder); !parents.has(at); at = path.dirname(at)) parents.add(at);
  }
  return [...parents];
}

/** Rules for Seatbelt, of which the last that fits counts. */
export function seatbeltProfile(folders: Folders, proxyPort: number): string {
  const { workspace, skills, temporary } = folders;
  const readable = [...MAC_PROGRAMS, ...nodeFolders(), skills];
  const writable = [workspace, temporary];
  const list = (kind: "subpath" | "literal", paths: readonly string[]) =>
    paths.map((entry) => `(${kind} ${JSON.stringify(entry)})`).join(" ");
  const devices = MAC_DEVICES.map((name) => `/dev/${name}`);
  return [
    "(version 1)",
    "(deny default)",
    "(allow process-exec process-fork)",
    "(allow signal process-info* (target same-sandbox))",
    "(allow sysctl-read)",
    "(allow pseudo-tty)",
    // Python's pools of processes use these.
    "(allow ipc-posix-sem)",
    '(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo"))',
    `(allow file-read* ${list("subpath", [...readable, "/dev/fd"])} ${list("literal", ["/", ...devices, "/dev/ptmx"])})`,
    `(deny file-read* ${list("subpath", MAC_PRIVATE)})`,
    `(allow file-read* ${list("subpath", MAC_CERTIFICATES)})`,
    // Whether a folder on the way exists, but not what is in it.
    `(allow file-read-metadata ${list("literal", [...parentsOf([...readable, ...writable]), "/etc", "/tmp", "/var"])})`,
    `(allow file-read* file-write* ${list("subpath", writable)})`,
    `(allow file-write* file-ioctl ${list("literal", ["/dev/null", "/dev/tty", "/dev/ptmx"])})`,
    // A server can listen, but a command can only connect to its proxy.
    '(allow network-bind network-inbound (local ip "localhost:*"))',
    `(allow network-outbound (remote ip "localhost:${proxyPort}"))`,
  ].join("\n");
}

/**
 * Runs inside the namespaces, where no network exists. Passes on what programs send to the proxy's
 * port to the proxy's socket file, starts the command, and ends as the command ends.
 */
const NODE_BRIDGE = `
const [socketFile, port, command] = process.argv.slice(1);
const net = require("node:net");
net.createServer((client) => {
  const proxy = net.connect(socketFile);
  client.pipe(proxy).pipe(client);
  client.on("error", () => proxy.destroy());
  proxy.on("error", () => client.destroy());
}).listen(Number(port), "127.0.0.1", () => {
  const child = require("node:child_process").spawn("sh", ["-c", command], { stdio: "inherit" });
  child.on("error", () => process.exit(127));
  child.on("exit", (code, signal) =>
    process.exit(code ?? 128 + (require("node:os").constants.signals[signal] ?? 0)));
});`;

const LINUX_PROGRAMS = ["/usr", "/bin", "/sbin", "/lib", "/lib32", "/lib64", "/etc", "/opt"];

/** The arguments for bubblewrap. A folder that is not mounted does not exist inside. */
export function bubblewrapArguments(
  folders: Folders,
  { cwd, env, socketFile }: { cwd: string; env: Record<string, string>; socketFile: string },
  command: string
): string[] {
  const { workspace, skills, temporary } = folders;
  const mount = (kind: string, paths: readonly string[]) =>
    paths.flatMap((entry) => [kind, entry, entry]);
  return [
    "--unshare-all",
    "--die-with-parent",
    // Without this a command could type into the terminal that the server runs in.
    "--new-session",
    "--clearenv",
    ...Object.entries(env).flatMap(([name, value]) => ["--setenv", name, value]),
    ...mount("--ro-bind-try", [...LINUX_PROGRAMS, ...nodeFolders()]),
    ...["--proc", "/proc", "--dev", "/dev"],
    ...["--bind", temporary, "/tmp"],
    ...mount("--bind", [workspace]),
    ...mount("--ro-bind", [skills, socketFile]),
    ...["--ro-bind", skills, "/mnt/skills"],
    ...["--chdir", cwd, "--"],
    ...[fs.realpathSync(process.execPath), "-e", NODE_BRIDGE],
    ...[socketFile, String(INNER_PROXY_PORT), command],
  ];
}

/** POSIX-quotes a path only when it contains characters the shell would interpret. */
const quotePathIfNeeded = (value: string): string =>
  /^[A-Za-z0-9_./:@%+=,-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;

/** Escapes a path substituted inside an already-open double-quoted or single-quoted literal. */
const escapeForQuote = (value: string, quote: '"' | "'"): string =>
  quote === '"' ? value.replace(/[\\"$`]/g, "\\$&") : value.replace(/'/g, `'\\''`);

/** PATH searched inside the OS sandbox (and checked when probing installed compilers). */
export function osSandboxPathDirs(): string[] {
  return [
    path.dirname(fs.realpathSync(process.execPath)),
    ...(process.platform === "darwin" ? ["/opt/homebrew/bin"] : []),
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
  ];
}

/** Skills name their files by where they are elsewhere. */
export const withSkillsAt = (command: string, folder: string): string => {
  if (command.includes(folder)) return command;
  let quote: '"' | "'" | null = null;
  let out = "";
  for (let i = 0; i < command.length;) {
    const ch = command[i]!;
    if (ch === "\\" && quote !== "'" && i + 1 < command.length) {
      out += ch + command[i + 1]!;
      i += 2;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    }
    if (command.startsWith("/mnt/skills", i)) {
      const prev = i === 0 ? "" : command[i - 1]!;
      const next = command[i + "/mnt/skills".length] ?? "";
      const leftOk = i === 0 || /[\s"'=:]/.test(prev);
      const rightOk = !next || /[\s"'/]/.test(next);
      if (leftOk && rightOk) {
        out += quote ? escapeForQuote(folder, quote) : quotePathIfNeeded(folder);
        i += "/mnt/skills".length;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
};

/** Socket files have to have short names, so the chat's folder is only used when it is short. */
const MAX_SOCKET_FILE_CHARS = 100;

/** A name for a proxy's socket file, next to the chat's files. */
export function socketFileFor(paths: SandboxPaths): string {
  const name = `net-${randomBytes(6).toString("hex")}`;
  const near = path.join(path.resolve(paths.baseDir), name);
  return near.length <= MAX_SOCKET_FILE_CHARS ? near : path.join(os.tmpdir(), name);
}

/** Whether this computer can build such walls. Finds out by building one. */
const canBuildWalls = (): Promise<boolean> =>
  new Promise((resolve) => {
    const [file, args] =
      process.platform === "darwin"
        ? [SEATBELT, ["-p", "(version 1)(allow default)", "/usr/bin/true"]]
        : ["bwrap", ["--unshare-all", "--ro-bind", "/", "/", "--proc", "/proc", "true"]];
    execFile(file, args, { timeout: 5_000 }, (error) => resolve(!error));
  });

export class OsSandboxExecutor implements SandboxExecutor {
  public readonly name = "os-sandbox";

  async isAvailable(): Promise<boolean> {
    return ["darwin", "linux"].includes(process.platform) && canBuildWalls();
  }

  async start(
    command: string,
    paths: SandboxPaths,
    options: CommandStartOptions
  ): Promise<RunningCommand> {
    const { timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS, workdir = "", sites = [] } = options;
    const isMac = process.platform === "darwin";
    const temporary = path.join(paths.baseDir, "tmp");
    fs.mkdirSync(temporary, { recursive: true });
    const folders: Folders = {
      workspace: fs.realpathSync(paths.workspaceDir),
      skills: fs.realpathSync(paths.skillsMountDir),
      temporary: fs.realpathSync(temporary),
    };
    const cwd = path.join(folders.workspace, workdir);
    const socketFile = isMac ? undefined : socketFileFor(paths);
    const proxy = await startNetworkProxy(sites, socketFile ? { socketFile } : {});
    const port = proxy.port ?? INNER_PROXY_PORT;
    const env = {
      PATH: osSandboxPathDirs().join(":"),
      HOME: folders.workspace,
      TMPDIR: isMac ? folders.temporary : "/tmp",
      LANG: "en_US.UTF-8",
      PYTHONUNBUFFERED: "1",
      PYTHONPATH: `${folders.skills}:${folders.workspace}`,
      ...proxyEnvironment(port),
      // Node.js says on every start that it is trying out how it finds the proxy.
      NODE_OPTIONS: "--disable-warning=UNDICI-EHPA",
    };
    const running = startProcess(
      isMac ? SEATBELT : "bwrap",
      isMac
        ? ["-p", seatbeltProfile(folders, port), "sh", "-c", withSkillsAt(command, folders.skills)]
        : bubblewrapArguments(folders, { cwd, env, socketFile: socketFile! }, command),
      // Bubblewrap itself is looked for where this server finds its programs.
      { ...options, timeoutMs, cwd, env: isMac ? env : { PATH: process.env["PATH"] ?? env.PATH } }
    );
    void running.ended.then(() => proxy.close());
    return running;
  }
}
