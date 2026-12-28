import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const SHOTS_DIR =
  "/Users/lokeshgandreddy/.gemini/antigravity/brain/410b0574-3dfe-4195-98ce-fd45ad9991c9/verify-practice";
mkdirSync(SHOTS_DIR, { recursive: true });

const ACTIVE_PRACTICE = {
  mode: "practice" as const,
  topic: "Binary Search Invariants",
  activeProblemId: "prob-bs-1",
  activeProblem: {
    id: "prob-bs-1",
    statement:
      "Given a sorted array with duplicate values, write the loop condition and midpoint update that reliably finds the FIRST index equal to `target` without entering an infinite loop.",
    mode: "discrimination" as const,
    target: ["Loop invariants", "Boundary conditions"],
  },
};

const CONCLUDED_PRACTICE = {
  mode: "practice" as const,
  topic: "Binary Search Invariants",
  concludePaused: true,
  lastConcludedProblem: {
    problemId: "prob-bs-1",
    statement: ACTIVE_PRACTICE.activeProblem.statement,
    outcome: "solved" as const,
    verdict:
      "Solid invariant — keeping `hi = mid` when `nums[mid] >= target` preserves the first match inside `[lo, hi]`.",
    rung: "R2" as const,
    missClass: null,
    retest: true,
    modelSolution:
      "Use `lo = 0, hi = nums.length`, loop while `lo < hi`, and compute `mid = lo + Math.floor((hi - lo) / 2)`. If `nums[mid] < target`, move `lo = mid + 1`; otherwise shrink `hi = mid`. At exit, check `nums[lo] === target`.",
    concludedAt: Date.now(),
  },
};

for (const theme of ["dark-modern", "total-default"] as const) {
  test(`practice full UI flow: inline prefix, problem card & conclude card (${theme})`, async ({
    page,
  }) => {
    await page.addInitScript((id) => {
      localStorage.setItem("sara_color_theme_v1", id);
    }, theme);
    await page.setViewportSize({ width: 1440, height: 920 });

    let turn = 0;
    const sara = await openSara(page, {
      providers: ["anthropic"],
      done: () => {
        turn += 1;
        if (turn === 1) {
          return {
            content: "Here is a focused boundary problem to test your invariant.",
            teachingPractice: ACTIVE_PRACTICE,
          };
        }
        return {
          content: "Nice work closing the loop cleanly.",
          teachingPractice: CONCLUDED_PRACTICE,
        };
      },
    });

    await sara.composer.click();
    await sara.composer.fill("/practice ");
    const pill = page.getByTestId("practice-drafting-pill");
    await expect(pill).toBeVisible();
    await expect(sara.composer).toHaveValue("");

    await sara.composer.fill("Binary Search Invariants");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(pill).toBeHidden();

    await expect(sara.log.getByTestId("practice-user-badge")).toBeVisible();
    await expect(sara.log.getByTestId("practice-problem-card")).toBeVisible();
    await expect(sara.log.getByTestId("practice-demand-mode-badge")).toHaveText("Discrimination");

    await sara.log.getByTestId("practice-problem-card").screenshot({
      path: path.join(SHOTS_DIR, `practice-problem-${theme}.png`),
      animations: "disabled",
    });

    await sara.log
      .getByTestId("practice-attempt-input")
      .fill("Loop while lo < hi; if nums[mid] < target set lo = mid + 1, else set hi = mid.");
    await sara.log.getByTestId("practice-submit-attempt-button").click();

    await expect(sara.log.getByTestId("practice-conclude-card")).toBeVisible();
    await expect(sara.log.getByTestId("conclude-outcome-badge")).toHaveText("Solved");
    await expect(sara.log.getByTestId("practice-next-problem-cta")).toBeVisible();

    await sara.log.getByTestId("practice-conclude-card").screenshot({
      path: path.join(SHOTS_DIR, `practice-conclude-${theme}.png`),
      animations: "disabled",
    });
    await page.screenshot({
      path: path.join(SHOTS_DIR, `practice-screen-${theme}.png`),
      animations: "disabled",
    });
  });
}
