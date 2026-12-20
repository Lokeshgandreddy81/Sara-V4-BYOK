import assert from "node:assert/strict";
import test from "node:test";
import { LOCAL_MODEL_PRESETS } from "../services/localModelClient";
import {
  LOCAL_MODEL_STORAGE_KEY,
  applyLocalModelPreset,
  createDefaultLocalModelConfig,
  loadLocalModelConfig,
  resolveActiveLocalModelEndpoint,
  sanitizeLocalModelConfig,
  saveLocalModelConfig,
  type StorageLike,
} from "./localModelStorage";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test("createDefaultLocalModelConfig returns disabled Ollama loopback preset", () => {
  const config = createDefaultLocalModelConfig();
  assert.equal(config.enabled, false);
  assert.equal(config.presetId, "ollama-local");
  assert.equal(config.baseUrl, LOCAL_MODEL_PRESETS["ollama-local"].baseUrl);
  assert.equal(config.model, LOCAL_MODEL_PRESETS["ollama-local"].defaultModel);
  assert.deepEqual(config.discoveredModels, []);
});

test("sanitizeLocalModelConfig falls back to preset URL when non-loopback host is supplied", () => {
  const remoteUrl = new URL(LOCAL_MODEL_PRESETS["ollama-local"].baseUrl);
  remoteUrl.hostname = "example.com";

  const sanitized = sanitizeLocalModelConfig({
    enabled: true,
    presetId: "lmstudio-local",
    baseUrl: remoteUrl.toString(),
    model: "qwen2.5-coder:7b",
    discoveredModels: ["qwen2.5-coder:7b", "qwen2.5-coder:7b", "", "  llama3.2  "],
  });

  assert.equal(sanitized.enabled, true);
  assert.equal(sanitized.presetId, "lmstudio-local");
  assert.equal(sanitized.baseUrl, LOCAL_MODEL_PRESETS["lmstudio-local"].baseUrl);
  assert.equal(sanitized.model, "qwen2.5-coder:7b");
  assert.deepEqual(sanitized.discoveredModels, ["qwen2.5-coder:7b", "llama3.2"]);
});

test("applyLocalModelPreset preserves enabled flag and switches baseUrl/defaultModel", () => {
  const initial = {
    ...createDefaultLocalModelConfig("ollama-local"),
    enabled: true,
    discoveredModels: ["llama3.2"],
  };
  const switched = applyLocalModelPreset(initial, "lmstudio-local");
  assert.equal(switched.enabled, true);
  assert.equal(switched.presetId, "lmstudio-local");
  assert.equal(switched.baseUrl, LOCAL_MODEL_PRESETS["lmstudio-local"].baseUrl);
  assert.equal(switched.model, LOCAL_MODEL_PRESETS["lmstudio-local"].defaultModel);
  assert.deepEqual(switched.discoveredModels, []);
});

test("saveLocalModelConfig and loadLocalModelConfig round-trip cleanly", () => {
  const storage = createMemoryStorage();
  const customUrl = new URL(LOCAL_MODEL_PRESETS["ollama-local"].baseUrl);
  customUrl.port = "11435";

  saveLocalModelConfig(
    {
      enabled: true,
      presetId: "ollama-local",
      baseUrl: customUrl.toString(),
      model: "deepseek-r1:8b",
      discoveredModels: ["deepseek-r1:8b", "llama3.2"],
    },
    storage,
  );

  assert.ok(storage.getItem(LOCAL_MODEL_STORAGE_KEY));
  const loaded = loadLocalModelConfig(storage);
  assert.equal(loaded.enabled, true);
  assert.equal(loaded.baseUrl, customUrl.toString());
  assert.equal(loaded.model, "deepseek-r1:8b");
  assert.deepEqual(loaded.discoveredModels, ["deepseek-r1:8b", "llama3.2"]);
});

test("loadLocalModelConfig handles corrupted JSON gracefully", () => {
  const storage = createMemoryStorage();
  storage.setItem(LOCAL_MODEL_STORAGE_KEY, "{not-valid-json");
  const loaded = loadLocalModelConfig(storage);
  assert.deepEqual(loaded, createDefaultLocalModelConfig());
});

test("resolveActiveLocalModelEndpoint validates loopback URL and non-empty model", () => {
  const valid = resolveActiveLocalModelEndpoint(createDefaultLocalModelConfig());
  assert.equal(valid.isValid, true);

  const missingModel = resolveActiveLocalModelEndpoint({
    ...createDefaultLocalModelConfig(),
    model: "   ",
  });
  assert.equal(missingModel.isValid, false);
});

test("upsertLocalConversation and loadLocalConversations persist local chat history", async () => {
  const { loadLocalConversations, upsertLocalConversation } = await import(
    "./localModelStorage.ts"
  );
  const storage = createMemoryStorage();
  upsertLocalConversation(
    {
      id: "local:conv-1",
      title: "Ollama test",
      model: "llama3.2",
      updatedAt: 1000,
      messages: [
        { id: "m1", role: "user", content: "Hi", timestamp: "10:00" },
        { id: "m2", role: "assistant", content: "Hello!", timestamp: "10:00", model: "llama3.2" },
      ],
    },
    storage,
  );
  const loaded = loadLocalConversations(storage);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0]?.id, "local:conv-1");
  assert.equal(loaded[0]?.messages.length, 2);
});
