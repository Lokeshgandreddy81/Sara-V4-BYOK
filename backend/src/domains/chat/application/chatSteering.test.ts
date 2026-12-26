import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";
import type { ChatProgressEvent } from "@charan-interiors/contracts";
import { injectActiveRunSteering, registerActiveChatRun } from "./activeRunSteering.js";
import { runScriptedChat, type ScriptedRequest } from "../../../testSupport/scriptedChat.js";

const isSpecialist = ({ body }: ScriptedRequest) =>
  JSON.stringify(body["system"]).includes("Assigned Role");

/** A chat whose user can send messages while it runs, and what the app is told about them. */
function startChat(context: TestContext) {
  const run = { runId: `run-${randomUUID()}`, ownerId: "user-scripted" };
  const { steering, unregister } = registerActiveChatRun(run);
  context.after(unregister);
  const notes: string[] = [];
  return {
    notes,
    send: (note: string) => assert.equal(injectActiveRunSteering({ ...run, note }), "injected"),
    options: {
      steering,
      permissionMode: "auto" as const,
      onProgress: (event: ChatProgressEvent) => {
        if (event.type === "activity" && event.kind === "note") notes.push(event.delta ?? "");
      },
    },
  };
}

test("a message sent during the last answer is answered in the same chat turn", async (context) => {
  const { send, notes, options } = startChat(context);
  const message = `Now explain the second part.\n\n${"With every detail. ".repeat(150)}`.trim();
  const { shown, requests } = await runScriptedChat(context, {
    payload: { swarmMode: "off" },
    options,
    stream: true,
    reply: ({ turn }) => {
      if (turn > 0) return { text: "The second part is about rivers." };
      send(message);
      return { text: "The first part is about rafts." };
    },
  });
  assert.equal(requests.length, 2);
  assert.equal(shown, "The first part is about rafts.\n\nThe second part is about rivers.");
  assert.ok(JSON.stringify(requests[1]!.body["messages"]).includes("The first part is about"));
  // The app shows and saves the user's words in full.
  assert.deepEqual(notes, [message]);
});

test("a message is answered while a specialist keeps working", async (context) => {
  const { send, options } = startChat(context);
  let letSpecialistFinish = () => {};
  const released = new Promise<void>((resolve) => {
    letSpecialistFinish = resolve;
  });
  const { shown } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    options,
    stream: true,
    reply: async (request) => {
      if (isSpecialist(request)) {
        send("How far are you?");
        await released;
        return { text: "Report: the notes are complete." };
      }
      const history = JSON.stringify(request.body["messages"]);
      if (request.turn === 0) {
        return {
          calls: [
            {
              name: "invoke_subagent",
              input: { TypeName: "self", Role: "Reviewer", Prompt: "Review the notes." },
            },
          ],
        };
      }
      if (history.includes("Report: the notes are complete.")) {
        return { text: "The notes are complete." };
      }
      if (!history.includes("How far are you?")) return { text: "The reviewer is on it." };
      letSpecialistFinish();
      return { text: "The review is still running." };
    },
  });
  assert.equal(
    shown,
    "The reviewer is on it.\n\nThe review is still running.\n\nThe notes are complete."
  );
});
