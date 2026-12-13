import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  RUN_WORKFLOW_TOOL_DEFINITION,
  createWorkflowToolExecutor,
  isLimitFailure,
} from "./subagentWorkflowTool.js";

test("RUN_WORKFLOW_TOOL_DEFINITION and isLimitFailure advertise and classify S2 resilience controls", () => {
  assert.match(RUN_WORKFLOW_TOOL_DEFINITION.description, /llm\(\)/);
  assert.match(RUN_WORKFLOW_TOOL_DEFINITION.description, /schema=/);
  assert.match(RUN_WORKFLOW_TOOL_DEFINITION.description, /retries=/);

  assert.equal(isLimitFailure(undefined, true), true);
  assert.equal(isLimitFailure("opaque failure", true), true);
  assert.equal(isLimitFailure("HTTP 429 Too Many Requests"), true);
  assert.equal(isLimitFailure("quota exceeded for project"), true);
  assert.equal(isLimitFailure("HTTP 401 unauthorized"), true);
  assert.equal(isLimitFailure("MISSING_API_KEY: openai"), true);
  assert.equal(isLimitFailure("invalid_api_key"), true);

  assert.equal(isLimitFailure("HTTP 503 service unavailable"), false);
  assert.equal(isLimitFailure("network timeout"), false);
  assert.equal(isLimitFailure(undefined, false), false);
});

test("llm() routes to runLlmTask when provided and falls back cleanly to runAgentTask when omitted", async () => {
  const workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "wf-llm-route-"));
  const llmCalls: Array<{ prompt: string; system?: string; model?: string }> = [];
  const agentCalls: Array<{
    prompt: string;
    role: string;
    typeName: string;
    model: string;
    workspace: string;
  }> = [];

  try {
    const withLlmExecutor = createWorkflowToolExecutor({
      workspaceDir,
      onWakeupNotification: () => {},
      runAgentTask: async () => ({ ok: true, text: "from-agent" }),
      runLlmTask: async ({ prompt, system, model }) => {
        llmCalls.push({
          prompt,
          ...(system !== undefined ? { system } : {}),
          ...(model !== undefined ? { model } : {}),
        });
        return { ok: true, text: `llm:${system ?? "none"}:${model ?? "none"}:${prompt}` };
      },
      callWorkflowTool: async () => ({ content: "" }),
    });

    const res1 = await withLlmExecutor.executeRunWorkflow({
      Description: "Configured runLlmTask route",
      WaitMsBeforeAsync: 5000,
      Script: `
import agy_workflow
a = llm("classify-a", system="Be brief", model="flash")
b = agy_workflow.llm("classify-b")
result = {"a": a, "b": b}
`,
    });
    assert.equal(Boolean(res1.isError), false);
    const parsed1 = JSON.parse(res1.content) as {
      status: string;
      result: { a: string; b: string };
    };
    assert.equal(parsed1.status, "completed");
    assert.equal(parsed1.result.a, "llm:Be brief:flash:classify-a");
    assert.equal(parsed1.result.b, "llm:none:inherit:classify-b");
    assert.equal(llmCalls.length, 2);

    const fallbackExecutor = createWorkflowToolExecutor({
      workspaceDir,
      onWakeupNotification: () => {},
      runAgentTask: async ({ prompt, role, typeName, model, workspace }) => {
        agentCalls.push({ prompt, role, typeName, model, workspace });
        return { ok: true, text: `fallback:${role}:${typeName}:${model}:${workspace}:${prompt}` };
      },
      callWorkflowTool: async () => ({ content: "" }),
    });

    const res2 = await fallbackExecutor.executeRunWorkflow({
      Description: "Fallback runAgentTask route",
      WaitMsBeforeAsync: 5000,
      Script: `
result = llm("summarize item", model="flash_lite")
`,
    });
    assert.equal(Boolean(res2.isError), false);
    const parsed2 = JSON.parse(res2.content) as { status: string; result: string };
    assert.equal(parsed2.status, "completed");
    assert.equal(
      parsed2.result,
      "fallback:Workflow LLM:research:flash_lite:inherit:summarize item"
    );
    assert.equal(agentCalls.length, 1);
    assert.deepEqual(agentCalls[0], {
      prompt: "summarize item",
      role: "Workflow LLM",
      typeName: "research",
      model: "flash_lite",
      workspace: "inherit",
    });

    await withLlmExecutor.dispose();
    await fallbackExecutor.dispose();
  } finally {
    await fs.rm(workspaceDir, { recursive: true, force: true });
  }
});

