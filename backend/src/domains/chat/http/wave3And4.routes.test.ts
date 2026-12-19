import assert from "node:assert/strict";
import fs from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";
import type { Socket } from "node:net";
import os from "node:os";
import path from "node:path";
import { Duplex } from "node:stream";
import test from "node:test";
import express, { type Express } from "express";
import { closeChatDatabase } from "../../../platform/database/chatDatabase.js";
import { UsageBudgetRepository } from "../repositories/usageBudgetRepository.js";
import { UserMemoryRepository } from "../repositories/userMemoryRepository.js";
import { WorkflowRunRepository } from "../repositories/workflowRunRepository.js";
import { chatRouter } from "./chat.routes.js";

interface InjectedResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  json: <T = unknown>() => T;
}

/**
 * Executes a full HTTP request through Express's middleware, router, auth,
 * rate limiter, and response serialization pipeline without binding a TCP port.
 */
function injectHttp(
  app: Express,
  opts: {
    method?: string;
    url: string;
    headers?: Record<string, string>;
    body?: unknown;
  }
): Promise<InjectedResponse> {
  return new Promise((resolve, reject) => {
    const rawBody =
      opts.body === undefined
        ? Buffer.alloc(0)
        : Buffer.from(
            typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body),
            "utf8"
          );

    const bodyChunks: Buffer[] = [];
    const socket = new Duplex({
      read() {},
      write(_chunk, _encoding, cb) {
        cb();
      },
    }) as unknown as Socket;
    Object.defineProperty(socket, "remoteAddress", { value: "127.0.0.1" });

    const req = new IncomingMessage(socket);
    req.method = opts.method ?? "GET";
    req.url = opts.url;
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(opts.headers ?? {})) {
      headers[k.toLowerCase()] = v;
    }
    if (rawBody.length > 0 && !headers["content-length"]) {
      headers["content-length"] = String(rawBody.length);
    }
    req.headers = headers;

    const res = new ServerResponse(req);
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      const text = Buffer.concat(bodyChunks).toString("utf8");
      resolve({
        status: res.statusCode,
        headers: res.getHeaders() as Record<string, string | string[] | undefined>,
        text,
        json: <T = unknown>() => JSON.parse(text) as T,
      });
    };

    res.write = ((
      chunk: unknown,
      encoding?: BufferEncoding | ((error?: Error | null) => void),
      cb?: (error?: Error | null) => void
    ) => {
      if (chunk !== undefined && chunk !== null) {
        bodyChunks.push(
          Buffer.isBuffer(chunk)
            ? chunk
            : Buffer.from(String(chunk), typeof encoding === "string" ? encoding : "utf8")
        );
      }
      if (typeof encoding === "function") encoding(null);
      else if (typeof cb === "function") cb(null);
      return true;
    }) as typeof res.write;

    res.end = ((chunk?: unknown, encoding?: BufferEncoding | (() => void), cb?: () => void) => {
      if (chunk !== undefined && chunk !== null && typeof chunk !== "function") {
        bodyChunks.push(
          Buffer.isBuffer(chunk)
            ? chunk
            : Buffer.from(String(chunk), typeof encoding === "string" ? encoding : "utf8")
        );
      }
      if (typeof chunk === "function") chunk();
      else if (typeof encoding === "function") encoding();
      else if (typeof cb === "function") cb();
      finish();
      return res;
    }) as typeof res.end;

    res.on("error", reject);

    app(req, res);

    setImmediate(() => {
      if (rawBody.length > 0) {
        req.push(rawBody);
      }
      req.push(null);
    });
  });
}

