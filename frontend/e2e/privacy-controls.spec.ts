import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

type PrivacyRequest = { method: string; path: string; body: Record<string, unknown> | null };

/** A signed-in user and a privacy ledger that remembers what was saved, as the server does. */
async function mockApi(page: Page): Promise<PrivacyRequest[]> {
  const requests: PrivacyRequest[] = [];
  const consents = new Map<string, { purpose: string; status: string; grantedAt: number }>();

  await page.addInitScript(() => {
    // Keep a sign-out that the page itself did: erasing signs the user out, then loads /sign-in.
    if (!localStorage.getItem("sara-e2e-signed-out")) {
      localStorage.setItem("sara-e2e-signed-out", "false");
    }
    localStorage.setItem("sara_welcome_screen_intro_v7_e2e-sara-mobile-user", "true");
    localStorage.setItem("sara_customize_intro_v7_e2e-sara-mobile-user", "true");
  });

  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const method = request.method();

      if (path.startsWith("/api/privacy/")) {
        const body = method === "POST" ? (request.postDataJSON() as Record<string, unknown>) : null;
        requests.push({ method, path, body });

        if (path === "/api/privacy/consent" && method === "GET") {
          return route.fulfill({ json: { consents: [...consents.values()] } });
        }
        if (path === "/api/privacy/consent" && body) {
          const purpose = String(body["purpose"]);
          const consent = { purpose, status: String(body["status"]), grantedAt: Date.now() };
          consents.set(purpose, consent);
          return route.fulfill({ status: 201, json: { consent } });
        }
        if (path === "/api/privacy/age-attestation" && body?.["isAdult"] === true) {
          const purpose = "age_18_plus_attestation";
          const consent = { purpose, status: "granted", grantedAt: Date.now() };
          consents.set(purpose, consent);
          return route.fulfill({ status: 201, json: { verifiedAdult: true, consent } });
        }
        if (path === "/api/privacy/export") {
          return route.fulfill({ json: { schema: "sara.dpdp.export.v2", data: {} } });
        }
        if (path === "/api/privacy/erasure") {
          return route.fulfill({ json: { erased: true } });
        }
      }
      if (path === "/api/conversations") return route.fulfill({ json: { conversations: [] } });
      if (path === "/api/projects") return route.fulfill({ json: { projects: [] } });
      if (path === "/api/chat/workspace/sessions") return route.fulfill({ json: { sessions: [] } });
      return route.fulfill({ json: {} });
    }
  );
  return requests;
}

async function openPrivacy(page: Page, accountMenu = "primary-navigation-rail-account") {
  await page.getByTestId(accountMenu).locator('button[aria-haspopup="menu"]').click();
  await page
    .getByRole("menu", { name: "Account menu" })
    .getByRole("menuitem", { name: "Privacy" })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: "Privacy", exact: true })).toBeVisible();
}

test("a signed-in user can reach and use every privacy control", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const requests = await mockApi(page);
  const consentStatus = (purpose: string) =>
    requests.filter((request) => request.body?.["purpose"] === purpose).at(-1)?.body?.["status"];
  await page.goto("/chat", { waitUntil: "domcontentloaded" });
  await openPrivacy(page);

  await test.step("redaction can be turned on and off", async () => {
    const redaction = page.getByRole("switch", { name: "Pre-BYOK PII redaction" });
    await expect(redaction).toHaveAttribute("aria-checked", "false");
    await redaction.click();
    await expect(redaction).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => consentStatus("pii_redaction_before_provider")).toBe("granted");
    await redaction.click();
    await expect(redaction).toHaveAttribute("aria-checked", "false");
    await expect.poll(() => consentStatus("pii_redaction_before_provider")).toBe("withdrawn");
  });

  await test.step("consent can be granted, narrowed and withdrawn", async () => {
    await page.getByRole("button", { name: "Grant Consent" }).click();
    await expect(page.getByText(/^Consent recorded/)).toBeVisible();
    await expect.poll(() => consentStatus("byok_inference")).toBe("granted");
    await expect.poll(() => consentStatus("memory_storage")).toBe("granted");

    await page.getByRole("switch", { name: "Workspace Memory & File Search" }).click();
    await expect.poll(() => consentStatus("memory_storage")).toBe("withdrawn");
    expect(consentStatus("byok_inference")).toBe("granted");

    await page.getByRole("button", { name: "Withdraw" }).click();
    await expect(page.getByText(/^Consent withdrawn/)).toBeVisible();
    await expect.poll(() => consentStatus("byok_inference")).toBe("withdrawn");
  });

  await test.step("the age confirmation is saved and still shown after a reload", async () => {
    await page.getByRole("button", { name: "Confirm 18+" }).click();
    await expect(page.getByText("18+ Attestation Verified")).toBeVisible();
    await page.goto("/chat", { waitUntil: "domcontentloaded" });
    await openPrivacy(page);
    await expect(page.getByText("18+ Attestation Verified")).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm 18+" })).toHaveCount(0);
  });

  await test.step("the data can be downloaded", async () => {
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download", exact: true }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe("sara-my-data.json");
    expect(JSON.parse(await readFile(await download.path(), "utf8"))).toMatchObject({
      schema: "sara.dpdp.export.v2",
    });
    await expect(page.getByRole("status")).toHaveText("Your data is downloaded.");
  });

  await test.step("erasing asks first, can be cancelled, then erases and signs out", async () => {
    const erasures = () => requests.filter(({ path }) => path === "/api/privacy/erasure");
    await page.getByRole("button", { name: "Erase my data" }).click();
    await expect(page.getByText("You can't undo it.")).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Erase everything" })).toHaveCount(0);
    expect(erasures()).toHaveLength(0);

    await page.getByRole("button", { name: "Erase my data" }).click();
    await page.getByRole("button", { name: "Erase everything" }).click();
    await expect(page.getByText("Your data is erased.")).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in\?erased=1$/);
    expect(erasures().map(({ body }) => body)).toEqual([{ confirm: "DELETE_MY_DATA" }]);
  });
});

test("the privacy controls can be reached and fit on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto("/chat", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Open sidebar" }).click();
  await openPrivacy(page, "mobile-account-menu");

  const panel = page.getByTestId("privacy-dpdp-panel");
  await panel.getByRole("button", { name: "Erase my data" }).click();
  const controls = panel.getByRole("button").or(panel.getByRole("switch"));
  // Grant, both ages, Download, Cancel, Erase, two languages, redaction and three purposes.
  await expect(controls).toHaveCount(12);
  for (const control of await controls.all()) {
    await control.scrollIntoViewIfNeeded();
    await expect(control).toBeInViewport({ ratio: 1 });
  }
});