test("agent() and llm() validate JSON Schema, strip fenced JSON, retry with schema-fix prompt, and clamp retries", async () => {
  const workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "wf-schema-retry-"));
  const seenLlmPrompts: string[] = [];
  const seenAgentPrompts: string[] = [];
  let llmAttempt = 0;
  let agentAttempt = 0;
  let maxClampAttempt = 0;

  const executor = createWorkflowToolExecutor({
    workspaceDir,
    onWakeupNotification: () => {},
    runLlmTask: async ({ prompt }) => {
      if (prompt.includes("clamp-test")) {
        maxClampAttempt += 1;
        return { ok: true, text: "not-json" };
      }
      seenLlmPrompts.push(prompt);
      llmAttempt += 1;
      if (llmAttempt === 1) {
        // Fails type (bool instead of int), enum, additionalProperties, and missing required field
        return {
          ok: true,
          text: JSON.stringify({
            status: "unknown",
            count: true,
            extra: "forbidden",
            tags: ["ok", 99],
          }),
        };
      }
      // Succeeds on retry using fenced json block with nested backtick inside a string
      return {
        ok: true,
        text: [
          "Here is the corrected JSON:",
          "```json",
          JSON.stringify({
            status: "approved",
            count: 3,
            tags: ["alpha", "beta"],
            meta: null,
            active: false,
            snippet: "```py\nx = 1\n```",
          }),
          "```",
        ].join("\n"),
      };
    },
    runAgentTask: async ({ prompt }) => {
      seenAgentPrompts.push(prompt);
      agentAttempt += 1;
      if (agentAttempt === 1) {
        return { ok: true, text: '```json\n{"items": ["ok", 123]}\n```' };
      }
      return { ok: true, text: JSON.stringify({ items: ["a", "b"], score: 9.5 }) };
    },
    callWorkflowTool: async () => ({ content: "" }),
  });

  try {
    // 1. Both llm() and agent() recover via schema-fix retries and return parsed Python objects
    const successRes = await executor.executeRunWorkflow({
      Description: "Schema retry success",
      WaitMsBeforeAsync: 5000,
      Script: `
llm_schema = {
    "type": "object",
    "required": ["status", "count", "tags", "meta", "active"],
    "properties": {
        "status": {"type": "string", "enum": ["approved", "rejected"]},
        "count": {"type": "integer"},
        "tags": {"type": "array", "items": {"type": "string"}},
        "meta": {"type": ["string", "null"]},
        "active": {"type": "boolean"},
        "snippet": {"type": "string"},
    },
    "additionalProperties": False,
}
agent_schema = {
    "type": "object",
    "required": ["items", "score"],
    "properties": {
        "items": {"type": "array", "items": {"type": "string"}},
        "score": {"type": "number"},
    },
}

llm_out = llm("extract-review", schema=llm_schema, retries=2)
agent_out = agent("collect-items", schema=agent_schema, retries=1)
assert isinstance(llm_out, dict)
assert llm_out["active"] is False
assert isinstance(agent_out, dict)
result = {"llm": llm_out, "agent": agent_out}
`,
    });
    assert.equal(Boolean(successRes.isError), false);
    const parsedSuccess = JSON.parse(successRes.content) as {
      status: string;
      result: {
        llm: { status: string; count: number; active: boolean; meta: null };
        agent: { items: string[]; score: number };
      };
    };
    assert.equal(parsedSuccess.status, "completed");
    assert.equal(parsedSuccess.result.llm.status, "approved");
    assert.equal(parsedSuccess.result.llm.count, 3);
    assert.equal(parsedSuccess.result.llm.active, false);
    assert.equal(parsedSuccess.result.llm.meta, null);
    assert.deepEqual(parsedSuccess.result.agent, { items: ["a", "b"], score: 9.5 });

    // Verify retry prompts included field-level mismatch details
    assert.equal(seenLlmPrompts.length, 2);
    assert.match(seenLlmPrompts[1]!, /root\.status/);
    assert.match(seenLlmPrompts[1]!, /root\.count: expected integer, got boolean/);
    assert.match(seenLlmPrompts[1]!, /root\.extra: unexpected additional property/);
    assert.match(seenLlmPrompts[1]!, /root\.tags\[1\]: expected string, got integer/);
    assert.match(seenLlmPrompts[1]!, /root\.meta: missing required field/);
    assert.equal(seenAgentPrompts.length, 2);
    assert.match(seenAgentPrompts[1]!, /root\.items\[1\]: expected string, got integer/);

    // 2. Retries are clamped to max 3 (so at most 4 attempts) and exhaustion raises detailed RuntimeError
    const clampedFailRes = await executor.executeRunWorkflow({
      Description: "Clamp retries at 3",
      WaitMsBeforeAsync: 5000,
      Script: `
result = llm("clamp-test", schema={"type": "integer"}, retries=25)
`,
    });
    assert.equal(clampedFailRes.isError, true);
    const parsedClamp = JSON.parse(clampedFailRes.content) as { status: string; error: string };
    assert.equal(parsedClamp.status, "failed");
    assert.equal(maxClampAttempt, 4);
    assert.match(parsedClamp.error, /Schema validation failed/);

    // 3. Negative retries clamp to 0 (single attempt) and scalar boolean/false returns preserve value
    let negAttempts = 0;
    const scalarExecutor = createWorkflowToolExecutor({
      workspaceDir,
      onWakeupNotification: () => {},
      runAgentTask: async () => ({ ok: true, text: "plain string output" }),
      runLlmTask: async ({ prompt }) => {
        negAttempts += 1;
        if (prompt.includes("neg-retry")) {
          return { ok: true, text: '{"wrong": 1}' };
        }
        return { ok: true, text: "false" };
      },
      callWorkflowTool: async () => ({ content: "" }),
    });

    const scalarRes = await scalarExecutor.executeRunWorkflow({
      Description: "Scalar false schema and plain string agent",
      WaitMsBeforeAsync: 5000,
      Script: `
flag = llm("scalar-false", schema={"type": "boolean"})
plain = agent("plain-call")
try:
    llm("neg-retry", schema={"type": "object", "required": ["id"]}, retries=-5)
    neg_err = ""
except RuntimeError as exc:
    neg_err = str(exc)
result = {"flag": flag, "plain": plain, "neg_err": neg_err}
`,
    });
    assert.equal(Boolean(scalarRes.isError), false);
    const parsedScalar = JSON.parse(scalarRes.content) as {
      status: string;
      result: { flag: boolean; plain: string; neg_err: string };
    };
    assert.equal(parsedScalar.result.flag, false);
    assert.equal(parsedScalar.result.plain, "plain string output");
    assert.match(parsedScalar.result.neg_err, /root\.id: missing required field/);
    // 1 call for scalar-false + 1 call (retries=-5 -> 0 retries) for neg-retry
    assert.equal(negAttempts, 2);

    await scalarExecutor.dispose();
    await executor.dispose();
  } finally {
    await fs.rm(workspaceDir, { recursive: true, force: true });
  }
});

