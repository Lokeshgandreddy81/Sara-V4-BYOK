import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_EMBEDDING_DIMENSIONS, embedTexts } from "./embeddingClient.js";

test("embedTexts supports OpenRouter openai/text-embedding-3-small with 1536 dims and L2 normalization", async () => {
  let capturedUrl = "";
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  const vector = Array.from({ length: DEFAULT_EMBEDDING_DIMENSIONS }, (_, i) =>
    i === 0 ? 3 : i === 1 ? 4 : 0
  );

  const result = await embedTexts(["hello world"], {
    provider: "openrouter",
    apiKey: "sk-or-test-key",
    fetchImpl: async (url, init) => {
      capturedUrl = url;
      capturedHeaders = (init.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
      return new Response(JSON.stringify({ data: [{ index: 0, embedding: vector }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  });

  assert.equal(capturedUrl, "https://openrouter.ai/api/v1/embeddings");
  assert.equal(capturedHeaders["Authorization"], "Bearer sk-or-test-key");
  assert.equal(capturedHeaders["HTTP-Referer"], "https://tosara.in");
  assert.equal(capturedBody["model"], "openai/text-embedding-3-small");
  assert.equal(capturedBody["dimensions"], 1536);
  assert.equal(result.model, "openai/text-embedding-3-small");
  assert.equal(result.vectors.length, 1);
  assert.ok(Math.abs(result.vectors[0]![0]! - 0.6) < 1e-6);
  assert.ok(Math.abs(result.vectors[0]![1]! - 0.8) < 1e-6);
});
