import assert from "node:assert/strict";
import test from "node:test";
import { runScriptedChat } from "../../../testSupport/scriptedChat.js";

const FILES = Array.from({ length: 10 }, (_, index) => ({
  name: `src/part${index}.ts`,
  // Longer than one screen, with the fact that matters in the middle.
  content: Array.from({ length: 300 }, (_line, line) =>
    line === 150
      ? `export const LIMIT_${index} = ${1000 + index};`
      : `// part ${index}, line ${line}`
  ).join("\n"),
}));

test("a chat that reads ten files still has all ten, whole, when it answers", async (context) => {
  const { requests } = await runScriptedChat(context, {
    message: "What limits does this project set?",
    payload: { swarmMode: "off" },
    files: Object.fromEntries(FILES.map((file) => [file.name, file.content])),
    reply: ({ turn }) =>
      turn < FILES.length
        ? { calls: [{ name: "Read", input: { path: FILES[turn]!.name } }] }
        : { text: "Each part sets one limit." },
  });
  assert.deepEqual(
    requests.at(-1)!.toolResults,
    FILES.map(({ content }) =>
      content
        .split("\n")
        .map((line, index) => `${index + 1}\t${line}`)
        .join("\n")
    )
  );
});

test("what a chat has already sent is sent again unchanged, so the provider can reuse it", async (context) => {
  const { requests } = await runScriptedChat(context, {
    payload: { swarmMode: "off" },
    files: Object.fromEntries(FILES.map((file) => [file.name, file.content])),
    reply: ({ turn }) =>
      turn < 5
        ? { calls: [{ name: "Read", input: { path: FILES[turn]!.name } }] }
        : { text: "Done." },
  });
  for (const [index, request] of requests.entries()) {
    const earlier = requests[index - 1]?.toolResults ?? [];
    assert.deepEqual(request.toolResults.slice(0, earlier.length), earlier);
    assert.deepEqual(request.body["system"], requests[0]!.body["system"]);
    assert.deepEqual(request.tools, requests[0]!.tools);
  }
});
