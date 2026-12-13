import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PROVIDER_CATALOG } from "@charan-interiors/contracts";
import { createSubagentToolCoordinator } from "./subagentExecutor.js";
import { resolveSubagentModel } from "./subagentPrimitives.js";
import { createBuiltinSubagentToolkit, generateImageWithGemini } from "./subagentBuiltinTypes.js";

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

const PNG_BASE64 = Buffer.from("fake-png-bytes").toString("base64");

test("image generation never falls back to the host GEMINI_API_KEY", async (t) => {
  let fetchCalls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    fetchCalls += 1;
    return new Response("{}");
  });
  const originalHostKey = process.env["GEMINI_API_KEY"];
  process.env["GEMINI_API_KEY"] = "AIzaHostOwnedKeyMustNotBeUsed";
  try {
    await assert.rejects(
      generateImageWithGemini({ prompt: "a cat", signal: new AbortController().signal }),
      /requires your Google Gemini API key/
    );
    assert.equal(fetchCalls, 0);
  } finally {
    if (originalHostKey === undefined) delete process.env["GEMINI_API_KEY"];
    else process.env["GEMINI_API_KEY"] = originalHostKey;
  }
});

test("image generation calls the validated BYOK Google endpoint through fetchProvider", async (t) => {
  const calls: Array<{ url: string; key: string | null; body: Record<string, unknown> }> = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      key: new Headers(init?.headers).get("x-goog-api-key"),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    return new Response(
      JSON.stringify({ predictions: [{ bytesBase64Encoded: PNG_BASE64, mimeType: "image/png" }] }),
      { headers: { "Content-Type": "application/json" } }
    );
  });

  const image = await generateImageWithGemini({
    prompt: "a lighthouse",
    aspectRatio: "16:9",
    signal: new AbortController().signal,
    apiKey: " AIzaUserByokKey ",
    baseUrl: "https://1.1.1.1/google/v1beta/",
  });
  assert.equal(Buffer.from(image.bytes).toString(), "fake-png-bytes");
  assert.equal(calls.length, 1);
  assert.equal(
    calls[0]!.url,
    "https://1.1.1.1/google/v1beta/models/imagen-3.0-generate-002:predict"
  );
  assert.equal(calls[0]!.key, "AIzaUserByokKey");
  assert.deepEqual(calls[0]!.body["instances"], [{ prompt: "a lighthouse" }]);

  await assert.rejects(
    generateImageWithGemini({
      prompt: "x",
      signal: new AbortController().signal,
      apiKey: "AIzaUserByokKey",
      baseUrl: "http://example.com/v1beta",
    }),
    /HTTPS/
  );
  assert.equal(calls.length, 1);
});

test("generate_image tool uses the run's Google BYOK credential", async (t) => {
  const workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "subagent-image-"));
  const keys: Array<string | null> = [];
  t.mock.method(globalThis, "fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    keys.push(new Headers(init?.headers).get("x-goog-api-key"));
    return new Response(JSON.stringify({ predictions: [{ bytesBase64Encoded: PNG_BASE64 }] }), {
      headers: { "Content-Type": "application/json" },
    });
  });
  const toolkit = createBuiltinSubagentToolkit({
    authorizedToolNames: ["generate_image"],
    conversationId: "conv-image",
    workspaceDir,
    googleImageCredential: { apiKey: "AIzaRunCredential", baseUrl: "https://1.1.1.1/v1beta" },
  });
  try {
    const result = await toolkit.execute(
      "generate_image",
      { prompt: "a map", filename: "map.png" },
      new AbortController().signal
    );
    assert.equal(result?.isError, undefined);
    assert.deepEqual(keys, ["AIzaRunCredential"]);
  } finally {
    await toolkit.dispose();
    await fs.rm(workspaceDir, { recursive: true, force: true });
  }
});
