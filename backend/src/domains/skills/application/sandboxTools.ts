import {
  initSandbox,
  executeRead,
  executeWrite,
  executeEdit,
  executeGlob,
  executeBash,
  executeSendUserFile,
  resolveSandboxPath,
  resolveWritableSandboxPath,
  applyExactTextEdit,
  validateEditInputs,
  sliceReadContent,
  compileGlobMatcher,
  normalizeGlobMaxResults,
  filterAndFormatGlobMatches,
  MAX_READ_BYTES,
  type SandboxPaths,
  type ReadSliceOptions,
} from "./sandboxManager.js";
import type { SkillChatPort } from "./skillChatPort.js";
import { getSkillChatPort } from "./skillRepositoryProvider.js";
import path from "node:path";
import { VercelSandboxExecutor } from "./sandboxExecutor.js";
import { readSkillFile } from "./skillStorage.js";
import { storeGeneratedFile } from "../../../platform/storage/supabaseStorage.js";

export const READ_TOOL_DEFINITION = {
  name: "Read",
  description:
    "Read the contents of a file inside the sandbox workspace or from /mnt/skills/{scope}/{name}/.",
  input_schema: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "Relative path in workspace or absolute path in /mnt/skills/.",
      },
      offset: {
        type: "integer",
        minimum: 1,
        description: "Optional 1-indexed line number to start reading from.",
      },
      limit: {
        type: "integer",
        minimum: 0,
        description: "Optional maximum number of lines to read.",
      },
    },
    required: ["path"],
  },
} as const;

export const WRITE_TOOL_DEFINITION = {
  name: "Write",
  description: "Write text content to a file inside the sandbox workspace directory.",
  input_schema: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "Path relative to the workspace.",
      },
      content: {
        type: "string",
        description: "Text content to write.",
      },
    },
    required: ["path", "content"],
  },
} as const;

export const EDIT_TOOL_DEFINITION = {
  name: "Edit",
  description:
    "Perform an exact string replacement in an existing file inside the sandbox workspace.",
  input_schema: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "Path relative to the workspace.",
      },
      oldString: {
        type: "string",
        description: "Exact non-empty text to replace.",
      },
      newString: {
        type: "string",
        description: "Replacement text.",
      },
      replaceAll: {
        type: "boolean",
        description: "If true, replace all occurrences instead of requiring a unique match.",
      },
    },
    required: ["path", "oldString", "newString"],
  },
} as const;

export const GLOB_TOOL_DEFINITION = {
  name: "Glob",
  description:
    "Find files inside the sandbox workspace matching a relative glob pattern (supports **, *, and ?).",
  input_schema: {
    type: "object",
    properties: {
      pattern: {
        type: "string",
        description: "Relative POSIX glob pattern (e.g. '**/*.ts' or 'src/*.json').",
      },
      maxResults: {
        type: "integer",
        minimum: 1,
        description: "Optional maximum number of matching paths to return (default 100).",
      },
    },
    required: ["pattern"],
  },
} as const;

export const BASH_TOOL_DEFINITION = {
  name: "Bash",
  description:
    "Execute a shell command inside the isolated sandbox workspace. Commands are capped at 60s timeout.",
  input_schema: {
    type: "object",
    properties: {
      command: {
        type: "string",
        description: "The shell command line string to run.",
      },
    },
    required: ["command"],
  },
} as const;

export const SEND_USER_FILE_TOOL_DEFINITION = {
  name: "SendUserFile",
  description: "Send a file from the sandbox workspace to the user as a downloadable attachment.",
  input_schema: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "Relative path of file in workspace.",
      },
      title: {
        type: "string",
        description: "Optional title or label for the file.",
      },
    },
    required: ["path"],
  },
} as const;

export const SANDBOX_TOOLS = [
  READ_TOOL_DEFINITION,
  WRITE_TOOL_DEFINITION,
  EDIT_TOOL_DEFINITION,
  GLOB_TOOL_DEFINITION,
  BASH_TOOL_DEFINITION,
  SEND_USER_FILE_TOOL_DEFINITION,
];

function extractStringArg(input: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    if (typeof input[key] === "string") return input[key];
  }
  return undefined;
}

function parseReadOptions(
  input: Record<string, unknown>
): { options: ReadSliceOptions | undefined } | { error: string } {
  const rawOffset = input["offset"];
  const rawLimit = input["limit"];

  let offset: number | undefined;
  if (rawOffset !== undefined && rawOffset !== null) {
    if (typeof rawOffset !== "number") {
      return { error: "Error: offset must be a non-negative finite number." };
    }
    offset = rawOffset;
  }

  let limit: number | undefined;
  if (rawLimit !== undefined && rawLimit !== null) {
    if (typeof rawLimit !== "number") {
      return { error: "Error: limit must be a non-negative finite number." };
    }
    limit = rawLimit;
  }

  if (offset === undefined && limit === undefined) {
    return { options: undefined };
  }

  const options: ReadSliceOptions = {};
  if (offset !== undefined) options.offset = offset;
  if (limit !== undefined) options.limit = limit;
  return { options };
}

