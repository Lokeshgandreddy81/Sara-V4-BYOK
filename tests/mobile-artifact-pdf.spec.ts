import { expect, test, type Page } from "@playwright/test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const screenshots = path.resolve("audit-screenshots/artifacts");
const portraitWidths = [320, 375, 414, 768, 1024, 1440];
const longDocumentTitle =
  "A very long mobile document title that should wrap without breaking the preview dialog";
const artifact = {
  id: "mobile-doc-1",
  title: longDocumentTitle,
  category: "Documents",
  content: `# Mobile audit document\n\n${"A long paragraph of useful artifact text for reading at narrow phone widths. ".repeat(20)}\n\n## Second section\n\nThis document contains enough content to verify that preview and editor dialogs remain scrollable.`,
  language: "markdown",
  modelUsed: "fixture-model",
  isShared: false,
  isFavorite: false,
  collection: "Mobile audit collection",
  tags: ["responsive", "long-content"],
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  isOwner: true,
};

async function installArtifactFixtures(page: Page, mode: "empty" | "populated" = "populated") {
  await page.addInitScript(() => {
    const signedOutPaths = new Set([
      "/",
      "/welcome",
      "/sign-in",
      "/auth/callback",
      "/create-account",
      "/verify-email",
      "/auth/confirm",
      "/reset-password",
      "/login",
      "/signup",
    ]);
    localStorage.setItem("sara-e2e-signed-out", String(signedOutPaths.has(location.pathname)));
    localStorage.setItem("sara_artifacts_intro_v7_e2e-sara-mobile-user", "true");
    localStorage.setItem("sara_artifacts_intro_v7", "true");
  });
  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/artifacts" && route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ artifacts: mode === "populated" ? [artifact] : [] }),
        });
        return;
      }
      if (url.pathname === "/api/artifacts" && route.request().method() === "POST") {
        const item = route.request().postDataJSON();
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({
            artifact: {
              ...item,
              id: "imported-mobile-note",
              createdAt: 1_700_000_000_000,
              updatedAt: 1_700_000_000_000,
              isOwner: true,
            },
          }),
        });
        return;
      }
      if (url.pathname === "/api/artifacts/import") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ imported: 0 }),
        });
        return;
      }
      if (url.pathname.endsWith("/share")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ shared: true }),
        });
        return;
      }
      if (url.pathname.endsWith("/versions")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ versions: [] }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({}),
      });
    }
  );
}

async function openArtifacts(
  page: Page,
  width: number,
  height = 900,
  mode: "empty" | "populated" = "populated"
) {
  await page.setViewportSize({ width, height });
  await installArtifactFixtures(page, mode);
  await page.goto("/chat?view=artifacts", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Artifacts" })).toBeVisible({ timeout: 15_000 });
}

async function assertDialogFits(
  page: Page,
  dialog: ReturnType<Page["getByRole"]>,
  width: number,
  height: number
) {
  await expect(dialog).toBeVisible();
  const geometry = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      // Sara zooms <html> (85% on desktop), so scroll widths are in zoomed CSS px; convert them
      // to viewport px before comparing with the viewport width.
      pageWidth: Math.round(
        document.documentElement.scrollWidth * Number(document.documentElement.style.zoom || 1)
      ),
      bodyWidth: Math.round(
        document.body.scrollWidth * Number(document.documentElement.style.zoom || 1)
      ),
      viewportWidth: innerWidth,
      smallTargets: Array.from(
        element.querySelectorAll("button, a[href], input, select, textarea, [role=button]")
      )
        .filter((control) => {
          const style = getComputedStyle(control);
          const box = control.getBoundingClientRect();
          return (
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            box.width > 0 &&
            box.height > 0 &&
            (box.width < 44 || box.height < 44)
          );
        })
        .map((control) => ({
          name: (control.getAttribute("aria-label") || control.textContent || control.tagName)
            .trim()
            .slice(0, 60),
          width: Math.round(control.getBoundingClientRect().width),
          height: Math.round(control.getBoundingClientRect().height),
        })),
    };
  });
  expect(geometry.pageWidth, "document should not scroll horizontally").toBeLessThanOrEqual(width);
  expect(geometry.bodyWidth, "body should not scroll horizontally").toBeLessThanOrEqual(width);
  expect(geometry.left).toBeGreaterThanOrEqual(-1);
  expect(geometry.right).toBeLessThanOrEqual(width + 1);
  expect(geometry.top).toBeGreaterThanOrEqual(-1);
  expect(geometry.bottom).toBeLessThanOrEqual(height + 1);
  if (width < 1024)
    expect(geometry.smallTargets, "visible dialog controls need 44px touch targets").toEqual([]);
  return geometry;
}

