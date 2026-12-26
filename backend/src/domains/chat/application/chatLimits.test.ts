import assert from "node:assert/strict";
import test from "node:test";
import { runScriptedChat, type ScriptedRequest } from "../../../testSupport/scriptedChat.js";

const mustAnswer = ({ body }: ScriptedRequest) =>
  (body["tool_choice"] as { type?: string } | undefined)?.type === "none";

const isSpecialist = ({ body }: ScriptedRequest) =>
  JSON.stringify(body["system"]).includes("Assigned Role");

/** Reads one more file each turn until it is asked for its answer. */
const neverDone = (request: ScriptedRequest) =>
  mustAnswer(request)
    ? { text: "Here is what I found so far." }
    : { text: "One more.", calls: [{ name: "Read", input: { path: `part${request.turn}.ts` } }] };

test("a chat that runs out of steps ends with an answer", async (context) => {
  const { result, requests } = await runScriptedChat(context, {
    payload: { swarmMode: "off" },
    reply: neverDone,
  });
  assert.equal(result.content, "Here is what I found so far.");
  assert.equal(requests.length, 21);
});

test("/goal works through twice as many steps", async (context) => {
  const { result, requests } = await runScriptedChat(context, {
    payload: { swarmMode: "off", goalMode: true },
    reply: neverDone,
  });
  assert.equal(result.content, "Here is what I found so far.");
  assert.equal(requests.length, 41);
});

test("a chat that runs out of time stops its command and answers", async (context) => {
  const startedAt = Date.now();
  const { result, requests } = await runScriptedChat(context, {
    payload: { swarmMode: "off" },
    options: { budgetMs: 3_000, permissionMode: "auto" },
    reply: (request) =>
      mustAnswer(request)
        ? { text: "The command was still running, so its result is missing." }
        : { calls: [{ name: "Bash", input: { command: "sleep 20" } }] },
  });
  assert.equal(result.content, "The command was still running, so its result is missing.");
  assert.equal(requests.length, 2);
  assert.ok(Date.now() - startedAt < 5_000);
});

test("a specialist out of steps still reports, and the lead gets the report", async (context) => {
  const { result, requests } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    options: { permissionMode: "auto" },
    reply: (request) => {
      if (isSpecialist(request)) {
        return mustAnswer(request)
          ? { text: "Report: the first notes are empty." }
          : { calls: [{ name: "list_scratch", input: { prefix: `notes-${request.turn}` } }] };
      }
      return request.turn === 0
        ? {
            calls: [
              {
                name: "invoke_subagent",
                input: { TypeName: "self", Role: "Reviewer", Prompt: "Review every note." },
              },
            ],
          }
        : JSON.stringify(request.body["messages"]).includes("Report: the first notes are empty.")
          ? { text: "The reviewer found the first notes empty." }
          : { text: "Waiting for the reviewer." };
    },
  });
  assert.match(result.content, /The reviewer found the first notes empty\./);
  assert.equal(requests.filter(isSpecialist).length, 21, "20 steps and the report");
});
