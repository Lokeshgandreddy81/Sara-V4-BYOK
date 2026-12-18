import assert from "node:assert/strict";
import test from "node:test";
import { isIntelligentUiAdaptiveEnabled } from "./intelligentUiAdaptiveGate.js";

const eligible = {
  flag: "true",
  userIds: "account-a",
  providers: "google",
  models: "google:gemini-3.8-flash",
  userId: "account-a",
  modelId: "gemini-3.8-flash",
};

test("adaptive UI prompting is enabled by default and honors kill-switch or explicit allowlists", () => {
  assert.equal(
    isIntelligentUiAdaptiveEnabled({
      flag: undefined,
      userIds: undefined,
      providers: undefined,
      models: undefined,
      userId: "account-a",
      modelId: "gemini-3.8-flash",
    }),
    true
  );
  assert.equal(isIntelligentUiAdaptiveEnabled({ ...eligible, flag: "false" }), false);
  assert.equal(isIntelligentUiAdaptiveEnabled({ ...eligible, flag: "0" }), false);
  assert.equal(isIntelligentUiAdaptiveEnabled({ ...eligible, userId: null }), false);
  assert.equal(isIntelligentUiAdaptiveEnabled({ ...eligible, userId: "account-b" }), false);
  assert.equal(isIntelligentUiAdaptiveEnabled({ ...eligible, providers: "openai" }), false);
  assert.equal(
    isIntelligentUiAdaptiveEnabled({ ...eligible, models: "google:gemini-3.5-flash" }),
    false
  );
  assert.equal(isIntelligentUiAdaptiveEnabled({ ...eligible, modelId: "unknown-model" }), false);
  assert.equal(
    isIntelligentUiAdaptiveEnabled({
      ...eligible,
      modelId: "claude-mythos-5.2",
      providers: "anthropic",
      models: "anthropic:claude-mythos-5.2",
    }),
    false
  );
});

test("adaptive UI prompting allows an explicitly listed user and exact provider:model", () => {
  assert.equal(isIntelligentUiAdaptiveEnabled(eligible), true);
  assert.equal(
    isIntelligentUiAdaptiveEnabled({ ...eligible, userIds: "*", userId: "account-b" }),
    true
  );
});

test("custom model routing requires an explicit known provider and its exact model key", () => {
  assert.equal(
    isIntelligentUiAdaptiveEnabled({
      ...eligible,
      modelId: "custom-model",
      customProvider: "openai",
      providers: "openai",
      models: "openai:custom-model",
    }),
    true
  );
  assert.equal(
    isIntelligentUiAdaptiveEnabled({
      ...eligible,
      modelId: "custom-model",
      customProvider: "unknown",
      providers: "unknown",
      models: "unknown:custom-model",
    }),
    false
  );
});

test("prompt mode defaults to progressive and only an explicit 'full' restores inline contracts", async () => {
  const { resolveIntelligentUiPromptMode } = await import("./intelligentUiAdaptiveGate.js");
  assert.equal(resolveIntelligentUiPromptMode(undefined), "progressive");
  assert.equal(resolveIntelligentUiPromptMode(""), "progressive");
  assert.equal(resolveIntelligentUiPromptMode("progressive"), "progressive");
  assert.equal(resolveIntelligentUiPromptMode("unexpected"), "progressive");
  assert.equal(resolveIntelligentUiPromptMode("full"), "full");
  assert.equal(resolveIntelligentUiPromptMode(" FULL "), "full");
});
