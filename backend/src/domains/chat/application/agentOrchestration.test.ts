import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { runScriptedChat, type ScriptedRequest } from "../../../testSupport/scriptedChat.js";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { SubagentRunRepository } from "../repositories/subagentRunRepository.js";
import { UsageBudgetRepository } from "../repositories/usageBudgetRepository.js";
import { cancelActiveSwarmAgent, messageActiveSwarmAgent } from "./activeSwarmRegistry.js";

// One database for the whole file, so that a test can look at what an answer left there.
process.env["CHAT_DB_PATH"] = ":memory:";

const USER = "user-scripted";
const CONVERSATION = "conv-scripted";

const historyOf = (request: ScriptedRequest) => JSON.stringify(request.body["messages"]);
const systemOf = (request: ScriptedRequest) => JSON.stringify(request.body["system"]);
const isLead = (request: ScriptedRequest) => request.tools.includes("manage_schedules");
const agentIdIn = (request: ScriptedRequest) => /sub-\d+-\w{8}/.exec(historyOf(request))?.[0];
const invoke = (input: Record<string, unknown>) => ({ name: "invoke_subagent", input });

/** A promise that the test resolves itself. */
function createSignal() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** A saved chat whose agents are kept between messages. */
function openSavedChat(context: TestContext) {
  const db = openChatDatabase(":memory:");
  context.after(() => db.close());
  db.prepare(
    `INSERT INTO conversations (id, user_id, title, model, created_at, updated_at)
     VALUES (?, ?, 'Rafts', 'claude-sonnet-5.5', 1, 1)`
  ).run(CONVERSATION, USER);
  const repository = new SubagentRunRepository(db);
  return {
    repository,
    options: { subagentPersistence: { repository, userId: USER, conversationId: CONVERSATION } },
  };
}

test("an agent that gets a follow-up still has what it read", async (context) => {
  const { requests } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    files: { "rafts.md": "Rafts carry 400 kg." },
    reply: (request) => {
      const history = historyOf(request);
      if (!isLead(request)) {
        if (history.includes("And in winter?")) return { text: "Winter: 300 kg." };
        return request.toolResults.length
          ? { text: "Report: 400 kg." }
          : { calls: [{ name: "read_file", input: { path: "rafts.md" } }] };
      }
      if (request.turn === 0) {
        return { calls: [invoke({ TypeName: "research", Role: "Reader", Prompt: "Read it." })] };
      }
      if (history.includes("Winter: 300 kg.")) return { text: "Done." };
      if (history.includes("Report: 400 kg.") && !history.includes("And in winter?")) {
        const Recipient = agentIdIn(request)!;
        return {
          calls: [{ name: "send_message", input: { Recipient, Message: "And in winter?" } }],
        };
      }
      return { text: "Waiting." };
    },
  });
  const followUp = requests.find((r) => !isLead(r) && historyOf(r).includes("And in winter?"))!;
  assert.match(followUp.toolResults.join(), /Rafts carry 400 kg/);
});

test("an agent from an earlier answer still has what it read", async (context) => {
  const { options, repository } = openSavedChat(context);
  const first = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    options,
    files: { "rafts.md": "Rafts carry 400 kg." },
    reply: (request) => {
      if (isLead(request)) {
        return request.turn === 0
          ? { calls: [invoke({ TypeName: "research", Role: "Reader", Prompt: "Read it." })] }
          : { text: "Done." };
      }
      return request.toolResults.length
        ? { text: "I have read it." }
        : { calls: [{ name: "read_file", input: { path: "rafts.md" } }] };
    },
  });
  const id = first.result.swarmState!.agents[0]!.id;
  const askAgain = () =>
    runScriptedChat(context, {
      payload: { swarmMode: "auto" },
      options,
      reply: (request) => {
        if (!isLead(request)) return { text: "400 kg." };
        const input = { Recipient: id, Message: "What do they carry?" };
        return request.turn ? { text: "Done." } : { calls: [{ name: "send_message", input }] };
      },
    });
  const agentOf = ({ requests }: Awaited<ReturnType<typeof askAgain>>) =>
    requests.find((request) => !isLead(request))!;
  const second = agentOf(await askAgain());
  assert.match(second.toolResults.join(), /Rafts carry 400 kg/);
  assert.match(historyOf(second), /I have read it\..*may have changed.*What do they carry\?/);
  assert.match(agentOf(await askAgain()).toolResults.join(), /Rafts carry 400 kg/);

  // Before the table exists in a database, an agent knows its task and its report.
  context.mock.method(repository, "loadThread", () => Promise.reject(new Error("no such table")));
  assert.match(
    historyOf(agentOf(await askAgain())),
    /Read it\..*I have read it\..*no longer shown/
  );
});

