import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import type { ChatProgressEvent } from "@charan-interiors/contracts";
import { classifyProviderFailure } from "../providers/providerErrors.js";
import { buildWorkflowChildEnv } from "./workflowChildEnv.js";

export const RUN_WORKFLOW_TOOL_DEFINITION = {
  name: "run_workflow",
  description:
    "Run a Python workflow script that orchestrates agents, direct LLM calls, and tool calls with agent(), llm(), parallel(), pipeline(), phase(), call_tool(), and args (agent() and llm() support schema= JSON Schema validation and retries=).",
  input_schema: {
    type: "object",
    properties: {
      Description: {
        type: "string",
        description: "Brief summary of the workflow goal.",
      },
      Script: {
        type: "string",
        description: "Python source of the workflow script (mutually exclusive with ScriptPath).",
      },
      ScriptPath: {
        type: "string",
        description:
          "Relative path inside workspace to a Python workflow script (mutually exclusive with Script).",
      },
      Args: {
        type: "object",
        description: "Optional dictionary exposed to the script as `args`.",
      },
      Cwd: {
        type: "string",
        description: "Optional working directory relative to workspace root.",
      },
      WaitMsBeforeAsync: {
        type: "integer",
        minimum: 0,
        maximum: 10000,
        description:
          "Milliseconds (0-10000) to wait for completion before backgrounding. Default 0.",
      },
    },
    required: ["Description"],
  },
} as const;

export interface WorkflowRunRecord {
  workflowId: string;
  description: string;
  status: "running" | "completed" | "failed" | "aborted";
  startedAt: number;
  finishedAt?: number;
  phases: string[];
  stdout?: string;
  stderr?: string;
  result?: unknown;
  error?: string;
}

export interface CreateWorkflowToolExecutorParams {
  workspaceDir: string;
  pythonBinary?: string | undefined;
  signal?: AbortSignal | undefined;
  onProgress?: ((event: ChatProgressEvent) => void) | undefined;
  onWakeupNotification: (notification: string) => void;
  runAgentTask: (params: {
    prompt: string;
    role: string;
    typeName: string;
    model: string;
    workspace: string;
    signal: AbortSignal;
  }) => Promise<{
    ok: boolean;
    conversationId?: string;
    text: string;
    error?: string;
    limit?: boolean;
  }>;
  runLlmTask?:
    | ((params: {
        prompt: string;
        system?: string;
        model?: string;
        maxOutputTokens?: number;
        signal: AbortSignal;
      }) => Promise<{
        ok: boolean;
        text: string;
        error?: string;
        limit?: boolean;
        usage?: import("./specialistBudget.js").SpecialistUsage | null | undefined;
      }>)
    | undefined;
  callWorkflowTool: (
    toolName: string,
    input: Record<string, unknown>,
    signal: AbortSignal
  ) => Promise<{ content: string; isError?: boolean }>;
  timeoutMs?: number;
}

export interface WorkflowToolExecutor {
  executeRunWorkflow: (
    input: Record<string, unknown>
  ) => Promise<{ content: string; isError?: boolean }>;
  hasActiveWorkflows: () => boolean;
  getRecord: (workflowId: string) => WorkflowRunRecord | undefined;
  dispose: () => Promise<void>;
}

