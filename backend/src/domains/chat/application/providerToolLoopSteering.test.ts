import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";
import { injectActiveRunSteering, registerActiveChatRun } from "./activeRunSteering.js";
import { aborted, isAnswerTurn, lastMessage, runScriptedLoop } from "./scriptedLoopFixture.js";

/** A running chat, and its user who can send it messages. */
function startChat(context: TestContext) {
  const run = { runId: `run-${randomUUID()}`, ownerId: "user-1" };
  const { steering, unregister } = registerActiveChatRun(run);
  context.after(unregister);
  return {
    steering,
    send: (note: string) => assert.equal(injectActiveRunSteering({ ...run, note }), "injected"),
  };
}

test("a message sent while a tool runs is read at the next step", async (context) => {
  const { steering, send } = startChat(context);
  const read: string[] = [];
  const { requests } = await runScriptedLoop(
    (_params, turn) => (turn === 1 ? { calls: 1 } : { text: "Done, in French." }),
    {
      ...steering,
      onSteeringRead: (notes) => read.push(...notes),
      executeCustomTool: () => {
        send("Answer in French.");
        send("Keep it short.");
        return { content: "contents" };
      },
    }
  );
  assert.equal(requests.length, 2);
  assert.match(lastMessage(requests[1]!), /Answer in French\..*Keep it short\./);
  assert.deepEqual(read, ["Answer in French.", "Keep it short."]);
});

test("a message sent while the answer is written is answered in the same run", async (context) => {
  const { steering, send } = startChat(context);
  const { requests, shown } = await runScriptedLoop((_params, turn) => {
    if (turn > 1) return { text: "The second file is fine too." };
    send("And the second file?");
    return { text: "The first file is fine." };
  }, steering);
  assert.equal(shown, "The first file is fine.\n\nThe second file is fine too.");
  assert.equal(requests.length, 2);
  // The model sees what it already told the user.
  assert.match(JSON.stringify(requests[1]!.messages), /The first file is fine\..*second file\?/);
});

test("a message gives a run that used up its steps as many again", async (context) => {
  const { steering, send } = startChat(context);
  const { result, ran } = await runScriptedLoop(
    (params, turn) => {
      if (!isAnswerTurn(params)) return { calls: 1 };
      if (turn > 3) return { text: "All four are fine." };
      send("Check the other files as well.");
      return { text: "Two files are fine." };
    },
    { ...steering, maxIterations: 2 }
  );
  assert.equal(ran.length, 4);
  assert.equal(result.finalText, "All four are fine.");
});

test("a message is answered while agents work, and their report still arrives", async (context) => {
  const { steering, send } = startChat(context);
  let waits = 0;
  const { shown } = await runScriptedLoop(
    (params, turn) => {
      if (turn === 1) return { calls: 1 };
      if (turn === 2) return { text: "The reviewer is on it." };
      return { text: /How far/.test(lastMessage(params)) ? "Half way." : "Nothing was found." };
    },
    {
      ...steering,
      waitForPendingWakeup: async (signal) => {
        waits += 1;
        if (waits === 1) {
          setImmediate(() => send("How far are you?"));
          await aborted(signal!);
        }
        return waits === 2 ? ["Report: nothing found."] : null;
      },
    }
  );
  assert.equal(shown, "The reviewer is on it.\n\nHalf way.\n\nNothing was found.");
});

test("a run that is out of time leaves a message for the next one", async (context) => {
  const { steering, send } = startChat(context);
  const { result } = await runScriptedLoop(
    (params) => {
      if (!isAnswerTurn(params)) return { calls: 1 };
      send("One more thing.");
      return { text: "This is what I have." };
    },
    {
      ...steering,
      stopWorkAt: Date.now() + 20,
      executeCustomTool: async () => {
        await setTimeout(30);
        return { content: "contents" };
      },
    }
  );
  assert.equal(result.finalText, "This is what I have.");
  assert.deepEqual(steering.consumeSteeringNotes(), ["One more thing."]);
});

test("an answer that was cut off is finished before a message is read", async (context) => {
  const { steering, send } = startChat(context);
  const { shown, requests } = await runScriptedLoop((_params, turn) => {
    if (turn === 1) {
      send("Shorter, please.");
      return { text: "Rafts flo", stopReason: "max_tokens" };
    }
    return { text: turn === 2 ? "at on water." : "They float." };
  }, steering);
  assert.equal(shown, "Rafts float on water.\n\nThey float.");
  assert.doesNotMatch(JSON.stringify(requests[1]!.messages), /Shorter, please/);
});