function createTestApp() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sara-wave34-http-"));
  const prevDbPath = process.env["CHAT_DB_PATH"];
  process.env["CHAT_DB_PATH"] = path.join(tmpDir, "chat.sqlite");
  closeChatDatabase();

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const testUser = req.header("x-test-user")?.trim();
    if (testUser) {
      req.principal = { uid: testUser, email: `${testUser}@example.test` };
    }
    next();
  });
  app.use("/api", chatRouter);

  return {
    app,
    cleanup() {
      closeChatDatabase();
      if (prevDbPath === undefined) {
        delete process.env["CHAT_DB_PATH"];
      } else {
        process.env["CHAT_DB_PATH"] = prevDbPath;
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

test("Wave 3 & 4 HTTP APIs enforce 401 auth, tenant isolation, Memory CRUD, Custom Workflows, Usage Budget hard cap, and Export/Import", async () => {
  const ctx = createTestApp();
  try {
    const asUser = (uid: string) => ({
      "content-type": "application/json",
      "x-test-user": uid,
    });

    // 1. Unauthenticated requests are rejected with 401 by requireSupabaseUser
    for (const endpoint of [
      "/api/chat/memories",
      "/api/chat/plugins/custom-workflows",
      "/api/chat/usage/summary",
      "/api/chat/data/export",
    ]) {
      const unauthRes = await injectHttp(ctx.app, { url: endpoint });
      assert.equal(unauthRes.status, 401, `Expected 401 on unauthenticated GET ${endpoint}`);
    }

    // 2. Memory Manager CRUD + Hybrid Search + Cross-Tenant IDOR Protection
    const createMemRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories",
      headers: asUser("user-alpha"),
      body: {
        content: "Sara-V4-BYOK uses strict domain boundaries and zero-commit agent discipline.",
        category: "project",
        tags: ["sara", "architecture"],
      },
    });
    assert.equal(createMemRes.status, 201);
    const createdMem = createMemRes.json<{
      memory: { id: string; content: string; category: string; tags: string[] };
    }>();
    assert.ok(createdMem.memory.id);
    assert.equal(createdMem.memory.category, "project");

    const searchMemRes = await injectHttp(ctx.app, {
      url: `/api/chat/memories?q=${encodeURIComponent("domain boundaries")}`,
      headers: asUser("user-alpha"),
    });
    assert.equal(searchMemRes.status, 200);
    const searchMem = searchMemRes.json<{ memories: Array<{ id: string }> }>();
    assert.equal(searchMem.memories.length, 1);
    assert.equal(searchMem.memories[0]?.id, createdMem.memory.id);

    // Tenant isolation: user-beta cannot see, update, or delete user-alpha's memory
    const betaListRes = await injectHttp(ctx.app, {
      url: "/api/chat/memories",
      headers: asUser("user-beta"),
    });
    assert.equal(betaListRes.status, 200);
    assert.equal(betaListRes.json<{ memories: unknown[] }>().memories.length, 0);

    const betaPatchRes = await injectHttp(ctx.app, {
      method: "PATCH",
      url: `/api/chat/memories/${createdMem.memory.id}`,
      headers: asUser("user-beta"),
      body: { content: "Hijacked content", category: "fact", tags: [] },
    });
    assert.equal(betaPatchRes.status, 404);

    const betaDelRes = await injectHttp(ctx.app, {
      method: "DELETE",
      url: `/api/chat/memories/${createdMem.memory.id}`,
      headers: asUser("user-beta"),
    });
    assert.equal(betaDelRes.status, 404);

    // Owner can update their own memory
    const alphaPatchRes = await injectHttp(ctx.app, {
      method: "PATCH",
      url: `/api/chat/memories/${createdMem.memory.id}`,
      headers: asUser("user-alpha"),
      body: {
        content:
          "Sara-V4-BYOK enforces strict domain boundaries, hybrid RRF memory, and BYOK spend caps.",
        category: "project",
        tags: ["sara", "architecture", "wave4"],
      },
    });
    assert.equal(alphaPatchRes.status, 200);

    // 3. Custom Multi-Step Plugin Workflows CRUD + Execution + Tenant Isolation
    const createWfRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/plugins/custom-workflows",
      headers: asUser("user-alpha"),
      body: {
        name: "Architecture Recall Brief",
        description: "Searches saved memories for a target topic and synthesizes findings.",
        steps: [
          {
            kind: "knowledge_search",
            title: "Search saved memories",
            queryTemplate: "{{target}} {{focus}}",
          },
          {
            kind: "synthesize",
            title: "Compile brief",
            queryTemplate: "Summarize architecture constraints for {{target}}",
          },
        ],
      },
    });
    assert.equal(createWfRes.status, 201);
    const createdWf = createWfRes.json<{
      workflow: { id: string; name: string; steps: unknown[] };
    }>();
    assert.ok(createdWf.workflow.id);
    assert.equal(createdWf.workflow.steps.length, 2);

    const runWfRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/custom-workflows/${createdWf.workflow.id}/run`,
      headers: asUser("user-alpha"),
      body: { target: "Sara-V4-BYOK", focus: "domain boundaries" },
    });
    assert.equal(runWfRes.status, 200);
    const runWfData = runWfRes.json<{
      workflowId: string;
      steps: Array<{
        kind: string;
        status: string;
        summary: string;
        data?: Array<{ snippet?: string }>;
      }>;
    }>();
    assert.equal(runWfData.workflowId, createdWf.workflow.id);
    assert.equal(runWfData.steps.length, 2);
    assert.equal(runWfData.steps[0]?.kind, "knowledge_search");
    assert.equal(runWfData.steps[0]?.status, "completed");
    assert.ok(
      (runWfData.steps[0]?.data ?? []).some((hit) => /hybrid RRF memory/i.test(hit.snippet ?? ""))
    );
    assert.equal(runWfData.steps[1]?.kind, "synthesize");
    assert.equal(runWfData.steps[1]?.status, "completed");

    // Tenant isolation: user-beta cannot run or delete user-alpha's custom workflow
    const betaRunWfRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/custom-workflows/${createdWf.workflow.id}/run`,
      headers: asUser("user-beta"),
      body: { target: "Sara-V4-BYOK" },
    });
    assert.equal(betaRunWfRes.status, 404);

    const betaDelWfRes = await injectHttp(ctx.app, {
      method: "DELETE",
      url: `/api/chat/plugins/custom-workflows/${createdWf.workflow.id}`,
      headers: asUser("user-beta"),
    });
    assert.equal(betaDelWfRes.status, 404);

    // 4. BYOK Usage Budget Analytics & Hard Cap Persistence
    const updateBudgetRes = await injectHttp(ctx.app, {
      method: "PUT",
      url: "/api/chat/usage/budget",
      headers: asUser("user-alpha"),
      body: {
        monthlyBudgetUsd: 15,
        alertThresholdPct: 75,
        hardCapEnabled: true,
      },
    });
    assert.equal(updateBudgetRes.status, 200);
    const updatedBudget = updateBudgetRes.json<{
      budget: { monthlyBudgetUsd: number; alertThresholdPct: number; hardCapEnabled: boolean };
    }>();
    assert.equal(updatedBudget.budget.monthlyBudgetUsd, 15);
    assert.equal(updatedBudget.budget.alertThresholdPct, 75);
    assert.equal(updatedBudget.budget.hardCapEnabled, true);

    const usageSummaryRes = await injectHttp(ctx.app, {
      url: "/api/chat/usage/summary?days=30",
      headers: asUser("user-alpha"),
    });
    assert.equal(usageSummaryRes.status, 200);
    const usageSummary = usageSummaryRes.json<{
      budget: { monthlyBudgetUsd: number; hardCapEnabled: boolean };
    }>();
    assert.equal(usageSummary.budget.monthlyBudgetUsd, 15);
    assert.equal(usageSummary.budget.hardCapEnabled, true);

    // 5. Portable Workspace Data Export (JSON + Markdown) & Import Round-Trip
    const exportJsonRes = await injectHttp(ctx.app, {
      url: "/api/chat/data/export?format=json",
      headers: asUser("user-alpha"),
    });
    assert.equal(exportJsonRes.status, 200);
    const backupPayload = exportJsonRes.json<{
      version: string;
      memories: Array<{ content: string; category: string; tags: string[] }>;
      customWorkflows: Array<{ name: string; description: string; steps: unknown[] }>;
      usageSummary: { budget: { monthlyBudgetUsd: number; hardCapEnabled: boolean } };
    }>();
    assert.equal(backupPayload.version, "1.0");
    assert.equal(backupPayload.memories.length, 1);
    assert.equal(backupPayload.customWorkflows.length, 1);
    assert.equal(backupPayload.usageSummary.budget.hardCapEnabled, true);

    const exportMdRes = await injectHttp(ctx.app, {
      url: "/api/chat/data/export?format=markdown",
      headers: asUser("user-alpha"),
    });
    assert.equal(exportMdRes.status, 200);
    assert.match(exportMdRes.text, /# Sara Workspace Backup/);
    assert.match(exportMdRes.text, /Architecture Recall Brief/);
    assert.match(exportMdRes.text, /hard cap: enabled/i);

    // Import into a brand-new user-gamma account
    const importRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/data/import",
      headers: asUser("user-gamma"),
      body: {
        memories: backupPayload.memories,
        customWorkflows: backupPayload.customWorkflows,
      },
    });
    assert.equal(importRes.status, 200);
    const importResult = importRes.json<{
      ok: boolean;
      importedMemories: number;
      importedWorkflows: number;
    }>();
    assert.equal(importResult.ok, true);
    assert.equal(importResult.importedMemories, 1);
    assert.equal(importResult.importedWorkflows, 1);

    const gammaMemoriesRes = await injectHttp(ctx.app, {
      url: "/api/chat/memories",
      headers: asUser("user-gamma"),
    });
    assert.equal(gammaMemoriesRes.json<{ memories: unknown[] }>().memories.length, 1);

    const gammaWfRes = await injectHttp(ctx.app, {
      url: "/api/chat/plugins/custom-workflows",
      headers: asUser("user-gamma"),
    });
    assert.equal(gammaWfRes.json<{ workflows: unknown[] }>().workflows.length, 1);

    // 6. Wave 5: Memory Auto-Capture Settings, Pinning, Budget Auto-Downgrade & Workflow Run History
    const unauthRunsRes = await injectHttp(ctx.app, { url: "/api/chat/plugins/workflow-runs" });
    assert.equal(unauthRunsRes.status, 401);
    const unauthMemSettingsRes = await injectHttp(ctx.app, {
      method: "PUT",
      url: "/api/chat/memories/settings",
      body: { autoCaptureEnabled: false },
    });
    assert.equal(unauthMemSettingsRes.status, 401);

    const toggleAutoRes = await injectHttp(ctx.app, {
      method: "PUT",
      url: "/api/chat/memories/settings",
      headers: asUser("user-alpha"),
      body: { autoCaptureEnabled: false },
    });
    assert.equal(toggleAutoRes.status, 200);
    assert.equal(
      toggleAutoRes.json<{ settings: { autoCaptureEnabled: boolean } }>().settings
        .autoCaptureEnabled,
      false
    );

    const pinRes = await injectHttp(ctx.app, {
      method: "PATCH",
      url: `/api/chat/memories/${createdMem.memory.id}`,
      headers: asUser("user-alpha"),
      body: { isPinned: true },
    });
    assert.equal(pinRes.status, 200);
    assert.equal(pinRes.json<{ memory: { isPinned: boolean } }>().memory.isPinned, true);

    const listWithSettingsRes = await injectHttp(ctx.app, {
      url: "/api/chat/memories",
      headers: asUser("user-alpha"),
    });
    assert.equal(listWithSettingsRes.status, 200);
    const listWithSettings = listWithSettingsRes.json<{
      memories: Array<{ id: string; isPinned: boolean }>;
      settings: { autoCaptureEnabled: boolean };
    }>();
    assert.equal(listWithSettings.settings.autoCaptureEnabled, false);
    assert.equal(listWithSettings.memories[0]?.isPinned, true);

    const downgradeBudgetRes = await injectHttp(ctx.app, {
      method: "PUT",
      url: "/api/chat/usage/budget",
      headers: asUser("user-alpha"),
      body: {
        monthlyBudgetUsd: 15,
        alertThresholdPct: 75,
        hardCapEnabled: true,
        autoDowngradeEnabled: true,
        fallbackModelId: "gemma-4-31b",
      },
    });
    assert.equal(downgradeBudgetRes.status, 200);
    const downgradeBudget = downgradeBudgetRes.json<{
      budget: { autoDowngradeEnabled: boolean; fallbackModelId: string | null };
    }>();
    assert.equal(downgradeBudget.budget.autoDowngradeEnabled, true);
    assert.equal(downgradeBudget.budget.fallbackModelId, "gemma-4-31b");

    // Durable workflow run history recorded from the earlier custom workflow run
    const runsRes = await injectHttp(ctx.app, {
      url: "/api/chat/plugins/workflow-runs",
      headers: asUser("user-alpha"),
    });
    assert.equal(runsRes.status, 200);
    const runsData = runsRes.json<{
      runs: Array<{ id: string; kind: string; trigger: string; status: string }>;
    }>();
    assert.equal(runsData.runs.length, 1);
    assert.equal(runsData.runs[0]?.kind, "custom");
    assert.equal(runsData.runs[0]?.trigger, "manual");
    assert.equal(runsData.runs[0]?.status, "completed");

    // Cross-tenant isolation on workflow run delete
    const betaDelRunRes = await injectHttp(ctx.app, {
      method: "DELETE",
      url: `/api/chat/plugins/workflow-runs/${runsData.runs[0]!.id}`,
      headers: asUser("user-beta"),
    });
    assert.equal(betaDelRunRes.status, 404);

    const alphaDelRunRes = await injectHttp(ctx.app, {
      method: "DELETE",
      url: `/api/chat/plugins/workflow-runs/${runsData.runs[0]!.id}`,
      headers: asUser("user-alpha"),
    });
    assert.equal(alphaDelRunRes.status, 200);

    // 7. Wave 6: Custom Workflow PATCH edit, Workflow Run Replay, Per-Conversation Cost, Conflict/Auto-Clear, & Full-Fidelity Export/Import
    const patchWfRes = await injectHttp(ctx.app, {
      method: "PATCH",
      url: `/api/chat/plugins/custom-workflows/${createdWf.workflow.id}`,
      headers: asUser("user-alpha"),
      body: {
        name: "Architecture Recall Brief v2",
        description: "Updated with step chaining.",
        steps: [
          {
            id: "mem_step",
            kind: "knowledge_search",
            title: "Search saved memories",
            queryTemplate: "{{target}} {{focus}}",
          },
          {
            id: "synth_step",
            kind: "synthesize",
            title: "Compile brief",
            queryTemplate: "Summarize {{prev_output}}",
          },
        ],
      },
    });
    assert.equal(patchWfRes.status, 200);
    assert.equal(
      patchWfRes.json<{ workflow: { name: string } }>().workflow.name,
      "Architecture Recall Brief v2"
    );

    const betaPatchWfRes = await injectHttp(ctx.app, {
      method: "PATCH",
      url: `/api/chat/plugins/custom-workflows/${createdWf.workflow.id}`,
      headers: asUser("user-beta"),
      body: { name: "Hijack" },
    });
    assert.equal(betaPatchWfRes.status, 404);

    // Run once more so we have an active runId to replay
    const runForReplayRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/custom-workflows/${createdWf.workflow.id}/run`,
      headers: asUser("user-alpha"),
      body: { target: "Sara-V4-BYOK" },
    });
    assert.equal(runForReplayRes.status, 200);
    const replaySourceRunId = runForReplayRes.json<{ runId: string }>().runId;
    assert.ok(replaySourceRunId);

    // Cross-tenant replay blocked
    const betaReplayRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/workflow-runs/${replaySourceRunId}/replay`,
      headers: asUser("user-beta"),
    });
    assert.equal(betaReplayRes.status, 404);

    const alphaReplayRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/workflow-runs/${replaySourceRunId}/replay`,
      headers: asUser("user-alpha"),
    });
    assert.equal(alphaReplayRes.status, 200);
    const replayed = alphaReplayRes.json<{ replayedFromRunId: string; runId: string }>();
    assert.equal(replayed.replayedFromRunId, replaySourceRunId);
    assert.notEqual(replayed.runId, replaySourceRunId);

    // Per-conversation cost endpoint
    const unauthConvUsageRes = await injectHttp(ctx.app, {
      url: "/api/chat/usage/conversations/conv-test",
    });
    assert.equal(unauthConvUsageRes.status, 401);
    const convUsageRes = await injectHttp(ctx.app, {
      url: "/api/chat/usage/conversations/conv-test",
      headers: asUser("user-alpha"),
    });
    assert.equal(convUsageRes.status, 200);
    assert.equal(convUsageRes.json<{ conversationId: string }>().conversationId, "conv-test");

    // Full-fidelity export/import preserving Wave 5 settings, pin state, auto-downgrade, and run history
    const fullExportRes = await injectHttp(ctx.app, {
      url: "/api/chat/data/export?format=json",
      headers: asUser("user-alpha"),
    });
    assert.equal(fullExportRes.status, 200);
    const fullBackup = fullExportRes.json<{
      memories: Array<{ isPinned: boolean }>;
      memorySettings: { autoCaptureEnabled: boolean };
      workflowRuns: Array<{ id: string }>;
      usageSummary: {
        budget: { autoDowngradeEnabled: boolean; fallbackModelId: string | null };
      };
    }>();
    assert.equal(fullBackup.memorySettings.autoCaptureEnabled, false);
    assert.ok(fullBackup.workflowRuns.length >= 2);
    assert.equal(fullBackup.usageSummary.budget.autoDowngradeEnabled, true);
    assert.equal(fullBackup.usageSummary.budget.fallbackModelId, "gemma-4-31b");

    const fullImportRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/data/import",
      headers: asUser("user-delta"),
      body: fullBackup,
    });
    assert.equal(fullImportRes.status, 200);
    const fullImportData = fullImportRes.json<{
      restoredSettings: boolean;
      restoredBudget: boolean;
    }>();
    assert.equal(fullImportData.restoredSettings, true);
    assert.equal(fullImportData.restoredBudget, true);

    const deltaMemRes = await injectHttp(ctx.app, {
      url: "/api/chat/memories",
      headers: asUser("user-delta"),
    });
    const deltaMem = deltaMemRes.json<{
      memories: Array<{ isPinned: boolean }>;
      settings: { autoCaptureEnabled: boolean };
    }>();
    assert.equal(deltaMem.settings.autoCaptureEnabled, false);
    assert.equal(deltaMem.memories[0]?.isPinned, true);

    const deltaClearAutoRes = await injectHttp(ctx.app, {
      method: "DELETE",
      url: "/api/chat/memories/auto",
      headers: asUser("user-delta"),
    });
    assert.equal(deltaClearAutoRes.status, 200);

    // 8. Wave 7: Memory Conflict Resolution API & Filtered/CSV Workflow Run Export
    const unauthResolveRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/resolve-conflict",
      body: { keepId: "mem_a", dropId: "mem_b" },
    });
    assert.equal(unauthResolveRes.status, 401);

    const conflictARes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories",
      headers: asUser("user-conflict"),
      body: {
        content: "Always use pnpm workspaces for TypeScript packages.",
        category: "preference",
        tags: ["pnpm"],
      },
    });
    const conflictBRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories",
      headers: asUser("user-conflict"),
      body: {
        content: "Never use pnpm workspaces for TypeScript packages.",
        category: "preference",
        tags: ["pnpm"],
      },
    });
    const memAId = conflictARes.json<{ memory: { id: string } }>().memory.id;
    const memBId = conflictBRes.json<{ memory: { id: string } }>().memory.id;

    const listConflictsRes = await injectHttp(ctx.app, {
      url: "/api/chat/memories",
      headers: asUser("user-conflict"),
    });
    assert.equal(
      listConflictsRes.json<{ conflicts: unknown[] }>().conflicts.length,
      1,
      "Expected 1 conflict detected"
    );

    // Cross-tenant conflict resolution blocked
    const betaResolveRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/resolve-conflict",
      headers: asUser("user-beta"),
      body: { keepId: memAId, dropId: memBId },
    });
    assert.equal(betaResolveRes.status, 404);

    const resolveRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/resolve-conflict",
      headers: asUser("user-conflict"),
      body: { keepId: memAId, dropId: memBId, pinKept: true },
    });
    assert.equal(resolveRes.status, 200);
    const resolvedBody = resolveRes.json<{
      resolved: boolean;
      remainingConflicts: unknown[];
    }>();
    assert.equal(resolvedBody.resolved, true);
    assert.equal(resolvedBody.remainingConflicts.length, 0);

    // Filtered workflow run history & CSV export
    const filteredRunsRes = await injectHttp(ctx.app, {
      url: "/api/chat/plugins/workflow-runs?status=completed&trigger=manual&kind=custom",
      headers: asUser("user-alpha"),
    });
    assert.equal(filteredRunsRes.status, 200);
    assert.ok(filteredRunsRes.json<{ runs: unknown[] }>().runs.length >= 2);

    const emptyFilterRes = await injectHttp(ctx.app, {
      url: "/api/chat/plugins/workflow-runs?status=error&kind=plugin",
      headers: asUser("user-alpha"),
    });
    assert.equal(emptyFilterRes.status, 200);
    assert.equal(emptyFilterRes.json<{ runs: unknown[] }>().runs.length, 0);

    const csvRunsRes = await injectHttp(ctx.app, {
      url: "/api/chat/plugins/workflow-runs?format=csv",
      headers: asUser("user-alpha"),
    });
    assert.equal(csvRunsRes.status, 200);
    assert.match(csvRunsRes.text, /^id,createdAt,kind,trigger,workflowName,/);
    assert.match(csvRunsRes.text, /Architecture Recall Brief v2/);

    // Owner cleanup: delete custom workflow & memory
    const alphaDelWfRes = await injectHttp(ctx.app, {
      method: "DELETE",
      url: `/api/chat/plugins/custom-workflows/${createdWf.workflow.id}`,
      headers: asUser("user-alpha"),
    });
    assert.equal(alphaDelWfRes.status, 200);

    const alphaDelMemRes = await injectHttp(ctx.app, {
      method: "DELETE",
      url: `/api/chat/memories/${createdMem.memory.id}`,
      headers: asUser("user-alpha"),
    });
    assert.equal(alphaDelMemRes.status, 200);
  } finally {
    ctx.cleanup();
  }
});

test("Wave 8 HTTP APIs: BYOK ledger CSV/JSON export, dry-run import preview, workflow clone, and zero-cost pre-flight validation", async () => {
  const ctx = createTestApp();
  try {
    const asUser = (uid: string) => ({
      "content-type": "application/json",
      "x-test-user": uid,
    });

    // 1. BYOK Ledger CSV & JSON Export
    await new UsageBudgetRepository().recordUsageEvent("user-w8", {
      source: "chat",
      providerId: "openai",
      modelId: "gpt-5.4",
      inputTokens: 1200,
      outputTokens: 450,
      conversationId: "conv-ledger-1",
    });

    const ledgerCsvRes = await injectHttp(ctx.app, {
      url: "/api/chat/usage/summary?days=30&format=csv",
      headers: asUser("user-w8"),
    });
    assert.equal(ledgerCsvRes.status, 200);
    assert.match(String(ledgerCsvRes.headers["content-type"] ?? ""), /text\/csv/);
    assert.match(
      String(ledgerCsvRes.headers["content-disposition"] ?? ""),
      /sara-byok-usage-ledger\.csv/
    );
    assert.match(ledgerCsvRes.text, /^id,createdAt,source,providerId,modelId,/);
    assert.match(ledgerCsvRes.text, /gpt-5\.4/);
    assert.match(ledgerCsvRes.text, /conv-ledger-1/);

    const ledgerJsonRes = await injectHttp(ctx.app, {
      url: "/api/chat/usage/summary?days=30&scope=events&download=1",
      headers: asUser("user-w8"),
    });
    assert.equal(ledgerJsonRes.status, 200);
    assert.match(
      String(ledgerJsonRes.headers["content-disposition"] ?? ""),
      /sara-byok-usage-ledger\.json/
    );
    const ledgerJson = ledgerJsonRes.json<{
      events: Array<{ modelId: string; conversationId: string | null }>;
    }>();
    assert.ok(ledgerJson.events.length >= 1);
    assert.equal(ledgerJson.events[0]?.modelId, "gpt-5.4");
    assert.equal(ledgerJson.events[0]?.conversationId, "conv-ledger-1");

    // 2. Seed a memory & chained workflow, export backup, and verify Dry-Run Import Preview
    await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories",
      headers: asUser("user-w8"),
      body: {
        content: "Prefer concise bulleted architecture summaries.",
        category: "preference",
        tags: ["style"],
      },
    });
    const wfCreateRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/plugins/custom-workflows",
      headers: asUser("user-w8"),
      body: {
        name: "Architecture Recall Brief",
        description: "Chained memory recall and synthesis.",
        steps: [
          {
            id: "mem_step",
            kind: "knowledge_search",
            title: "Search saved memories",
            queryTemplate: "{{target}} {{focus}}",
          },
          {
            id: "synth_step",
            kind: "synthesize",
            title: "Compile brief",
            queryTemplate: "Summarize {{prev_output}}",
          },
        ],
      },
    });
    assert.equal(wfCreateRes.status, 201);
    const createdWfId = wfCreateRes.json<{ workflow: { id: string } }>().workflow.id;

    const exportRes = await injectHttp(ctx.app, {
      url: "/api/chat/data/export?format=json",
      headers: asUser("user-w8"),
    });
    assert.equal(exportRes.status, 200);
    const fullBackup = exportRes.json<Record<string, unknown>>();

    // Dry-run import preview (fresh account -> zero mutations)
    const dryRunFreshRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/data/import",
      headers: asUser("user-dryrun"),
      body: { ...fullBackup, dryRun: true },
    });
    assert.equal(dryRunFreshRes.status, 200);
    const dryRunFresh = dryRunFreshRes.json<{
      ok: boolean;
      dryRun: boolean;
      preview: {
        memories: { total: number; toAdd: number; toUpdate: number; skipped: number };
        customWorkflows: { total: number; toAdd: number; toUpdate: number; skipped: number };
        willRestoreSettings: boolean;
        willRestoreBudget: boolean;
      };
    }>();
    assert.equal(dryRunFresh.dryRun, true);
    assert.equal(dryRunFresh.preview.memories.toAdd, 1);
    assert.equal(dryRunFresh.preview.memories.toUpdate, 0);
    assert.equal(dryRunFresh.preview.customWorkflows.toAdd, 1);
    assert.equal(dryRunFresh.preview.willRestoreSettings, true);
    assert.equal(dryRunFresh.preview.willRestoreBudget, true);

    const dryRunMemCheck = await injectHttp(ctx.app, {
      url: "/api/chat/memories",
      headers: asUser("user-dryrun"),
    });
    assert.equal(
      dryRunMemCheck.json<{ memories: unknown[] }>().memories.length,
      0,
      "Dry-run must not mutate memories"
    );
    const dryRunWfCheck = await injectHttp(ctx.app, {
      url: "/api/chat/plugins/custom-workflows",
      headers: asUser("user-dryrun"),
    });
    assert.equal(
      dryRunWfCheck.json<{ workflows: unknown[] }>().workflows.length,
      0,
      "Dry-run must not mutate custom workflows"
    );

    // Dry-run against owner (already has memory & workflow -> should report toUpdate)
    const dryRunExistingRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/data/import",
      headers: asUser("user-w8"),
      body: { ...fullBackup, dryRun: true },
    });
    assert.equal(dryRunExistingRes.status, 200);
    const dryRunExisting = dryRunExistingRes.json<{
      preview: { memories: { toUpdate: number }; customWorkflows: { toUpdate: number } };
    }>();
    assert.equal(dryRunExisting.preview.memories.toUpdate, 1);
    assert.equal(dryRunExisting.preview.customWorkflows.toUpdate, 1);

    // 3. One-click Custom Workflow Clone + Auth & Cross-Tenant Guard
    const unauthCloneRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/custom-workflows/${createdWfId}/clone`,
    });
    assert.equal(unauthCloneRes.status, 401);
    const betaCloneRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/custom-workflows/${createdWfId}/clone`,
      headers: asUser("user-beta"),
    });
    assert.equal(betaCloneRes.status, 404);
    const ownerCloneRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/custom-workflows/${createdWfId}/clone`,
      headers: asUser("user-w8"),
    });
    assert.equal(ownerCloneRes.status, 201);
    const clonedWf = ownerCloneRes.json<{
      workflow: { id: string; name: string; steps: unknown[] };
    }>();
    assert.notEqual(clonedWf.workflow.id, createdWfId);
    assert.match(clonedWf.workflow.name, /\(Copy\)$|Copy/);
    assert.equal(clonedWf.workflow.steps.length, 2);

    // 4. Zero-cost Pre-Flight Validation (valid workflow vs. broken template references)
    const unauthValRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/custom-workflows/${createdWfId}/validate`,
    });
    assert.equal(unauthValRes.status, 401);
    const betaValRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/custom-workflows/${createdWfId}/validate`,
      headers: asUser("user-beta"),
    });
    assert.equal(betaValRes.status, 404);

    const validValRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/custom-workflows/${createdWfId}/validate`,
      headers: asUser("user-w8"),
    });
    assert.equal(validValRes.status, 200);
    const validVal = validValRes.json<{
      valid: boolean;
      errors: string[];
      resolvedOrder: Array<{ id: string; dependsOn: string[] }>;
    }>();
    assert.equal(validVal.valid, true);
    assert.equal(validVal.errors.length, 0);
    assert.deepEqual(validVal.resolvedOrder[1]?.dependsOn, ["mem_step"]);

    const brokenWfRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/plugins/custom-workflows",
      headers: asUser("user-w8"),
      body: {
        name: "Broken Template Pipeline",
        description: "Intentional broken references for validator test.",
        steps: [
          {
            id: "s1",
            kind: "knowledge_search",
            title: "Bad first step",
            queryTemplate: "{{prev_output}} {{step.s2}}",
          },
          {
            id: "s2",
            kind: "synthesize",
            title: "Unknown step ref",
            queryTemplate: "Use {{step.step_99}}",
          },
        ],
      },
    });
    assert.equal(brokenWfRes.status, 201);
    const brokenWfId = brokenWfRes.json<{ workflow: { id: string } }>().workflow.id;

    const brokenValRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/custom-workflows/${brokenWfId}/validate`,
      headers: asUser("user-w8"),
    });
    assert.equal(brokenValRes.status, 200);
    const brokenVal = brokenValRes.json<{
      valid: boolean;
      errors: string[];
    }>();
    assert.equal(brokenVal.valid, false);
    assert.ok(
      brokenVal.errors.length >= 3,
      `Expected >= 3 validation errors, got ${brokenVal.errors.length}`
    );
    assert.ok(brokenVal.errors.some((e) => /prev_output/i.test(e)));
    assert.ok(brokenVal.errors.some((e) => /before it has executed/i.test(e)));
    assert.ok(brokenVal.errors.some((e) => /step_99/i.test(e)));
  } finally {
    ctx.cleanup();
  }
});

