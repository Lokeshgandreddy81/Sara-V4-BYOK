import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PROVIDER_CATALOG } from "@charan-interiors/contracts";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import { resolveSubagentModel } from "./subagentPrimitives.js";

test("legacy Subagent and swarm workers default to the active provider's base URL", async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-provider-routing-"));
  const seenBaseUrls: string[] = [];
  const coordinator = createSubagentToolCoordinator({
    upstreamModelId: "gpt-6.2-astra",
    providerId: "openai",
    conversationId: "conv-provider-routing",
    apiKey: "sk-openai-test",
    sandboxBaseDir: base,
    baseSubagentTools: [],
    executeSandboxTool: async () => ({ content: "ok" }),
    runToolLoop: async ({ baseUrl }) => {
      seenBaseUrls.push(baseUrl);
      return { finalText: "Done." };
    },
  });
  try {
    const legacy = await coordinator.executeTool("Subagent", {
      role: "Reviewer",
      prompt: "Review the plan.",
    });
    assert.equal(legacy.isError, undefined);

    const swarm = await coordinator.executeTool("swarm", {
      action: "add",
      name: "routing-worker",
      brief: "Check routing.",
    });
    assert.equal(swarm.isError, undefined);
    await coordinator.waitForPendingWakeup();

    assert.ok(seenBaseUrls.length >= 2);
    for (const baseUrl of seenBaseUrls) {
      assert.equal(baseUrl, PROVIDER_CATALOG.openai.defaultBaseUrl);
    }
  } finally {
    await coordinator.dispose();
    await fs.rm(base, { recursive: true, force: true });
  }
});

test("SUBAGENT_MODEL_* overrides apply only when they target the parent's provider", () => {
  const env = { SUBAGENT_MODEL_FLASH: "gemini-3.8-flash" };

  // Google override must not reroute an Anthropic-only run to Google.
  const anthropic = resolveSubagentModel({
    tier: "flash",
    parentUpstreamModelId: "claude-sonnet-5-5",
    provider: "anthropic",
    env,
  });
  assert.equal(anthropic, "claude-haiku-5-5");

  // Same-provider override still applies and resolves to the upstream id.
  const google = resolveSubagentModel({
    tier: "flash",
    parentUpstreamModelId: "gemini-3.8-pro",
    provider: "google",
    env,
  });
  assert.equal(google, "gemini-3.8-flash");

  const anthropicOverride = resolveSubagentModel({
    tier: "pro",
    parentUpstreamModelId: "claude-haiku-5-5",
    provider: "anthropic",
    env: { SUBAGENT_MODEL_PRO: "claude-sonnet-5.5" },
  });
  assert.equal(anthropicOverride, "claude-sonnet-5-5");
});
