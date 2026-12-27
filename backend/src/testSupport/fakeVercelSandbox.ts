import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { Sandbox, type NetworkPolicy } from "@vercel/sandbox";

const REMOTE_ROOT = "/vercel/sandbox";

interface CommandOptions {
  cmd: string;
  args?: string[];
  cwd?: string;
  detached?: boolean;
  stdin?: boolean;
}

/**
 * Stands in for Vercel's sandboxes: each is a folder of this computer, and commands really run.
 * `chats` has the name of each sandbox that was made.
 */
export async function withFakeVercelSandboxes(t: TestContext) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "vercel-sandbox-"));
  const chats: string[] = [];
  const commands: string[] = [];
  const requests: string[] = [];
  /** The network rules of each sandbox, oldest first. */
  const networks = new Map<string, NetworkPolicy[]>();
  const failures = { update: 0 };
  const children = new Set<ChildProcess>();

  const makeSandbox = (name: string) => {
    const folder = path.join(root, name);
    const local = (remote: string) => remote.replaceAll(REMOTE_ROOT, folder);
    const start = ({ cmd, args = [], cwd = REMOTE_ROOT, stdin }: CommandOptions) => {
      commands.push([cmd, ...args].join(" ").slice(0, 200));
      const child = spawn(cmd, args.map(local), {
        cwd: local(cwd),
        stdio: [stdin ? "pipe" : "ignore", "pipe", "pipe"],
        detached: true,
      });
      children.add(child);
      const output: Array<{ stream: "stdout" | "stderr"; data: string }> = [];
      let wake = () => {};
      let hasEnded = false;
      for (const stream of ["stdout", "stderr"] as const) {
        child[stream]!.on("data", (data: Buffer) => {
          output.push({ stream, data: data.toString("utf8") });
          wake();
        });
      }
      const ended = new Promise<{ exitCode: number }>((resolve, reject) => {
        child.on("error", reject);
        child.on("close", (code, signal) => {
          hasEnded = true;
          resolve({ exitCode: code ?? (signal === "SIGKILL" ? 137 : 143) });
          wake();
        });
      });
      const textOf = (stream: string) =>
        output.flatMap((part) => (part.stream === stream ? part.data : [])).join("");
      return {
        ended,
        stdout: async () => textOf("stdout"),
        stderr: async () => textOf("stderr"),
        wait: () => ended,
        kill: async (signal: NodeJS.Signals) => {
          if (!hasEnded) process.kill(-child.pid!, signal);
        },
        writeStdin: async (text: string) => void child.stdin!.write(text),
        async *logs() {
          for (let next = 0; ; next += 1) {
            while (next >= output.length) {
              if (hasEnded) return;
              await new Promise<void>((resolve) => (wake = resolve));
            }
            yield output[next]!;
          }
        },
      };
    };
    return {
      update: async ({ networkPolicy }: { networkPolicy: NetworkPolicy }) => {
        requests.push(`update ${name}`);
        if (failures.update > 0) {
          failures.update -= 1;
          throw new Error("The network could not be changed.");
        }
        networks.get(name)!.push(networkPolicy);
      },
      expiresAt: new Date(Date.now() + 5 * 60_000),
      extendTimeout: async () => undefined,
      fs: {
        mkdir: (target: string, options: { recursive: boolean }) =>
          fs.mkdir(local(target), options),
        unlink: (target: string) => fs.unlink(local(target)),
      },
      readFileToBuffer: ({ path: target }: { path: string }) =>
        fs.readFile(local(target)).catch(() => null),
      writeFiles: async (files: Array<{ path: string; content: string | Buffer }>) => {
        for (const file of files) {
          await fs.mkdir(path.dirname(local(file.path)), { recursive: true });
          await fs.writeFile(local(file.path), file.content);
        }
      },
      runCommand: async (first: string | CommandOptions, args?: string[]) => {
        if (typeof first !== "string") return start(first);
        const command = start({ cmd: first, ...(args ? { args } : {}) });
        return { ...command, exitCode: (await command.ended).exitCode };
      },
    };
  };

  const sandboxes = new Map<string, ReturnType<typeof makeSandbox>>();
  t.mock.method(Sandbox, "getOrCreate", (async ({
    name,
    networkPolicy = "allow-all",
    onCreate,
  }: {
    name: string;
    networkPolicy?: NetworkPolicy;
    onCreate?: (sandbox: unknown) => Promise<void>;
  }) => {
    requests.push(`open ${name}`);
    if (!sandboxes.has(name)) {
      networks.set(name, [networkPolicy]);
      await fs.mkdir(path.join(root, name), { recursive: true });
      sandboxes.set(name, makeSandbox(name));
      chats.push(name);
      await onCreate?.(sandboxes.get(name));
    }
    return sandboxes.get(name)!;
  }) as unknown as typeof Sandbox.getOrCreate);
  t.mock.method(Sandbox, "get", (async ({ name }: { name: string }) => {
    const found = sandboxes.get(name);
    if (!found) throw new Error("Status code 404 is not ok");
    return found;
  }) as unknown as typeof Sandbox.get);

  const wasVercel = process.env["VERCEL"];
  process.env["VERCEL"] = "1";
  t.after(async () => {
    if (wasVercel === undefined) delete process.env["VERCEL"];
    else process.env["VERCEL"] = wasVercel;
    for (const child of children) {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // It has ended.
      }
    }
    await fs.rm(root, { recursive: true, force: true });
  });
  /** Adds a sandbox from before, which has the open network that Vercel gives by default. */
  const addOldSandbox = async (name: string) => {
    await fs.mkdir(path.join(root, name, "workspace"), { recursive: true });
    networks.set(name, ["allow-all"]);
    sandboxes.set(name, makeSandbox(name));
  };
  return { root, chats, commands, requests, networks, failures, addOldSandbox };
}
