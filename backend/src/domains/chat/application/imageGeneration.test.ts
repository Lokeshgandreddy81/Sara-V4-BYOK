import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { runWithProviderPiiVault } from "../../../platform/privacy/providerPiiBoundary.js";
import type { ToolImage } from "../../../platform/sandbox/toolImage.js";
import { askModeOptions, runScriptedChat } from "../../../testSupport/scriptedChat.js";
import {
  executeGenerateImage,
  findImageCredential,
  generateImage,
  type ImageCredential,
} from "./imageGeneration.js";
import { createBuiltinSubagentToolkit } from "./subagentBuiltinTypes.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString("base64");
const PHOTO: ToolImage = { mimeType: "image/jpeg", base64Data: "/9j/AAAA" };
const GOOGLE: ImageCredential = {
  provider: "google",
  apiKey: "AIzaUserKey",
  baseUrl: "https://1.1.1.1/v1beta/",
};
const OPENAI: ImageCredential = {
  provider: "openai",
  apiKey: "sk-user-key",
  baseUrl: "https://1.1.1.1/v1",
};
const signal = new AbortController().signal;

/** Stands in for the provider, and keeps what it was sent. */
function useProvider(t: TestContext, reply: (url: string) => Response) {
  const calls: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({
      url,
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    return reply(url);
  });
  return calls;
}

const madeByGoogle = () =>
  Response.json({
    steps: [
      { type: "thought" },
      {
        type: "model_output",
        content: [
          { type: "text", text: "Here it is." },
          { type: "image", mime_type: "image/jpeg", data: "/9j/BBBB" },
        ],
      },
    ],
  });
const madeByOpenAi = () => Response.json({ data: [{ b64_json: PNG }] });

test("pictures are made with a key of the user only, never with one of the host", async (t) => {
  const calls = useProvider(t, madeByGoogle);
  process.env["GEMINI_API_KEY"] = "AIzaHostOwnedKeyMustNotBeUsed";
  t.after(() => delete process.env["GEMINI_API_KEY"]);
  assert.equal(findImageCredential([{ provider: "anthropic", apiKey: "sk-ant" }]), undefined);
  assert.equal(findImageCredential([{ provider: "google", apiKey: " " }]), undefined);
  await assert.rejects(
    generateImage({ prompt: "a cat", credential: undefined, signal }),
    /user's own Google or OpenAI key/
  );
  await assert.rejects(
    generateImage({
      prompt: "a cat",
      credential: { ...GOOGLE, baseUrl: "http://example.com/v1beta" },
      signal,
    }),
    /HTTPS/
  );
  assert.equal(calls.length, 0);

  const found = findImageCredential([{ provider: "anthropic", apiKey: "sk-ant" }, OPENAI, GOOGLE]);
  assert.deepEqual(found, OPENAI);
});

test("Google makes a picture and changes one", async (t) => {
  const calls = useProvider(t, madeByGoogle);
  const image = await generateImage({
    prompt: "Make the lamp blue.",
    aspectRatio: "16:9",
    sources: [PHOTO],
    credential: GOOGLE,
    signal,
  });
  assert.deepEqual(image, { mimeType: "image/jpeg", base64Data: "/9j/BBBB" });
  assert.equal(calls[0]!.url, "https://1.1.1.1/v1beta/interactions");
  assert.equal(calls[0]!.headers.get("x-goog-api-key"), "AIzaUserKey");
  assert.deepEqual(calls[0]!.body["input"], [
    { type: "text", text: "Make the lamp blue." },
    { type: "image", mime_type: "image/jpeg", data: "/9j/AAAA" },
  ]);
  assert.deepEqual(calls[0]!.body["response_format"], { type: "image", aspect_ratio: "16:9" });
  assert.equal(calls[0]!.body["store"], false);
});

test("OpenAI makes a picture and changes one", async (t) => {
  const calls = useProvider(t, madeByOpenAi);
  const make = (sources: ToolImage[]) =>
    generateImage({ prompt: "A lamp", aspectRatio: "3:4", sources, credential: OPENAI, signal });
  assert.deepEqual(await make([]), { mimeType: "image/png", base64Data: PNG });
  await make([PHOTO]);
  assert.deepEqual(
    calls.map(({ url }) => url),
    ["https://1.1.1.1/v1/images/generations", "https://1.1.1.1/v1/images/edits"]
  );
  assert.equal(calls[0]!.headers.get("authorization"), "Bearer sk-user-key");
  assert.equal(calls[0]!.body["size"], "1024x1536");
  assert.deepEqual(calls[1]!.body["images"], [{ image_url: "data:image/jpeg;base64,/9j/AAAA" }]);
});