const PYTHON_SDK_SOURCE = `
import contextlib
import concurrent.futures
import json
import os
import re
import urllib.request

_BRIDGE_URL = os.environ["SARA_WORKFLOW_BRIDGE_URL"]
_BRIDGE_TOKEN = os.environ["SARA_WORKFLOW_BRIDGE_TOKEN"]
args = json.loads(os.environ.get("SARA_WORKFLOW_ARGS", "{}"))
_FINAL_RESULT = None

def _rpc(endpoint, payload):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        f"{_BRIDGE_URL}{endpoint}",
        data=data,
        headers={
            "Content-Type": "application/json",
            "X-Workflow-Token": _BRIDGE_TOKEN,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        return json.loads(resp.read().decode("utf-8"))

def _extract_json_value(raw_text):
    text = (raw_text if isinstance(raw_text, str) else str(raw_text or "")).strip()
    if not text:
        raise ValueError("Empty output; expected valid JSON.")
    try:
        return json.loads(text)
    except Exception:
        pass
    last_err = None
    if text.startswith("\`\`\`") and text.endswith("\`\`\`"):
        stripped = re.sub(r"^\`\`\`(?:json|JSON)?\\s*", "", text)
        stripped = re.sub(r"\\s*\`\`\`$", "", stripped).strip()
        if stripped:
            try:
                return json.loads(stripped)
            except Exception as exc:
                last_err = exc
    candidates = re.findall(
        r"(?m)^\`\`\`(?:json|JSON)?[ \\t]*\\r?\\n([\\s\\S]*?)^[ \\t]*\`\`\`[ \\t]*$",
        text,
    )
    candidates.extend(re.findall(r"\`\`\`(?:json|JSON)?\\s*([\\s\\S]*?)\`\`\`", text))
    for block in candidates:
        candidate = block.strip()
        if not candidate:
            continue
        try:
            return json.loads(candidate)
        except Exception as exc:
            last_err = exc
    if last_err is not None:
        raise last_err
    raise ValueError(f"Output is not valid JSON: {text[:160]}")

def _json_type_name(value):
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        return "array"
    if isinstance(value, dict):
        return "object"
    return type(value).__name__

def _matches_json_type(value, expected_type):
    if expected_type == "null":
        return value is None
    if expected_type == "boolean":
        return isinstance(value, bool)
    if expected_type == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if expected_type == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if expected_type == "string":
        return isinstance(value, str)
    if expected_type == "array":
        return isinstance(value, list)
    if expected_type == "object":
        return isinstance(value, dict)
    return True

def _json_equal(a, b):
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, dict) and isinstance(b, dict):
        if set(a.keys()) != set(b.keys()):
            return False
        return all(_json_equal(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_json_equal(x, y) for x, y in zip(a, b))
    return a == b

def _validate_schema(value, schema, path="root"):
    if not isinstance(schema, dict):
        return [f"{path}: invalid schema definition"]
    errors = []
    expected_type = schema.get("type")
    if expected_type is not None:
        allowed_types = expected_type if isinstance(expected_type, list) else [expected_type]
        if not any(_matches_json_type(value, t) for t in allowed_types):
            expected_label = " | ".join(str(t) for t in allowed_types)
            return [f"{path}: expected {expected_label}, got {_json_type_name(value)}"]

    if "enum" in schema and isinstance(schema["enum"], list):
        enum_vals = schema["enum"]
        if not any(_json_equal(value, opt) for opt in enum_vals):
            errors.append(f"{path}: value {json.dumps(value)} not in enum {json.dumps(enum_vals)}")

    if isinstance(value, dict):
        props = schema.get("properties") if isinstance(schema.get("properties"), dict) else {}
        required = schema.get("required") if isinstance(schema.get("required"), list) else []
        for req_key in required:
            if req_key not in value:
                errors.append(f"{path}.{req_key}: missing required field")
        for prop_key, prop_schema in props.items():
            if prop_key in value and isinstance(prop_schema, dict):
                errors.extend(_validate_schema(value[prop_key], prop_schema, f"{path}.{prop_key}"))
        addl = schema.get("additionalProperties")
        if addl is False:
            for key in value:
                if key not in props:
                    errors.append(f"{path}.{key}: unexpected additional property")
        elif isinstance(addl, dict):
            for key, val in value.items():
                if key not in props:
                    errors.extend(_validate_schema(val, addl, f"{path}.{key}"))

    if isinstance(value, list):
        items_schema = schema.get("items")
        if isinstance(items_schema, dict):
            for idx, item in enumerate(value):
                errors.extend(_validate_schema(item, items_schema, f"{path}[{idx}]"))
        elif isinstance(items_schema, list):
            for idx, item in enumerate(value):
                if idx < len(items_schema) and isinstance(items_schema[idx], dict):
                    errors.extend(_validate_schema(item, items_schema[idx], f"{path}[{idx}]"))

    return errors

def _clamp_retries(retries):
    if retries is None or isinstance(retries, bool):
        return 0
    try:
        return max(0, min(3, int(retries)))
    except (TypeError, ValueError):
        return 0

def _run_with_resilience(rpc_fn, base_prompt, schema=None, retries=0, default_error="Workflow call failed"):
    if schema is not None and not isinstance(schema, dict):
        raise TypeError("schema must be a JSON Schema dict when provided")
    max_retries = _clamp_retries(retries)
    prompt_str = str(base_prompt)
    if schema is not None:
        current_prompt = (
            f"{prompt_str}\\n\\n"
            f"Respond ONLY with valid JSON matching this JSON Schema (no extra prose):\\n"
            f"{json.dumps(schema)}"
        )
    else:
        current_prompt = prompt_str

    last_error = default_error
    for attempt in range(max_retries + 1):
        res = rpc_fn(current_prompt)
        if not res.get("ok"):
            last_error = res.get("error") or default_error
            if res.get("limit"):
                raise RuntimeError(last_error)
            if attempt < max_retries:
                continue
            raise RuntimeError(last_error)

        raw_text = "" if res.get("text") is None else res.get("text")
        if schema is None:
            return raw_text

        try:
            parsed_value = _extract_json_value(raw_text)
            validation_errors = _validate_schema(parsed_value, schema, "root")
        except Exception as exc:
            validation_errors = [f"root: invalid JSON ({exc})"]

        if not validation_errors:
            return parsed_value

        details = "; ".join(validation_errors[:8])
        if len(validation_errors) > 8:
            details += f"; ...and {len(validation_errors) - 8} more"
        last_error = f"Schema validation failed: {details}"
        if attempt < max_retries:
            current_prompt = (
                f"{prompt_str}\\n\\n"
                f"Previous output failed JSON Schema validation: {details}\\n"
                f"Required JSON Schema: {json.dumps(schema)}\\n"
                f"Respond ONLY with corrected valid JSON."
            )
            continue
        raise RuntimeError(last_error)

    raise RuntimeError(last_error)

def agent(
    prompt,
    role="Workflow Worker",
    type_name="self",
    model="inherit",
    workspace="inherit",
    schema=None,
    retries=0,
):
    role_str = "Workflow Worker" if role is None else str(role)
    type_str = "self" if type_name is None else str(type_name)
    model_str = "inherit" if model is None else str(model)
    workspace_str = "inherit" if workspace is None else str(workspace)
    return _run_with_resilience(
        lambda effective_prompt: _rpc("/agent", {
            "prompt": effective_prompt,
            "role": role_str,
            "typeName": type_str,
            "model": model_str,
            "workspace": workspace_str,
        }),
        prompt,
        schema=schema,
        retries=retries,
        default_error="Workflow agent execution failed",
    )

def llm(prompt, system="", model="inherit", schema=None, retries=0):
    system_str = "" if system is None else str(system)
    model_str = "inherit" if model is None else str(model)
    return _run_with_resilience(
        lambda effective_prompt: _rpc("/llm", {
            "prompt": effective_prompt,
            "system": system_str,
            "model": model_str,
        }),
        prompt,
        schema=schema,
        retries=retries,
        default_error="Workflow LLM execution failed",
    )

def call_tool(name, **kwargs):
    res = _rpc("/call_tool", {"name": str(name), "input": kwargs})
    if res.get("isError"):
        raise RuntimeError(res.get("content") or f"Tool {name} failed")
    return res.get("content", "")

def parallel(tasks, max_workers=8):
    task_list = list(tasks)
    if not task_list:
        return []
    def _run(item):
        if callable(item):
            return item()
        if isinstance(item, tuple) and len(item) >= 1 and callable(item[0]):
            fn = item[0]
            pos = item[1] if len(item) > 1 and isinstance(item[1], (list, tuple)) else ()
            kw = item[2] if len(item) > 2 and isinstance(item[2], dict) else {}
            return fn(*pos, **kw)
        if isinstance(item, str):
            return agent(item)
        raise TypeError(f"Unsupported parallel task item: {type(item).__name__}")
    workers = min(max(1, len(task_list)), max_workers)
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(_run, item) for item in task_list]
        return [f.result() for f in futures]

def pipeline(initial, stages):
    value = initial
    for stage in stages:
        value = stage(value)
    return value

class _PhaseHandle:
    def __init__(self, name):
        self.name = str(name)
        _rpc("/phase", {"name": self.name, "status": "active"})
    def __enter__(self):
        return self
    def __exit__(self, exc_type, exc_val, exc_tb):
        status = "failed" if exc_type else "completed"
        _rpc("/phase", {"name": self.name, "status": status})
        return False

def phase(name):
    return _PhaseHandle(name)

def set_result(value):
    global _FINAL_RESULT
    _FINAL_RESULT = value
    return value
`;