function parseEditArgs(
  input: Record<string, unknown>
): { oldString: string; newString: string; replaceAll: boolean } | { error: string } {
  const oldString = extractStringArg(input, "oldString", "old_string");
  if (oldString === undefined) {
    return { error: "Error: oldString must be a non-empty string." };
  }
  const newString = extractStringArg(input, "newString", "new_string");
  if (newString === undefined) {
    return { error: "Error: newString is required." };
  }
  const validationError = validateEditInputs(oldString, newString);
  if (validationError) {
    return { error: validationError };
  }
  const replaceAll = input["replaceAll"] === true || input["replace_all"] === true;
  return { oldString, newString, replaceAll };
}

function parseOptionalMaxResults(
  input: Record<string, unknown>
): { maxResults?: number } | { error: string } {
  const raw = input["maxResults"];
  if (raw === undefined || raw === null) {
    return {};
  }
  if (typeof raw !== "number") {
    return { error: "Error: maxResults must be a positive integer." };
  }
  return { maxResults: raw };
}

const VERCEL_WORKSPACE_WALK_SCRIPT = [
  'const fs = require("node:fs");',
  'const path = require("node:path");',
  'const root = "/vercel/sandbox/workspace";',
  'if (!fs.existsSync(root)) { process.stdout.write("[]"); process.exit(0); }',
  "const realRoot = fs.realpathSync(root);",
  'const skip = new Set([".git", "node_modules", ".sara-tool-outputs"]);',
  "const out = [];",
  "function isInside(r, c) {",
  "  const rel = path.relative(r, c);",
  '  return rel === "" || (!rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel));',
  "}",
  "function walk(dir, prefix) {",
  "  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {",
  "    if (out.length >= 20000) return;",
  "    if (entry.isSymbolicLink()) continue;",
  "    if (entry.isDirectory() && skip.has(entry.name)) continue;",
  "    const full = path.join(dir, entry.name);",
  '    const rel = prefix ? prefix + "/" + entry.name : entry.name;',
  "    try {",
  "      if (!isInside(realRoot, fs.realpathSync(full))) continue;",
  "    } catch { continue; }",
  "    if (entry.isDirectory()) walk(full, rel);",
  "    else if (entry.isFile()) out.push(rel);",
  "  }",
  "}",
  'walk(root, "");',
  "process.stdout.write(JSON.stringify(out));",
].join("\n");

/**
 * Dispatches any sandbox tool call.
 */
export async function executeSandboxTool(
  toolName: string,
  input: Record<string, unknown>,
  conversationId: string,
  paths?: SandboxPaths,
  repo: SkillChatPort = getSkillChatPort(),
  userId?: string | null,
  orgId?: string | null,
  signal?: AbortSignal | undefined
): Promise<{ content: string; isError?: boolean; exitCode?: number; timedOut?: boolean }> {
  if (signal?.aborted) {
    return { content: "Error: Tool execution was cancelled.", isError: true };
  }
  const sandboxPaths =
    paths ||
    initSandbox(conversationId, await repo.getConversationSkills(conversationId, userId, orgId));

  if (process.env["VERCEL"] === "1") {
    return executeOnVercelSandbox(
      toolName,
      input,
      conversationId,
      sandboxPaths,
      repo,
      userId,
      orgId,
      signal
    );
  }

  switch (toolName) {
    case "Read": {
      const p = extractStringArg(input, "path") ?? "";
      const readOpts = parseReadOptions(input);
      if ("error" in readOpts) {
        return { content: readOpts.error, isError: true };
      }
      return executeRead(p, sandboxPaths, readOpts.options);
    }
    case "Write": {
      const p = extractStringArg(input, "path") ?? "";
      const c = String(input["content"] || "");
      return executeWrite(p, c, sandboxPaths);
    }
    case "Edit": {
      const p = extractStringArg(input, "path") ?? "";
      const parsed = parseEditArgs(input);
      if ("error" in parsed) {
        return { content: parsed.error, isError: true };
      }
      return executeEdit(p, parsed.oldString, parsed.newString, sandboxPaths, {
        replaceAll: parsed.replaceAll,
      });
    }
    case "Glob": {
      const pattern = extractStringArg(input, "pattern") ?? "";
      const maxRes = parseOptionalMaxResults(input);
      if ("error" in maxRes) {
        return { content: maxRes.error, isError: true };
      }
      return executeGlob(
        pattern,
        sandboxPaths,
        maxRes.maxResults !== undefined ? { maxResults: maxRes.maxResults } : undefined
      );
    }
    case "Bash": {
      const cmd = extractStringArg(input, "command") ?? "";
      return await executeBash(cmd, sandboxPaths, {
        conversationId,
        userId: userId ?? null,
        ...(signal ? { signal } : {}),
      });
    }
    case "SendUserFile": {
      const p = extractStringArg(input, "path") ?? "";
      const title = input["title"] ? String(input["title"]) : undefined;
      return executeSendUserFile(p, conversationId, sandboxPaths, title);
    }
    default:
      return { content: `Error: Unknown tool '${toolName}'.`, isError: true };
  }
}

