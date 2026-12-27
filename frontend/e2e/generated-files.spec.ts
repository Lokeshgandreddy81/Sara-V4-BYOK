import { expect, test } from "@playwright/test";
import { openSara } from "./fakeSara";

const PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

test("a picture that Sara made is shown, and a file downloads with the user's sign-in", async ({
  page,
}) => {
  const sara = await openSara(page, {
    providers: ["anthropic"],
    done: () => ({
      content:
        "![A red lamp](/api/conversations/saved-1/files/lamp.png)\n\nHere is [the report](/api/conversations/saved-1/files/report.txt) and [a page](https://example.com/files/other.txt).",
    }),
  });
  const signIns = new Set<string | undefined>();
  let isMissing = false;
  await page.route("**/api/conversations/*/files/*", (route) => {
    signIns.add(route.request().headers()["authorization"]?.split(" ")[0]);
    if (isMissing) return route.fulfill({ status: 410, json: { error: "Gone" } });
    const name = new URL(route.request().url()).pathname.split("/").at(-1)!;
    return route.fulfill({
      headers: {
        "Content-Disposition": `attachment; filename="${name}"`,
        "Content-Type": "application/octet-stream",
      },
      body: name === "lamp.png" ? PICTURE : "The lamp works.",
    });
  });
  await sara.ask("Make a picture of a lamp and a report.");

  const picture = sara.log.getByRole("img", { name: "A red lamp" });
  await expect(picture).toBeVisible();
  await expect
    .poll(() => picture.evaluate((image) => (image as HTMLImageElement).naturalWidth))
    .toBe(1);

  await sara.log.getByRole("button", { name: "Open picture: A red lamp" }).click();
  const viewer = page.getByRole("dialog");
  await expect(viewer.getByRole("img", { name: "A red lamp" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();

  const link = sara.log.getByRole("link", { name: "the report" });
  const download = page.waitForEvent("download");
  await link.click();
  expect((await download).suggestedFilename()).toBe("report.txt");
  expect([...signIns]).toEqual(["Bearer"]);
  await expect(sara.log.getByRole("link", { name: "a page" })).toHaveAttribute(
    "href",
    "https://example.com/files/other.txt"
  );

  isMissing = true;
  await link.click();
  await expect(sara.log.getByText("Could not be downloaded. Try again.")).toBeVisible();
});
