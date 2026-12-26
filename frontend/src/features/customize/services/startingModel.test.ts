import assert from "node:assert/strict";
import test from "node:test";
import { loadModelCatalog, MODEL_REGISTRY } from "@charan-interiors/contracts";
import { BALANCED_MODELS, FREE_MODEL, pickStartingModel } from "./startingModel.js";

const keysFor =
  (...providers: string[]) =>
  (id: string) =>
    providers.includes(id.includes("/") ? id.split("/")[0]! : MODEL_REGISTRY[id]!.provider);

test("a chat starts with a model that the user can use", () => {
  assert.equal(pickStartingModel(null, keysFor("anthropic")), "claude-sonnet-5.5");
  assert.equal(pickStartingModel(null, keysFor("groq")), "groq/openai/gpt-oss-120b");
  // Free models run on an OpenRouter key, listed as "custom".
  assert.equal(pickStartingModel(null, keysFor("anthropic", "custom")), FREE_MODEL);
});

test("the last choice wins as long as its key is there", () => {
  assert.equal(
    pickStartingModel("claude-opus-5.5", keysFor("anthropic", "custom")),
    "claude-opus-5.5"
  );
  assert.equal(pickStartingModel("claude-opus-5.5", keysFor("openai")), "gpt-6.2-sol");
  // Before the keys are known, the choice stays in view.
  assert.equal(
    pickStartingModel("claude-opus-5.5", () => false),
    "claude-opus-5.5"
  );
  assert.equal(
    pickStartingModel(null, () => false),
    FREE_MODEL
  );
});

test("every starting model exists, chats and uses tools, one for each provider", async () => {
  await loadModelCatalog();
  const models = [FREE_MODEL, ...BALANCED_MODELS].map((id) => MODEL_REGISTRY[id] ?? { id });
  for (const model of models) {
    assert.ok("isChatModel" in model && model.isChatModel && model.supportsTools, model.id);
  }
  const providers = models.map((model) => ("provider" in model ? model.provider : ""));
  assert.equal(new Set(providers).size, providers.length);
});
