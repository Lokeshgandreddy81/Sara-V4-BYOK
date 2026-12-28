import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const SHOTS_DIR =
  "/Users/lokeshgandreddy/.gemini/antigravity/brain/410b0574-3dfe-4195-98ce-fd45ad9991c9/verify-teachback";
mkdirSync(SHOTS_DIR, { recursive: true });

const ACTIVE_TEACHBACK = {
  mode: "teachback" as const,
  topic: "JavaScript Event Loop",
  activeSessionId: "tb-1",
  turnCount: 1,
  maxTurns: 3,
  concluded: false,
  session: {
    sessionId: "tb-1",
    topic: "JavaScript Event Loop",
    turnCount: 1,
    maxTurns: 3,
    invariantCount: 4,
    concluded: false,
  },
};

const VERDICT_TEACHBACK = {
  mode: "teachback" as const,
  topic: "JavaScript Event Loop",
  activeSessionId: "tb-1",
  turnCount: 2,
  maxTurns: 3,
  concluded: true,
  verdict: {
    sessionId: "tb-1",
    topic: "JavaScript Event Loop",
    level: "mastered" as const,
    score: 92,
    misconceptionCaught: true,
    misconceptionSummary:
      "You corrected the junior engineer's assumption that setTimeout(0) runs before resolved Promise callbacks.",
    invariants: [
      {
        id: "i1",
        statement: "Call stack runs to completion",
        status: "covered" as const,
        evidence: "Explained synchronous frames clearing before queued callbacks.",
      },
      {
        id: "i2",
        statement: "Microtasks drain before macrotasks",
        status: "covered" as const,
        evidence: "Clearly placed Promise.then ahead of timer callbacks.",
      },
      {
        id: "i3",
        statement: "Rendering frame timing",
        status: "partial" as const,
        evidence: "Mentioned UI paint briefly without noting requestAnimationFrame.",
      },
    ],
    strengths: ["Crisp causal explanation of the microtask queue", "Caught the planted misconception"],
    gaps: ["Tie requestAnimationFrame to the paint step"],
    nextStep: "Trace a mixed async/await, Promise.then, and setTimeout(0) snippet out loud.",
    turnsUsed: 2,
    concludedAt: Date.now(),
  },
};

for (const theme of ["dark-modern", "total-default"] as const) {
  test(`teachback full UI flow: inline prefix, active card & mastery verdict (${theme})`, async ({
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
            content:
              "Wait — so if I call `setTimeout(fn, 0)` before a resolved `Promise.then`, the timer fires first because it was queued first, right?",
            teachback: ACTIVE_TEACHBACK,
          };
        }
        return {
          content: "Nice explanation — here's your mastery breakdown.",
          teachback: VERDICT_TEACHBACK,
        };
      },
    });

    await sara.composer.click();
    await sara.composer.fill("/teachback ");
    const pill = page.getByTestId("teachback-drafting-pill");
    await expect(pill).toBeVisible();
    await expect(sara.composer).toHaveValue("");

    await sara.composer.fill("JavaScript Event Loop");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(pill).toBeHidden();

    await expect(sara.log.getByTestId("teachback-user-badge")).toBeVisible();
    await expect(sara.log.getByTestId("teachback-active-card")).toBeVisible();
    await expect(sara.log.getByTestId("teachback-turn-pill")).toHaveText("Turn 1/3");

    await sara.log.getByTestId("teachback-active-card").screenshot({
      path: path.join(SHOTS_DIR, `tb-active-${theme}.png`),
      animations: "disabled",
    });

    await sara.composer.fill(
      "Not quite — the call stack finishes first, then all Promise microtasks drain before setTimeout macrotasks."
    );
    await page.getByRole("button", { name: "Send message" }).click();

    await expect(sara.log.getByTestId("teachback-verdict-card")).toBeVisible();
    await expect(sara.log.getByTestId("teachback-verdict-level")).toHaveText("Mastered");
    await expect(sara.log.getByTestId("teachback-verdict-score")).toHaveText("92/100");

    await sara.log.getByTestId("teachback-verdict-card").screenshot({
      path: path.join(SHOTS_DIR, `tb-verdict-${theme}.png`),
      animations: "disabled",
    });
    await page.screenshot({
      path: path.join(SHOTS_DIR, `tb-screen-${theme}.png`),
      animations: "disabled",
    });
  });
}
