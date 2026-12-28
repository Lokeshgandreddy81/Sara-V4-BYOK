import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const outDir =
  "/Users/lokeshgandreddy/.gemini/antigravity/brain/f9acc38a-7166-4f6f-9eb4-3a49246b543b/flashcards-v2-verify";
mkdirSync(outDir, { recursive: true });

const now = Date.now();
const deck = {
  id: "deck-os-mem",
  ownerId: "e2e-sara-mobile-user",
  title: "OS Memory Management",
  topic: "Operating Systems",
  cardIds: ["c1", "c2", "c3", "c4", "c5", "c6"],
  createdAt: now - 86_400_000,
  updatedAt: now,
};
const dueCard = {
  id: "c1",
  deckId: deck.id,
  propositionName: "Page fault recovery",
  front: "What triggers a page fault in virtual memory, and how does the OS recover?",
  hint: "Check the valid/invalid bit in the page table entry.",
  sourcePageNumber: 14,
  sourceExcerpt:
    "When the MMU encounters an invalid PTE, it raises a trap into the OS page-fault handler, which allocates a free frame, schedules backing-store I/O, and restarts the instruction.",
  tags: ["vm", "paging"],
  schedule: {
    due: now - 60_000,
    stability: 1.2,
    difficulty: 6.5,
    elapsed_days: 1,
    scheduled_days: 1,
    reps: 1,
    lapses: 1,
    learning_steps: 0,
    state: "relearning" as const,
    last_review: now - 86_400_000,
  },
  createdAt: now - 86_400_000,
  updatedAt: now,
};
const flashcardsPayload = {
  mode: "flashcards" as const,
  deckId: deck.id,
  deckTitle: deck.title,
  dueCount: 3,
  totalCards: 6,
  deck,
  stats: {
    states: { new: 1, learning: 1, review: 3, relearning: 1 },
    due: [{ day: "2026-12-28", count: 3 }],
    activity: [{ day: "2026-12-28", count: 4 }],
    totalCards: 6,
    dueNow: 3,
    totalReviews: 9,
    retentionRate: 0.89,
  },
  dueCard,
  intervalPreviews: {
    1: {
      rating: 1,
      label: "Again",
      due: now + 60_000,
      intervalMs: 60_000,
      intervalLabel: "1m",
      scheduledDays: 0,
      state: "relearning" as const,
      nextState: dueCard.schedule,
    },
    2: {
      rating: 2,
      label: "Hard",
      due: now + 600_000,
      intervalMs: 600_000,
      intervalLabel: "10m",
      scheduledDays: 0,
      state: "learning" as const,
      nextState: dueCard.schedule,
    },
    3: {
      rating: 3,
      label: "Good",
      due: now + 345_600_000,
      intervalMs: 345_600_000,
      intervalLabel: "4d",
      scheduledDays: 4,
      state: "review" as const,
      nextState: dueCard.schedule,
    },
    4: {
      rating: 4,
      label: "Easy",
      due: now + 950_400_000,
      intervalMs: 950_400_000,
      intervalLabel: "11d",
      scheduledDays: 11,
      state: "review" as const,
      nextState: dueCard.schedule,
    },
  },
};

const masteryPayload = {
  totalCards: 6,
  forecast: [
    { day: "2026-12-28", offsetDays: 0, averageRetrievability: 0.91, dueCount: 3 },
    { day: "2026-12-30", offsetDays: 2, averageRetrievability: 0.87, dueCount: 1 },
    { day: "2027-01-01", offsetDays: 4, averageRetrievability: 0.82, dueCount: 1 },
    { day: "2027-01-03", offsetDays: 6, averageRetrievability: 0.78, dueCount: 0 },
    { day: "2027-01-05", offsetDays: 8, averageRetrievability: 0.74, dueCount: 1 },
    { day: "2027-01-07", offsetDays: 10, averageRetrievability: 0.71, dueCount: 0 },
    { day: "2027-01-09", offsetDays: 12, averageRetrievability: 0.68, dueCount: 0 },
    { day: "2027-01-11", offsetDays: 14, averageRetrievability: 0.65, dueCount: 0 },
  ],
  examReadiness: {
    examDateIso: "2027-01-18",
    daysUntilExam: 21,
    targetRetention: 0.9,
    totalActiveCards: 6,
    projectedExamRetention: 0.78,
    atRiskCardCount: 2,
    recommendedDailyReviews: 4,
    priorityQueue: [],
  },
  concepts: [
    {
      conceptKey: "Page fault recovery",
      cardCount: 2,
      reviewedCount: 2,
      dueCount: 1,
      averageRetrievability: 0.42,
      averageStabilityDays: 1.2,
      averageDifficulty: 6.5,
      totalLapses: 2,
      masteryScore: 42,
      band: "fragile",
      nextDueAt: now,
    },
    {
      conceptKey: "TLB miss vs fault",
      cardCount: 1,
      reviewedCount: 1,
      dueCount: 1,
      averageRetrievability: 0.68,
      averageStabilityDays: 3.4,
      averageDifficulty: 5.4,
      totalLapses: 0,
      masteryScore: 68,
      band: "developing",
      nextDueAt: now,
    },
    {
      conceptKey: "Thrashing condition",
      cardCount: 1,
      reviewedCount: 1,
      dueCount: 1,
      averageRetrievability: 0.81,
      averageStabilityDays: 9.0,
      averageDifficulty: 4.8,
      totalLapses: 0,
      masteryScore: 81,
      band: "proficient",
      nextDueAt: now,
    },
    {
      conceptKey: "Working set model",
      cardCount: 2,
      reviewedCount: 2,
      dueCount: 0,
      averageRetrievability: 0.95,
      averageStabilityDays: 18.0,
      averageDifficulty: 3.2,
      totalLapses: 0,
      masteryScore: 95,
      band: "mastered",
      nextDueAt: now + 1_555_200_000,
    },
  ],
};