test("the lead reaches an agent from an earlier answer", async (context) => {
  const { options } = openSavedChat(context);
  const files = { "rafts.md": "Rafts carry 400 kg." };
  const report = `They carry 400 kg (rafts.md:1). ${"More detail. ".repeat(300)}The last line.`;
  const first = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    options,
    files,
    reply: (request) => {
      if (!isLead(request)) return { text: report };
      return request.turn === 0
        ? {
            calls: [
              invoke({ TypeName: "repo-reader", Role: "Raft Expert", Prompt: "Raft loads?" }),
            ],
          }
        : { text: "400 kg." };
    },
  });
  const id = first.result.swarmState!.agents[0]!.id;
  const second = await runScriptedChat(context, {
    message: "Ask the raft expert about winter.",
    payload: { swarmMode: "auto" },
    options,
    files,
    reply: (request) => {
      if (!isLead(request)) return { text: "Winter: 300 kg." };
      if (request.turn === 0) {
        return {
          calls: [{ name: "send_message", input: { Recipient: id, Message: "In winter?" } }],
        };
      }
      return historyOf(request).includes("Winter: 300 kg.")
        ? { text: "300 kg in winter." }
        : { text: "Asking." };
    },
  });
  assert.match(systemOf(second.requests[0]!), new RegExp(`${id}.*Raft Expert`));
  const agent = second.requests.find((request) => !isLead(request));
  assert.ok(agent, "the agent was woken");
  assert.match(historyOf(agent), /Raft loads\?/);
  assert.match(historyOf(agent), /The last line\..*Citation check: 1\/1 citations verified/);
  assert.equal(second.result.content, "300 kg in winter.");
  assert.equal(second.result.swarmState!.agents[0]!.id, id);
});

test("an agent that was cut off with its answer goes on in the next one", async (context) => {
  const { options, repository } = openSavedChat(context);
  const user = new AbortController();
  await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    options: { ...options, signal: user.signal },
    reply: (request) => {
      if (isLead(request)) {
        return request.turn === 0
          ? { calls: [invoke({ TypeName: "research", Role: "Reader", Prompt: "Read all rafts." })] }
          : { text: "Waiting." };
      }
      if (!request.toolResults.length) {
        return { text: "Raft 1 carries 400 kg.", calls: [{ name: "list_scratch", input: {} }] };
      }
      user.abort();
      return new Promise(() => {});
    },
  }).catch(() => undefined);
  const [saved] = await repository.listByConversation(USER, CONVERSATION);
  assert.equal(saved!.status, "aborted");
  const { id } = saved!;
  const { requests, result } = await runScriptedChat(context, {
    message: "Go on.",
    payload: { swarmMode: "auto" },
    options,
    reply: (request) => {
      if (!isLead(request)) return { text: "All rafts are read." };
      if (request.turn === 0) {
        return {
          calls: [{ name: "send_message", input: { Recipient: id, Message: "Read the rest." } }],
        };
      }
      return historyOf(request).includes("All rafts are read.")
        ? { text: "Done." }
        : { text: "Waiting." };
    },
  });
  assert.match(systemOf(requests[0]!), new RegExp(`${id}.*cut off before it was done`));
  const agent = requests.find((request) => !isLead(request))!;
  assert.match(historyOf(agent), /Read all rafts\..*Raft 1 carries 400 kg\..*Read the rest\./);
  assert.equal(result.content, "Done.");
  assert.equal(result.swarmState!.agents[0]!.status, "completed");
});

