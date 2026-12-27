import assert from "node:assert/strict";
import test from "node:test";
import type { ChatPermissionRequest } from "@charan-interiors/contracts";
import { withFakeVercelSandboxes } from "../../../testSupport/fakeVercelSandbox.js";
import { askModeOptions, runScriptedChat } from "../../../testSupport/scriptedChat.js";
import { resolveRunPermission } from "./toolPermissionGate.js";

/**
 * A model that runs one command and then answers. Commands run at Vercel from its first words on:
 * a server that starts there wants a real database.
 */
function runs(input: Record<string, unknown>) {
  delete process.env["VERCEL"];
  return ({ turn }: { turn: number }) => {
    process.env["VERCEL"] = "1";
    return turn === 0 ? { calls: [{ name: "Bash", input }] } : { text: "Done." };
  };
}

test("the machine of a chat opens while the user is still asked about the command", async (t) => {
  const vercel = await withFakeVercelSandboxes(t);
  const { asked, options } = askModeOptions("run-early", { approved: false });
  const { requests } = await runScriptedChat(t, {
    payload: { conversationId: "conv-early" },
    options,
    stream: true,
    reply: runs({ command: "echo hi" }),
  });
  assert.equal(asked.length, 1);
  assert.match(requests[1]!.toolResults[0]!, /declined permission/);
  assert.deepEqual(vercel.requests, ["open openedup-conv-early"]);
  assert.deepEqual(vercel.commands, []);
});

for (const approved of [true, false]) {
  test(`in Auto mode a site is ${approved ? "opened after a yes" : "kept closed after a no"}`, async (t) => {
    const vercel = await withFakeVercelSandboxes(t);
    const asked: ChatPermissionRequest[] = [];
    const conversationId = `conv-auto-${approved}`;
    const { requests } = await runScriptedChat(t, {
      payload: { conversationId },
      options: {
        runId: conversationId,
        permissionMode: "auto",
        onProgress: (event) => {
          if (event.type !== "permission") return;
          asked.push(event);
          queueMicrotask(() =>
            resolveRunPermission({
              runId: conversationId,
              ownerId: "user-scripted",
              permissionId: event.id,
              approved,
            })
          );
        },
      },
      stream: true,
      reply: runs({ command: "echo cloned", sites: ["github.com"] }),
    });
    assert.deepEqual(
      asked.map(({ target }) => target),
      ["github.com"]
    );
    const opened = vercel.networks
      .get(`openedup-${conversationId}`)!
      .some((network) => typeof network === "object" && "github.com" in (network.allow ?? {}));
    assert.equal(opened, approved);
    assert.match(requests[1]!.toolResults[0]!, approved ? /cloned/ : /declined permission/);
  });
}
