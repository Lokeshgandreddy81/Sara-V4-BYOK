import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { PROVIDER_CATALOG, type ScheduledTaskInput } from "@charan-interiors/contracts";
import {
  getProviderCredential,
  saveProviderCredential,
} from "../../credentials/application/credentialVault.js";
import { saveInstalledPlugins } from "../../credentials/application/connectorVault.js";
import { closeChatDatabase } from "../../../platform/database/chatDatabase.js";
import { resetDatabaseClientForTests } from "../../../platform/database/databaseClient.js";
import { ScheduledTaskService } from "./scheduledTaskService.js";

const openRouter = PROVIDER_CATALOG.openrouter.defaultBaseUrl;
const otherEndpoint = "https://gateway.example.com/v1";
const taskInput: ScheduledTaskInput = {
  title: "Daily digest",
  prompt: "Summarize the updates",
  icon: "⏱️",
  frequency: "daily",
  time: "09:00",
  timezone: "UTC",
  isActive: false,
  model: "openrouter/openai/gpt-oss-120b",
  effort: "Medium",
  notifications: "Failed runs only",
  startInNewChat: false,
};

const originalEnv = { ...process.env };
test.beforeEach(() => {
  delete process.env["DATABASE_URL"];
  process.env["CHAT_DB_PATH"] = ":memory:";
  process.env["BYOK_ENCRYPTION_KEY"] = randomBytes(32).toString("base64");
});

test.afterEach(() => {
  resetDatabaseClientForTests();
  closeChatDatabase();
  process.env = { ...originalEnv };
});

for (const [provider, sibling, model] of [
  ["openrouter", "custom", taskInput.model],
  ["custom", "openrouter", "openrouter-nemotron-3.5-lightning-free"],
] as const) {
  test(`scheduled ${provider} runs borrow an eligible ${sibling} credential without copying it`, async () => {
    const userId = "schedule-owner";
    const apiKey = "test-saved-openrouter-key";
    await saveProviderCredential(userId, sibling, { apiKey, baseUrl: openRouter + "/" });
    const service = new ScheduledTaskService(undefined, undefined, async (payload, options) => {
      assert.equal(payload.model, model);
      assert.equal(options?.injectedApiKey, apiKey);
      assert.equal(options?.injectedBaseUrl, openRouter);
      return {
        content: "Done.",
        thinkingTime: "1s",
        stepTitle: "Complete",
        stepDescription: "",
        thoughtDetails: [],
        modelUsed: model,
        providerUsed: provider,
      };
    });
    const task = await service.create(userId, { ...taskInput, model, apiKey }, openRouter);
    await assert.rejects(service.runNow(userId, task.id, { baseUrl: otherEndpoint }), /Customize/);
    const run = await service.runNow(userId, task.id);
    assert.ok(run);
    assert.equal(await service.executeNext(), true);
    assert.equal((await service.getRun(userId, run.id))?.status, "succeeded");
    assert.equal(await getProviderCredential(userId, provider), null);

    // Validate again when the worker picks up a queued run, even if the key was eligible earlier.
    const queued = await service.runNow(userId, task.id);
    assert.ok(queued);
    await saveProviderCredential(userId, sibling, { apiKey, baseUrl: otherEndpoint });
    await assert.rejects(service.runNow(userId, task.id), /MISSING_API_KEY/);
    assert.equal(await service.executeNext(), true);
    assert.match((await service.getRun(userId, queued.id))?.error ?? "", /Connect your/);
    assert.equal(await getProviderCredential(userId, provider), null);

    await saveProviderCredential(userId, sibling, { apiKey });
    await saveProviderCredential(userId, provider, { apiKey: "", baseUrl: otherEndpoint });
    await assert.rejects(service.runNow(userId, task.id), /MISSING_API_KEY/);
    await saveProviderCredential(userId, provider, { apiKey: "test-own-key" });
    await assert.rejects(service.runNow(userId, task.id, { apiKey }), /Customize/);
  });
}

test("scheduled runs follow the owner's installed plugins and get no connector tools", async () => {
  const userId = "plugin-owner";
  await saveProviderCredential(userId, "openrouter", { apiKey: "test-saved-openrouter-key" });
  await saveInstalledPlugins(userId, ["executive-brief"]);
  const seen: Array<Record<string, unknown> | undefined> = [];
  const service = new ScheduledTaskService(undefined, undefined, async (_payload, options) => {
    seen.push(options as Record<string, unknown> | undefined);
    return {
      content: "Done.",
      thinkingTime: "1s",
      stepTitle: "Complete",
      stepDescription: "",
      thoughtDetails: [],
      modelUsed: taskInput.model,
      providerUsed: "openrouter",
    };
  });
  const task = await service.create(userId, taskInput);
  await service.runNow(userId, task.id);
  assert.equal(await service.executeNext(), true);
  assert.match(
    String(seen[0]?.["pluginInstructions"]),
    /## Installed plugins[\s\S]*Executive brief/i
  );
  // The run has no connector tools, so the guidance tells the model not to pretend it used them.
  assert.match(String(seen[0]?.["pluginInstructions"]), /never present data as looked up/);
  assert.equal(seen[0]?.["mcpServers"], undefined);
  assert.equal(seen[0]?.["webSearchFn"], undefined);

  // Another owner's plugins never leak into this run.
  await saveInstalledPlugins(userId, []);
  await saveInstalledPlugins("someone-else", ["deep-researcher"]);
  await service.runNow(userId, task.id);
  assert.equal(await service.executeNext(), true);
  assert.equal(seen[1]?.["pluginInstructions"], undefined);
});
