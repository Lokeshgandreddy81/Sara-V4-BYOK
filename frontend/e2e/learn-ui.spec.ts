import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const SHOTS_DIR =
  "/Users/lokeshgandreddy/.gemini/antigravity/brain/410b0574-3dfe-4195-98ce-fd45ad9991c9/verify-learn";
mkdirSync(SHOTS_DIR, { recursive: true });

const LEARN_BLOCK = [
  "Captured this as a reusable rule.",
  "```sara-learn-draft",
  JSON.stringify({
    title: "Prefer Vitest over Jest",
    summary: "Apply when adding or editing unit tests in TypeScript workspaces.",
    recommendedTarget: "instructions",
    rule: "Use Vitest instead of Jest for unit tests. Keep test files adjacent to the module they verify and assert observable behavior over implementation details.",
  }),
  "```",
].join("\n");

for (const theme of ["dark-modern", "total-default"] as const) {
  test(`learn full UI flow: inline prefix, draft card, edit & save (${theme})`, async ({
    page,
  }) => {
    await page.addInitScript((id) => {
      localStorage.setItem("sara_color_theme_v1", id);
    }, theme);
    await page.setViewportSize({ width: 1440, height: 920 });

    const capturedRequests: Array<Record<string, unknown>> = [];
    let savedInstructions = "";
    const sara = await openSara(page, {
      providers: ["anthropic"],
      done: (body) => {
        capturedRequests.push(body);
        return { content: LEARN_BLOCK };
      },
    });

    await page.route("**/api/chat/preferences", async (route) => {
      if (route.request().method() === "PUT") {
        const body = route.request().postDataJSON() as { customInstructions?: string };
        savedInstructions = body.customInstructions ?? "";
        await route.fulfill({
          json: { customInstructions: savedInstructions, updatedAt: Date.now() },
        });
        return;
      }
      await route.fulfill({
        json: { customInstructions: savedInstructions, updatedAt: Date.now() },
      });
    });

    await sara.composer.click();
    await sara.composer.fill("/learn ");
    const pill = page.getByTestId("learn-drafting-pill");
    await expect(pill).toBeVisible();
    await expect(sara.composer).toHaveValue("");

    await sara.composer.fill("Always use Vitest instead of Jest for TypeScript tests");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(pill).toBeHidden();

    await expect(sara.log.getByTestId("learn-user-badge")).toBeVisible();
    await expect(sara.log.getByTestId("learn-draft-card")).toBeVisible();
    await expect(sara.log.getByTestId("learn-token-estimate")).toContainText("tok");
    expect(capturedRequests[0]?.["learnMode"]).toBe(true);

    await sara.log.getByTestId("learn-draft-card").screenshot({
      path: path.join(SHOTS_DIR, `learn-card-${theme}.png`),
      animations: "disabled",
    });
    await page.screenshot({
      path: path.join(SHOTS_DIR, `learn-screen-${theme}.png`),
      animations: "disabled",
    });

    // Edit inline and save to Custom instructions
    await sara.log.getByTestId("learn-edit-toggle").click();
    await sara.log
      .getByTestId("learn-rule-editor")
      .fill("Use Vitest instead of Jest for all TypeScript unit tests.");
    await sara.log.getByTestId("learn-save-button").click();
    await expect(sara.log.getByTestId("learn-save-button")).toContainText("Saved");
    expect(savedInstructions).toBe("Use Vitest instead of Jest for all TypeScript unit tests.");
  });
}