async function assertMasteryGeometry(page: import("@playwright/test").Page) {
  const plot = await page.getByTestId("fc-retention-plot-span").boundingBox();
  const axis = await page.getByTestId("fc-retention-axis-span").boundingBox();
  const today = await page.getByTestId("fc-retention-label-today").boundingBox();
  const end = await page.getByTestId("fc-retention-label-end").boundingBox();
  const canvas = await page.getByTestId("fc-mastery-canvas").boundingBox();
  const report = await page.getByTestId("fsrs-mastery-panel").boundingBox();

  expect(plot).not.toBeNull();
  expect(axis).not.toBeNull();
  expect(today).not.toBeNull();
  expect(end).not.toBeNull();
  expect(canvas).not.toBeNull();
  expect(report).not.toBeNull();
  if (!plot || !axis || !today || !end || !canvas || !report) return;

  expect(Math.abs(plot.x - axis.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(plot.width - axis.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(today.x - axis.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(end.x + end.width - (axis.x + axis.width))).toBeLessThanOrEqual(1);
  const canvasCenter = canvas.y + canvas.height / 2;
  const reportCenter = report.y + report.height / 2;
  expect(Math.abs(reportCenter - canvasCenter)).toBeLessThan(80);
}

async function assertReviewGeometry(
  page: import("@playwright/test").Page,
  placement: "balanced" | "compact"
) {
  const header = await page.getByTestId("fc-review-stage-header").boundingBox();
  const body = await page.getByTestId("fc-review-body").boundingBox();
  const group = await page.getByTestId("fc-review-group").boundingBox();

  expect(header).not.toBeNull();
  expect(body).not.toBeNull();
  expect(group).not.toBeNull();
  if (!header || !body || !group) return;

  const topInset = group.y - body.y;
  const bottomInset = body.y + body.height - group.y - group.height;
  if (placement === "balanced") {
    expect(Math.abs(topInset - bottomInset)).toBeLessThanOrEqual(8);
    return;
  }

  const headerGap = group.y - (header.y + header.height);
  expect(headerGap).toBeGreaterThanOrEqual(24);
  expect(headerGap).toBeLessThanOrEqual(56);
  expect(headerGap / body.height).toBeLessThan(0.1);
  expect(bottomInset).toBeGreaterThan(headerGap * 2);
}

async function runFlow(
  page: import("@playwright/test").Page,
  themeId: string,
  label: string,
  captureShots: boolean
) {
  await page.addInitScript((id) => {
    localStorage.setItem("sara_color_theme_v1", id);
  }, themeId);
  await page.setViewportSize({ width: 1520, height: 920 });

  let revealCalled = false;
  let rateCalled = false;
  const sara = await openSara(page, {
    providers: ["anthropic"],
    done: () => ({ content: "", flashcards: flashcardsPayload }),
  });

  await page.route("**/api/chat/flashcards/*/reveal", async (route) => {
    revealCalled = true;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        back: "A page fault fires when a process accesses a virtual page whose valid/invalid bit is unset. The CPU traps to the OS kernel, loads the missing page from disk into a free frame, updates the page table, and restarts the faulting instruction.",
      }),
    });
  });
  await page.route("**/api/chat/flashcards/*/rate", async (route) => {
    rateCalled = true;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        card: { ...dueCard, schedule: { ...dueCard.schedule, due: now + 345_600_000, reps: 2 } },
        stats: { ...flashcardsPayload.stats, dueNow: 2 },
        flashcards: { ...flashcardsPayload, dueCount: 2, dueCard: undefined },
      }),
    });
  });
  await page.route("**/api/chat/flashcards/mastery*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(masteryPayload),
    });
  });

  // 1. Composer inline flashcards | prefix
  const input = sara.composer;
  await input.click();
  await input.fill("/fl");
  await page
    .getByRole("option", { name: /\/flashcards/i })
    .first()
    .click();
  const fcPill = page.getByTestId("flashcards-drafting-pill");
  await expect(fcPill).toBeVisible();
  await expect(input).toHaveValue("");
  await input.fill("OS Memory Management");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(fcPill).toBeHidden();

  // 2. Open 3-pane Flashcards Workspace
  await expect(sara.log.getByTestId("flashcards-deck-summary")).toBeVisible();
  await expect(sara.log.getByTestId("flashcards-due-card")).toBeVisible();
  if (captureShots) {
    await page.screenshot({
      path: path.join(outDir, `${label}-inline-summary-review.png`),
      animations: "disabled",
    });
  }
  await sara.log.getByTestId("dock-flashcards-button").click();
  await expect(page.getByTestId("flashcard-workspace-view")).toBeVisible();
  await expect(sara.log.getByTestId("flashcards-due-card")).toHaveCount(0);
  await expect(sara.log.getByTestId("dock-flashcards-button")).toContainText("Viewing");
  await expect(sara.composer).toHaveAttribute("placeholder", "Ask Sara about this card…");
  await assertReviewGeometry(page, "balanced");

  if (captureShots) {
    await page.screenshot({
      path: path.join(outDir, `${label}-front.png`),
      animations: "disabled",
    });
  }

  await page.setViewportSize({ width: 1310, height: 1665 });
  await assertReviewGeometry(page, "compact");
  if (captureShots) {
    await page.screenshot({
      path: path.join(outDir, `${label}-front-tall.png`),
      animations: "disabled",
    });
  }
  await page.setViewportSize({ width: 1520, height: 920 });

  // 3. Reveal answer via server endpoint & verify source excerpt renders
  await page.getByTestId("fc-show-answer").click();
  await expect.poll(() => revealCalled).toBe(true);
  await expect(page.getByTestId("flashcard-workspace-view")).toContainText("Source excerpt");
  const sourceDisclosure = page.getByRole("button", { name: "Source excerpt" });
  const sourceExcerpt = page.getByTestId("flashcard-source-excerpt");
  await expect(sourceDisclosure).toHaveAttribute("aria-expanded", "false");
  await expect(sourceExcerpt).toHaveCount(0);
  await sourceDisclosure.click();
  await expect(sourceDisclosure).toHaveAttribute("aria-expanded", "true");
  await expect(sourceExcerpt).toBeVisible();
  await expect(sourceExcerpt).toContainText("invalid PTE");
  await sourceDisclosure.click();
  await expect(sourceDisclosure).toHaveAttribute("aria-expanded", "false");
  await expect(sourceExcerpt).toHaveCount(0);
  await page.waitForTimeout(260);

  if (captureShots) {
    await page.screenshot({
      path: path.join(outDir, `${label}-flipped.png`),
      animations: "disabled",
    });
  }

  await page.setViewportSize({ width: 1310, height: 1665 });
  await assertReviewGeometry(page, "compact");
  if (captureShots) {
    await page.screenshot({
      path: path.join(outDir, `${label}-flipped-tall.png`),
      animations: "disabled",
    });
  }
  await page.setViewportSize({ width: 1520, height: 920 });

  // 4. Switch to Mastery tab & capture sparkline + borderless layout
  await page.getByTestId("fc-tab-mastery").click();
  await expect(page.getByTestId("fsrs-mastery-panel")).toBeVisible();
  await expect(page.getByTestId("fsrs-exam-readiness-summary")).toBeVisible();
  await expect(page.getByTestId("fc-mastery-canvas")).toBeVisible();
  await expect(page.getByTestId("fc-mastery-queue")).toBeVisible();
  await expect(page.getByTestId("fc-mastery-card-c1")).toBeVisible();
  await expect(page.getByTestId("fsrs-mastery-panel")).toContainText("14-day retention");
  await expect(page.getByTestId("fsrs-exam-readiness-summary")).toContainText("At exam · 21d");
  const masteryCanvas = await page.getByTestId("fc-mastery-canvas").boundingBox();
  expect(masteryCanvas?.width ?? 0).toBeGreaterThan(500);
  await assertMasteryGeometry(page);

  if (captureShots) {
    await page.screenshot({
      path: path.join(outDir, `${label}-mastery.png`),
      animations: "disabled",
    });
  }

  await page.setViewportSize({ width: 1100, height: 780 });
  await expect(page.getByTestId("fc-mastery-canvas")).toBeVisible();
  await assertMasteryGeometry(page);
  await page.setViewportSize({ width: 1520, height: 920 });

  // Return to review from the queue while mastery is open, then rate the answer.
  await page.getByTestId("fc-mastery-card-c1").click();
  await expect(page.getByTestId("fc-mastery-canvas")).toHaveCount(0);
  await expect(page.getByTestId("fc-show-answer")).toBeVisible();
  await page.getByTestId("fc-show-answer").click();
  await expect(page.getByTestId("fc-rate-3")).toBeVisible();

  // 5. Rate Good (FSRS-6) & confirm server call
  await page.getByTestId("fc-rate-3").click();
  await expect.poll(() => rateCalled).toBe(true);
}

test("flashcards v2 workspace flow (dark)", async ({ page }, testInfo) => {
  await runFlow(page, "gemini-dark", "flashcards-v3-dark", testInfo.project.name === "chromium");
});

test("flashcards v2 workspace flow (light)", async ({ page }, testInfo) => {
  await runFlow(page, "total-default", "flashcards-v3-light", testInfo.project.name === "chromium");
});
