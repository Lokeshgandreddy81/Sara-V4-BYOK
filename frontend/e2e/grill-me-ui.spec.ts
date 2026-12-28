import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const SHOTS_DIR =
  "/Users/lokeshgandreddy/.gemini/antigravity/brain/410b0574-3dfe-4195-98ce-fd45ad9991c9/verify";
mkdirSync(SHOTS_DIR, { recursive: true });

const QUESTION_BLOCK = [
  "One quick check before we draft the plan.",
  "```sara-grill-question",
  JSON.stringify({
    questionNumber: 2,
    estimatedTotal: 4,
    topic: "Sessions & Identity",
    question: "How should multi-workspace users switch when one org requires SAML SSO?",
    rationale: "Affects session storage, middleware checks, and logout blast radius.",
    options: [
      {
        id: "1",
        label: "Single session + per-org SSO step-up",
        description:
          "Smooth workspace switching; enforces fresh SAML assertion only for protected orgs.",
        recommended: true,
      },
      {
        id: "2",
        label: "Isolated sessions per workspace",
        description: "Strictest boundary, but forces users to re-authenticate on every org switch.",
      },
      {
        id: "3",
        label: "Enforce SSO by verified email domain",
        description: "Zero split state across orgs, though personal side-workspaces get blocked.",
      },
    ],
  }),
  "```",
].join("\n");

const BRIEF_BLOCK = [
  "All key decisions are locked.",
  "```sara-grill-brief",
  JSON.stringify({
    title: "Team Auth & Workspace SSO",
    decisions: [
      { id: "Q1", area: "Fallback", choice: "Magic link for non-SSO orgs only" },
      { id: "Q2", area: "Org switching", choice: "Single session + SAML step-up" },
      { id: "Q3", area: "Provisioning", choice: "SCIM v2 + owner override" },
      { id: "Q4", area: "Audit retention", choice: "90-day log, CSV export" },
    ],
    assumptions: ["Existing user IDs remain stable across SSO linking."],
    deferred: ["Mobile biometric re-auth — wait until post-rollout metrics."],
  }),
  "```",
].join("\n");

for (const theme of ["dark-modern", "total-default"] as const) {
  test(`grill-me full UI flow: prefix, question card, status bar & brief (${theme})`, async ({
    page,
  }) => {
    await page.addInitScript((id) => {
      localStorage.setItem("sara_color_theme_v1", id);
    }, theme);
    await page.setViewportSize({ width: 1440, height: 920 });

    let turn = 0;
    const capturedRequests: Array<Record<string, unknown>> = [];
    const sara = await openSara(page, {
      providers: ["anthropic"],
      done: (body) => {
        capturedRequests.push(body);
        turn += 1;
        return { content: turn === 1 ? QUESTION_BLOCK : BRIEF_BLOCK };
      },
    });

    // 1. Trigger /grill-me inline prefix without boilerplate
    await sara.composer.click();
    await sara.composer.fill("/grill-me ");
    const pill = page.getByTestId("grill-me-drafting-pill");
    await expect(pill).toBeVisible();
    await expect(sara.composer).toHaveValue("");

    await sara.composer.fill("Design the team auth & workspace SSO flow");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(pill).toBeHidden();

    // 2. Clean user bubble + interactive Question Card + persistent Status Bar
    await expect(sara.log.getByTestId("grill-me-user-badge")).toBeVisible();
    await expect(sara.log.getByTestId("grill-me-question-card")).toBeVisible();
    await expect(sara.log.getByTestId("grill-me-step-pill")).toHaveText("Q2 / ~4");
    await expect(page.getByTestId("grill-me-status-bar")).toBeVisible();
    await expect(page.getByTestId("grill-me-status-counters")).toContainText("1 decided · Q2/~4");
    expect(capturedRequests[0]?.["grillMeMode"]).toBe(true);
    expect(capturedRequests[0]?.["swarmMode"]).toBe("plan");
    await expect(sara.log).toContainText("One quick check before we draft the plan.");

    await page.screenshot({
      path: path.join(SHOTS_DIR, `real-question-${theme}.png`),
      animations: "disabled",
    });
    await sara.log.getByTestId("grill-me-question-card").screenshot({
      path: path.join(SHOTS_DIR, `card-crop-${theme}.png`),
      animations: "disabled",
    });

    // 3. Accept recommended option → renders Alignment Brief card
    await sara.log.getByTestId("grill-me-accept-button").click();
    await expect(sara.log.getByTestId("grill-me-brief-card")).toBeVisible();
    await expect(sara.log.getByTestId("grill-me-notes-toggle")).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    await sara.log.getByTestId("grill-me-notes-toggle").click();
    await expect(sara.log.getByTestId("grill-me-notes-toggle")).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    await expect(page.getByTestId("grill-me-status-counters")).toContainText("4 decided · ready");

    await page.screenshot({
      path: path.join(SHOTS_DIR, `real-brief-${theme}.png`),
      animations: "disabled",
    });

    // 4. End exits status bar cleanly
    await page.getByTestId("grill-me-end-button").click();
    await expect(page.getByTestId("grill-me-status-bar")).toHaveCount(0);
  });
}