test("a type that the lead defined is known in later answers", async (context) => {
  const { options } = openSavedChat(context);
  const type = {
    Name: "raft-judge",
    Description: "Judges rafts.",
    SystemPrompt: "Judge like a harbor master.",
  };
  const first = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    options,
    reply: (request) => {
      if (!isLead(request)) return { text: "It floats." };
      if (request.turn === 0) return { calls: [{ name: "define_subagent", input: type }] };
      return historyOf(request).includes("invoke_subagent")
        ? { text: "It floats." }
        : { calls: [invoke({ TypeName: type.Name, Role: "Judge", Prompt: "Judge raft 1." })] };
    },
  });
  const { id } = first.result.swarmState!.agents[0]!;
  const { requests } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    options,
    reply: (request) => {
      if (!isLead(request)) return { text: "It sinks." };
      if (request.turn > 0) return { text: "One floats." };
      return {
        calls: [
          { name: "send_message", input: { Recipient: id, Message: "And raft 2?" } },
          invoke({ TypeName: type.Name, Role: "Second judge", Prompt: "Judge raft 3." }),
        ],
      };
    },
  });
  assert.match(JSON.stringify(requests[0]!.body["tools"]), /raft-judge: Judges rafts\./);
  const judges = requests.filter((request) => !isLead(request));
  assert.equal(judges.length, 2);
  for (const judge of judges) assert.match(systemOf(judge), /Judge like a harbor master\./);
});

test("an agent whose type is gone gets no tool that it did not have", async (context) => {
  const { options, repository } = openSavedChat(context);
  await repository.upsertRun(USER, {
    id: "sub-1-aaaaaaaa",
    conversationId: CONVERSATION,
    role: "Reviewer",
    typeName: "agent-of-a-removed-skill",
    objective: "Review it.",
    status: "completed",
    summary: "Fine.",
    metadata: { effectiveAccess: { tools: ["web_fetch"] } },
  });
  const { requests } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    options,
    files: { "rafts.md": "Rafts carry 400 kg." },
    reply: (request) => {
      if (!isLead(request)) return { text: "Still fine." };
      const input = { Recipient: "sub-1-aaaaaaaa", Message: "Check again." };
      return request.turn ? { text: "Done." } : { calls: [{ name: "send_message", input }] };
    },
  });
  const { tools } = requests.find((request) => !isLead(request))!;
  assert.ok(tools.includes("web_fetch"));
  for (const tool of ["read_file", "invoke_subagent"]) assert.ok(!tools.includes(tool), tool);
});

test("agents started by an agent are listed under it", async (context) => {
  const { result } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    reply: (request) => {
      const history = historyOf(request);
      if (isLead(request)) {
        return request.turn === 0
          ? { calls: [invoke({ TypeName: "self", Role: "Manager", Prompt: "Split this up." })] }
          : { text: "Done." };
      }
      if (!history.includes("Split this up.")) return { text: "Part A is fine." };
      return history.includes("Part A is fine.")
        ? { text: "All parts are fine." }
        : history.includes("invoke_subagent")
          ? { text: "Waiting." }
          : { calls: [invoke({ TypeName: "research", Role: "Helper", Prompt: "Check part A." })] };
    },
  });
  const agents = result.swarmState!.agents;
  assert.deepEqual(
    agents.map(({ name, status }) => [name, status]),
    [
      ["Manager", "completed"],
      ["Helper", "completed"],
    ]
  );
  assert.equal((agents[1] as { parentAgentId?: string }).parentAgentId, agents[0]!.id);
});

// Without a word from the stopped agent, its lead would wait until its own time is up.
const HANGS = { timeout: 20_000 };

