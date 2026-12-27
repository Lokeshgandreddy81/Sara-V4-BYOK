import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { runScriptedChat } from "../../../testSupport/scriptedChat.js";
import { aborted, runScriptedLoop } from "./scriptedLoopFixture.js";

/** Lets a model call these tools in one step. Tells how they started and what ran side by side. */
async function runTogether(...names: string[]) {
  const started: string[] = [];
  const sideBySide: string[] = [];
  const running = new Set<string>();
  await runScriptedLoop(
    (_params, turn) =>
      turn === 1 ? { calls: names.map((name) => ({ name, input: {} })) } : { text: "Done." },
    {
      tools: names.map((name) => ({ name, inputSchema: { type: "object" } })),
      maxConcurrentTools: names.length,
      executeCustomTool: async (name) => {
        started.push(name);
        sideBySide.push(...[...running].map((other) => `${other} + ${name}`));
        running.add(name);
        await sleep(5);
        running.delete(name);
        return { content: "ok" };
      },
    }
  );
  return { started, sideBySide };
}

test("calls that use the same files run in the order in which the model made them", async () => {
  const names = ["Read", "Grep", "Write", "Edit", "Bash", "invoke_subagent", "read_file"];
  const { started, sideBySide } = await runTogether(...names);
  assert.deepEqual(started, names);
  assert.deepEqual(sideBySide, ["Read + Grep", "Bash + invoke_subagent"]);
});

test("a call that uses no files waits for nothing", async () => {
  const { sideBySide } = await runTogether("Write", "web_search");
  assert.deepEqual(sideBySide, ["Write + web_search"]);
});

test("a page is open before anything on it is clicked", async () => {
  const names = ["browser_navigate", "browser_click", "browser_snapshot"];
  const { started, sideBySide } = await runTogether(...names);
  assert.deepEqual(started, names);
  assert.deepEqual(sideBySide, []);
});

test("once the user stops, a running tool hears it and a waiting one never starts", async () => {
  const stop = new AbortController();
  const events: string[] = [];
  const calls = ["Write", "Bash"].map((name) => ({ name, input: {} }));
  const loop = runScriptedLoop(() => ({ calls }), {
    tools: calls.map(({ name }) => ({ name, inputSchema: { type: "object" } })),
    signal: stop.signal,
    executeCustomTool: async (name, _input, signal) => {
      events.push(`${name} starts`);
      // By then the model has long finished its turn.
      setTimeout(() => stop.abort(), 20);
      await Promise.race([aborted(signal!), sleep(1_000, undefined, { ref: false })]);
      events.push(`${name} ${signal!.aborted ? "is stopped" : "runs on"}`);
      return { content: "ended" };
    },
  });
  await assert.rejects(loop);
  assert.deepEqual(events, ["Write starts", "Write is stopped"]);
});

test("several edits of one file in one step are all kept", async (context) => {
  const words = ["one", "two", "three", "four", "five"];
  const { requests } = await runScriptedChat(context, {
    options: { permissionMode: "auto" },
    files: { "list.txt": words.join(" ") },
    reply: ({ turn }) => {
      if (turn > 1) return { text: "Done." };
      if (turn === 1) return { calls: [{ name: "Read", input: { path: "list.txt" } }] };
      return {
        calls: words.map((word) => ({
          name: "Edit",
          input: { path: "list.txt", oldString: word, newString: word.toUpperCase() },
        })),
      };
    },
  });
  assert.match(requests.at(-1)!.toolResults.at(-1)!, /ONE TWO THREE FOUR FIVE/);
});