test.describe("artifact and document mobile states", () => {
  test.setTimeout(120_000);

  test("empty library opens a usable document editor at every required viewport", async ({
    page,
  }) => {
    await mkdir(screenshots, { recursive: true });
    for (const width of portraitWidths) {
      await openArtifacts(page, width, 900, "empty");
      await expect(page.getByText("Create an artifact", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: /New document/i }).click();
      const dialog = page.getByRole("dialog", { name: "Create artifact" });
      await expect(dialog).toBeVisible();
      const title = dialog.getByLabel("Artifact title");
      const content = dialog.getByLabel("Content");
      await expect(title).toBeVisible();
      await expect(content).toBeVisible();
      if (width <= 1023) {
        expect(await title.evaluate((el) => getComputedStyle(el).fontSize)).toBe("16px");
        expect(await content.evaluate((el) => getComputedStyle(el).fontSize)).toBe("16px");
      }
      await assertDialogFits(page, dialog, width, 900);
      await page.screenshot({
        path: path.join(screenshots, `editor-${width}.png`),
        animations: "disabled",
      });
      await dialog.getByRole("button", { name: "Close artifact editor" }).click();
      await expect(dialog).toHaveCount(0);
    }
  });

  test("Markdown import opens the imported artifact preview at every viewport", async ({
    page,
  }) => {
    await mkdir(screenshots, { recursive: true });
    for (const width of [...portraitWidths, 667]) {
      const height = width === 667 ? 375 : 900;
      await openArtifacts(page, width, height, "empty");
      await page.getByRole("button", { name: "Import" }).click();
      await page.locator('input[type="file"]').setInputFiles({
        name: "Phone safe note.md",
        mimeType: "text/markdown",
        buffer: Buffer.from("# Phone safe note\n\nImported text stays readable on a phone."),
      });
      const dialog = page.getByRole("dialog", { name: "Phone safe note" });
      const geometry = await assertDialogFits(page, dialog, width, height);
      await expect(dialog.getByText("Imported text stays readable on a phone.")).toBeVisible();
      expect(geometry.pageWidth).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: path.join(
          screenshots,
          `import-preview-${width}${width === 667 ? "-landscape" : ""}.png`
        ),
        animations: "disabled",
      });
      await dialog.getByRole("button", { name: "Close artifact preview" }).click();
    }
  });

  test("populated artifact preview, actions, sharing, and export fit across viewport sizes", async ({
    page,
  }) => {
    await mkdir(screenshots, { recursive: true });
    for (const width of [...portraitWidths, 667]) {
      const height = width === 667 ? 375 : 900;
      await openArtifacts(page, width, height, "populated");
      const openButton = page.getByRole("button", { name: `Open ${longDocumentTitle}` });
      await expect(openButton).toBeVisible();
      await openButton.click();
      const dialog = page.getByRole("dialog", { name: longDocumentTitle });
      const geometry = await assertDialogFits(page, dialog, width, height);
      if (width === 320) {
        const content = dialog.locator("div.overflow-y-auto").first();
        const scrollMetrics = await content.evaluate((element) => ({
          overflowY: getComputedStyle(element).overflowY,
          scrollHeight: element.scrollHeight,
          clientHeight: element.clientHeight,
        }));
        expect(scrollMetrics.overflowY).toMatch(/auto|scroll/);
        expect(scrollMetrics.scrollHeight).toBeGreaterThan(scrollMetrics.clientHeight);
        await content.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        await expect(dialog.getByText("Second section")).toBeVisible();
        await content.evaluate((element) => {
          element.scrollTop = 0;
        });
      }
      await page.screenshot({
        path: path.join(screenshots, `preview-${width}.png`),
        animations: "disabled",
      });

      await dialog.getByRole("button", { name: "More" }).click();
      const actions = dialog.getByRole("group", { name: "More artifact actions" });
      await expect(actions).toBeVisible();
      const actionBox = await actions.boundingBox();
      expect(actionBox?.x).toBeGreaterThanOrEqual(-1);
      expect((actionBox?.x ?? 0) + (actionBox?.width ?? 0)).toBeLessThanOrEqual(width + 1);
      if (width < 1024) {
        const actionTargets = await actions.locator("button").evaluateAll((buttons) =>
          buttons
            .map((button) => {
              const rect = button.getBoundingClientRect();
              return {
                text: button.textContent?.trim(),
                width: Math.round(rect.width),
                height: Math.round(rect.height),
              };
            })
            .filter((box) => box.width < 44 || box.height < 44)
        );
        expect(actionTargets).toEqual([]);
      }
      if ([320, 375].includes(width)) {
        await actions.getByRole("button", { name: /Share with signed-in users/i }).click();
        await dialog.getByRole("button", { name: "More" }).click();
        await expect(
          dialog
            .getByRole("group", { name: "More artifact actions" })
            .getByRole("button", { name: /Stop sharing/i })
        ).toBeVisible();
      }
      if (width === 320) {
        const download = page.waitForEvent("download");
        await dialog.getByRole("button", { name: "Export artifact" }).click();
        await expect(download).resolves.toBeTruthy();
      }
      await dialog.getByRole("button", { name: "More" }).click();
      await dialog.getByRole("button", { name: "Close artifact preview" }).click();
      expect(geometry.pageWidth).toBeLessThanOrEqual(width);
    }
  });

  test("editor save controls stay reachable when the mobile viewport height shrinks", async ({
    page,
  }) => {
    await openArtifacts(page, 375, 812, "empty");
    await page.getByRole("button", { name: /New document/i }).click();
    const dialog = page.getByRole("dialog", { name: "Create artifact" });
    await dialog.getByLabel("Artifact title").fill("Keyboard-safe document");
    await dialog.getByLabel("Content").fill("First line\n".repeat(100));
    await page.setViewportSize({ width: 375, height: 360 });
    const form = dialog.locator("form");
    await form.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    const save = dialog.getByRole("button", { name: "Save artifact" });
    await expect(save).toBeVisible();
    const box = await save.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(360);
  });

  test("chapter PDF preview renders and its controls stay inside every viewport", async ({
    page,
  }) => {
    await mkdir(screenshots, { recursive: true });
    const pdf = await PDFDocument.create();
    const pdfPage = pdf.addPage([612, 792]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    pdfPage.drawText("Mobile PDF fixture page 1", { x: 56, y: 720, size: 18, font });
    const pdfBase64 = Buffer.from(await pdf.save()).toString("base64");

    await installArtifactFixtures(page, "empty");
    await page.setViewportSize({ width: 375, height: 900 });
    await page.goto("/chat", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => Boolean((window as any).__SHOBOX_APP_CONTEXT_VALUE__));
    await page.evaluate((base64) => {
      const context = (window as any).__SHOBOX_APP_CONTEXT_VALUE__;
      if (!context) throw new Error("App context unavailable for the PDF fixture");
      const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const file = new File([bytes], "Mobile fixture.pdf", { type: "application/pdf" });
      const photo = {
        id: "mobile-pdf-photo",
        globalIndex: 1,
        file,
        name: "Mobile fixture.pdf",
        displayName: "Mobile fixture.pdf",
        objectUrl: URL.createObjectURL(file),
        mimeType: "application/pdf",
        width: 612,
        height: 792,
        byteSize: file.size,
        status: "done",
        receiptsCount: 1,
      };
      context.setPhotos([photo]);
      context.setRows([
        {
          id: "mobile-pdf-chapter-row",
          row: 1,
          photo_index: 1,
          box_2d: [0, 0, 1000, 1000],
          merchant: "Mobile Chapter One",
          date: null,
          time: null,
          item_count: null,
          printed_total: null,
          handwritten_tip: null,
          final_total: null,
          currency: "USD",
          tax: null,
          tax_label: null,
          category: "Other",
          card_last4: null,
          confidence: {
            merchant: 1,
            date: 1,
            printed_total: 1,
            handwritten_tip: 1,
            currency: 1,
            tax: 1,
          },
          flags: [],
          doc_index: 1,
          doc_name: "Mobile fixture.pdf",
          chapter_number: 1,
          chapter_title: "Mobile Chapter One",
          start_page: 1,
          end_page: 1,
          doc_total_pages: 1,
          content: "A readable chapter for the mobile PDF preview test.",
        },
      ]);
    }, pdfBase64);
    await page.waitForFunction(
      () => (window as any).__SHOBOX_APP_CONTEXT_VALUE__?.photos?.length === 1
    );
    await page.evaluate(() => {
      window.history.pushState({}, "", "/chat?view=chapters");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await expect(page).toHaveURL(/\/chat\?view=chapters/);
    await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Mobile PDF fixture page 1")).toBeVisible({ timeout: 20_000 });

    for (const width of [...portraitWidths, 667]) {
      const height = width === 667 ? 375 : 900;
      await page.setViewportSize({ width, height });
      await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible();
      const measure = () =>
        page.evaluate(() => ({
          width: innerWidth,
          // Sara zooms <html> (85% on desktop), so scroll widths are in zoomed CSS px; convert them
          // to viewport px before comparing with the viewport width.
          pageWidth: Math.round(
            document.documentElement.scrollWidth * Number(document.documentElement.style.zoom || 1)
          ),
          bodyWidth: Math.round(
            document.body.scrollWidth * Number(document.documentElement.style.zoom || 1)
          ),
          smallTargets: Array.from(
            document.querySelectorAll("button, a[href], input, select, textarea")
          )
            .filter((element) => {
              const style = getComputedStyle(element);
              const rect = element.getBoundingClientRect();
              return (
                style.display !== "none" &&
                style.visibility !== "hidden" &&
                rect.width > 0 &&
                rect.height > 0 &&
                (rect.width < 44 || rect.height < 44)
              );
            })
            .map((element) => ({
              label: (element.getAttribute("aria-label") || element.textContent || "")
                .trim()
                .slice(0, 50),
              width: Math.round(element.getBoundingClientRect().width),
              height: Math.round(element.getBoundingClientRect().height),
            })),
        }));
      // Crossing 1024 px changes the page zoom, and the controls ease into their new size.
      if (width < 1024) await expect.poll(async () => (await measure()).smallTargets).toEqual([]);
      const metrics = await measure();
      expect(metrics.pageWidth).toBeLessThanOrEqual(width);
      expect(metrics.bodyWidth).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: path.join(
          screenshots,
          `chapter-pdf-${width}${width === 667 ? "-landscape" : ""}.png`
        ),
        animations: "disabled",
      });
    }
  });
});
