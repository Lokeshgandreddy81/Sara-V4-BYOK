import assert from "node:assert/strict";
import test from "node:test";
import type { ChatAgentToolEvent } from "@charan-interiors/contracts";
import {
  askModeOptions,
  runScriptedChat,
  type ScriptedRequest,
} from "../../../testSupport/scriptedChat.js";
import { runScriptDefinition } from "./toolScript.js";

type ChatParams = Parameters<typeof runScriptedChat>[1];

/** Lets the lead run one script, and returns what the script gave back to it. */
async function runInChat(
  context: Parameters<typeof runScriptedChat>[0],
  code: string,
  params: Omit<ChatParams, "reply"> = {}
) {
  const events: ChatAgentToolEvent[] = [];
  const { requests } = await runScriptedChat(context, {
    ...params,
    options: { ...params.options, onToolEvent: (event) => events.push(event) },
    reply: ({ turn }) =>
      turn === 0 ? { calls: [{ name: "run_script", input: { code } }] } : { text: "Done." },
  });
  return { returned: requests[1]?.toolResults.at(-1) ?? "", events, requests };
}

test("a script goes through many files, and the model reads only what it returns", async (context) => {
  const files = Object.fromEntries(
    Array.from({ length: 12 }, (_, index) => [
      `notes/${index}.txt`,
      `Wood ${index}\nprice: ${index}`,
    ])
  );
  const { returned, events, requests } = await runInChat(
    context,
    `const numbers = [...Array(12).keys()];
     const texts = await Promise.all(numbers.map((n) => tools.Read({ path: "notes/" + n + ".txt" })));
     console.log("read", texts.length);
     return texts.map((text) => Number(/price: (\\d+)/.exec(text)[1])).reduce((a, b) => a + b);`,
    { files }
  );
  assert.equal(returned, "Printed:\nread 12\n\nReturned:\n66");
  assert.doesNotMatch(JSON.stringify(requests[1]!.body), /Wood 7/);
  const finished = events.filter(({ status }) => status === "completed");
  assert.equal(finished.filter(({ toolName }) => toolName === "Read").length, 12);
  assert.equal(new Set(finished.map(({ id }) => id)).size, 13, "each call has a row of its own");
});

test("a script asks for approval like the model does, and hears when it is refused", async (context) => {
  const { asked, options } = askModeOptions("run-script", { approved: false });
  const { returned } = await runInChat(
    context,
    `try { await tools.Write({ path: "a.txt", content: "new" }); } catch (error) { console.log(error.message); }
     return await tools.Read({ path: "a.txt" });`,
    { options, files: { "a.txt": "old" } }
  );
  assert.deepEqual(
    asked.map(({ target }) => target),
    ["a.txt"],
    "the script itself needs no approval, the change does"
  );
  assert.match(returned, /^Printed:\n(?!Error).*\n\nReturned:\n.*old/s);
});

test("what a script changes side by side is all kept", async (context) => {
  const { returned } = await runInChat(
    context,
    `const change = (oldString) =>
       tools.Edit({ path: "a.txt", oldString, newString: oldString.toUpperCase() });
     await Promise.all(["one", "two", "three", "four"].map(change));
     return tools.Read({ path: "a.txt" });`,
    { options: { permissionMode: "auto" }, files: { "a.txt": "one two three four" } }
  );
  assert.match(returned, /ONE TWO THREE FOUR/);
});

test("a script cannot start agents, talk to the user, or start scripts", async (context) => {
  const { returned } = await runInChat(
    context,
    `const names = ["invoke_subagent", "ask_question", "run_script", "SendUserFile", "nothing"];
     const results = await Promise.allSettled(names.map((name) => tools[name]({ code: "return 1" })));
     return results.map(({ status, reason }) => status + ": " + reason?.message);`,
    { payload: { swarmMode: "auto" } }
  );
  const results = JSON.parse(returned) as string[];
  assert.equal(results.length, 5);
  for (const result of results) assert.match(result, /^rejected: .+ has to be called directly/);
});

test("the model hears where a script failed", async (context) => {
  const { returned, events } = await runInChat(context, "const list = [];\nreturn list[0].name;");
  assert.match(returned, /^Error: TypeError: .*\(line 2\)$/);
  assert.equal(events.at(-1)?.status, "failed");
});

test("only the lead can run scripts, and not while it plans", async (context) => {
  const offered = async (message: string) => {
    const requests: ScriptedRequest[] = [];
    await runScriptedChat(context, {
      message,
      payload: { swarmMode: "auto" },
      reply: (request) => {
        requests.push(request);
        const input = { TypeName: "research", Role: "Reader", Prompt: "Look around." };
        return request.turn === 0 && request.tools.includes("invoke_subagent")
          ? { calls: [{ name: "invoke_subagent", input }] }
          : { text: "Done." };
      },
    });
    return requests.map(({ tools }) => ({
      isLead: tools.includes("invoke_subagent"),
      canScript: tools.includes("run_script"),
    }));
  };
  const requests = await offered("Look around.");
  assert.ok(requests.some(({ isLead }) => !isLead));
  for (const { isLead, canScript } of requests) assert.equal(canScript, isLead);
  assert.ok(!(await offered("/plan Look around.")).some(({ canScript }) => canScript));
});

test("scripts can be turned off, and are not offered without tools for them", () => {
  assert.equal(runScriptDefinition(["ask_question", "invoke_subagent"]), null);
  assert.match(
    runScriptDefinition(["Read", "ask_question", "mcp_notes_find"])!.description,
    /It can call Read, every mcp_ tool\./
  );
  process.env["TOOL_SCRIPTS_ENABLED"] = "false";
  try {
    assert.equal(runScriptDefinition(["Read"]), null);
  } finally {
    delete process.env["TOOL_SCRIPTS_ENABLED"];
  }
});