const PYTHON_RUNNER_SOURCE = `
import json
import os
import sys
import traceback
import agy_workflow

script_file = os.environ["SARA_WORKFLOW_SCRIPT_PATH"]
result_file = os.environ["SARA_WORKFLOW_RESULT_PATH"]

namespace = {
    "__name__": "__main__",
    "__file__": script_file,
    "args": agy_workflow.args,
    "agent": agy_workflow.agent,
    "llm": agy_workflow.llm,
    "call_tool": agy_workflow.call_tool,
    "parallel": agy_workflow.parallel,
    "pipeline": agy_workflow.pipeline,
    "phase": agy_workflow.phase,
    "set_result": agy_workflow.set_result,
}

with open(script_file, "r", encoding="utf-8") as fh:
    code = compile(fh.read(), script_file, "exec")

try:
    exec(code, namespace, namespace)
    output_val = namespace.get("result", agy_workflow._FINAL_RESULT)
    with open(result_file, "w", encoding="utf-8") as rf:
        json.dump({"ok": True, "result": output_val}, rf, default=str)
except Exception as exc:
    tb = traceback.format_exc()
    with open(result_file, "w", encoding="utf-8") as rf:
        json.dump({"ok": False, "error": str(exc), "traceback": tb}, rf, default=str)
    sys.stderr.write(tb)
    sys.exit(1)
`;

