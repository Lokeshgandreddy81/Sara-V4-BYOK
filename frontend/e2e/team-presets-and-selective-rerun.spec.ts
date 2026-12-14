import { expect, test } from "@playwright/test";
import type {
  ChatSwarmState,
  SelectiveRerunResponse,
  TeamPreset,
} from "@charan-interiors/contracts";

const T0 = 1_765_000_000_000;
const CONVERSATION_ID = "conv-team-presets-e2e";
const RUN_ID = "run-team-presets-e2e";
const CREATED_PRESET_ID = "11111111-1111-4111-8111-111111111111";

test("item 18: reusable mixed-model team presets, chat stream routing, and selective re-execution", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.addInitScript(() => {
    localStorage.setItem("sara-e2e-signed-out", "false");
    localStorage.setItem("sara_welcome_screen_intro_v7_e2e-sara-mobile-user", "true");
    for (const key of [
      "projects",
      "artifacts",
      "customize",
      "benchmarks",
      "roadmaps",
      "chapters",
      "scheduled_tasks",
    ]) {
      localStorage.setItem(`sara_${key}_intro_v7_e2e-sara-mobile-user`, "true");
    }
  });

  const presets: TeamPreset[] = [];
  const streamPayloads: Array<Record<string, unknown>> = [];
  const rerunPayloads: Array<Record<string, unknown>> = [];

  const settledSwarm = {
    swarmId: RUN_ID,
    goal: "Audit architecture and verify release checklist",
    phase: "completed",
    agents: [
      {
        id: "researcher",
        name: "Researcher",
        role: "Researcher",
        objective: "Check architecture constraints",
        status: "completed",
        providerId: "anthropic",
        modelId: "claude-sonnet-4-6",
      },
      {
        id: "analyst",
        name: "Analyst",
        role: "Doc Analyst",
        objective: "Check release notes",
        status: "completed",
        providerId: "google",
        modelId: "gemini-2.5-flash",
      },
      {
        id: "verifier",
        name: "Verifier",
        role: "Verifier",
        objective: "Verify findings from Researcher",
        handoffFrom: ["researcher"],
        status: "completed",
        providerId: "openai",
        modelId: "gpt-5.4",
      },
    ],
    messages: [],
    toolEvents: [],
  } satisfies ChatSwarmState;

  const conversation = {
    id: CONVERSATION_ID,
    title: "Release audit",
    model: "claude-sonnet-5.5",
    projectId: null,
    isPinned: false,
    isArchived: false,
    createdAt: T0,
    updatedAt: T0 + 5_000,
    messages: [
      {
        id: `${CONVERSATION_ID}-u1`,
        role: "user",
        content: "Audit the release checklist.",
        createdAt: T0,
        sequence: 1,
        metadata: {},
      },
      {
        id: `${CONVERSATION_ID}-a1`,
        role: "assistant",
        content: "Initial audit completed.",
        createdAt: T0 + 5_000,
        sequence: 2,
        metadata: { swarmState: settledSwarm },
      },
    ],
  };

  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const { pathname } = url;
      const method = request.method();

      if (pathname === "/api/conversations" && method === "GET") {
        const { messages: _m, ...summary } = conversation;
        await route.fulfill({ json: { conversations: [summary] } });
        return;
      }
      if (pathname === `/api/conversations/${CONVERSATION_ID}` && method === "GET") {
        await route.fulfill({ json: { conversation } });
        return;
      }
      if (pathname === "/api/chat/workspace/teams" && method === "GET") {
        await route.fulfill({ json: { teams: presets } });
        return;
      }
      if (pathname === "/api/chat/workspace/teams" && method === "POST") {
        const body = request.postDataJSON() as {
          name: string;
          description?: string;
          members: TeamPreset["members"];
        };
        const created = {
          id: CREATED_PRESET_ID,
          ownerId: "e2e-sara-mobile-user",
          name: body.name,
          description: body.description ?? "",
          projectId: null,
          members: body.members,
          createdAt: T0 + 10_000,
          updatedAt: T0 + 10_000,
        } satisfies TeamPreset;
        presets.unshift(created);
        await route.fulfill({ status: 201, json: { team: created } });
        return;
      }
      if (pathname === "/api/chat/stream" && method === "POST") {
        streamPayloads.push(request.postDataJSON() as Record<string, unknown>);
        const sse = [
          `event: text\ndata: ${JSON.stringify({ text: "Team preset routed response." })}`,
          `event: done\ndata: ${JSON.stringify({
            text: "Team preset routed response.",
            modelUsed: "gemini-2.5-flash",
          })}`,
        ].join("\n\n");
        await route.fulfill({
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
          body: `${sse}\n\n`,
        });
        return;
      }
      if (
        pathname === `/api/chat/conversations/${CONVERSATION_ID}/selective-rerun` &&
        method === "POST"
      ) {
        rerunPayloads.push(request.postDataJSON() as Record<string, unknown>);
        const response = {
          conversationId: CONVERSATION_ID,
          teamPresetId: CREATED_PRESET_ID,
          parentRunId: RUN_ID,
          rerunMembers: [
            {
              memberId: "researcher",
              name: "Researcher",
              role: "Researcher",
              action: "rerun",
              reason: "disputed",
              status: "completed",
              providerId: "anthropic",
              modelId: "claude-sonnet-4-6",
              summary: "Re-checked architecture constraints.",
            },
            {
              memberId: "verifier",
              name: "Verifier",
              role: "Verifier",
              action: "rerun",
              reason: "downstream",
              status: "completed",
              providerId: "openai",
              modelId: "gpt-5.4",
              summary: "Re-verified updated researcher output.",
            },
          ],
          reusedMembers: [
            {
              memberId: "analyst",
              name: "Analyst",
              role: "Doc Analyst",
              action: "reused",
              reason: "settled",
              status: "completed",
              providerId: "google",
              modelId: "gemini-2.5-flash",
              summary: "Release notes already verified.",
            },
          ],
          verifierConclusion: "Selective re-run reconciled researcher and verifier cleanly.",
          reexecutedCount: 2,
          reusedCount: 1,
        } satisfies SelectiveRerunResponse;
        await route.fulfill({ status: 200, json: response });
        return;
      }
      if (pathname === "/api/projects" && method === "GET") {
        await route.fulfill({ json: { projects: [] } });
        return;
      }
      if (pathname === "/api/chat/workspace/sessions" && method === "GET") {
        await route.fulfill({ json: { sessions: [] } });
        return;
      }
      if (pathname === "/api/chat/workspace/approvals" && method === "GET") {
        await route.fulfill({
          json: { approvals: [], counts: { total: 0, permission: 0, patchReview: 0 } },
        });
        return;
      }
      if (pathname === "/api/chat/workspace/spend" && method === "GET") {
        await route.fulfill({
          json: {
            ownerId: "e2e-sara-mobile-user",
            totals: {
              inputTokens: 0,
              outputTokens: 0,
              totalTokens: 0,
              unpricedTokens: 0,
              runsCount: 0,
              measuredRunsCount: 0,
              unpricedRunsCount: 0,
              activeRunsCount: 0,
            },
            entries: [],
          },
        });
        return;
      }
      if (pathname.startsWith("/api/conversations/") && pathname.endsWith("/messages")) {
        await route.fulfill({ json: { message: { id: "msg-saved", sequence: 3 } } });
        return;
      }
      if (pathname.startsWith("/api/conversations/") && pathname.endsWith("/subagents")) {
        await route.fulfill({ json: { runs: [] } });
        return;
      }
      if (pathname.startsWith("/api/conversations/") && pathname.endsWith("/patches")) {
        await route.fulfill({ json: { patches: [] } });
        return;
      }
      await route.fulfill({ json: {} });
    }
  );

  await page.goto(`/chat?conversation=${CONVERSATION_ID}`);

  // 1. Open Teams from the primary navigation rail (after Roadmaps) and create a 3-member team.
  await expect(page.getByRole("complementary", { name: "Chat history" })).not.toContainText(
    "Mixed-model role presets"
  );
  await page.getByTestId("primary-rail-teams").click();
  await expect(page.getByTestId("teams-workspace-view")).toBeVisible();
  await page.getByTestId("team-preset-new-button").click();
  await page.getByTestId("team-preset-name-input").fill("Release Squad");
  await page.getByTestId("team-preset-description-input").fill("Mixed-model audit team");

  const selectOption = async (testId: string, optionValue: string) => {
    await page.getByTestId(testId).click();
    await page.locator(`[data-option-value="${optionValue}"]`).click();
  };

  await page.getByTestId("team-member-id-0").fill("researcher");
  await page.getByTestId("team-member-name-0").fill("Researcher");
  await selectOption("team-member-type-0", "research");
  await page.getByTestId("team-member-role-0").fill("Researcher");
  await page.getByTestId("team-member-objective-0").fill("Check architecture constraints");
  await selectOption("team-member-provider-0", "anthropic");
  await selectOption("team-member-model-0", "claude-sonnet-5.5");

  await page.getByTestId("team-preset-add-member").click();
  await page.getByTestId("team-member-id-1").fill("analyst");
  await page.getByTestId("team-member-name-1").fill("Analyst");
  await selectOption("team-member-type-1", "doc-analyst");
  await page.getByTestId("team-member-role-1").fill("Doc Analyst");
  await page.getByTestId("team-member-objective-1").fill("Check release notes");

  await page.getByTestId("team-preset-add-member").click();
  await page.getByTestId("team-member-id-2").fill("verifier");
  await page.getByTestId("team-member-name-2").fill("Verifier");
  await selectOption("team-member-type-2", "self");
  await page.getByTestId("team-member-role-2").fill("Verifier");
  await page.getByTestId("team-member-objective-2").fill("Verify researcher output");
  await selectOption("team-member-provider-2", "openai");
  await selectOption("team-member-model-2", "gpt-6.2-sol");
  await page.getByTestId("team-member-handoff-2-researcher").check();

  await page.getByTestId("team-preset-save").click();

  // Created preset appears in the Teams workspace without forcibly connecting it.
  await expect(page.getByTestId(`team-preset-row-${CREATED_PRESET_ID}`)).toBeVisible();
  await page.getByTestId("teams-back-to-chat").click();
  await expect(page.getByTestId("active-team-preset-pill")).toHaveCount(0);

  // Connect the team via the composer + menu -> Teams cascading submenu.
  await page.getByRole("button", { name: "Add context" }).click();
  await page.getByTestId("plus-menu-teams-trigger").click();
  await expect(page.getByTestId("plus-menu-teams-submenu")).toBeVisible();
  await page.getByTestId(`plus-menu-team-option-${CREATED_PRESET_ID}`).click();
  await expect(page.getByTestId("active-team-preset-pill")).toContainText("Release Squad");
  await expect(page.getByTestId("active-team-preset-pill")).toContainText("3 members");

  // Clear from pill, jump to Teams via Manage teams…, connect via Use, and return to chat.
  await page.getByTestId("active-team-preset-clear").click();
  await expect(page.getByTestId("active-team-preset-pill")).toHaveCount(0);
  await page.getByRole("button", { name: "Add context" }).click();
  await page.getByTestId("plus-menu-teams-trigger").click();
  await page.getByTestId("plus-menu-manage-teams").click();
  await expect(page.getByTestId("teams-workspace-view")).toBeVisible();
  await page.getByTestId(`team-preset-select-${CREATED_PRESET_ID}`).click();
  await expect(page.getByTestId(`team-preset-select-${CREATED_PRESET_ID}`)).toHaveText("Active");
  await page.getByRole("button", { name: "Open in chat" }).click();
  await expect(page.getByTestId("active-team-preset-pill")).toContainText("Release Squad");

  // 2. Sending a message forwards teamPresetId in /api/chat/stream.
  await page.getByTestId("chat-composer").fill("Run the release squad check.");
  await page.getByTestId("chat-composer").press("Enter");
  await expect.poll(() => streamPayloads.length).toBe(1);
  expect(streamPayloads[0]?.teamPresetId).toBe(CREATED_PRESET_ID);

  // 3. Open the settled swarm panel and run selective re-execution on disputed "researcher".
  await page.getByRole("button", { name: /3 subagents/i }).click();
  await expect(page.getByTestId("selective-rerun-section")).toBeVisible();
  await page.getByTestId("selective-rerun-toggle").click();
  await page.getByTestId("selective-rerun-member-researcher").check();

  // Downstream "verifier" is automatically tagged while independent "analyst" is preserved.
  await expect(page.getByTestId("selective-rerun-downstream-verifier")).toBeVisible();
  await expect(page.getByTestId("selective-rerun-preview")).toContainText(
    "Will re-run 2 (researcher, verifier) · Preserve 1 (analyst)"
  );

  await page.getByTestId("selective-rerun-instruction").fill("Double-check migration constraints");
  await page.getByTestId("selective-rerun-submit").click();

  await expect.poll(() => rerunPayloads.length).toBe(1);
  expect(rerunPayloads[0]).toMatchObject({
    teamPresetId: CREATED_PRESET_ID,
    parentRunId: RUN_ID,
    disputedMemberIds: ["researcher"],
    instruction: "Double-check migration constraints",
  });

  await expect(page.getByTestId("selective-rerun-result")).toBeVisible();
  await expect(page.getByTestId("selective-rerun-executed-researcher")).toContainText(
    "Re-checked architecture constraints."
  );
  await expect(page.getByTestId("selective-rerun-executed-verifier")).toContainText(
    "Re-verified updated researcher output."
  );
  await expect(page.getByTestId("selective-rerun-reused-analyst")).toContainText("Analyst");
  await expect(page.getByTestId("selective-rerun-verifier")).toContainText(
    "Selective re-run reconciled researcher and verifier cleanly."
  );
});
