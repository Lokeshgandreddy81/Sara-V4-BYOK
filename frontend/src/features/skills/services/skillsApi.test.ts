import assert from "node:assert/strict";
import { test } from "node:test";
import {
  approveSkill,
  getConversationSkills,
  getSkills,
  keepSkillsForSavedConversation,
  setConversationSkills,
  setProjectSkills,
  trustSkill,
  uploadSkill,
  type SkillContents,
  type SkillItem,
} from "./skillsApi";

test("account-scoped skill reads and mutations bind requests to the captured account", async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: RequestInfo | URL; expectedUserId: string | null }> = [];
  globalThis.fetch = async (url, init = {}) => {
    requests.push({
      url,
      expectedUserId: new Headers(init.headers).get("X-Expected-User-Id"),
    });
    return new Response(JSON.stringify({ skills: [] }), { status: 200 });
  };

  try {
    await getSkills({ scope: "user" }, "account-a");
    await getConversationSkills("persisted-conversation", "account-a");
    await setConversationSkills("persisted-conversation", [], { userId: "account-a" });
    await setProjectSkills("project-a", [], "account-a");

    assert.deepEqual(
      requests.map(({ url, expectedUserId }) => ({ url, expectedUserId })),
      [
        { url: "/api/skills?scope=user", expectedUserId: "account-a" },
        {
          url: "/api/conversations/persisted-conversation/skills",
          expectedUserId: "account-a",
        },
        {
          url: "/api/conversations/persisted-conversation/skills",
          expectedUserId: "account-a",
        },
        { url: "/api/projects/project-a/skills", expectedUserId: "account-a" },
      ]
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("skill package uploads and creation both retain the captured account", async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: RequestInfo | URL; expectedUserId: string | null }> = [];
  let uploadedUserId: string | undefined;
  globalThis.fetch = async (url, init = {}) => {
    requests.push({
      url,
      expectedUserId: new Headers(init.headers).get("X-Expected-User-Id"),
    });
    return new Response(
      JSON.stringify({ skill: { id: "new-skill", name: "New skill", scope: "user", version: 1 } }),
      { status: 200 }
    );
  };

  try {
    const file = new File(["skill package"], "skill.zip", { type: "application/zip" });
    const created = await uploadSkill(
      file,
      "user",
      "account-a",
      async (_file, _name, _purpose, userId) => {
        uploadedUserId = userId;
        return "account-a/skill-package/123.zip";
      }
    );

    assert.equal(created.id, "new-skill");
    assert.equal(uploadedUserId, "account-a");
    assert.deepEqual(requests, [{ url: "/api/skills", expectedUserId: "account-a" }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("local chat skills survive an unsaved conversation and stay scoped to its account", async () => {
  const originalStorage = globalThis.localStorage;
  const originalFetch = globalThis.fetch;
  const entries = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    },
  });
  globalThis.fetch = async () => new Response("{}", { status: 404 });

  const skill: SkillItem = {
    id: "local-skill",
    name: "Local skill",
    description: "Used in a chat that was not saved to the server.",
    scope: "user",
    version: 1,
  };

  try {
    const saved = await setConversationSkills("chat-123", [skill.id], {
      userId: "account-a",
      localSkills: [skill],
    });
    assert.deepEqual(saved, [skill]);
    assert.equal(entries.get("openedup_skills_account-a_chat-123"), JSON.stringify([skill]));
    assert.deepEqual(await getConversationSkills("chat-123", "account-a"), [skill]);
    assert.deepEqual(await getConversationSkills("chat-123", "account-b"), []);
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: originalStorage,
    });
  }
});

test("a failed skill update for a server conversation does not overwrite local storage", async () => {
  const originalStorage = globalThis.localStorage;
  const originalFetch = globalThis.fetch;
  const entries = new Map<string, string>([
    ["openedup_skills_persisted-123", JSON.stringify([{ id: "stale-skill" }])],
  ]);
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    },
  });
  globalThis.fetch = async () => new Response("{}", { status: 404 });

  try {
    await assert.rejects(
      setConversationSkills("persisted-123", ["new-skill"], {
        userId: "account-a",
        localSkills: [
          {
            id: "new-skill",
            name: "New skill",
            description: "A real server skill.",
            scope: "user",
            version: 1,
          },
        ],
      }),
      /Failed to save conversation skills \(404\)/
    );
    assert.equal(entries.has("openedup_skills_account-a_persisted-123"), false);
    assert.deepEqual(await getConversationSkills("persisted-123", "account-a"), []);
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: originalStorage,
    });
  }
});

test("skills chosen before the first message stay on when the chat is saved", async () => {
  const originalStorage = globalThis.localStorage;
  const originalFetch = globalThis.fetch;
  const entries = new Map<string, string>();
  const requests: string[] = [];
  let savedIds: string[] = [];
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    },
  });
  // The server only knows saved chats, and refuses every other ID.
  globalThis.fetch = async (url, init = {}) => {
    requests.push(`${init.method ?? "GET"} ${String(url)}`);
    if (!String(url).includes("/saved-1/")) return new Response("{}", { status: 404 });
    if (init.method === "PUT") savedIds = JSON.parse(String(init.body)).skill_ids;
    return new Response(JSON.stringify({ skills: savedIds.map((id) => ({ id })) }));
  };
  const skill: SkillItem = {
    id: "csv-summary",
    name: "csv-summary",
    description: "Summarises tables.",
    scope: "user",
    version: 1,
  };

  try {
    for (const newChat of ["draft:abc", "guest-chat"]) {
      const chosen = await setConversationSkills(newChat, [skill.id], {
        userId: "account-a",
        localSkills: [skill],
      });
      assert.deepEqual(chosen, [skill]);
      assert.deepEqual(await getConversationSkills(newChat, "account-a"), [skill]);
      assert.deepEqual(requests, [], "a chat that is not saved is not asked for on the server");

      savedIds = ["from-the-project"];
      await keepSkillsForSavedConversation(newChat, "saved-1", [skill], "account-a");
      assert.deepEqual(savedIds, ["from-the-project", "csv-summary"]);
      assert.deepEqual(await getConversationSkills(newChat, "account-a"), []);
      requests.length = 0;
    }

    await keepSkillsForSavedConversation("draft:abc", "saved-1", [], "account-a");
    assert.deepEqual(requests, [], "nothing chosen, nothing to save");
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: originalStorage,
    });
  }
});

test("a decision covers exactly the version that was shown", async () => {
  const originalFetch = globalThis.fetch;
  const requests: unknown[] = [];
  let answer = new Response();
  globalThis.fetch = async (url, init = {}) => {
    requests.push([url, init.method, JSON.parse(String(init.body))]);
    return answer;
  };
  const shown = { id: "a b", version: 4, digest: "abc", name: "demo" } as SkillContents;

  try {
    answer = Response.json({ skill: { id: "a b", approvalStatus: "approved" } });
    assert.equal((await trustSkill(shown, "account-a")).approvalStatus, "approved");
    answer = Response.json({ error: "This skill has changed." }, { status: 409 });
    await assert.rejects(approveSkill(shown, "account-a"), { message: "This skill has changed." });

    assert.deepEqual(requests, [
      ["/api/skills/a%20b/trust", "POST", { version: 4, digest: "abc" }],
      ["/api/skills/a%20b/approve", "POST", { version: 4, digest: "abc" }],
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