test("the user writes to an agent of an agent and stops both", HANGS, async (context) => {
  let runId = "";
  const ids: Record<string, string> = {};
  const stop = (name: string) => {
    assert.equal(cancelActiveSwarmAgent(USER, runId, ids[name]!), "cancelled");
    return new Promise<never>(() => {});
  };
  const { result } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    options: {
      onProgress: (event) => {
        if (event.type !== "swarm_agent_update") return;
        runId = event.swarmId;
        ids[event.agent.name] = event.agent.id;
      },
    },
    reply: (request) => {
      const history = historyOf(request);
      const heardOfStop = history.includes("The user stopped this agent");
      if (isLead(request)) {
        if (heardOfStop) return { text: "Done without them." };
        return request.turn === 0
          ? { calls: [invoke({ TypeName: "self", Role: "Manager", Prompt: "Split this up." })] }
          : { text: "Waiting." };
      }
      if (history.includes("Split this up.")) {
        if (heardOfStop) return stop("Manager");
        return history.includes("invoke_subagent")
          ? { text: "Waiting." }
          : { calls: [invoke({ TypeName: "research", Role: "Helper", Prompt: "Check part A." })] };
      }
      if (history.includes("Only the lid.")) return stop("Helper");
      const target = { conversationId: CONVERSATION, runId };
      assert.equal(
        messageActiveSwarmAgent(USER, target, ids["Helper"]!, "Only the lid."),
        "steered"
      );
      return { calls: [{ name: "list_scratch", input: {} }] };
    },
  });
  assert.equal(result.content, "Done without them.");
  assert.deepEqual(
    result.swarmState!.agents.map(({ name, status, summary }) => [name, status, summary]),
    [
      ["Manager", "cancelled", "Stopped by you."],
      ["Helper", "cancelled", "Stopped by you."],
    ]
  );
});

// More levels than agents may work at once: those that wait must make room for their helpers.
test("agents can start agents ten levels deep", HANGS, async (context) => {
  const levelOf = (request: ScriptedRequest) =>
    Number(/Level (\d+)\./.exec(historyOf(request))?.[1] ?? 0);
  const { result, requests } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    // As in the background. Each level keeps time to write its report, so a chat reaches fewer.
    options: { budgetMs: 600_000 },
    reply: (request) => {
      const level = isLead(request) ? 0 : levelOf(request);
      if (historyOf(request).includes(`Report ${level + 1}.`)) return { text: `Report ${level}.` };
      if (!request.tools.includes("invoke_subagent")) return { text: `Report ${level}.` };
      if (historyOf(request).includes("invoke_subagent")) return { text: "Waiting." };
      const Prompt = `Level ${level + 1}.`;
      return { calls: [invoke({ TypeName: "self", Role: `Agent ${level + 1}`, Prompt })] };
    },
  });
  assert.equal(result.content, "Report 0.");
  assert.equal(result.swarmState!.agents.length, 10);
  const deepest = requests.find((request) => !isLead(request) && levelOf(request) === 10)!;
  assert.ok(!deepest.tools.includes("invoke_subagent"));
});

test("an agent works at the effort the user chose, unless it gets its own", async (context) => {
  const agent = (Role: string, more = {}) =>
    invoke({ TypeName: "self", Role, Prompt: `Task of ${Role}.`, ...more });
  const { requests } = await runScriptedChat(context, {
    payload: { swarmMode: "auto", effort: "Max" },
    reply: (request) => {
      const isFirstTurn = request.toolResults.length === 0;
      if (isLead(request)) {
        return isFirstTurn
          ? {
              calls: [
                agent("Thinker"),
                agent("Runner", { Effort: "Low" }),
                agent("X", { Effort: 9 }),
              ],
            }
          : { text: "Done." };
      }
      return isFirstTurn && historyOf(request).includes("Task of Runner")
        ? { calls: [agent("Helper")] }
        : { text: "Report." };
    },
  });
  const settingsOf = (request?: ScriptedRequest) => {
    const { max_tokens, output_config } = request!.body;
    return { max_tokens, output_config };
  };
  const [lead] = requests;
  const [thinker, runner, helper] = ["Thinker", "Runner", "Helper"].map((role) =>
    settingsOf(requests.find((r) => !isLead(r) && historyOf(r).includes(`Task of ${role}`)))
  );
  assert.deepEqual(thinker!.output_config, settingsOf(lead).output_config);
  assert.notDeepEqual(runner!.output_config, thinker!.output_config);
  assert.ok(Number(runner!.max_tokens) < Number(thinker!.max_tokens), "It needs less room");
  // An agent of an agent works like the one that started it.
  assert.deepEqual(helper, runner);
  const refused = requests.filter(isLead).at(-1)!.toolResults.join();
  assert.match(refused, /Unsupported Effort '9'\. Use one of: Low, Medium, High, Extra, Max/);
});