async function executeOnVercelSandbox(
  toolName: string,
  input: Record<string, unknown>,
  conversationId: string,
  paths: SandboxPaths,
  repo: SkillChatPort,
  userId?: string | null,
  orgId?: string | null,
  signal?: AbortSignal | undefined
): Promise<{ content: string; isError?: boolean; exitCode?: number; timedOut?: boolean }> {
  if (signal?.aborted) {
    return { content: "Error: Tool execution was cancelled.", isError: true };
  }
  const executor = new VercelSandboxExecutor();
  const sandbox = await (async () => {
    // The SDK's named workspace keeps files between function invocations.
    const { Sandbox } = await import("@vercel/sandbox");
    return Sandbox.getOrCreate({
      name: `openedup-${conversationId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48)}`,
      runtime: "node24",
      timeout: 5 * 60 * 1000,
    });
  })();

  // Mirror approved skill package files into the isolated workspace. The only
  // credentials available here are those needed to fetch skill bytes server-side.
  const skills = await repo.getConversationSkills(conversationId, userId, orgId);
  const clearSkillsMount = await sandbox.runCommand("rm", ["-rf", "/vercel/sandbox/mnt/skills"]);
  if (clearSkillsMount.exitCode !== 0) {
    throw new Error("Could not refresh the visible skill files in the sandbox.");
  }
  await sandbox.mkDir("/vercel/sandbox/mnt/skills");
  const mounts: Array<{ path: string; content: Buffer; mode: number }> = [];
  for (const skill of skills) {
    if (!skill.storagePath) continue;
    for (const file of await repo.listFiles(skill.id)) {
      const content = await readSkillFile(skill.storagePath, file.relativePath);
      if (!content) continue;
      mounts.push({
        path: `/vercel/sandbox/mnt/skills/${skill.scope}/${skill.name}/${file.relativePath}`,
        content,
        mode: 0o444,
      });
    }
  }
  if (mounts.length) await sandbox.writeFiles(mounts);

  const rawPath = extractStringArg(input, "path") ?? "";
  if (toolName === "Read" || toolName === "Write") {
    let resolved: { fullPath: string; isSkillMount: boolean };
    try {
      resolved = resolveSandboxPath(rawPath, paths, true);
    } catch (err: unknown) {
      const action = toolName === "Write" ? "writing" : "reading";
      return {
        content: `Error ${action} file: ${err instanceof Error ? err.message : String(err)}`,
        isError: true,
      };
    }
    const remotePath = resolved.isSkillMount
      ? `/vercel/sandbox/mnt/skills/${path.relative(paths.skillsMountDir, resolved.fullPath).split(path.sep).join(path.posix.sep)}`
      : `/vercel/sandbox/workspace/${path.relative(paths.workspaceDir, resolved.fullPath).split(path.sep).join(path.posix.sep)}`;
    if (toolName === "Write") {
      if (resolved.isSkillMount)
        return {
          content: "Error: /mnt/skills is mounted read-only and cannot be modified.",
          isError: true,
        };
      const content = String(input["content"] || "");
      await sandbox.mkDir(path.posix.dirname(remotePath));
      await sandbox.writeFiles([{ path: remotePath, content }]);
      return {
        content: `Successfully wrote ${Buffer.byteLength(content, "utf8")} bytes to ${rawPath}`,
      };
    }
    const readOpts = parseReadOptions(input);
    if ("error" in readOpts) {
      return { content: readOpts.error, isError: true };
    }
    const content = await sandbox.readFileToBuffer({ path: remotePath });
    if (!content) return { content: `Error: File not found: ${rawPath}`, isError: true };
    if (content.byteLength > MAX_READ_BYTES)
      return {
        content: `Error: File exceeds maximum readable size of 5MB: ${rawPath}`,
        isError: true,
      };
    return sliceReadContent(content.toString("utf8"), readOpts.options);
  }
  if (toolName === "Edit") {
    try {
      const resolved = resolveWritableSandboxPath(rawPath, paths);
      if ("error" in resolved) {
        return { content: resolved.error, isError: true };
      }
      const parsed = parseEditArgs(input);
      if ("error" in parsed) {
        return { content: parsed.error, isError: true };
      }
      const relative = path
        .relative(paths.workspaceDir, resolved.fullPath)
        .split(path.sep)
        .join(path.posix.sep);
      if (!relative || relative === ".") {
        return { content: `Error: Path is not a file: ${rawPath}`, isError: true };
      }
      const remotePath = `/vercel/sandbox/workspace/${relative}`;
      const buffer = await sandbox.readFileToBuffer({ path: remotePath });
      if (!buffer) {
        return { content: `Error: File not found: ${rawPath}`, isError: true };
      }
      if (buffer.byteLength > MAX_READ_BYTES) {
        return {
          content: `Error: File exceeds maximum readable size of 5MB: ${rawPath}`,
          isError: true,
        };
      }
      const editResult = applyExactTextEdit(
        rawPath,
        buffer.toString("utf8"),
        parsed.oldString,
        parsed.newString,
        { replaceAll: parsed.replaceAll }
      );
      if ("error" in editResult) {
        return { content: editResult.error, isError: true };
      }
      await sandbox.writeFiles([{ path: remotePath, content: editResult.updatedContent }]);
      return { content: editResult.summary };
    } catch (err: unknown) {
      return {
        content: `Error editing file: ${err instanceof Error ? err.message : String(err)}`,
        isError: true,
      };
    }
  }
  if (toolName === "Glob") {
    const pattern = extractStringArg(input, "pattern") ?? "";
    const maxRes = parseOptionalMaxResults(input);
    if ("error" in maxRes) {
      return { content: maxRes.error, isError: true };
    }
    const capResult = normalizeGlobMaxResults(maxRes.maxResults);
    if ("error" in capResult) {
      return { content: capResult.error, isError: true };
    }
    const compiled = compileGlobMatcher(pattern);
    if ("error" in compiled) {
      return { content: compiled.error, isError: true };
    }
    const cmdResult = await sandbox.runCommand("node", ["-e", VERCEL_WORKSPACE_WALK_SCRIPT]);
    if (cmdResult.exitCode !== 0) {
      const errText = (await cmdResult.stderr()).trim();
      return {
        content: `Error running Glob: ${errText || `Command exited with code ${cmdResult.exitCode}`}`,
        isError: true,
      };
    }
    let files: unknown;
    try {
      files = JSON.parse(await cmdResult.stdout());
    } catch {
      return {
        content: "Error running Glob: Invalid workspace file listing output.",
        isError: true,
      };
    }
    if (!Array.isArray(files)) {
      return {
        content: "Error running Glob: Unexpected workspace file listing format.",
        isError: true,
      };
    }
    const stringFiles = files.filter((entry): entry is string => typeof entry === "string");
    return {
      content: filterAndFormatGlobMatches(stringFiles, compiled.matcher, capResult.maxResults),
    };
  }
  if (toolName === "Bash") {
    return executeBash(String(input["command"] || ""), paths, {
      executor,
      conversationId,
      userId: userId ?? null,
      ...(signal ? { signal } : {}),
    });
  }
  if (toolName === "SendUserFile") {
    if (!userId)
      return { content: "Cannot attach a file without an authenticated user.", isError: true };
    const resolved = resolveSandboxPath(rawPath, paths, false);
    const relative = path
      .relative(paths.workspaceDir, resolved.fullPath)
      .split(path.sep)
      .join(path.posix.sep);
    const sourcePath = `/vercel/sandbox/workspace/${relative}`;
    const bytes = await sandbox.readFileToBuffer({ path: sourcePath });
    if (!bytes) return { content: `Error: File not found in workspace: ${rawPath}`, isError: true };
    const stored = await storeGeneratedFile({
      userId,
      conversationId,
      fileName: path.posix.basename(rawPath),
      bytes,
    });
    const displayTitle = input["title"]
      ? String(input["title"]).trim().slice(0, 120)
      : path.posix.basename(rawPath);
    const downloadUrl = `/api/conversations/${encodeURIComponent(conversationId)}/files/${encodeURIComponent(stored.objectKey)}`;
    return {
      content: `File prepared for user: ${displayTitle} (${path.posix.basename(rawPath)}, ${stored.sizeBytes} bytes). Download URL: ${downloadUrl}`,
    };
  }
  return { content: `Error: Unknown tool '${toolName}'.`, isError: true };
}