export function isLimitFailure(error?: string, limitFlag?: boolean): boolean {
  if (limitFlag === true) return true;
  if (!error) return false;
  const category = classifyProviderFailure(error);
  return category === "rate_limit" || category === "authentication";
}

function isInsideDir(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
}

async function resolveSafeWorkspacePath(workspaceDir: string, rawPath: string): Promise<string> {
  const trimmed = rawPath.trim();
  if (!trimmed || [...trimmed].some((ch) => ch.charCodeAt(0) < 32)) {
    throw new Error("Invalid path.");
  }
  const rootReal = await fs.realpath(workspaceDir);
  const candidate = path.isAbsolute(trimmed)
    ? path.resolve(trimmed)
    : path.resolve(rootReal, trimmed);
  if (!isInsideDir(rootReal, candidate)) {
    throw new Error(`Path '${rawPath}' escapes workspace root.`);
  }
  try {
    const realTarget = await fs.realpath(candidate);
    if (!isInsideDir(rootReal, realTarget)) {
      throw new Error(`Symlink '${rawPath}' escapes workspace root.`);
    }
    return realTarget;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
      return candidate;
    }
    throw err;
  }
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.byteLength;
    if (total > 1024 * 1024) {
      throw new Error("RPC payload exceeds 1MB.");
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

// This bridge spawns a host process and cannot provide hosted sandbox isolation.
export function isLocalWorkflowEnabled(): boolean {
  const env = process.env["NODE_ENV"];
  return (
    process.env["SANDBOX_MODE"] === "unsafe-local" && (env === "development" || env === "test")
  );
}

export function createWorkflowToolExecutor(
  params: CreateWorkflowToolExecutorParams
): WorkflowToolExecutor {
  const timeoutMs = params.timeoutMs ?? 90_000;
  const pythonBinary = params.pythonBinary ?? process.env["PYTHON_BIN"]?.trim() ?? "python3";
  const records = new Map<string, WorkflowRunRecord>();
  const activeRuns = new Map<string, { child: ChildProcess; controller: AbortController }>();
  let disposed = false;

  const executeRunWorkflow = async (
    input: Record<string, unknown>
  ): Promise<{ content: string; isError?: boolean }> => {
    if (!isLocalWorkflowEnabled()) {
      return {
        content: "Python workflows are unavailable without an isolated runner.",
        isError: true,
      };
    }
    if (disposed) {
      return { content: "Error: Workflow executor is disposed.", isError: true };
    }
    const description =
      typeof input["Description"] === "string" ? input["Description"].trim().slice(0, 240) : "";
    if (!description) {
      return { content: "Error: Description is required.", isError: true };
    }

    const hasScript = typeof input["Script"] === "string" && input["Script"].trim().length > 0;
    const hasScriptPath =
      typeof input["ScriptPath"] === "string" && input["ScriptPath"].trim().length > 0;
    if (hasScript === hasScriptPath) {
      return {
        content: "Error: Set exactly one of Script or ScriptPath.",
        isError: true,
      };
    }

    const rawArgs = input["Args"];
    if (
      rawArgs !== undefined &&
      (typeof rawArgs !== "object" || rawArgs === null || Array.isArray(rawArgs))
    ) {
      return { content: "Error: Args must be a JSON object when provided.", isError: true };
    }

    const waitMsRaw = input["WaitMsBeforeAsync"];
    const waitMs =
      typeof waitMsRaw === "number" && Number.isFinite(waitMsRaw)
        ? Math.min(10_000, Math.max(0, Math.floor(waitMsRaw)))
        : 0;

    await fs.mkdir(params.workspaceDir, { recursive: true });

    let cwd = params.workspaceDir;
    if (typeof input["Cwd"] === "string" && input["Cwd"].trim()) {
      try {
        cwd = await resolveSafeWorkspacePath(params.workspaceDir, input["Cwd"]);
      } catch (err) {
        return {
          content: `Error: ${err instanceof Error ? err.message : "Invalid Cwd."}`,
          isError: true,
        };
      }
    }

    let scriptContent = "";
    if (hasScript) {
      scriptContent = String(input["Script"]);
    } else {
      try {
        const resolvedScript = await resolveSafeWorkspacePath(
          params.workspaceDir,
          String(input["ScriptPath"])
        );
        scriptContent = await fs.readFile(resolvedScript, "utf8");
      } catch (err) {
        return {
          content: `Error: Could not read ScriptPath (${err instanceof Error ? err.message : "unknown error"}).`,
          isError: true,
        };
      }
    }

    const workflowId = `wf-${randomUUID().slice(0, 8)}`;
    const record: WorkflowRunRecord = {
      workflowId,
      description,
      status: "running",
      startedAt: Date.now(),
      phases: [],
    };
    records.set(workflowId, record);

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "sara-workflow-"));
    const sdkPath = path.join(tempDir, "agy_workflow.py");
    const runnerPath = path.join(tempDir, "runner.py");
    const scriptPath = path.join(tempDir, "workflow_script.py");
    const resultPath = path.join(tempDir, "result.json");
    await fs.writeFile(sdkPath, PYTHON_SDK_SOURCE, "utf8");
    await fs.writeFile(runnerPath, PYTHON_RUNNER_SOURCE, "utf8");
    await fs.writeFile(scriptPath, scriptContent, "utf8");

    const token = randomBytes(24).toString("hex");
    const runController = new AbortController();
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const combinedSignal = params.signal
      ? AbortSignal.any([runController.signal, params.signal, timeoutSignal])
      : AbortSignal.any([runController.signal, timeoutSignal]);
    let circuitBreakerReason: string | null = null;

    const server = http.createServer(async (req, res) => {
      if (req.headers["x-workflow-token"] !== token || req.method !== "POST") {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Forbidden" }));
        return;
      }

      const runWithCircuitBreaker = async (
        exec: () => Promise<{
          ok: boolean;
          conversationId?: string;
          text: string;
          error?: string;
          limit?: boolean;
        }>
      ): Promise<void> => {
        if (circuitBreakerReason !== null) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              ok: false,
              limit: true,
              error: `Circuit breaker tripped after earlier rate/auth limit: ${circuitBreakerReason}`,
            })
          );
          return;
        }

        let out: {
          ok: boolean;
          conversationId?: string;
          text: string;
          error?: string;
          limit?: boolean;
        };
        try {
          out = await exec();
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const limitFlag =
            err &&
            typeof err === "object" &&
            "limit" in err &&
            (err as { limit?: unknown }).limit === true;
          out = { ok: false, text: "", error: message, ...(limitFlag ? { limit: true } : {}) };
        }

        if (!out.ok && isLimitFailure(out.error, out.limit)) {
          circuitBreakerReason ??= out.error?.trim() || "Rate/auth limit encountered";
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ...out, limit: true }));
          return;
        }

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(out));
      };

      try {
        const body = await readJsonBody(req);
        if (req.url === "/agent") {
          await runWithCircuitBreaker(() =>
            params.runAgentTask({
              prompt: String(body["prompt"] ?? ""),
              role: String(body["role"] ?? "Workflow Worker"),
              typeName: String(body["typeName"] ?? "self"),
              model: String(body["model"] ?? "inherit"),
              workspace: String(body["workspace"] ?? "inherit"),
              signal: combinedSignal,
            })
          );
          return;
        }
        if (req.url === "/llm") {
          const prompt = String(body["prompt"] ?? "");
          const rawSystem = typeof body["system"] === "string" ? body["system"] : "";
          const system = rawSystem.trim() ? rawSystem : undefined;
          const rawModel = typeof body["model"] === "string" ? body["model"].trim() : "";
          const model = rawModel || "inherit";
          await runWithCircuitBreaker(() => {
            if (params.runLlmTask) {
              return params.runLlmTask({
                prompt,
                ...(system !== undefined ? { system } : {}),
                model,
                signal: combinedSignal,
              });
            }
            const fallbackPrompt = system !== undefined ? `${system}\n\n${prompt}` : prompt;
            return params.runAgentTask({
              prompt: fallbackPrompt,
              role: "Workflow LLM",
              typeName: "research",
              model,
              workspace: "inherit",
              signal: combinedSignal,
            });
          });
          return;
        }
        if (req.url === "/call_tool") {
          const out = await params.callWorkflowTool(
            String(body["name"] ?? ""),
            (body["input"] as Record<string, unknown>) ?? {},
            combinedSignal
          );
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(out));
          return;
        }
        if (req.url === "/phase") {
          const phaseName = String(body["name"] ?? "")
            .trim()
            .slice(0, 80);
          const phaseStatus =
            body["status"] === "failed"
              ? "failed"
              : body["status"] === "completed"
                ? "completed"
                : "active";
          if (phaseName && !record.phases.includes(phaseName)) {
            record.phases.push(phaseName);
          }
          params.onProgress?.({
            type: "activity",
            id: `${workflowId}-phase-${record.phases.length}`,
            kind: "agent",
            summary: `Workflow phase: ${phaseName || "step"}`,
            status: phaseStatus,
          });
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
          return;
        }
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Unknown RPC endpoint" }));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: false,
            error: err instanceof Error ? err.message : "Workflow RPC error",
          })
        );
      }
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === "string") {
      server.close();
      await fs.rm(tempDir, { recursive: true, force: true });
      return { content: "Error: Failed to bind workflow RPC bridge.", isError: true };
    }

    const bridgeUrl = `http://127.0.0.1:${addr.port}`;
    const child = spawn(pythonBinary, [runnerPath], {
      cwd,
      env: buildWorkflowChildEnv({
        baseEnv: process.env,
        tempDir,
        bridgeUrl,
        bridgeToken: token,
        rawArgs: (rawArgs ?? {}) as Record<string, unknown>,
        scriptPath,
        resultPath,
      }),
      stdio: ["ignore", "pipe", "pipe"],
    });
    activeRuns.set(workflowId, { child, controller: runController });

    const onAbort = () => {
      child.kill("SIGTERM");
    };
    combinedSignal.addEventListener("abort", onAbort, { once: true });

    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer | string) => {
      if (stdout.length < 32_000) stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk: Buffer | string) => {
      if (stderr.length < 16_000) stderr += String(chunk);
    });

    let backgrounded = false;
    const completionPromise = new Promise<WorkflowRunRecord>((resolve) => {
      child.once("close", async (code) => {
        combinedSignal.removeEventListener("abort", onAbort);
        activeRuns.delete(workflowId);
        server.close();

        let parsedResult: { ok?: boolean; result?: unknown; error?: string } | null = null;
        try {
          const raw = await fs.readFile(resultPath, "utf8");
          parsedResult = JSON.parse(raw) as { ok?: boolean; result?: unknown; error?: string };
        } catch {
          parsedResult = null;
        }
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);

        record.finishedAt = Date.now();
        record.stdout = stdout.slice(0, 12_000);
        record.stderr = stderr.slice(0, 6_000);

        if (combinedSignal.aborted) {
          record.status = "aborted";
          record.error = "Workflow aborted or timed out.";
        } else if (code === 0 && parsedResult?.ok !== false) {
          record.status = "completed";
          record.result = parsedResult?.result ?? null;
        } else {
          record.status = "failed";
          record.error =
            parsedResult?.error || stderr.trim() || `Python exited with code ${String(code)}`;
        }

        if (backgrounded && !disposed && !params.signal?.aborted) {
          params.onWakeupNotification(
            `[Workflow ${record.workflowId} (${record.description}) | status=${record.status}]:\n${JSON.stringify(
              {
                status: record.status,
                phases: record.phases,
                ...(record.result !== undefined ? { result: record.result } : {}),
                ...(record.stdout ? { stdout: record.stdout } : {}),
                ...(record.error ? { error: record.error } : {}),
              }
            )}`
          );
        }
        resolve(record);
      });

      child.once("error", async (err) => {
        combinedSignal.removeEventListener("abort", onAbort);
        activeRuns.delete(workflowId);
        server.close();
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
        record.finishedAt = Date.now();
        record.status = "failed";
        record.error = err.message;
        if (backgrounded && !disposed && !params.signal?.aborted) {
          params.onWakeupNotification(
            `[Workflow ${record.workflowId} (${record.description}) | status=failed]:\nError: ${err.message}`
          );
        }
        resolve(record);
      });
    });

    if (waitMs > 0) {
      const settled = await Promise.race([
        completionPromise.then((rec) => ({ done: true as const, rec })),
        new Promise<{ done: false }>((resolve) =>
          setTimeout(() => resolve({ done: false }), waitMs)
        ),
      ]);
      if (settled.done) {
        return {
          content: JSON.stringify({
            workflowId,
            status: settled.rec.status,
            phases: settled.rec.phases,
            ...(settled.rec.result !== undefined ? { result: settled.rec.result } : {}),
            ...(settled.rec.stdout ? { stdout: settled.rec.stdout } : {}),
            ...(settled.rec.error ? { error: settled.rec.error } : {}),
          }),
          ...(settled.rec.status === "failed" || settled.rec.status === "aborted"
            ? { isError: true }
            : {}),
        };
      }
    }

    backgrounded = true;
    return {
      content: JSON.stringify({
        workflowId,
        status: "running",
        description,
        note: "Workflow is running in the background; you will be notified automatically when it completes.",
      }),
    };
  };

  return {
    executeRunWorkflow,
    hasActiveWorkflows: () => activeRuns.size > 0,
    getRecord: (workflowId) => records.get(workflowId),
    dispose: async () => {
      disposed = true;
      for (const { child, controller } of activeRuns.values()) {
        controller.abort("workflow_disposed");
        child.kill("SIGTERM");
      }
      activeRuns.clear();
    },
  };
}
