import assert from "node:assert/strict";
import test from "node:test";
import { CURATED_MODEL_IDS, getChatModels, loadModelCatalog } from "./browser.js";

test("browser catalog starts curated and preserves curated entries on concurrent loads", async () => {
  const initial = getChatModels();
  assert.ok(initial.length > 0);
  assert.ok(initial.every((model) => CURATED_MODEL_IDS.includes(model.id)));
  await Promise.all([loadModelCatalog(), loadModelCatalog()]);
  const full = getChatModels();
  assert.ok(full.length > initial.length);
  for (const model of initial) assert.ok(full.includes(model));
});
