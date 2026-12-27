import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import type { Sandbox } from "@vercel/sandbox";
import {
  SandboxSecurityError,
  chatOfFolder,
  resolveSandboxPath,
  type SandboxPaths,
} from "./sandboxManager.js";
import {
  REMOTE_SKILLS_DIR,
  REMOTE_WORKSPACE_DIR,
  findSandbox,
  isVercel,
  openSandbox,
} from "./vercelSandbox.js";

export type WorkspaceArea = "workspace" | "skills";

/** The files of a chat, wherever they are: on this server, or in the chat's sandbox at Vercel. */
export interface Workspace {
  /** The folders as a script or a command that runs next to the files sees them. */
  roots: Record<WorkspaceArea, string>;
  /**
   * Which file a path from a model means. Throws on one that leads out of its folder. Links in a
   * sandbox at Vercel are followed there, where nothing but the chat's own files can be reached.
   */
  locate(rawPath: string): { area: WorkspaceArea; path: string };
  /** The bytes of a file, or null if there is none. */
  read(filePath: string, area?: WorkspaceArea): Promise<Buffer | null>;
  write(filePath: string, content: string | Uint8Array): Promise<void>;
  remove(filePath: string): Promise<void>;
  /** Runs a Node.js script of Sara's own next to the files, and returns what it prints. */
  runScript(
    script: string,
    argument: string,
    options: { timeoutMs: number; signal?: AbortSignal | undefined }
  ): Promise<string>;
}

const MAX_SCRIPT_OUTPUT_BYTES = 20 * 1024 * 1024;
const TOOK_TOO_LONG =
  "This took too long and was stopped. Try a smaller folder or a simpler pattern.";

function locateIn(paths: SandboxPaths): Workspace["locate"] {
  return (rawPath) => {
    const { fullPath, isSkillMount } = resolveSandboxPath(rawPath, paths, true);
    const root = isSkillMount ? paths.skillsMountDir : paths.workspaceDir;
    return {
      area: isSkillMount ? "skills" : "workspace",
      path: path.relative(root, fullPath).split(path.sep).join("/") || ".",
    };
  };
}

export function localWorkspace(paths: SandboxPaths): Workspace {
  const roots = { workspace: paths.workspaceDir, skills: paths.skillsMountDir };
  const locate = locateIn(paths);
  /** Checked again right before the file is touched, as a command may have put a link there. */
  const fullPathOf = (filePath: string, area: WorkspaceArea) => {
    const raw = area === "skills" ? `/mnt/skills/${filePath}` : filePath;
    return resolveSandboxPath(raw, paths, area === "skills").fullPath;
  };
  return {
    roots,
    locate,
    read: async (filePath, area = "workspace") => {
      try {
        return await fs.readFile(fullPathOf(filePath, area));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    write: async (filePath, content) => {
      const fullPath = fullPathOf(filePath, "workspace");
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, content);
    },
    remove: async (filePath) => {
      const fullPath = fullPathOf(filePath, "workspace");
      if (fullPath === path.resolve(paths.workspaceDir)) {
        throw new SandboxSecurityError("The workspace itself cannot be deleted.");
      }
      await fs.rm(fullPath);
    },
    runScript: (script, argument, { timeoutMs, signal }) =>
      new Promise((resolve, reject) => {
        execFile(
          process.execPath,
          ["--max-old-space-size=256", "-e", script, argument],
          {
            // The script needs nothing of the server's, whose environment holds secrets.
            env: {},
            timeout: timeoutMs,
            killSignal: "SIGKILL",
            maxBuffer: MAX_SCRIPT_OUTPUT_BYTES,
            ...(signal ? { signal } : {}),
          },
          (error, stdout) => {
            if (!error) resolve(stdout);
            else if (signal?.aborted) reject(error);
            else reject(new Error(error.killed ? TOOK_TOO_LONG : "The files could not be read."));
          }
        );
      }),
  };
}

/** `paths` is only used to work out what a path means. No file of it is touched. */
export function remoteWorkspace(sandbox: Sandbox, paths: SandboxPaths): Workspace {
  const roots = { workspace: REMOTE_WORKSPACE_DIR, skills: REMOTE_SKILLS_DIR };
  const remotePathOf = (filePath: string, area: WorkspaceArea = "workspace") =>
    path.posix.join(roots[area], filePath);
  return {
    roots,
    locate: locateIn(paths),
    read: (filePath, area) => sandbox.readFileToBuffer({ path: remotePathOf(filePath, area) }),
    write: async (filePath, content) => {
      const target = remotePathOf(filePath);
      await sandbox.fs.mkdir(path.posix.dirname(target), { recursive: true });
      await sandbox.writeFiles([{ path: target, content }]);
    },
    remove: (filePath) => sandbox.fs.unlink(remotePathOf(filePath)),
    runScript: async (script, argument, { timeoutMs, signal }) => {
      const result = await sandbox.runCommand("node", ["-e", script, argument], {
        timeoutMs,
        ...(signal ? { signal } : {}),
      });
      if (result.exitCode === 0) return result.stdout(signal ? { signal } : {});
      throw new Error(result.exitCode === 137 ? TOOK_TOO_LONG : "The files could not be read.");
    },
  };
}

/**
 * The files that belong to a workspace folder of this server. At Vercel the folder is empty, and
 * the files are in the sandbox of the chat. Null if that has none yet, unless `create` is set.
 */
export async function workspaceAt(
  workspaceDir: string,
  { create = false } = {}
): Promise<Workspace | null> {
  const baseDir = path.dirname(path.resolve(workspaceDir));
  const paths: SandboxPaths = {
    baseDir,
    workspaceDir,
    skillsMountDir: path.join(baseDir, "mnt", "skills"),
    attachmentsDir: path.join(baseDir, "attachments"),
  };
  if (!isVercel()) {
    if (create) await fs.mkdir(workspaceDir, { recursive: true });
    return localWorkspace(paths);
  }
  const chatId = chatOfFolder(workspaceDir);
  if (!chatId) return null;
  const sandbox = create ? await openSandbox(chatId) : await findSandbox(chatId);
  return sandbox && remoteWorkspace(sandbox, paths);
}
