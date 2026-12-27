import assert from "node:assert/strict";
import test from "node:test";
import { openChatDatabase } from "../../../platform/database/chatDatabase.js";
import { SkillRepository } from "../repositories/skillRepository.js";
import { setSkillRepository } from "./skillRepositoryProvider.js";
import { runChatSkillToolLoop } from "./chatSkillRuntime.js";

test("Chat Skills runtime owns tool setup and returns the loop result", async () => {
  const db = openChatDatabase(":memory:");
  setSkillRepository(new SkillRepository(db));
  let postedTools: Array<{ name: string }> = [];

  try {
    const result = await runChatSkillToolLoop({
      apiKey: "test-key",
      baseUrl: "https://anthropic.example/v1",
      model: "claude-test",
      messages: [{ role: "user", content: "Hello" }],
      systemInstruction: "Be useful.",
      conversationId: "runtime-conversation",
      enabledSkills: [],
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init.body)) as { tools: Array<{ name: string }> };
        postedTools = body.tools;
        return new Response(
          JSON.stringify({
            stop_reason: "end_turn",
            content: [{ type: "text", text: "Hello back." }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      },
    });

    assert.deepEqual(
      postedTools.map(({ name }) => name),
      ["Skill", "Read", "Write", "Edit", "Glob", "Grep", "Bash", "BashSession", "SendUserFile"]
    );
    assert.equal(result.finalText, "Hello back.");
    assert.equal(result.stopReason, "end_turn");
  } finally {
    setSkillRepository(null);
    db.close();
  }
});