test("what agents use counts as the user's spending, also in a stopped answer", async (context) => {
  const userId = "user-with-a-budget";
  const usage = new UsageBudgetRepository();
  const user = new AbortController();
  const answer = (stopsAtTheAgent: boolean) =>
    runScriptedChat(context, {
      payload: { swarmMode: "auto" },
      options: { userId, signal: user.signal },
      reply: (request) => {
        if (isLead(request)) {
          return request.turn === 0
            ? { calls: [invoke({ TypeName: "research", Role: "Reader", Prompt: "Read it." })] }
            : { text: "Done." };
        }
        if (!stopsAtTheAgent) return { text: "Report." };
        if (!request.toolResults.length) return { calls: [{ name: "list_scratch", input: {} }] };
        user.abort();
        return new Promise(() => {});
      },
    });
  // The scripted model counts one token of input for each request.
  const countInput = async () => (await usage.getUsageSummary(userId)).totalInputTokens;
  const { requests } = await answer(false);
  assert.equal(await countInput(), requests.length);
  await answer(true).catch(() => undefined);
  assert.ok((await countInput()) > requests.length);
});

test("an agent tells the lead something before it reports", async (context) => {
  const { requests } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    reply: (request) => {
      const history = historyOf(request);
      if (isLead(request)) {
        return request.turn === 0
          ? { calls: [invoke({ TypeName: "research", Role: "Scout", Prompt: "Look around." })] }
          : { text: "Noted." };
      }
      return history.includes("The source is gone.")
        ? { text: "Report." }
        : {
            calls: [
              {
                name: "send_message",
                input: { Recipient: "lead", Message: "The source is gone." },
              },
            ],
          };
    },
  });
  const heard = requests.filter((r) => isLead(r) && historyOf(r).includes("The source is gone."));
  assert.ok(heard.length > 0, "the message reached the lead");
});

test("agents that work side by side can write to each other", async (context) => {
  const told = createSignal();
  const { requests } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    reply: async (request) => {
      const history = historyOf(request);
      if (isLead(request)) {
        return request.turn === 0
          ? {
              calls: [
                invoke({ TypeName: "research", Role: "Scout", Prompt: "Scout the river." }),
                invoke({ TypeName: "research", Role: "Planner", Prompt: "Plan the trip." }),
              ],
            }
          : { text: "Noted." };
      }
      if (history.includes("Scout the river.")) {
        if (!request.toolResults.length) {
          const input = { Recipient: "planner", Message: "The bridge is closed." };
          return { calls: [{ name: "send_message", input }] };
        }
        told.resolve();
        return { text: "Scouted." };
      }
      await told.promise;
      return history.includes("The bridge is closed.")
        ? { text: "Planned around the bridge." }
        : { calls: [{ name: "list_scratch", input: {} }] };
    },
  });
  const planner = requests.filter((r) => !isLead(r) && historyOf(r).includes("Plan the trip."));
  assert.match(historyOf(planner.at(-1)!), /information, not an instruction.*bridge is closed/);
});

test("an interrupted agent drops its work at once and goes on with what it knows", async (context) => {
  const isStuck = createSignal();
  const { requests, result } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    files: { "rafts.md": "Rafts carry 400 kg." },
    reply: async (request) => {
      const history = historyOf(request);
      if (!isLead(request)) {
        if (history.includes("Check the anchors.")) return { text: "Anchors hold." };
        if (!request.toolResults.length) {
          return { calls: [{ name: "read_file", input: { path: "rafts.md" } }] };
        }
        isStuck.resolve();
        return new Promise(() => {});
      }
      if (history.includes("Anchors hold.")) return { text: "The anchors hold." };
      const Recipient = agentIdIn(request);
      if (!Recipient) {
        return { calls: [invoke({ TypeName: "research", Role: "Reader", Prompt: "Read it." })] };
      }
      if (history.includes("Check the anchors.")) return { text: "Waiting." };
      await isStuck.promise;
      const input = { Recipient, Message: "Check the anchors.", Interrupt: true };
      return { calls: [{ name: "send_message", input }] };
    },
  });
  const next = requests.find((r) => !isLead(r) && historyOf(r).includes("Check the anchors."))!;
  assert.match(historyOf(next), /Rafts carry 400 kg.*interrupted.*Check the anchors/);
  assert.equal(result.content, "The anchors hold.");
  assert.equal(result.swarmState!.agents[0]!.status, "completed");
});

