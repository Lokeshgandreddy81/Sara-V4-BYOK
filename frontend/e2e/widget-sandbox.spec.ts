import { expect, test, type Page } from "@playwright/test";

const USER = "e2e-sara-mobile-user";

const WIDGET_PAYLOAD = {
  title: "Latency Calculator",
  subtitle: "Live sandbox verification widget",
  provenance: "calc",
  initialHeight: 180,
  html: [
    '<div id="card" style="padding:12px;border-radius:10px;background:var(--surface-raised,#222);color:var(--text-strong,#fff);">',
    '  <div id="status">Booting...</div>',
    '  <div id="rtc">pending</div>',
    '  <div id="theme">unknown</div>',
    '  <button id="expand" type="button" style="margin-top:8px;padding:6px 10px;">Expand</button>',
    '  <div id="extra" style="display:none;height:180px;">Expanded content</div>',
    "</div>",
  ].join("\n"),
  css: "#card { font-family: system-ui, sans-serif; }",
  js: [
    "var sum = 0;",
    "for (var i = 0; i < 5; i++) { sum += i; }",
    'document.getElementById("status").textContent = "JS Executed OK (" + sum + ")";',
    'document.getElementById("rtc").textContent = typeof window.RTCPeerConnection === "undefined" ? "WebRTC Blocked" : "LEAK";',
    'document.getElementById("theme").textContent = document.documentElement.getAttribute("data-color-scheme") || "none";',
    'window.addEventListener("sara:themechange", function(e) {',
    '  document.getElementById("theme").textContent = e.detail.scheme;',
    "});",
    'document.getElementById("expand").addEventListener("click", function() {',
    '  document.getElementById("extra").style.display = "block";',
    "  window.saraWidget.resize();",
    "});",
  ].join("\n"),
};

const ASSISTANT_MARKDOWN = [
  "Here is your interactive calculator:",
  "",
  "```sara-ui:widget",
  JSON.stringify(WIDGET_PAYLOAD, null, 2),
  "```",
].join("\n");

async function setupChatMocks(page: Page) {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.addInitScript((user) => {
    if (window !== window.top) return;
    localStorage.setItem("sara-e2e-signed-out", "false");
    localStorage.setItem(`sara_welcome_screen_intro_v7_${user}`, "true");
    localStorage.setItem("sara_color_theme_v1", "gemini-dark");
    localStorage.setItem("sara_color_theme_zoom_scale_v1", "100");
  }, USER);

  await page.route(
    (url) => new URL(url).pathname.startsWith("/api/"),
    (route) => route.fulfill({ json: {} })
  );
  await page.route("**/api/conversations", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ json: { conversation: { id: "conv-widget-e2e" } } })
      : route.fulfill({ json: { conversations: [] } })
  );
  await page.route("**/api/chat/stream", (route) => {
    const tokenEvent = `event: token\ndata: ${JSON.stringify({ delta: ASSISTANT_MARKDOWN })}\n\n`;
    const doneEvent = `event: done\ndata: ${JSON.stringify({ content: ASSISTANT_MARKDOWN })}\n\n`;
    return route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: tokenEvent + doneEvent,
    });
  });
}

test("WidgetSandboxRenderer executes JS under strict CSP, resizes, syncs themes, and stays healthy", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  const cspErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (
      msg.type() === "error" &&
      /content security policy|unsafe-eval|evalerror/i.test(msg.text())
    ) {
      cspErrors.push(msg.text());
    }
  });

  await setupChatMocks(page);
  await page.goto("/chat", { waitUntil: "domcontentloaded" });
  await page.getByRole("textbox").first().fill("Show me an interactive latency calculator");
  await page.getByRole("button", { name: "Send message" }).click();

  const widgetSection = page.locator('[data-sara-widget="true"]').first();
  await expect(widgetSection).toBeVisible({ timeout: 10_000 });
  await expect(widgetSection).toHaveAttribute("data-widget-ready", "true", { timeout: 10_000 });

  const iframe = widgetSection.getByTestId("sara-widget-iframe");
  await expect(iframe).toHaveAttribute("sandbox", "allow-scripts allow-forms");
  const sandboxAttr = (await iframe.getAttribute("sandbox")) ?? "";
  expect(sandboxAttr).not.toContain("allow-same-origin");

  const frame = page.frameLocator('[data-testid="sara-widget-iframe"]').first();
  await expect(frame.locator("#status")).toHaveText("JS Executed OK (10)");
  await expect(frame.locator("#rtc")).toHaveText("WebRTC Blocked");
  await expect(frame.locator("#theme")).toHaveText("dark");

  // Confirm ResizeObserver grows iframe height cleanly on user interaction.
  const initialBox = await iframe.boundingBox();
  expect(initialBox?.height ?? 0).toBeGreaterThanOrEqual(120);
  await frame.locator("#expand").click({ timeout: 5_000 });
  await expect
    .poll(async () => (await iframe.boundingBox())?.height ?? 0, { timeout: 5_000 })
    .toBeGreaterThan((initialBox?.height ?? 0) + 100);

  // Confirm live theme flip propagates via host/themeSync over MessagePort.
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "light");
    document.documentElement.setAttribute("data-color-theme", "total-default");
  });
  await expect(frame.locator("#theme")).toHaveText("light", { timeout: 5_000 });

  // Wait past the 3s heartbeat watchdog interval and ensure widget stays healthy.
  await page.waitForTimeout(3_600);
  await expect(widgetSection).toHaveAttribute("data-widget-ready", "true");
  await expect(widgetSection).not.toContainText("stopped responding");
  await expect(widgetSection).not.toContainText("runtime issue");

  expect(pageErrors).toEqual([]);
  expect(cspErrors).toEqual([]);
});
