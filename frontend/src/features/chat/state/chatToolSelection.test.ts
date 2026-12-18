import assert from "node:assert/strict";
import test from "node:test";
import { ChatRequestSchema, PLUGIN_CATALOG } from "@charan-interiors/contracts";

const backing = new Map<string, string>();
Object.defineProperty(globalThis, "window", {
  value: {
    localStorage: {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => void backing.set(key, value),
    },
  },
  configurable: true,
});

const {
  WEB_SEARCH_OFF_KEY,
  chatToolSelectionRequestFields,
  getChatToolSelection,
  moveChatToolSelection,
  setConnectorDisabledForChat,
  setPluginDisabledForChat,
} = await import("./chatToolSelection");

test("everything stays on until the user switches something off, and nothing is sent", () => {
  assert.deepEqual(chatToolSelectionRequestFields("chat-a"), {});
  assert.deepEqual(getChatToolSelection("chat-a").disabledPluginIds, []);
});

test("switches are kept per chat and sent as request fields", () => {
  setPluginDisabledForChat("chat-a", "incident-responder", true);
  setConnectorDisabledForChat("chat-a", "Notion", true);
  setConnectorDisabledForChat("chat-a", WEB_SEARCH_OFF_KEY, true);

  assert.deepEqual(chatToolSelectionRequestFields("chat-a"), {
    disabledPluginIds: ["incident-responder"],
    disabledConnectors: ["Notion", WEB_SEARCH_OFF_KEY],
  });
  assert.deepEqual(chatToolSelectionRequestFields("chat-b"), {});
});

test("switching back on removes the entry, and an empty chat leaves no record", () => {
  setPluginDisabledForChat("chat-c", "github-engineer", true);
  setPluginDisabledForChat("chat-c", "github-engineer", false);
  assert.deepEqual(chatToolSelectionRequestFields("chat-c"), {});
  assert.equal(JSON.parse(backing.get("sara:chat-tool-selection:v1") ?? "{}")["chat-c"], undefined);
});

test("the first id with switches wins, so a new chat falls back to its composer's draft", () => {
  setPluginDisabledForChat("draft:1", "ship-to-vercel", true);
  assert.deepEqual(chatToolSelectionRequestFields("conv-real", "draft:1"), {
    disabledPluginIds: ["ship-to-vercel"],
  });
});

test("switches follow a draft chat to its server id", () => {
  setConnectorDisabledForChat("draft:2", "Linear", true);
  moveChatToolSelection("draft:2", "conv-9");
  assert.deepEqual(chatToolSelectionRequestFields("conv-9"), { disabledConnectors: ["Linear"] });
  assert.deepEqual(chatToolSelectionRequestFields("draft:2"), {});
});

test("switches are written to browser storage so a reload keeps them", async () => {
  assert.ok(backing.get("sara:chat-tool-selection:v1")?.includes("conv-9"));
});

test("unknown plugin ids are dropped and disabledConnectors is capped at 40", () => {
  setPluginDisabledForChat("chat-stale", "removed-plugin-id", true);
  setPluginDisabledForChat("chat-stale", "github-engineer", true);
  for (let i = 0; i < 45; i += 1) {
    setConnectorDisabledForChat("chat-stale", `Server-${i}`, true);
  }
  const fields = chatToolSelectionRequestFields("chat-stale");
  assert.deepEqual(fields.disabledPluginIds, ["github-engineer"]);
  assert.equal(fields.disabledConnectors?.length, 40);
});

test("ChatRequestSchema accepts disabling more than 8 catalog plugins without HTTP 400", () => {
  const allPluginIds = PLUGIN_CATALOG.map((plugin) => plugin.id);
  assert.ok(allPluginIds.length > 8);
  const parsed = ChatRequestSchema.safeParse({
    model: "claude-sonnet-5.5",
    messages: [{ role: "user", content: "hi" }],
    disabledPluginIds: allPluginIds,
  });
  assert.equal(parsed.success, true);
});