test("per-workflow circuit breaker trips on rate/auth limit, skips retries and subsequent RPCs, and resets across workflows", async () => {
  const workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "wf-circuit-breaker-"));
  let llmCalls = 0;
  let agentCalls = 0;
  let shouldLimit = true;

  const executor = createWorkflowToolExecutor({
    workspaceDir,
    onWakeupNotification: () => {},
    runLlmTask: async ({ prompt }) => {
      llmCalls += 1;
      if (shouldLimit) {
        return { ok: false, text: "", error: "HTTP 429 Too Many Requests" };
      }
      return { ok: true, text: `recovered:${prompt}` };
    },
    runAgentTask: async ({ prompt }) => {
      agentCalls += 1;
      if (shouldLimit) {
        return { ok: false, text: "", error: "Custom quota cap", limit: true };
      }
      return { ok: true, text: `agent-ok:${prompt}` };
    },
    callWorkflowTool: async () => ({ content: "" }),
  });

  try {
    // 1. /llm trips circuit breaker on HTTP 429: retries=3 must NOT retry, and subsequent /agent and /llm are blocked
    const wf1 = await executor.executeRunWorkflow({
      Description: "LLM trips circuit breaker",
      WaitMsBeforeAsync: 5000,
      Script: `
errors = []
with phase("tripping-phase"):
    try:
        llm("call-1", schema={"type": "string"}, retries=3)
    except RuntimeError as e1:
        errors.append(str(e1))
    try:
        agent("call-2-blocked", retries=2)
    except RuntimeError as e2:
        errors.append(str(e2))
    try:
        llm("call-3-blocked")
    except RuntimeError as e3:
        errors.append(str(e3))
result = errors
`,
    });
    assert.equal(Boolean(wf1.isError), false);
    const parsedWf1 = JSON.parse(wf1.content) as {
      status: string;
      phases: string[];
      result: string[];
    };
    assert.equal(parsedWf1.status, "completed");
    assert.deepEqual(parsedWf1.phases, ["tripping-phase"]);
    assert.equal(llmCalls, 1);
    assert.equal(agentCalls, 0);
    assert.equal(parsedWf1.result.length, 3);
    assert.match(parsedWf1.result[0]!, /429 Too Many Requests/);
    assert.match(
      parsedWf1.result[1]!,
      /^Circuit breaker tripped after earlier rate\/auth limit: HTTP 429 Too Many Requests/
    );
    assert.match(
      parsedWf1.result[2]!,
      /^Circuit breaker tripped after earlier rate\/auth limit: HTTP 429 Too Many Requests/
    );

    // 2. /agent trips circuit breaker via limit=true and blocks subsequent /llm without invoking runLlmTask
    llmCalls = 0;
    agentCalls = 0;
    const wf2 = await executor.executeRunWorkflow({
      Description: "Agent trips circuit breaker",
      WaitMsBeforeAsync: 5000,
      Script: `
captured = []
try:
    agent("agent-1", retries=3)
except RuntimeError as e1:
    captured.append(str(e1))
try:
    llm("llm-after-agent-limit", retries=3)
except RuntimeError as e2:
    captured.append(str(e2))
result = captured
`,
    });
    const parsedWf2 = JSON.parse(wf2.content) as { result: string[] };
    assert.equal(agentCalls, 1);
    assert.equal(llmCalls, 0);
    assert.match(parsedWf2.result[0]!, /Custom quota cap/);
    assert.match(
      parsedWf2.result[1]!,
      /^Circuit breaker tripped after earlier rate\/auth limit: Custom quota cap/
    );

    // 3. New workflow run on the same executor has a fresh circuit breaker
    shouldLimit = false;
    llmCalls = 0;
    agentCalls = 0;
    const wf3 = await executor.executeRunWorkflow({
      Description: "Fresh workflow after earlier tripped run",
      WaitMsBeforeAsync: 5000,
      Script: `
result = {
    "llm": llm("ok-now"),
    "agent": agent("ok-now-2"),
}
`,
    });
    assert.equal(Boolean(wf3.isError), false);
    const parsedWf3 = JSON.parse(wf3.content) as {
      status: string;
      result: { llm: string; agent: string };
    };
    assert.equal(parsedWf3.status, "completed");
    assert.equal(parsedWf3.result.llm, "recovered:ok-now");
    assert.equal(parsedWf3.result.agent, "agent-ok:ok-now-2");
    assert.equal(llmCalls, 1);
    assert.equal(agentCalls, 1);

    await executor.dispose();
  } finally {
    await fs.rm(workspaceDir, { recursive: true, force: true });
  }
});

test("hosted workflows are unavailable before any script or workspace access", async (t) => {
  const original = { ...process.env };
  t.after(() => {
    process.env = original;
  });
  const { createSubagentToolCoordinator } = await import("./subagentExecutor.js");
  const coordinator = createSubagentToolCoordinator({
    conversationId: "workflow-guard",
    upstreamModelId: "fixture",
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "unused" }),
    runToolLoop: async () => ({ finalText: "unused" }),
  });
  t.after(() => coordinator.dispose());
  for (const [env, mode] of [
    ["production", "unsafe-local"],
    ["production", "docker"],
    ["development", "docker"],
    ["test", "docker"],
  ] as const) {
    process.env["NODE_ENV"] = env;
    process.env["SANDBOX_MODE"] = mode;
    assert.equal(
      coordinator.getToolDefinitions().some((tool) => tool.name === "run_workflow"),
      false
    );
    const result = await coordinator.executeTool("run_workflow", {
      Description: "disabled",
      ScriptPath: "missing.py",
    });
    assert.equal(result.isError, true);
    assert.match(result.content, /unavailable without an isolated runner/);
  }
});
