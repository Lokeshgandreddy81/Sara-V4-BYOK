import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { PROVIDER_CATALOG, type ScheduledTaskInput } from "@charan-interiors/contracts";
import {
  getProviderCredential,
  saveProviderCredential,
} from "../../credentials/application/credentialVault.js";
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
  process.env["OPENROUTER_FREE_API_KEY"] = "test-host-key";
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
