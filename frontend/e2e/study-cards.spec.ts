import { expect, test } from "@playwright/test";
import type { TeachingPracticeMetadata } from "@charan-interiors/contracts";
import { openSara } from "./fakeSara";

test("a question without any other text is shown, stays after a reload and can be answered", async ({
  page,
}) => {
  const question = "Which structure is last in, first out?";
  const teachingPractice: TeachingPracticeMetadata = {
    mode: "teaching",
    phase: "prober",
    openQuestion: {
      id: "probe-1",
      kind: "probe",
      question,
      options: [
        { label: "Stack", value: "Stack" },
        { label: "Queue", value: "Queue" },
      ],
    },
  };
  const sara = await openSara(page, {
    providers: ["anthropic"],
    done: ({ messages }) => (messages.length > 1 ? {} : { content: "", teachingPractice }),
  });
  await sara.ask("/teaching stacks");
  await expect(sara.log.getByText(question)).toHaveCount(1);
  await expect(sara.log.getByRole("status")).toHaveText("Sara's response is complete.");

  await expect.poll(() => sara.conversations[0]!.messages.length).toBe(2);
  await page.reload();
  await expect(sara.log.getByText(question)).toHaveCount(1);
  await sara.log.getByRole("radio", { name: "Stack" }).click();
  await sara.log.getByRole("button", { name: "Submit" }).click();
  await expect(sara.log).toContainText("Answer 2.");
  expect(sara.refused).toEqual([]);
});

test("the side bar counts the due cards, and a card that wasn't known comes back", async ({
  page,
}) => {
  const card = (id: string, reps = 0) => ({
    conversationId: "saved-1",
    deckId: "deck",
    deckTitle: "Biology",
    card: { id, front: `Front of ${id}`, tags: [], schedule: { state: "learning", due: 0, reps } },
    intervalPreviews: {},
  });
  let due = [card("a"), card("b")];
  const rated: Array<[string, number]> = [];
  await openSara(page, {
    providers: ["anthropic"],
    api: (path, body) => {
      if (path === "chat/flashcards/due")
        return { totalDue: due.length, totalCards: 2, dueCards: due, nextDue: null };
      const [, id, action] = /^chat\/flashcards\/(\w+)\/(reveal|rate)$/.exec(path) ?? [];
      if (action === "reveal") return { back: `Back of ${id}` };
      if (action !== "rate") return undefined;
      const { rating } = body as { rating: number };
      rated.push([id!, rating]);
      const reps = due.find((item) => item.card.id === id)!.card.schedule.reps + 1;
      due = due.filter((item) => item.card.id !== id);
      if (rating === 1) due = [...due, card(id!, reps)];
      return { stats: { dueNow: due.length } };
    },
  });
  const pill = page.getByTestId("sidebar-due-flashcards-pill");
  await expect(pill).toHaveText("Due Review2");
  await pill.click();

  const review = page.getByRole("dialog");
  for (const [id, key] of [
    ["a", 1],
    ["b", 3],
    ["a", 3],
  ] as const) {
    await expect(review.getByTestId("flashcard-front")).toHaveText(`Front of ${id}`);
    await expect(review).not.toContainText("Back of");
    await page.keyboard.press("Space");
    await expect(review.getByTestId("flashcard-back")).toContainText(`Back of ${id}`);
    await page.keyboard.press(String(key));
  }
  await expect(review).toContainText("All due cards reviewed.");
  expect(rated).toEqual([
    ["a", 1],
    ["b", 3],
    ["a", 3],
  ]);
  await review.getByRole("button", { name: "Done" }).click();
  await expect(pill).toHaveCount(0);
});