test("Wave 9: custom workflow JSON export/import round-trip, validation rejection, and usage forecast", async () => {
  const ctx = await createTestApp();
  try {
    const asUser = (uid: string) => ({
      "content-type": "application/json",
      "x-test-user": uid,
    });
    // 1. Create a custom workflow and export it as portable JSON
    const createRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/plugins/custom-workflows",
      headers: asUser("user-w9"),
      body: {
        name: "Release Readiness Audit",
        description: "Checks repo state and synthesizes release notes.",
        steps: [
          {
            id: "gather",
            kind: "knowledge_search",
            title: "Gather context",
            queryTemplate: "{{target}} release checklist",
          },
          {
            id: "summarize",
            kind: "synthesize",
            title: "Draft summary",
            queryTemplate: "Summarize {{step.gather}} for {{target}}",
          },
        ],
      },
    });
    assert.equal(createRes.status, 201);
    const createdId = createRes.json<{ workflow: { id: string } }>().workflow.id;

    const exportRes = await injectHttp(ctx.app, {
      method: "GET",
      url: `/api/chat/plugins/custom-workflows/${createdId}/export`,
      headers: asUser("user-w9"),
    });
    assert.equal(exportRes.status, 200);
    const exported = exportRes.json<{
      version: string;
      exportedAt: string;
      workflow: { name: string; description: string; steps: Array<{ id: string; kind: string }> };
    }>();
    assert.equal(exported.version, "1.0");
    assert.ok(exported.exportedAt);
    assert.equal(exported.workflow.name, "Release Readiness Audit");
    assert.equal(exported.workflow.steps.length, 2);

    // 2. Import the exported JSON payload into another account (portable sharing round-trip)
    const importRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/plugins/custom-workflows/import",
      headers: asUser("user-w9-import"),
      body: exported,
    });
    assert.equal(importRes.status, 201);
    const imported = importRes.json<{
      workflow: { id: string; name: string; steps: unknown[] };
      validation: { valid: boolean };
    }>();
    assert.ok(imported.workflow.id.length > 0);
    assert.equal(imported.workflow.name, "Release Readiness Audit");
    assert.equal(imported.workflow.steps.length, 2);
    assert.equal(imported.validation.valid, true);

    // 2b. Bundle import ({ workflows: [...] }) from Export All + trigger: "chat" passthrough
    const bulkBundleImportRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/plugins/custom-workflows/import",
      headers: asUser("user-w9-bundle"),
      body: {
        format: "sara-custom-workflows",
        version: 1,
        workflows: [
          exported.workflow,
          {
            name: "Secondary Digest",
            steps: [
              {
                id: "s1",
                kind: "synthesize",
                title: "Summarize",
                queryTemplate: "Summarize {{target}}",
              },
            ],
          },
        ],
      },
    });
    assert.equal(bulkBundleImportRes.status, 201);
    const bulkImported = bulkBundleImportRes.json<{
      importedCount: number;
      workflows: Array<{ id: string; name: string }>;
    }>();
    assert.equal(bulkImported.importedCount, 2);
    assert.equal(bulkImported.workflows.length, 2);

    const chatTriggeredRunRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/plugins/custom-workflows/${bulkImported.workflows[1]!.id}/run`,
      headers: asUser("user-w9-bundle"),
      body: { target: "Q4 Roadmap", trigger: "chat" },
    });
    assert.equal(chatTriggeredRunRes.status, 200, chatTriggeredRunRes.text);
    const chatTriggeredRunId = chatTriggeredRunRes.json<{ runId: string }>().runId;
    const bundleRunsRes = await injectHttp(ctx.app, {
      method: "GET",
      url: "/api/chat/plugins/workflow-runs?limit=5",
      headers: asUser("user-w9-bundle"),
    });
    assert.equal(bundleRunsRes.status, 200);
    const bundleRuns = bundleRunsRes.json<{
      runs: Array<{ id: string; trigger: string }>;
    }>().runs;
    assert.equal(bundleRuns.find((r) => r.id === chatTriggeredRunId)?.trigger, "chat");

    // 3. Reject invalid workflow template graph on import
    const badImportRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/plugins/custom-workflows/import",
      headers: asUser("user-w9"),
      body: {
        name: "Broken Import",
        steps: [
          {
            id: "s1",
            kind: "synthesize",
            title: "Invalid ref",
            queryTemplate: "Use {{prev_output}}",
          },
        ],
      },
    });
    assert.equal(badImportRes.status, 400);
    assert.match(badImportRes.json<{ error: string }>().error, /validation failed/i);

    // 4. Usage summary includes monthly burn-rate forecast object
    const usageRes = await injectHttp(ctx.app, {
      method: "GET",
      url: "/api/chat/usage/summary?days=30",
      headers: asUser("user-w9"),
    });
    assert.equal(usageRes.status, 200);
    const usageBody = usageRes.json<{
      forecast: {
        dailyBurnRateUsd: number;
        projectedMonthEndUsd: number;
        projectedPercentOfBudget: number;
        willExceedBudget: boolean;
        daysRemainingInMonth: number;
      };
    }>();
    assert.equal(typeof usageBody.forecast.dailyBurnRateUsd, "number");
    assert.equal(typeof usageBody.forecast.projectedMonthEndUsd, "number");
    assert.equal(typeof usageBody.forecast.projectedPercentOfBudget, "number");
    assert.equal(typeof usageBody.forecast.willExceedBudget, "boolean");
    assert.equal(typeof usageBody.forecast.daysRemainingInMonth, "number");
  } finally {
    ctx.cleanup();
  }
});

test("Wave 10: live memory prompt-injection preview ranks matches, includes pinned memories, and isolates tenants", async () => {
  const ctx = await createTestApp();
  try {
    const asUser = (uid: string) => ({
      "content-type": "application/json",
      "x-test-user": uid,
    });

    const m1 = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories",
      headers: asUser("user-w10"),
      body: {
        category: "preference",
        content: "Always use TypeScript strict mode and Prettier formatting.",
        tags: ["typescript"],
      },
    });
    assert.equal(m1.status, 201);
    const pinnedId = m1.json<{ memory: { id: string } }>().memory.id;

    // Pin m1
    const pinRes = await injectHttp(ctx.app, {
      method: "PATCH",
      url: `/api/chat/memories/${pinnedId}`,
      headers: asUser("user-w10"),
      body: { isPinned: true },
    });
    assert.equal(pinRes.status, 200);

    // Save a second domain-specific memory
    const m2 = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories",
      headers: asUser("user-w10"),
      body: {
        category: "project",
        content: "Deploying Kubernetes ingress with Traefik on staging cluster.",
        tags: ["k8s", "traefik"],
      },
    });
    assert.equal(m2.status, 201);

    // Query preview for Kubernetes -> matches m2 AND supplements pinned m1
    const previewRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/preview",
      headers: asUser("user-w10"),
      body: { query: "Kubernetes Traefik staging" },
    });
    assert.equal(previewRes.status, 200);
    const preview = previewRes.json<{
      matchedCount: number;
      totalMemories: number;
      injectedChars: number;
      maxChars: number;
      memories: Array<{ id: string; content: string }>;
      promptBlock: string;
    }>();
    assert.equal(preview.totalMemories, 2);
    assert.equal(preview.matchedCount, 2);
    assert.equal(preview.maxChars, 2000);
    assert.ok(preview.injectedChars > 0);
    assert.match(preview.promptBlock, /<user_memories scope="untrusted_memory">/);
    assert.match(preview.promptBlock, /Traefik/);
    assert.match(preview.promptBlock, /TypeScript strict mode/);

    // Tenant isolation: another user sees 0 memories
    const otherRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/preview",
      headers: asUser("user-w10-other"),
      body: { query: "Kubernetes" },
    });
    assert.equal(otherRes.status, 200);
    const otherPreview = otherRes.json<{ matchedCount: number; promptBlock: string }>();
    assert.equal(otherPreview.matchedCount, 0);
    assert.equal(otherPreview.promptBlock, "");
  } finally {
    ctx.cleanup();
  }
});

test("Wave 11: bulk memory actions and usage ledger retention pruning enforce validation and tenant isolation", async () => {
  const ctx = createTestApp();
  try {
    const asUser = (uid: string) => ({
      "content-type": "application/json",
      "x-test-user": uid,
    });

    // 1. Seed 3 memories for user-w11
    const ids: string[] = [];
    for (const text of [
      "Prefer dark themes in IDE.",
      "Use PostgreSQL for transactional data.",
      "Weekly standup is on Mondays.",
    ]) {
      const res = await injectHttp(ctx.app, {
        method: "POST",
        url: "/api/chat/memories",
        headers: asUser("user-w11"),
        body: { category: "general", content: text, tags: ["w11"] },
      });
      assert.equal(res.status, 201);
      ids.push(res.json<{ memory: { id: string } }>().memory.id);
    }

    // Validation: empty memoryIds or invalid action -> 400
    const badIdsRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/bulk",
      headers: asUser("user-w11"),
      body: { memoryIds: [], action: "pin" },
    });
    assert.equal(badIdsRes.status, 400);

    const badActionRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/bulk",
      headers: asUser("user-w11"),
      body: { memoryIds: ids, action: "explode" },
    });
    assert.equal(badActionRes.status, 400);

    // Cross-tenant isolation: another user cannot bulk-modify user-w11's memories
    const otherBulkRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/bulk",
      headers: asUser("user-w11-other"),
      body: { memoryIds: ids, action: "delete" },
    });
    assert.equal(otherBulkRes.status, 200);
    assert.equal(otherBulkRes.json<{ affectedCount: number }>().affectedCount, 0);

    // Bulk pin first two
    const pinRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/bulk",
      headers: asUser("user-w11"),
      body: { memoryIds: ids.slice(0, 2), action: "pin" },
    });
    assert.equal(pinRes.status, 200);
    assert.equal(pinRes.json<{ affectedCount: number }>().affectedCount, 2);

    // Bulk recategorize first two -> project
    const recatRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/bulk",
      headers: asUser("user-w11"),
      body: { memoryIds: ids.slice(0, 2), action: "recategorize", category: "project" },
    });
    assert.equal(recatRes.status, 200);
    assert.equal(recatRes.json<{ affectedCount: number }>().affectedCount, 2);

    // Bulk unpin first one
    const unpinRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/bulk",
      headers: asUser("user-w11"),
      body: { memoryIds: [ids[0]!], action: "unpin" },
    });
    assert.equal(unpinRes.status, 200);
    assert.equal(unpinRes.json<{ affectedCount: number }>().affectedCount, 1);

    // Bulk delete last two
    const delRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/bulk",
      headers: asUser("user-w11"),
      body: { memoryIds: ids.slice(1), action: "delete" },
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json<{ affectedCount: number }>().affectedCount, 2);

    const remainingRes = await injectHttp(ctx.app, {
      url: "/api/chat/memories",
      headers: asUser("user-w11"),
    });
    const remaining = remainingRes.json<{
      memories: Array<{ id: string; category: string; isPinned: boolean }>;
    }>();
    assert.equal(remaining.memories.length, 1);
    assert.equal(remaining.memories[0]?.id, ids[0]);
    assert.equal(remaining.memories[0]?.category, "project");
    assert.equal(remaining.memories[0]?.isPinned, false);

    // 2. Usage ledger retention pruning
    const usageRepo = new UsageBudgetRepository();
    const now = Date.now();
    await usageRepo.recordUsageEvent("user-w11", {
      source: "chat",
      providerId: "openai",
      modelId: "gpt-5.4",
      inputTokens: 500,
      outputTokens: 200,
      createdAt: now - 45 * 24 * 60 * 60 * 1000,
    });
    await usageRepo.recordUsageEvent("user-w11", {
      source: "chat",
      providerId: "openai",
      modelId: "gpt-5.4",
      inputTokens: 300,
      outputTokens: 100,
      createdAt: now - 2 * 24 * 60 * 60 * 1000,
    });
    await usageRepo.recordUsageEvent("user-w11-other", {
      source: "chat",
      providerId: "openai",
      modelId: "gpt-5.4",
      inputTokens: 100,
      outputTokens: 50,
      createdAt: now - 60 * 24 * 60 * 60 * 1000,
    });

    // Prune older than 30 days -> removes 45d event for user-w11, leaves 2d event and other user's event
    const prune30Res = await injectHttp(ctx.app, {
      method: "DELETE",
      url: "/api/chat/usage/events?olderThanDays=30",
      headers: asUser("user-w11"),
    });
    assert.equal(prune30Res.status, 200);
    assert.equal(prune30Res.json<{ deletedCount: number }>().deletedCount, 1);

    // Prune all (olderThanDays=0) -> removes remaining 1 event for user-w11
    const pruneAllRes = await injectHttp(ctx.app, {
      method: "DELETE",
      url: "/api/chat/usage/events?olderThanDays=0",
      headers: asUser("user-w11"),
    });
    assert.equal(pruneAllRes.status, 200);
    assert.equal(pruneAllRes.json<{ deletedCount: number }>().deletedCount, 1);

    // Other user's usage event is untouched
    const otherSummaryRes = await injectHttp(ctx.app, {
      url: "/api/chat/usage/summary?days=90",
      headers: asUser("user-w11-other"),
    });
    assert.equal(otherSummaryRes.status, 200);
    assert.equal(otherSummaryRes.json<{ totalRuns: number }>().totalRuns, 1);
  } finally {
    ctx.cleanup();
  }
});

test("Wave 12: workflow run search/pruning, duplicate memory merge & usage provider filter", async () => {
  const ctx = createTestApp();
  try {
    const asUser = (uid: string) => ({
      "content-type": "application/json",
      "x-test-user": uid,
    });
    const now = Date.now();
    // 1. Workflow run search & retention pruning with tenant isolation
    const runRepo = new WorkflowRunRepository();
    await runRepo.recordRun("user-w12", {
      kind: "custom",
      workflowId: "wf-1",
      workflowName: "Weekly Digest",
      trigger: "manual",
      target: "https://example.com/blog",
      status: "completed",
      stepsCompleted: 2,
      stepsTotal: 2,
      durationMs: 420,
      steps: [],
      createdAt: now - 100 * 24 * 60 * 60 * 1000,
    });
    await runRepo.recordRun("user-w12", {
      kind: "custom",
      workflowId: "wf-2",
      workflowName: "Competitor Audit",
      trigger: "scheduled",
      target: "https://acme.test/pricing",
      status: "error",
      stepsCompleted: 0,
      stepsTotal: 2,
      durationMs: 120,
      steps: [],
      error: "Timeout",
      createdAt: now - 2 * 24 * 60 * 60 * 1000,
    });
    await runRepo.recordRun("user-w12-other", {
      kind: "custom",
      workflowId: "wf-3",
      workflowName: "Competitor Audit",
      trigger: "manual",
      target: "https://other.test",
      status: "error",
      stepsCompleted: 0,
      stepsTotal: 1,
      durationMs: 90,
      steps: [],
      createdAt: now - 120 * 24 * 60 * 60 * 1000,
    });

    const searchRunRes = await injectHttp(ctx.app, {
      url: "/api/chat/plugins/workflow-runs?q=acme.test",
      headers: asUser("user-w12"),
    });
    assert.equal(searchRunRes.status, 200);
    const searchPayload = searchRunRes.json<{ runs: Array<{ workflowName: string }> }>();
    assert.equal(searchPayload.runs.length, 1);
    assert.equal(searchPayload.runs[0]?.workflowName, "Competitor Audit");

    const pruneOldRes = await injectHttp(ctx.app, {
      method: "DELETE",
      url: "/api/chat/plugins/workflow-runs?olderThanDays=90",
      headers: asUser("user-w12"),
    });
    assert.equal(pruneOldRes.status, 200);
    assert.equal(pruneOldRes.json<{ deletedCount: number }>().deletedCount, 1);

    const pruneErrRes = await injectHttp(ctx.app, {
      method: "DELETE",
      url: "/api/chat/plugins/workflow-runs?status=error",
      headers: asUser("user-w12"),
    });
    assert.equal(pruneErrRes.status, 200);
    assert.equal(pruneErrRes.json<{ deletedCount: number }>().deletedCount, 1);

    const otherRunsRes = await injectHttp(ctx.app, {
      url: "/api/chat/plugins/workflow-runs",
      headers: asUser("user-w12-other"),
    });
    assert.equal(otherRunsRes.status, 200);
    assert.equal(otherRunsRes.json<{ runs: unknown[] }>().runs.length, 1);

    // 2. Near-duplicate memory detection & merge (tags merged + pin preserved + tenant isolation)
    const memRepo = new UserMemoryRepository();
    const memA = await memRepo.save("user-w12", {
      content: "User prefers concise TypeScript examples with strict typing",
      category: "preference",
      tags: ["typescript"],
      isPinned: false,
    });
    const memB = await memRepo.save("user-w12", {
      content: "User prefers concise TypeScript examples using strict typing",
      category: "preference",
      tags: ["coding", "typescript"],
      isPinned: true,
    });
    const otherMem = await memRepo.save("user-w12-other", {
      content: "Other tenant secret memory",
      category: "preference",
    });

    const listMemRes = await injectHttp(ctx.app, {
      url: "/api/chat/memories",
      headers: asUser("user-w12"),
    });
    assert.equal(listMemRes.status, 200);
    const listMemPayload = listMemRes.json<{
      duplicates: Array<{ memoryAId: string; memoryBId: string; similarity: number }>;
    }>();
    assert.equal(listMemPayload.duplicates.length, 1);

    const crossTenantMerge = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/merge-duplicate",
      headers: asUser("user-w12"),
      body: { keepId: memA.id, dropId: otherMem.id },
    });
    assert.equal(crossTenantMerge.status, 404);

    const mergeRes = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/memories/merge-duplicate",
      headers: asUser("user-w12"),
      body: { keepId: memA.id, dropId: memB.id },
    });
    assert.equal(mergeRes.status, 200);
    const mergePayload = mergeRes.json<{
      merged: boolean;
      kept: { id: string; isPinned: boolean; tags: string[] };
      droppedId: string;
      remainingDuplicates: unknown[];
    }>();
    assert.equal(mergePayload.merged, true);
    assert.equal(mergePayload.kept.id, memA.id);
    assert.equal(mergePayload.kept.isPinned, true);
    assert.ok(mergePayload.kept.tags.includes("typescript"));
    assert.ok(mergePayload.kept.tags.includes("coding"));
    assert.equal(mergePayload.droppedId, memB.id);
    assert.equal(mergePayload.remainingDuplicates.length, 0);

    // 3. Usage summary & CSV ledger export filtered by provider
    const usageRepo = new UsageBudgetRepository();
    await usageRepo.recordUsageEvent("user-w12", {
      source: "chat",
      providerId: "openai",
      modelId: "gpt-5.4",
      inputTokens: 500,
      outputTokens: 200,
      createdAt: now - 1000,
    });
    await usageRepo.recordUsageEvent("user-w12", {
      source: "plugin",
      providerId: "anthropic",
      modelId: "claude-sonnet-4-5",
      inputTokens: 400,
      outputTokens: 150,
      createdAt: now - 500,
    });

    const filteredSummaryRes = await injectHttp(ctx.app, {
      url: "/api/chat/usage/summary?days=30&provider=anthropic",
      headers: asUser("user-w12"),
    });
    assert.equal(filteredSummaryRes.status, 200);
    const filteredSummary = filteredSummaryRes.json<{
      totalRuns: number;
      byModel: Array<{ providerId: string }>;
      bySource: Array<{ source: string; runs: number }>;
    }>();
    assert.equal(filteredSummary.totalRuns, 1);
    assert.equal(filteredSummary.byModel.length, 1);
    assert.equal(filteredSummary.byModel[0]?.providerId, "anthropic");
    assert.equal(filteredSummary.bySource[0]?.source, "plugin");

    const filteredCsvRes = await injectHttp(ctx.app, {
      url: "/api/chat/usage/summary?days=30&provider=openai&format=csv",
      headers: asUser("user-w12"),
    });
    assert.equal(filteredCsvRes.status, 200);
    assert.ok(filteredCsvRes.text.includes("openai"));
    assert.ok(!filteredCsvRes.text.includes("anthropic"));
  } finally {
    ctx.cleanup();
  }
});

test("Wave 13: workflow run stats, filtered memory export + restore undo, usage source filter + spend spikes", async () => {
  const ctx = createTestApp();
  try {
    const asUser = (uid: string) => ({
      "content-type": "application/json",
      "x-test-user": uid,
    });
    const now = Date.now();

    // 1. Custom workflow run telemetry stats
    const wfCreate = await injectHttp(ctx.app, {
      method: "POST",
      url: "/api/chat/plugins/custom-workflows",
      headers: asUser("user-w13"),
      body: {
        name: "Telemetry WF",
        description: "Measures stats",
        readOnly: true,
        steps: [{ id: "s1", title: "Search", kind: "web_search", queryTemplate: "{{target}}" }],
      },
    });
    assert.equal(wfCreate.status, 201);
    const wfId = wfCreate.json<{ workflow: { id: string } }>().workflow.id;

    const runRepo = new WorkflowRunRepository();
    await runRepo.recordRun("user-w13", {
      kind: "custom",
      workflowId: wfId,
      workflowName: "Telemetry WF",
      trigger: "manual",
      target: "https://a.test",
      status: "completed",
      stepsCompleted: 1,
      stepsTotal: 1,
      durationMs: 200,
      steps: [],
      createdAt: now - 5000,
    });
    await runRepo.recordRun("user-w13", {
      kind: "custom",
      workflowId: wfId,
      workflowName: "Telemetry WF",
      trigger: "scheduled",
      target: "https://b.test",
      status: "error",
      stepsCompleted: 0,
      stepsTotal: 1,
      durationMs: 400,
      steps: [],
      error: "Boom",
      createdAt: now - 1000,
    });

    const listWfRes = await injectHttp(ctx.app, {
      url: "/api/chat/plugins/custom-workflows",
      headers: asUser("user-w13"),
    });
    assert.equal(listWfRes.status, 200);
    const wfPayload = listWfRes.json<{
      workflows: Array<{
        id: string;
        runStats: {
          totalRuns: number;
          successRate: number;
          avgDurationMs: number;
          lastStatus: string;
        } | null;
      }>;
    }>();
    const matchWf = wfPayload.workflows.find((w) => w.id === wfId);
    assert.ok(matchWf?.runStats);
    assert.equal(matchWf.runStats.totalRuns, 2);
    assert.equal(matchWf.runStats.successRate, 50);
    assert.equal(matchWf.runStats.avgDurationMs, 300);
    assert.equal(matchWf.runStats.lastStatus, "error");

    // 2. Filtered memory export (Markdown/JSON) & soft-delete restore undo
    const memRepo = new UserMemoryRepository();
    const m1 = await memRepo.save("user-w13", {
      content: "Keep responses concise with bullet points",
      category: "preference",
      tags: ["style"],
      isPinned: true,
    });
    await memRepo.save("user-w13", {
      content: "Project uses React and Vite",
      category: "project",
      tags: ["frontend"],
      isPinned: false,
    });

    const filteredMdRes = await injectHttp(ctx.app, {
      url: "/api/chat/memories?format=markdown&category=preference&pinned=1&tag=style",
      headers: asUser("user-w13"),
    });
    assert.equal(filteredMdRes.status, 200);
    assert.ok(filteredMdRes.text.includes("Keep responses concise"));
    assert.ok(!filteredMdRes.text.includes("Project uses React"));

    const delRes = await injectHttp(ctx.app, {
      method: "DELETE",
      url: `/api/chat/memories/${m1.id}`,
      headers: asUser("user-w13"),
    });
    assert.equal(delRes.status, 200);

    // Tenant isolation: another user cannot restore user-w13's deleted memory
    const crossRestore = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/memories/${m1.id}/restore`,
      headers: asUser("user-w13-other"),
    });
    assert.equal(crossRestore.status, 404);

    const restoreRes = await injectHttp(ctx.app, {
      method: "POST",
      url: `/api/chat/memories/${m1.id}/restore`,
      headers: asUser("user-w13"),
    });
    assert.equal(restoreRes.status, 200);
    assert.equal(restoreRes.json<{ restored: boolean; memory: { id: string } }>().restored, true);
    assert.equal(restoreRes.json<{ restored: boolean; memory: { id: string } }>().memory.id, m1.id);

    // 3. Usage source filter & daily spend spike detection
    const usageRepo = new UsageBudgetRepository();
    await usageRepo.recordUsageEvent("user-w13", {
      source: "chat",
      providerId: "openai",
      modelId: "gpt-5.4",
      inputTokens: 1000,
      outputTokens: 500,
      createdAt: now - 3 * 24 * 60 * 60 * 1000,
    });
    await usageRepo.recordUsageEvent("user-w13", {
      source: "chat",
      providerId: "openai",
      modelId: "gpt-5.4",
      inputTokens: 1000,
      outputTokens: 500,
      createdAt: now - 2 * 24 * 60 * 60 * 1000,
    });
    await usageRepo.recordUsageEvent("user-w13", {
      source: "plugin",
      providerId: "openai",
      modelId: "gpt-5.4",
      inputTokens: 20000,
      outputTokens: 10000,
      createdAt: now - 1000,
    });

    const sourceRes = await injectHttp(ctx.app, {
      url: "/api/chat/usage/summary?days=30&source=plugin",
      headers: asUser("user-w13"),
    });
    assert.equal(sourceRes.status, 200);
    assert.equal(sourceRes.json<{ totalRuns: number }>().totalRuns, 1);

    const allRes = await injectHttp(ctx.app, {
      url: "/api/chat/usage/summary?days=30",
      headers: asUser("user-w13"),
    });
    assert.equal(allRes.status, 200);
    const allSummary = allRes.json<{
      spendSpikes: Array<{ date: string; multiplier: number }>;
    }>();
    assert.ok(allSummary.spendSpikes.length >= 1);
    assert.ok((allSummary.spendSpikes[0]?.multiplier ?? 0) >= 2);
  } finally {
    ctx.cleanup();
  }
});

