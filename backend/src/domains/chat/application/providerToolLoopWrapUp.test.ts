import assert from "node:assert/strict";
import test from "node:test";
import { ProviderHttpError } from "../providers/providerErrors.js";
import {
  aborted,
  isAnswerTurn,
  lastMessage,
  runScriptedLoop as run,
} from "./scriptedLoopFixture.js";
import { createRunPermissionCoordinator } from "./toolPermissionGate.js";

test("a run out of steps answers from what it has, without running more tools", async () => {
  const { result, requests, ran, shown } = await run(
    (params, turn) =>
      isAnswerTurn(params)
        ? { text: "Three files are fine. The rest are not checked." }
        : { text: `Now let me check file ${turn}.`, calls: 1 },
    { maxIterations: 3 }
  );

  assert.equal(result.finalText, "Three files are fine. The rest are not checked.");
  assert.ok(shown.endsWith("\n\nThree files are fine. The rest are not checked."));
  assert.equal(ran.length, 3);
  assert.equal(requests.length, 4);
  // The tools stay in the request, so the provider's cached prompt still matches.
  assert.deepEqual(requests[3]!.tools, requests[0]!.tools);
  assert.match(lastMessage(requests[3]!), /every step this run allows/);
});

test("a run that finishes on its last step is left alone", async () => {
  const { result, requests } = await run(
    (_params, turn) => (turn < 3 ? { calls: 1 } : { text: "All done." }),
    { maxIterations: 3 }
  );
  assert.equal(result.finalText, "All done.");
  assert.ok(!requests.some(isAnswerTurn));
});

test("a tool call made in place of the answer never runs, and the reader is told what happened", async () => {
  const { result, ran, shown } = await run(() => ({ text: "One more file.", calls: 1 }), {
    maxIterations: 2,
  });
  assert.equal(ran.length, 2);
  assert.match(result.finalText, /step limit/i);
  assert.ok(shown.endsWith(result.finalText), "the reader sees the notice, not only the remarks");
});

test("an answer that comes with a stray tool call still counts", async () => {
  const answer = "The first file is fine. ".repeat(20).trim();
  const { result, ran } = await run(
    (params) => (isAnswerTurn(params) ? { text: answer, calls: 1 } : { calls: 1 }),
    { maxIterations: 1 }
  );
  assert.equal(result.finalText, answer);
  assert.equal(ran.length, 1);
});

test("a provider that refuses to be told `none` is asked again without it", async () => {
  const { result, requests, ran } = await run(
    (params) => {
      if (isAnswerTurn(params)) {
        throw new ProviderHttpError(
          "Provider",
          new Response(null, { status: 400 }),
          "tool_choice 'none' is not supported"
        );
      }
      return /every step/.test(lastMessage(params)) ? { text: "Here it is." } : { calls: 1 };
    },
    { maxIterations: 1 }
  );
  assert.equal(result.finalText, "Here it is.");
  assert.equal(requests.length, 3);
  assert.equal(ran.length, 1);
});

test("a last answer cut off by the output limit is finished", async () => {
  const { result, shown } = await run(
    (params, turn) => {
      if (!isAnswerTurn(params)) return { calls: 1 };
      return turn === 2
        ? { text: "First half, ", stopReason: "max_tokens" }
        : { text: "and the rest." };
    },
    { maxIterations: 1 }
  );
  assert.equal(result.finalText, "First half, and the rest.");
  assert.equal(shown, "First half, and the rest.");
});

test("a run nearly out of budget stops working and answers", async () => {
  let spent = 0;
  const { result, ran } = await run(
    (params) => {
      spent += 1;
      return isAnswerTurn(params) ? { text: "Two files checked." } : { calls: 1 };
    },
    { isBudgetLow: () => spent >= 2 }
  );
  assert.equal(result.finalText, "Two files checked.");
  assert.equal(ran.length, 2);
});

test("a tool still running when time is up is stopped, even if it ignores being told to", async () => {
  const { result, requests } = await run(
    (params) => (isAnswerTurn(params) ? { text: "The check did not finish." } : { calls: 1 }),
    { stopWorkAt: Date.now() + 50, executeCustomTool: () => new Promise(() => {}) }
  );
  assert.equal(result.finalText, "The check did not finish.");
  assert.equal(result.toolTraces[0]!.isError, true);
  assert.match(result.toolTraces[0]!.output, /out of time.*may not have finished/i);
  assert.match(lastMessage(requests.at(-1)!), /out of time/);
});

test("an approval nobody gave in time is reported as that, and the tool does not run", async () => {
  const permissionCoordinator = createRunPermissionCoordinator({
    runId: "run-wrap-up",
    ownerId: "user",
    onAskPermission: () => undefined,
  });
  const { result, ran } = await run(
    (params) => (isAnswerTurn(params) ? { text: "I still need your approval." } : { calls: 1 }),
    {
      stopWorkAt: Date.now() + 50,
      permissionCoordinator: {
        ...permissionCoordinator,
        evaluateToolCall: (name, input, context) =>
          permissionCoordinator.evaluateToolCall(name, input, { ...context, alwaysAsk: true }),
      },
    }
  );
  permissionCoordinator.dispose();
  assert.equal(result.finalText, "I still need your approval.");
  assert.deepEqual(ran, []);
  assert.match(result.toolTraces[0]!.output, /before the user approved it/);
});

test("thinking that has shown nothing when time is up makes way for the answer", async () => {
  const { result, requests } = await run(
    async (params, turn) => {
      if (isAnswerTurn(params)) return { text: "Here is what I found." };
      if (turn === 1) return { calls: 1 };
      await aborted(params.signal);
      return { stopReason: "aborted" };
    },
    { stopWorkAt: Date.now() + 50 }
  );
  assert.equal(result.finalText, "Here is what I found.");
  assert.equal(requests.length, 3);
});

test("an answer already being written when time is up is not interrupted", async () => {
  const stopWorkAt = Date.now() + 50;
  const { result, requests } = await run(
    async (_params, turn) => {
      if (turn === 1) return { calls: 1 };
      await new Promise((resolve) => setTimeout(resolve, 0));
      return { text: "The full answer." };
    },
    {
      stopWorkAt,
      onDelta: () => {
        // Holds the reader's side of the stream until the deadline has passed.
        while (Date.now() <= stopWorkAt + 5);
      },
    }
  );
  assert.equal(result.finalText, "The full answer.");
  assert.ok(!requests.some(isAnswerTurn));
});

test("time running out while agents work ends the wait, and the run answers without them", async () => {
  const { result, requests } = await run(
    (params, turn) => {
      if (isAnswerTurn(params)) return { text: "One agent reported; one was stopped." };
      return turn === 1 ? { calls: 1 } : { text: "Waiting for the agents." };
    },
    {
      stopWorkAt: Date.now() + 50,
      hasPendingWork: () => true,
      waitForPendingWakeup: async (signal) => {
        await aborted(signal!);
        return null;
      },
    }
  );
  assert.equal(result.finalText, "One agent reported; one was stopped.");
  assert.match(lastMessage(requests.at(-1)!), /still working has been stopped/);
});

test("a plain answer that uses no tools has no deadline", async () => {
  const { result, requests } = await run(
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return { text: "Hello." };
    },
    { stopWorkAt: Date.now() - 1 }
  );
  assert.equal(result.finalText, "Hello.");
  assert.equal(requests.length, 1);
  assert.ok(!isAnswerTurn(requests[0]!));
});
