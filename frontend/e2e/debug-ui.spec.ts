import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const SHOTS_DIR =
  "/Users/lokeshgandreddy/.gemini/antigravity/brain/410b0574-3dfe-4195-98ce-fd45ad9991c9/verify-debug";
mkdirSync(SHOTS_DIR, { recursive: true });

const CHALLENGE = {
  id: "dbg-off-by-one",
  title: "Off-by-one Retry Window",
  symptom:
    "Retries fire 4 times instead of `maxRetries = 3`, causing duplicate webhook deliveries on timeout.",
  language: "JavaScript",
  buggyCode: [
    "export function shouldRetry(attempt, maxRetries = 3) {",
    "  // Bug: inclusive bound triggers an extra retry",
    "  return attempt <= maxRetries;",
    "}",
  ].join("\n"),
  testCases: [
    { id: "t1", name: "stops after maxRetries attempts" },
    { id: "t2", name: "allows retry when attempt < maxRetries" },
  ],
  hiddenTestCount: 2,
  hints: [
    "Trace attempt values starting at 0 vs 1.",
    "Check whether `attempt <= maxRetries` allows an extra pass when `attempt === 3`.",
  ],
  solutionRevealed: false,
  createdAt: Date.now(),
};

const DEBUG_META = {
  mode: "debug" as const,
  activeChallengeId: CHALLENGE.id,
  challenge: CHALLENGE,
};

const FIXED_GRADE = {
  challengeId: CHALLENGE.id,
  passed: true,
  passedCount: 4,
  totalCount: 4,
  visiblePassedCount: 2,
  visibleTotalCount: 2,
  hiddenPassedCount: 2,
  hiddenTotalCount: 2,
  testResult: {
    status: "passed" as const,
    exitCode: 0,
    stdout: "",
    stderr: "",
    stdoutTruncated: false,
    stderrTruncated: false,
  },
  caseResults: [
    { id: "t1", name: "stops after maxRetries attempts", passed: true, hidden: false },
    { id: "t2", name: "allows retry when attempt < maxRetries", passed: true, hidden: false },
    { id: "h1", name: "handles maxRetries = 0", passed: true, hidden: true },
    { id: "h2", name: "handles negative attempt", passed: true, hidden: true },
  ],
  diagnostics: [],
  solutionRevealed: true,
  referenceFix: "export function shouldRetry(attempt, maxRetries = 3) {\n  return attempt < maxRetries;\n}",
  rootCause: "Inclusive comparison `<=` allowed a fourth retry when `attempt === maxRetries`.",
  attemptNumber: 1,
};

for (const theme of ["dark-modern", "total-default"] as const) {
  test(`debug full UI flow: inline prefix, patch card, grade & reference fix (${theme})`, async ({
    page,
  }) => {
    await page.addInitScript((id) => {
      localStorage.setItem("sara_color_theme_v1", id);
    }, theme);
    await page.setViewportSize({ width: 1440, height: 920 });

    const sara = await openSara(page, {
      providers: ["anthropic"],
      done: () => ({
        content: "Here is a realistic retry-loop regression to diagnose and patch.",
        debug: DEBUG_META,
      }),
    });

    await page.route("**/api/chat/debug-lab/*/submit", async (route) => {
      await route.fulfill({
        status: 200,
        json: {
          grade: FIXED_GRADE,
          challenge: {
            ...CHALLENGE,
            solutionRevealed: true,
            referenceFix: FIXED_GRADE.referenceFix,
            rootCause: FIXED_GRADE.rootCause,
          },
        },
      });
    });

    await sara.composer.click();
    await sara.composer.fill("/debug ");
    const pill = page.getByTestId("debug-drafting-pill");
    await expect(pill).toBeVisible();
    await expect(sara.composer).toHaveValue("");

    await sara.composer.fill("Retry window off-by-one");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(pill).toBeHidden();

    await expect(sara.log.getByTestId("debug-user-badge")).toBeVisible();
    await expect(sara.log.getByTestId("debug-lab-card")).toBeVisible();
    await expect(sara.log.getByTestId("debug-card-hidden-count")).toHaveText(
      "2 hidden regression tests"
    );

    await sara.log.getByTestId("debug-lab-card").screenshot({
      path: path.join(SHOTS_DIR, `debug-open-${theme}.png`),
      animations: "disabled",
    });

    await sara.log
      .getByTestId("debug-editor-textarea")
      .fill("export function shouldRetry(attempt, maxRetries = 3) {\n  return attempt < maxRetries;\n}");
    await sara.log.getByTestId("debug-submit-button").click();

    await expect(sara.log.getByTestId("debug-result-badge")).toHaveText(
      "Bug fixed · all tests passed"
    );
    await expect(sara.log.getByTestId("debug-solution-body")).toBeVisible();
    await expect(sara.log.getByTestId("debug-diff-view")).toBeVisible();

    await sara.log.getByTestId("debug-lab-card").screenshot({
      path: path.join(SHOTS_DIR, `debug-passed-${theme}.png`),
      animations: "disabled",
    });
    await page.screenshot({
      path: path.join(SHOTS_DIR, `debug-screen-${theme}.png`),
      animations: "disabled",
    });
  });
}