test("a refusal says why, without repeating what the provider wrote", async (t) => {
  useProvider(t, () => new Response("secret details of the request", { status: 403 }));
  await assert.rejects(generateImage({ prompt: "x", credential: OPENAI, signal }), (error) => {
    assert.match(String(error), /key may not make pictures \(openai, status 403\)/);
    assert.doesNotMatch(String(error), /secret details/);
    return true;
  });
});

test("a picture is not sent while personal details are redacted, unless the user agreed", async (t) => {
  const calls = useProvider(t, madeByOpenAi);
  const change = () =>
    generateImage({ prompt: "Brighter", sources: [PHOTO], credential: OPENAI, signal });
  const vault = {
    tokenize: (text: string) => text,
    detokenizeComplete: (text: string) => text,
  } as unknown as Parameters<typeof runWithProviderPiiVault>[0];
  await assert.rejects(runWithProviderPiiVault(vault, change), /being redacted/);
  assert.equal(calls.length, 0);
  await runWithProviderPiiVault(vault, change, { allowUnredactedImages: true });
  assert.equal(calls.length, 1);
});

test("a picture is saved in the workspace under a name that fits, and nowhere else", async (t) => {
  const calls = useProvider(t, madeByGoogle);
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "make-picture-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const workspaceDir = path.join(base, "workspace");
  const context = {
    credential: GOOGLE,
    workspaceDir,
    attached: [PHOTO],
    readFile: async () => ({ content: "Not a picture" }),
    signal,
  };
  const made = await executeGenerateImage(
    { prompt: "a lamp", filename: "art/lamp.png", sources: ["attachment-1"] },
    context
  );
  assert.equal(made.isError, undefined, made.content);
  assert.equal("filePath" in made && made.filePath, "art/lamp.jpg");
  assert.equal(
    (await fs.readFile(path.join(workspaceDir, "art/lamp.jpg"))).toString("base64"),
    "/9j/BBBB"
  );
  for (const input of [
    { prompt: "a lamp", filename: "../lamp.png" },
    { prompt: "a lamp", filename: "/mnt/skills/lamp.png" },
    { prompt: "a lamp", sources: ["notes.txt"] },
    { prompt: "a lamp", sources: ["attachment-2"] },
    { prompt: " " },
  ]) {
    assert.equal((await executeGenerateImage(input, context)).isError, true, JSON.stringify(input));
  }
  assert.equal(calls.length, 1, "nothing is paid for before the request is known to be fine");
  assert.deepEqual(await fs.readdir(base), ["workspace"]);
});

test("an agent that may make pictures uses the key of the run", async (t) => {
  const calls = useProvider(t, madeByOpenAi);
  const workspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "agent-picture-"));
  t.after(() => fs.rm(workspaceDir, { recursive: true, force: true }));
  const toolkit = createBuiltinSubagentToolkit({
    authorizedToolNames: ["generate_image"],
    conversationId: "conv-image",
    workspaceDir,
    imageCredential: OPENAI,
  });
  t.after(() => toolkit.dispose());
  const result = await toolkit.execute(
    "generate_image",
    { prompt: "a map", filename: "map.png" },
    signal
  );
  assert.equal(result?.isError, undefined, result?.content);
  assert.equal(calls[0]!.headers.get("authorization"), "Bearer sk-user-key");
  assert.equal((await fs.readFile(path.join(workspaceDir, "map.png"))).toString("base64"), PNG);
});

test("the lead is offered pictures only with a key for them", async (context) => {
  const withoutKey = await runScriptedChat(context, { reply: () => ({ text: "Hi." }) });
  assert.ok(!withoutKey.requests[0]!.tools.includes("generate_image"));

  const { asked, options } = askModeOptions("run-picture", { approved: true });
  const { requests } = await runScriptedChat(context, {
    message: "Draw a lamp.",
    options: { ...options, crossProviderFallbacks: [OPENAI] },
    reply: ({ toolResults }) =>
      toolResults.length === 0
        ? { calls: [{ name: "generate_image", input: { prompt: "a lamp" } }] }
        : { text: "Done." },
  });
  assert.ok(requests[0]!.tools.includes("generate_image"));
  assert.equal(asked.length, 1, "the user is asked before money is spent");
  // The stand-in for the providers knows only Claude, so the request itself fails.
  assert.match(requests[1]!.toolResults[0]!, /\(openai, status 404\)/);
});
