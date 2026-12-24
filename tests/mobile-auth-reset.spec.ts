import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const widths = [320, 375, 414, 768, 1024, 1440];
const screenshots = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../audit-screenshots"
);
const supabaseOrigin = "https://mobile-test.supabase.co";

async function setSignedOut(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("sara-e2e-signed-out", "true");
  });
}

async function setRecoverySession(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("sara-e2e-signed-out", "false");
    localStorage.setItem(
      "sb-mobile-test-auth-token",
      JSON.stringify({
        access_token: "fixture-recovery-token",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: "fixture-refresh-token",
        user: {
          id: "mobile-recovery-user",
          aud: "authenticated",
          role: "authenticated",
          email: "alex@example.com",
          app_metadata: { provider: "email", providers: ["email"] },
          user_metadata: {},
          created_at: new Date().toISOString(),
        },
      })
    );
  });
}

async function assertResponsiveForm(page: Page, width: number, name: string) {
  const dimensions = await page.evaluate(() => {
    const targets = Array.from(document.querySelectorAll("button, a[href], input, [role=button]"))
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      })
      .map((el) => {
        const rect = el.getBoundingClientRect();
        return { width: rect.width, height: rect.height };
      });
    const inputs = Array.from(document.querySelectorAll("input")).map((input) => ({
      fontSize: Number.parseFloat(getComputedStyle(input).fontSize),
      type: input.getAttribute("type"),
      autocomplete: input.getAttribute("autocomplete"),
    }));
    return {
      viewport: innerWidth,
      // Sara zooms <html> (85% on desktop), so scroll widths are in zoomed CSS px; convert them
      // to viewport px before comparing with the viewport width.
      document: Math.round(
        document.documentElement.scrollWidth * Number(document.documentElement.style.zoom || 1)
      ),
      body: Math.round(
        document.body.scrollWidth * Number(document.documentElement.style.zoom || 1)
      ),
      targets,
      inputs,
    };
  });
  expect(dimensions.document, `${name}: document width at ${width}`).toBeLessThanOrEqual(width);
  expect(dimensions.body, `${name}: body width at ${width}`).toBeLessThanOrEqual(width);
  if (width <= 1023) {
    expect(
      dimensions.targets.filter((target) => target.width < 44 || target.height < 44),
      `${name}: touch targets at ${width}`
    ).toEqual([]);
  }
  if (width <= 767) {
    expect(
      dimensions.inputs.every((input) => input.fontSize >= 16),
      `${name}: input text at ${width}`
    ).toBe(true);
    expect(
      dimensions.inputs.every((input) => input.type && input.autocomplete),
      `${name}: input metadata at ${width}`
    ).toBe(true);
  }
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({
    path: path.join(screenshots, `${name}-${width}.png`),
    animations: "disabled",
  });
}

test.describe("Mobile password recovery", () => {
  test.skip(
    ({ browserName }) => browserName !== "chromium",
    "The focused recovery viewport suite runs in Chromium."
  );

  test("reset request form is usable at every required viewport", async ({ page }) => {
    await setSignedOut(page);
    for (const width of [...widths, 667]) {
      await page.setViewportSize({ width, height: width === 667 ? 375 : 900 });
      await page.goto("/reset-password");
      await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
      const email = page.getByRole("textbox", { name: "Email address" });
      await expect(email).toHaveAttribute("type", "email");
      await expect(email).toHaveAttribute("autocomplete", "email");
      await assertResponsiveForm(page, width, "reset-request");
    }
  });

  test("submitting email sends a recovery request and shows a privacy-safe confirmation", async ({
    page,
  }) => {
    await setSignedOut(page);
    await page.route(`${supabaseOrigin}/auth/v1/recover**`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
    );
    for (const width of [...widths, 667]) {
      await page.setViewportSize({ width, height: width === 667 ? 375 : 900 });
      await page.goto("/reset-password");
      await page.getByRole("textbox", { name: "Email address" }).fill("alex@example.com");
      const request = page.waitForRequest((req) => req.url().includes("/auth/v1/recover"));
      await page.getByRole("button", { name: "Send reset link" }).click();
      const recoveryRequest = await request;
      expect(recoveryRequest.method()).toBe("POST");
      const payload = recoveryRequest.postDataJSON() as { email?: string };
      expect(payload.email).toBe("alex@example.com");
      expect(new URL(recoveryRequest.url()).searchParams.get("redirect_to")).toContain(
        "/auth/callback?next=%2Freset-password%3Fmode%3Dupdate"
      );
      await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
      await assertResponsiveForm(page, width, "reset-request-success");
    }
  });

  test("provider errors remain readable and recoverable at every viewport", async ({ page }) => {
    await setSignedOut(page);
    await page.route(`${supabaseOrigin}/auth/v1/recover**`, (route) =>
      route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({
          message: "Too many recovery requests. Please wait before trying again.",
        }),
      })
    );
    for (const width of [...widths, 667]) {
      await page.setViewportSize({ width, height: width === 667 ? 375 : 900 });
      await page.goto("/reset-password");
      await page.getByRole("textbox", { name: "Email address" }).fill("alex@example.com");
      await page.getByRole("button", { name: "Send reset link" }).click();
      await expect(page.getByRole("alert")).toBeVisible();
      await assertResponsiveForm(page, width, "reset-request-error");
    }
  });

  test("recovery links lead to a responsive new-password form and persist the update", async ({
    page,
  }) => {
    await setRecoverySession(page);
    await page.route(`${supabaseOrigin}/auth/v1/user`, async (route) => {
      if (route.request().method() === "PUT") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ id: "mobile-recovery-user", email: "alex@example.com" }),
        });
      } else {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ id: "mobile-recovery-user", email: "alex@example.com" }),
        });
      }
    });
    for (const width of [...widths, 667]) {
      await page.setViewportSize({ width, height: width === 667 ? 375 : 900 });
      await page.goto("/auth/callback?next=%2Freset-password%3Fmode%3Dupdate");
      await expect(page).toHaveURL(/\/reset-password\?mode=update/);
      await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
      await page
        .getByRole("textbox", { name: "New password", exact: true })
        .fill("correct-horse-battery");
      await page
        .getByRole("textbox", { name: "Confirm new password", exact: true })
        .fill("correct-horse-battery");
      const update = page.waitForRequest(
        (req) => req.url().includes("/auth/v1/user") && req.method() === "PUT"
      );
      await page.getByRole("button", { name: "Update password" }).click();
      await update;
      await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible();
      await assertResponsiveForm(page, width, "reset-update-success");
    }
  });

  test("recovery form reports mismatched passwords and callback errors at every viewport", async ({
    page,
  }) => {
    await setRecoverySession(page);
    for (const width of [...widths, 667]) {
      await page.setViewportSize({ width, height: width === 667 ? 375 : 900 });
      await page.goto("/reset-password?mode=update");
      await page
        .getByRole("textbox", { name: "New password", exact: true })
        .fill("one-long-password");
      await page
        .getByRole("textbox", { name: "Confirm new password", exact: true })
        .fill("a-different-password");
      await page.getByRole("button", { name: "Update password" }).click();
      await expect(page.getByRole("alert")).toContainText("don’t match");
      await assertResponsiveForm(page, width, "reset-update-validation");

      await page.goto(
        "/auth/callback?error=access_denied&error_description=The+recovery+link+expired"
      );
      await expect(page.getByRole("heading", { name: "Sign-in didn’t finish" })).toBeVisible();
      await assertResponsiveForm(page, width, "auth-callback-error");
    }
  });
});
