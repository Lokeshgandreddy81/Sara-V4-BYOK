import assert from "node:assert/strict";
import test from "node:test";
import {
  isPiiRedactionHeaderEnabled,
  restoreProviderJsonResponse,
  tokenizeProviderRequest,
  transformProviderPayload,
} from "./providerPiiBoundary.js";
import { createEphemeralPiiVault } from "./streamingPiiDetokenizer.js";

test("isPiiRedactionHeaderEnabled parses truthy and falsy header values", () => {
  for (const value of ["1", "true", "YES", " on "])
    assert.equal(isPiiRedactionHeaderEnabled(value), true);
  for (const value of ["0", "false", "", undefined, null]) {
    assert.equal(isPiiRedactionHeaderEnabled(value), false);
  }
});

test("egress tokenizes user text but leaves signed, encoded and identifying fields byte-identical", () => {
  const vault = createEphemeralPiiVault();
  const thinking = {
    type: "thinking",
    thinking: "The learner's email is priya@example.in.",
    signature: "sig+9876543210/abc",
  };
  const image = {
    type: "image",
    source: { type: "base64", media_type: "image/png", data: "+9876543210/" },
  };
  const body = {
    model: "claude-sonnet-5.5",
    system: "Mentor: mentor@college.in",
    tools: [{ name: "memory_save", description: "e.g. someone@example.com" }],
    messages: [
      { role: "user", content: [{ type: "text", text: "Call 9876543210" }, image] },
      {
        role: "assistant",
        content: [thinking, { type: "tool_use", id: "toolu_1", input: { to: "priya@example.in" } }],
      },
      {
        role: "user",
        content: [{ type: "image_url", image_url: { url: "data:image/png;base64,9876543210" } }],
      },
      {
        role: "user",
        content: [{ type: "bedrock", image: { source: { bytes: "+9876543210/" } } }],
      },
    ],
  };

  const out = JSON.stringify(transformProviderPayload(body, vault.tokenize));

  assert.ok(!out.includes("mentor@college.in"));
  assert.ok(!out.includes("Call 9876543210"));
  assert.ok(out.includes('"to":"⟦SARA_PII:EMAIL_'));
  assert.ok(
    out.includes(JSON.stringify(thinking)),
    "signed thinking block must be replayed verbatim"
  );
  assert.ok(out.includes(JSON.stringify(image)), "base64 image data must not be rewritten");
  assert.ok(out.includes("data:image/png;base64,9876543210"));
  assert.ok(out.includes('"bytes":"+9876543210/"'));
  assert.ok(out.includes("e.g. someone@example.com"), "tool schemas are not user text");
});

test("egress tokenizes JSON-encoded tool arguments by value, so an escape cannot hide a number", () => {
  const vault = createEphemeralPiiVault();
  const args = JSON.stringify({ note: "line one\n9876543210" });
  const out = transformProviderPayload(
    { messages: [{ tool_calls: [{ function: { name: "save", arguments: args } }] }] },
    vault.tokenize
  ) as { messages: Array<{ tool_calls: Array<{ function: { arguments: string } }> }> };
  const sentArgs = out.messages[0]!.tool_calls[0]!.function.arguments;

  assert.ok(!sentArgs.includes("9876543210"), sentArgs);
  assert.deepEqual(JSON.parse(vault.detokenizeComplete(sentArgs)), {
    note: "line one\n9876543210",
  });
});

test("tokenizeProviderRequest reads non-string bodies and drops the streaming duplex flag", async () => {
  const vault = createEphemeralPiiVault();
  const init = {
    method: "POST",
    body: new TextEncoder().encode(
      JSON.stringify({ contents: [{ parts: [{ text: "Mail a@b.in" }] }] })
    ),
    duplex: "half",
  } as RequestInit & { duplex: string };

  const sent = await tokenizeProviderRequest(init, vault);

  assert.equal(typeof sent.body, "string");
  assert.ok(!(sent.body as string).includes("a@b.in"));
  assert.equal("duplex" in sent, false);
  assert.equal(sent.method, "POST");
});

test("restoreProviderJsonResponse restores JSON responses and passes streams through", async () => {
  const vault = createEphemeralPiiVault();
  const token = vault.tokenize("ops@vendor.in");
  const json = new Response(
    JSON.stringify({ content: [{ type: "tool_use", id: "t1", input: { to: token } }] }),
    { status: 200, headers: { "content-type": "application/json", "content-length": "999" } }
  );
  const restored = await restoreProviderJsonResponse(json, vault);
  assert.deepEqual(await restored.json(), {
    content: [{ type: "tool_use", id: "t1", input: { to: "ops@vendor.in" } }],
  });
  assert.equal(restored.headers.get("content-length"), null);

  const stream = new Response(`data: {"delta":"${token}"}\n\n`, {
    headers: { "content-type": "text/event-stream" },
  });
  assert.equal(await restoreProviderJsonResponse(stream, vault), stream);
});