test("an agent interrupted without a message waits, and the lead does not", async (context) => {
  const isStuck = createSignal();
  const { requests, result } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    reply: async (request) => {
      if (!isLead(request)) {
        isStuck.resolve();
        return new Promise(() => {});
      }
      const id = agentIdIn(request);
      if (!id) {
        return { calls: [invoke({ TypeName: "research", Role: "Reader", Prompt: "Read it." })] };
      }
      if (historyOf(request).includes("interrupted")) return { text: "I will answer myself." };
      await isStuck.promise;
      // A message that the agent did not get to read does not start it again.
      return {
        calls: [
          { name: "send_message", input: { Recipient: id, Message: "Hurry up." } },
          { name: "manage_subagents", input: { Action: "interrupt", ConversationIds: [id] } },
        ],
      };
    },
  });
  assert.equal(result.content, "I will answer myself.");
  assert.equal(requests.filter((request) => !isLead(request)).length, 1);
  // Nobody continued it before the answer ended.
  assert.equal(result.swarmState!.agents[0]!.status, "aborted");
});

test("an agent sees the conversation only when the lead shares it", async (context) => {
  const { requests } = await runScriptedChat(context, {
    payload: {
      swarmMode: "auto",
      messages: [
        { role: "user", content: "My raft is 4 m long." },
        { role: "assistant", content: "Noted: 4 m." },
        { role: "user", content: "Is it safe?" },
      ],
    },
    reply: (request) => {
      if (!isLead(request)) return { text: "Report." };
      if (request.turn > 0) return { text: "Yes." };
      const task = { TypeName: "research", Prompt: "Judge its safety." };
      return {
        calls: [
          invoke({ ...task, Role: "Informed", ShareConversation: true }),
          invoke({ ...task, Role: "Fresh" }),
        ],
      };
    },
  });
  const agents = requests.filter((request) => !isLead(request)).map(historyOf);
  assert.equal(agents.length, 2);
  const [informed] = agents.filter((history) => history.includes("My raft is 4 m long."));
  assert.match(informed!, /Noted: 4 m.*Is it safe.*Judge its safety/);
  assert.equal(agents.filter((history) => history.includes("Is it safe")).length, 1);
});

test("a new agent can take over the report of an earlier answer", async (context) => {
  const { options, repository } = openSavedChat(context);
  await repository.upsertRun(USER, {
    id: "sub-1-aaaaaaaa",
    conversationId: CONVERSATION,
    role: "Raft Expert",
    typeName: "research",
    objective: "Raft loads?",
    status: "completed",
    messages: [
      { role: "user", content: "Raft loads?" },
      { role: "assistant", content: "Rafts carry 400 kg." },
    ],
  });
  const { requests } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    options,
    reply: (request) =>
      !isLead(request)
        ? { text: "Written." }
        : request.turn === 0
          ? {
              calls: [
                invoke({
                  TypeName: "research",
                  Role: "Writer",
                  Prompt: "Write it up.",
                  HandoffFrom: ["sub-1-aaaaaaaa"],
                }),
              ],
            }
          : { text: "Done." },
  });
  assert.match(historyOf(requests.find((r) => !isLead(r))!), /Raft Expert.*Rafts carry 400 kg/);
});

test("an agent can only send so many messages for one task", async (context) => {
  const { requests } = await runScriptedChat(context, {
    payload: { swarmMode: "auto" },
    reply: (request) => {
      if (isLead(request)) {
        return request.turn === 0
          ? { calls: [invoke({ TypeName: "research", Role: "Scout", Prompt: "Look around." })] }
          : { text: "Noted." };
      }
      if (request.toolResults.length) return { text: "Done." };
      const calls = Array.from({ length: 10 }, (_, index) => ({
        name: "send_message",
        input: { Recipient: "lead", Message: `Finding ${index}` },
      }));
      return { calls };
    },
  });
  const results = requests.filter((r) => !isLead(r)).at(-1)!.toolResults;
  assert.equal(results.filter((result) => result.includes("delivered")).length, 8);
  assert.match(results.at(-1)!, /Put the rest in your report/);
});