test("Wave 14: bulk export all custom workflows & memory trash list/empty with tenant isolation", async () => {
  const ctx = createTestApp();
  try {
    const asUser = (uid: string) => ({
      "content-type": "application/json",
      "x-test-user": uid,
    });

    // 1. Bulk export all custom workflows
    const createWf = async (uid: string, name: string) => {
      const res = await injectHttp(ctx.app, {
        method: "POST",
        url: "/api/chat/plugins/custom-workflows",
        headers: asUser(uid),
        body: {
          name,
          description: `${name} desc`,
          readOnly: true,
          steps: [{ id: "s1", title: "Step 1", kind: "web_search", queryTemplate: "{{target}}" }],
        },
      });
      assert.equal(res.status, 201);
    };
    await createWf("user-w14", "WF Alpha");
    await createWf("user-w14", "WF Beta");
    await createWf("user-w14-other", "Other Tenant WF");

    const exportAllRes = await injectHttp(ctx.app, {
      url: "/api/chat/plugins/custom-workflows/export",
      headers: asUser("user-w14"),
    });
    assert.equal(exportAllRes.status, 200);
    const bundle = exportAllRes.json<{
      format: string;
      version: number;
      count: number;
      workflows: Array<{ name: string }>;
    }>();
    assert.equal(bundle.format, "sara-custom-workflows");
    assert.equal(bundle.version, 1);
    assert.equal(bundle.count, 2);
    assert.ok(!bundle.workflows.some((w) => w.name === "Other Tenant WF"));

    // 2. Memory trash list & empty with tenant isolation
    const memRepo = new UserMemoryRepository();
    const mA = await memRepo.save("user-w14", { content: "Deleted note A", category: "general" });
    const mB = await memRepo.save("user-w14-other", {
      content: "Other deleted B",
      category: "general",
    });
    assert.equal(await memRepo.delete("user-w14", mA.id), true);
    assert.equal(await memRepo.delete("user-w14-other", mB.id), true);

    const trashRes = await injectHttp(ctx.app, {
      url: "/api/chat/memories/trash",
      headers: asUser("user-w14"),
    });
    assert.equal(trashRes.status, 200);
    const trashPayload = trashRes.json<{ count: number; trash: Array<{ id: string }> }>();
    assert.equal(trashPayload.count, 1);
    assert.equal(trashPayload.trash[0]?.id, mA.id);

    const emptyRes = await injectHttp(ctx.app, {
      method: "DELETE",
      url: "/api/chat/memories/trash",
      headers: asUser("user-w14"),
    });
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.json<{ deletedCount: number }>().deletedCount, 1);

    const otherTrashRes = await injectHttp(ctx.app, {
      url: "/api/chat/memories/trash",
      headers: asUser("user-w14-other"),
    });
    assert.equal(otherTrashRes.status, 200);
    assert.equal(otherTrashRes.json<{ count: number }>().count, 1);
  } finally {
    ctx.cleanup();
  }
});
